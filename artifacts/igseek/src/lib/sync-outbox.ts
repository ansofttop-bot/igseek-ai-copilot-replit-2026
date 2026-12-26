import { syncTimestamp } from "./sync-merge.ts";
type Data = Record<string, unknown>;
export type DeleteSelector = { docId?: string; chatId?: string; field?: string; value?: unknown };
type Mutation = { collection: string } & (
  | { action: "upsert"; docId: string; data: Data }
  | ({ action: "delete" } & DeleteSelector)
);
type Entry = { owner: string; change: Mutation; revision: string; at: number; primaryConfirmed?: boolean };
type Queue = Record<string, Entry>;
type Options = {
  owner(): string | undefined;
  token(): Promise<string | null>;
  storage(): Pick<Storage, "getItem" | "setItem">;
  retry(ms: number): void;
};
const STORAGE_KEY = "igseek:sync_outbox_v1";
const RETRY_LIMIT = 300_000;

function matchesOwner(data: Data, owner: string) {
  return [data.user_id, data.userId].every((id) => !id || id === owner);
}

function keyOf(owner: string, change: Mutation) {
  return JSON.stringify([owner, change.collection, change.docId]);
}

function matchesDelete(change: Mutation, selector: DeleteSelector) {
  if (selector.docId) return change.docId === selector.docId;
  if (change.action !== "upsert") return false;
  const { data } = change;
  if (selector.chatId) return (data.chat_id || data.chatId) === selector.chatId;
  return !!selector.field && data[selector.field] === selector.value;
}

// One serialized stream per browser tab. Entries are owned even while signed
// out. Recheck owner and revision at dispatch and at acknowledgement time.
export function createSyncOutbox(options: Options) {
  let pausedUntil = 0;
  let delay = 0;
  let readPausedUntil = 0;
  let readDelay = 0;
  let serial = Promise.resolve();
  let flushing = false;
  const remaining = () => Math.max(0, pausedUntil - Date.now());
  const readRemaining = () => Math.max(0, readPausedUntil - Date.now());

  function read(): Queue {
    const queue: Queue = {};
    try {
      const rows = JSON.parse(options.storage().getItem(STORAGE_KEY) || "{}");
      for (const [key, row] of Object.entries(rows) as [string, any][]) {
        if (typeof row?.owner === "string" && row?.change && row?.revision) {
          queue[key] = row;
        } else if (row?.data && row.docId && row.collection) {
          // A legacy write can only be claimed using its original ownership metadata.
          const { collection, docId, data, at } = row;
          const owner = data.user_id || data.userId || (collection === "profiles" ? docId : "");
          const change: Mutation = { action: "upsert", collection, docId, data };
          queue[keyOf(owner, change)] = { owner, change, at, revision: "legacy-" + at };
        }
      }
    } catch { /* Storage is optional in private browsing. */ }
    return queue;
  }

  function write(queue: Queue) {
    try {
      const entries = Object.entries(queue).sort((a, b) => b[1].at - a[1].at).slice(0, 400);
      options.storage().setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
      return true;
    } catch {
      return false;
    }
  }

  function observe(res?: Response, source: "read" | "write" = "write") {
    const retry = Number(res?.headers.get("retry-after")) * 1000;
    if (retry > 0 || !res || res.status === 429 || res.status >= 500) {
      delay = Math.min(RETRY_LIMIT, retry > 0 ? retry : Math.max(15_000, delay * 2));
      pausedUntil = Math.max(pausedUntil, Date.now() + delay);
    } else if (res.ok && !remaining()) {
      delay = 0;
    }
    // A selected conversation can still be readable when an unrelated write
    // or its transport failed. Explicit server rate limits/backoff remain shared.
    if (retry > 0 || res?.status === 429 || (source === "read" && (!res || res.status >= 500))) {
      readDelay = Math.min(RETRY_LIMIT, retry > 0 ? retry : Math.max(15_000, readDelay * 2));
      readPausedUntil = Math.max(readPausedUntil, Date.now() + readDelay);
    } else if (source === "read" && res?.ok && !readRemaining()) {
      readDelay = 0;
    }
  }

  async function send(entry: Entry, stored: boolean): Promise<boolean> {
    const { owner, change, revision } = entry;
    if (remaining() || !owner || options.owner() !== owner) return false;
    const token = await options.token();
    if (!token || remaining() || options.owner() !== owner) return false;
    const key = keyOf(owner, change);
    if (stored && read()[key]?.revision !== revision) return false;
    if (change.action === "upsert" && !matchesOwner(change.data, owner)) return false;
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify(change),
        signal: AbortSignal.timeout(15_000),
      });
      observe(res);
      if (!res.ok) return false;
      const receipt = await res.json().catch(() => null);
      if (receipt?.ok !== true || receipt.durable === false) return false;
      const latest = read();
      if (latest[key]?.revision === revision) {
        delete latest[key];
        write(latest);
      }
      return true;
    } catch {
      observe();
      return false;
    }
  }

  function dispatch(entry: Entry, stored: boolean) {
    const result = serial.then(() => send(entry, stored)).catch(() => false);
    serial = result.then(() => {});
    return result;
  }

  async function enqueue(change: Mutation) {
    const owner = options.owner();
    if (!owner || (change.action === "upsert" && !matchesOwner(change.data, owner))) return false;
    const queue = read();
    if (change.action === "delete") {
      for (const [key, item] of Object.entries(queue)) {
        if (item.owner === owner && item.change.collection === change.collection && matchesDelete(item.change, change)) {
          delete queue[key];
        }
      }
    }
    const at = Date.now();
    const entry = { owner, change, revision: at + "-" + Math.random().toString(36).slice(2), at };
    // Never replay a broad field filter later against newly created records.
    if (change.docId) queue[keyOf(owner, change)] = entry;
    const stored = write(queue) && !!change.docId;
    const ok = await dispatch(entry, stored);
    if (!ok && stored) options.retry(remaining() || 15_000);
    return ok;
  }

  async function flush() {
    const owner = options.owner();
    if (!owner || flushing) return;
    if (remaining()) return options.retry(remaining());
    flushing = true;
    try {
      const entries = Object.values(read()).filter((e) => e.owner === owner);
      let failures = 0;
      for (const entry of entries) {
        if (remaining() || options.owner() !== owner) break;
        if (!(await dispatch(entry, true)) && ++failures >= 3) break;
      }
      if (Object.values(read()).some((e) => e.owner === options.owner())) {
        options.retry(remaining() || 60_000);
      }
    } finally {
      flushing = false;
    }
  }

  // Track delivery to the primary independently from backup delivery. An
  // unavailable optional mirror must not keep an old edit "pending" forever.
  function confirmPrimary(owner: string, collection: string, documents: Map<string, Data>) {
    if (options.owner() !== owner) return;
    const queue = read();
    let changed = false;
    for (const [key, entry] of Object.entries(queue)) {
      const change = entry.change;
      if (entry.owner !== owner || change.action !== "upsert" || change.collection !== collection) continue;
      const incoming = documents.get(change.docId);
      if (!incoming) continue;
      const stamp = syncTimestamp(incoming);
      if (!stamp || stamp < syncTimestamp(change.data)) continue;
      if (stamp > syncTimestamp(change.data)) {
        delete queue[key]; // A later remote edit supersedes this backup.
      } else {
        if (entry.primaryConfirmed) continue;
        entry.primaryConfirmed = true;
      }
      changed = true;
    }
    if (changed) write(queue);
  }

  function pendingRows(collection: string) {
    const owner = options.owner();
    const rows = new Map<string, Data>();
    for (const { owner: uid, change, primaryConfirmed } of Object.values(read())) {
      if (!primaryConfirmed && owner && uid === owner && change.collection === collection &&
          change.action === "upsert" && matchesOwner(change.data, owner)) rows.set(change.docId, change.data);
    }
    return rows;
  }

  function pending(collection: string) {
    return new Set(pendingRows(collection).keys());
  }

  return { enqueue, flush, pending, pendingRows, confirmPrimary, observe, remaining, readRemaining };
}
