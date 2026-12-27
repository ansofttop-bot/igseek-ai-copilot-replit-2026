import { parseGuidedStep, type GuidedStep } from "./guided-choices";
import { buildGuidedTurn } from "./guided-draft";

export const MAX_GUIDED_NODES = 24;
const MAX_RECORD = 300_000;
const prefix = "igseek:rewind:v1:";
export type GuidedScope = {
  ownerId: string | null;
  viewerId?: string | null;
  workspace: "chat" | "assistant";
  scopeId?: string | null;
};
export type GuidedNode = {
  id: string;
  parentId: string | null;
  input: string;
  step: GuidedStep;
  children: string[];
};
export type GuidedTree = {
  version: 1;
  nodes: GuidedNode[];
  activeId: string;
  chosenId: string | null;
};
export type GuidedSlot = { key: string; durable: boolean };
type Receipt = { raw: string; hadDisk: boolean; unsaved: boolean };
const memory = new Map<string, Receipt>();
const listeners = new Map<string, Set<() => void>>();
export const GUIDED_LOCK_NAME = "igseek:rewind:storage";
const lockName = GUIDED_LOCK_NAME;
function locks(): LockManager | null {
  try {
    return typeof navigator !== "undefined" ? (navigator.locks ?? null) : null;
  } catch {
    return null;
  }
}
function invalidate(key: string) {
  memory.delete(key);
  for (const listener of listeners.get(key) ?? []) listener();
}
export function watchGuidedDeletion(slot: GuidedSlot, listener: () => void) {
  let group = listeners.get(slot.key);
  if (!group) listeners.set(slot.key, (group = new Set()));
  group.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (
      event.storageArea !== local() ||
      event.newValue !== null ||
      (event.key !== null && event.key !== slot.key)
    )
      return;
    invalidate(slot.key);
  };
  window.addEventListener("storage", onStorage);
  return () => {
    group!.delete(listener);
    if (!group!.size) listeners.delete(slot.key);
    window.removeEventListener("storage", onStorage);
  };
}
/** Migration must not replace a receipt which only exists in this tab's memory. */
export function guidedTreeMemoryState(slot: GuidedSlot): {present:boolean;unsaved:boolean} {
  const receipt=memory.get(slot.key);
  return {present:!!receipt,unsaved:!!receipt&&(!receipt.hadDisk||receipt.unsaved)};
}
export function guidedTreeIsDurable(slot: GuidedSlot) {
  const receipt = memory.get(slot.key);
  return !!receipt?.hadDisk && !receipt.unsaved;
}
const validKey = (s: unknown): s is string =>
  typeof s === "string" && s.length > 0 && s.length <= 256;
export function guidedSlot(
  context: GuidedScope | undefined,
  messageId: string | undefined,
  artifactId: string,
): GuidedSlot | null {
  if (
    !context ||
    !validKey(context.scopeId) ||
    !validKey(messageId) ||
    !validKey(artifactId)
  )
    return null;
  const owner = context.ownerId || context.viewerId || "guest";
  if (!validKey(owner)) return null;
  return {
    key:
      prefix +
      JSON.stringify([
        context.ownerId ? "account" : "session",
        owner,
        context.workspace,
        context.scopeId,
        messageId,
        artifactId,
      ]),
    durable: !!context.ownerId,
  };
}
export function rootTree(step: GuidedStep): GuidedTree {
  return {
    version: 1,
    nodes: [{ id: "n0", parentId: null, input: "", step, children: [] }],
    activeId: "n0",
    chosenId: null,
  };
}
export function guidedChild(tree: GuidedTree, parentId: string, input: string) {
  return tree.nodes.find(
    (n) => n.parentId === parentId && n.input === input.trim(),
  );
}
export function attachGuidedChild(
  tree: GuidedTree,
  parentId: string,
  input: string,
  step: GuidedStep,
  follow: boolean,
): GuidedTree | null {
  const parent = tree.nodes.find((n) => n.id === parentId),
    existing = guidedChild(tree, parentId, input);
  if (!parent || tree.nodes.length >= MAX_GUIDED_NODES || existing) return null;
  const expected = buildGuidedTurn(parent.step, input, false, null),
    parsed = parseGuidedStep(step);
  if (
    !expected ||
    !parsed ||
    parsed.goal !== expected.goal ||
    parsed.final !== expected.finish ||
    JSON.stringify(parsed.decisions) !== JSON.stringify(expected.decisions)
  )
    return null;
  const id = "n" + tree.nodes.length;
  return {
    ...tree,
    activeId: follow ? id : tree.activeId,
    nodes: [
      ...tree.nodes.map((n) =>
        n.id === parentId ? { ...n, children: [...n.children, id] } : n,
      ),
      { id, parentId, input: input.trim(), step: parsed, children: [] },
    ],
  };
}
export function parseGuidedTree(
  raw: string | null,
  source: GuidedStep,
): GuidedTree | null {
  if (!raw || raw.length > MAX_RECORD) return null;
  try {
    const t = JSON.parse(raw);
    if (
      t.version !== 1 ||
      !Array.isArray(t.nodes) ||
      !t.nodes.length ||
      t.nodes.length > MAX_GUIDED_NODES
    )
      return null;
    const r = t.nodes[0];
    if (
      r.id !== "n0" ||
      r.parentId !== null ||
      r.input !== "" ||
      JSON.stringify(parseGuidedStep(r.step)) !== JSON.stringify(source)
    )
      return null;
    let out = rootTree(source);
    for (let i = 1; i < t.nodes.length; i++) {
      const row = t.nodes[i];
      if (
        row.id !== "n" + i ||
        !validKey(row.parentId) ||
        typeof row.input !== "string"
      )
        return null;
      const next = attachGuidedChild(
        out,
        row.parentId,
        row.input,
        row.step,
        false,
      );
      if (!next) return null;
      out = next;
    }
    if (
      !out.nodes.some((n) => n.id === t.activeId) ||
      (t.chosenId !== null && !out.nodes.some((n) => n.id === t.chosenId)) ||
      out.nodes.some(
        (n, i) =>
          JSON.stringify(n.children) !== JSON.stringify(t.nodes[i].children),
      )
    )
      return null;
    return { ...out, activeId: t.activeId, chosenId: t.chosenId };
  } catch {
    return null;
  }
}
function local(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}
function remember(key: string, value: Receipt) {
  memory.delete(key);
  memory.set(key, value);
  while (memory.size > 40) {
    // Don't evict an actively displayed card's only in-memory receipt.
    const victim = [...memory.keys()].find((k) => !listeners.has(k));
    if (victim === undefined) break;
    memory.delete(victim);
  }
}
export function loadGuidedTree(
  slot: GuidedSlot,
  source: GuidedStep,
): GuidedTree | null {
  const cached = memory.get(slot.key);
  if (slot.durable) {
    try {
      const storage = local();
      if (storage) {
        const disk = storage.getItem(slot.key);
        if (disk === null && cached?.hadDisk) {
          memory.delete(slot.key);
          return null; // Another tab deleted this dialog; memory is not authority.
        }
        if (disk !== null) {
          const parsed = parseGuidedTree(disk, source);
          if (!parsed) return null;
          if (!cached?.unsaved) {
            remember(slot.key, { raw: disk, hadDisk: true, unsaved: false });
            return parsed;
          }
        }
      }
    } catch {
      /* an already registered memory-only receipt remains usable */
    }
  }
  return parseGuidedTree(cached?.raw ?? null, source);
}
// Two tabs can reopen different branches from the same checkpoint. Match paths
// by parent + actual input, not tab-local numeric node ids. Never replace a
// different completed draft for the same choice with our stale copy.
export function mergeGuidedPaths(
  incoming: GuidedTree,
  persisted: GuidedTree,
): GuidedTree | null {
  if (
    JSON.stringify(incoming.nodes[0].step) !==
    JSON.stringify(persisted.nodes[0].step)
  )
    return null;
  let merged = incoming;
  const ids = new Map([["n0", "n0"]]);
  for (const n of persisted.nodes.slice(1)) {
    const parent = ids.get(n.parentId!);
    if (!parent) return null;
    const match = guidedChild(merged, parent, n.input);
    if (match) {
      if (JSON.stringify(match.step) !== JSON.stringify(n.step)) return null;
      ids.set(n.id, match.id);
      continue;
    }
    const next = attachGuidedChild(merged, parent, n.input, n.step, false);
    if (!next) return null;
    merged = next;
    ids.set(n.id, merged.nodes.at(-1)!.id);
  }
  return merged;
}
// All durable updates and deletions use the same origin-wide Web Lock. There
// are no awaits between reread, validation and write inside the critical section.
// Unsupported browsers never advertise an unsafe read-merge-write as durable.
export async function saveGuidedTree(
  slot: GuidedSlot,
  tree: GuidedTree,
  selectResult = false,
): Promise<boolean> {
  const raw = JSON.stringify(tree);
  if (raw.length > MAX_RECORD) return false;
  const source = tree.nodes[0].step;
  if (!loadGuidedTree(slot, source)) return false; // update cannot create a receipt
  const hadDisk = !!memory.get(slot.key)?.hadDisk;
  remember(slot.key, { raw, hadDisk, unsaved: true });
  const manager = locks();
  if (!slot.durable || !hadDisk || !manager) return false;
  try {
    return await manager.request(
      lockName,
      { signal: AbortSignal.timeout(2500) },
      () => {
        const store = local();
        if (!store) return false;
        const previous = store.getItem(slot.key);
        if (previous === null) {
          invalidate(slot.key);
          return false;
        }
        const saved = parseGuidedTree(previous, source);
        const both = saved && mergeGuidedPaths(tree, saved);
        if (!both) return false;
        const merged = { ...both };
        // Browsing another tab is not a request to change its chosen outcome.
        if (!selectResult) {
          const chosen = saved.nodes.find((n) => n.id === saved.chosenId);
          merged.chosenId = chosen
            ? (merged.nodes.find(
                (n) =>
                  JSON.stringify(n.step.decisions) ===
                  JSON.stringify(chosen.step.decisions),
              )?.id ?? null)
            : null;
        }
        const mergedRaw = JSON.stringify(merged);
        if (mergedRaw.length > MAX_RECORD) return false;
        store.setItem(slot.key, mergedRaw);
        // A newer UI action may already be queued behind this one.
        if (memory.get(slot.key)?.raw === raw)
          remember(slot.key, { raw: mergedRaw, hadDisk: true, unsaved: false });
        return true;
      },
    );
  } catch {
    return false;
  }
}
// Sole receipt initializer: call only upon a validated dedicated root exchange.
export async function registerGuidedRoot(
  slot: GuidedSlot | null,
  source: GuidedStep,
) {
  if (!slot || source.final || source.decisions.length) return false;
  if (loadGuidedTree(slot, source)) return true;
  const raw = JSON.stringify(rootTree(source));
  const memoryOnly = () => {
    remember(slot.key, { raw, hadDisk: false, unsaved: true });
    return true;
  };
  const manager = locks();
  if (!slot.durable || !manager) return memoryOnly();
  try {
    return await manager.request(
      lockName,
      { signal: AbortSignal.timeout(2500) },
      () => {
        const store = local();
        if (!store) return memoryOnly();
        const previous = store.getItem(slot.key);
        if (previous !== null && !parseGuidedTree(previous, source))
          return false;
        if (previous === null) store.setItem(slot.key, raw);
        remember(slot.key, {
          raw: previous ?? raw,
          hadDisk: true,
          unsaved: false,
        });
        return true;
      },
    );
  } catch {
    return memoryOnly();
  }
}

// Remove only the local versions belonging to a conversation/message the user deleted.
export async function forgetGuided(
  owner: string,
  workspace: GuidedScope["workspace"],
  thread: string,
  messageId?: string,
) {
  if (!validKey(owner) || !validKey(thread)) return;
  const matches = (key: string) => {
    if (!key.startsWith(prefix)) return false;
    try {
      const [session, uid, where, chat, msg] = JSON.parse(
        key.slice(prefix.length),
      );
      return (
        session === "account" &&
        uid === owner &&
        where === workspace &&
        thread === chat &&
        (messageId === undefined || messageId === msg)
      );
    } catch {
      return false;
    }
  };
  const clearOwned = () => {
    const keys = new Set([...memory.keys(), ...listeners.keys()]);
    const store = local();
    if (store)
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key) keys.add(key);
      }
    for (const key of keys)
      if (matches(key)) {
        store?.removeItem(key);
        invalidate(key);
      }
  };
  // Hide same-tab controls immediately, including while an earlier save is queued.
  for (const key of new Set([...memory.keys(), ...listeners.keys()]))
    if (matches(key)) invalidate(key);
  try {
    const manager = locks();
    if (manager) await manager.request(lockName, clearOwned);
    else clearOwned();
  } catch {
    /* storage unavailable; same-tab receipt was already removed */
  }
}
