// Browser input delivery is not proof that the website accepted a transaction.
// Never carry a lock between users/turns or persist page content in a receipt.
type Receipt = Record<string, unknown>;
export const isBrowserObservation = (action: string) =>
  ["extract", "list_tabs","watch_status", "status", "screenshot", "manual_refresh"].includes(action);
export const uncertainBrowserEffect = (): Receipt => ({
  ok: false, engine: "chromium", outcome: "unconfirmed", code: "browser_effect_unconfirmed",
  error: "Browser input may already have taken effect. Inspect the page without repeating the action.",
});
export const partialBrowserDownload = (): Receipt => ({
  ok: false, engine: "chromium", outcome: "partial", code: "browser_download_not_delivered",
  error: "The browser downloaded the file, but delivery into the assistant workspace was not confirmed. No new attachment was verified.",
});
const unresolved = (r: Receipt) => r.ok === false &&
  (r.code === "browser_effect_unconfirmed" || r.code === "browser_download_not_delivered");
type Lock = { busy: boolean; blocked: boolean };
const turns = new WeakMap<AbortSignal, Map<string, Lock>>();

// Chat and each delegated loop already supply their own lifetime signal. No model
// call, extra fetch or retry. Read-only inspection can't clear an ambiguous write;
// only a new request can authorize another change. No page data in the map.
export async function guardedBrowserAction(scope: string, action: string, signal: AbortSignal | undefined,
  dispatch: () => Promise<Receipt>): Promise<Receipt> {
  const write = !isBrowserObservation(action);
  let lock: Lock | undefined;
  if (write && signal) {
    let scopes = turns.get(signal);
    if (!scopes) turns.set(signal, scopes = new Map());
    lock = scopes.get(scope);
    if (!lock) scopes.set(scope, lock = { busy: false, blocked: false });
    if (lock.blocked) return { ok:false, code:"browser_replay_blocked", outcome:"not_executed",
      error:"A previous browser change has no confirmed result. No further changes were sent in this request. Read-only inspection is available." };
    if (lock.busy) return { ok:false, code:"browser_busy", outcome:"not_executed" };
    lock.busy = true;
  }
  try {
    let r: Receipt;
    try { r = await dispatch(); }
    catch {
      r = write ? uncertainBrowserEffect() : { ok:false, code:"browser_action_failed", error:"The browser observation failed." };
    }
    if (lock && unresolved(r)) lock.blocked = true;
    return r;
  } finally { if (lock) lock.busy = false; }
}

export function representativeBrowserReceipt<T extends { action:string; result:Receipt }>(rows: readonly T[]): T | undefined {
  // A later successful screenshot can prove a page is readable, not that a
  // form was accepted or a file delivered. Preserve the first unresolved change.
  return rows.find(row => unresolved(row.result)) ?? rows.at(-1);
}
