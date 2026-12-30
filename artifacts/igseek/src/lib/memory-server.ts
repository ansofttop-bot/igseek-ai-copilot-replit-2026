import fs from "node:fs";
import path from "node:path";
import firebaseConfig from "../../firebase-applet-config.json";
import { getWritableDataDir } from "./server-data-dir";
import { callOpenRouterDeepSeekText, isOpenRouterConfigured } from "./openrouter-deepseek";
import { verifyFirebaseIdToken } from "./auth-server";
import { deleteSyncedDocs, listSyncedDocs, listSyncedDocsWithStatus, isSyncStorageDurable, upsertSyncedDoc } from "./sync-server";

import type { ToolPlan } from "./tool-tier-policy";

export class MemoryCapacityError extends Error {
  constructor(public readonly status: 409|429|503, public readonly code: string, message: string) { super(message); }
}

export type MemoryAttachment = {
  name: string;
  type: string;
  size?: number;
  dataUrl?: string;
  textContent?: string;
};

export type MemoryRow = {
  id: string;
  content: string;
  kind: string;
  similarity?: number;
  created_at: string;
  attachment?: MemoryAttachment;
};

export type MemoryKind =
  | "name"
  | "preference"
  | "tech"
  | "project"
  | "goal"
  | "device"
  | "interest"
  | "style"
  | "other";

export type AuthedUser = {
  id: string;
  client: unknown;
  token: string;
  isJwt: boolean;
  signInProvider?: string;
};

const PROJECT_ID =
  (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || (firebaseConfig as any).projectId || "").trim();
const DATABASE_ID =
  (process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID || (firebaseConfig as any).firestoreDatabaseId || "(default)").trim() || "(default)";
const FIRESTORE_DOCUMENTS_PATH = `projects/${PROJECT_ID}/databases/${encodeURIComponent(DATABASE_ID)}/documents`;
const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/${FIRESTORE_DOCUMENTS_PATH}`;
const LOCAL_MEM_FILE = path.join(getWritableDataDir(), "local-memories.json");

export function isFirebaseJwt(token: string): boolean {
  return Boolean(token && token.split(".").length === 3);
}

export function isLocalFallbackToken(token: string): boolean {
  return Boolean(token && token.startsWith("local_") && token.length >= 10 && /^[a-zA-Z0-9_=-]+$/.test(token));
}

export async function getUserFromToken(token: string): Promise<AuthedUser | null> {
  if (!token) return null;
  try {
    const parts = token.split(".");
    if (parts.length === 3) {
      const verified = await verifyFirebaseIdToken(token);
      if (verified?.uid) {
        return { id: verified.uid, client: null, token, isJwt: true, ...(verified.signInProvider ? {signInProvider:verified.signInProvider} : {}) };
      }
      return null;
    }
    // Never accept unsigned local_* tokens as authenticated server users
    return null;
  } catch (err) {
    console.error("getUserFromToken verification error", err);
    return null;
  }
}

type LocalStoreShape = Record<string, MemoryRow[]>;

function readLocalStore(): LocalStoreShape {
  try {
    if (!fs.existsSync(LOCAL_MEM_FILE)) return {};
    const raw = fs.readFileSync(LOCAL_MEM_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as LocalStoreShape) : {};
  } catch {
    return {};
  }
}

function writeLocalStore(data: LocalStoreShape): void {
  try {
    const dir = path.dirname(LOCAL_MEM_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpFile = `${LOCAL_MEM_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), "utf-8");
    fs.renameSync(tmpFile, LOCAL_MEM_FILE);
  } catch (err) {
    console.warn("Failed to persist local memory cache:", err);
  }
}

type FirestoreValue =
  | { nullValue: null }
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "string") return { stringValue: val };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return { nullValue: null };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.filter((v) => v !== undefined).map(toFirestoreValue),
      },
    };
  }
  if (typeof val === "object") {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function encodeFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

export function fromFirestoreValue(v: any): any {
  if (!v || typeof v !== "object") return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return Boolean(v.booleanValue);
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) {
    return Array.isArray(v.arrayValue?.values)
      ? v.arrayValue.values.map(fromFirestoreValue)
      : [];
  }
  if ("mapValue" in v) {
    const out: Record<string, any> = {};
    const fields = v.mapValue?.fields || {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(fv);
    }
    return out;
  }
  return undefined;
}

function docToMemoryRow(docObj: { name?: string; fields?: Record<string, any>; createTime?: string }): MemoryRow {
  const id = String(docObj.name || "").split("/").pop() || "";
  const raw: Record<string, any> = {};
  for (const [k, fv] of Object.entries(docObj.fields || {})) {
    raw[k] = fromFirestoreValue(fv);
  }
  const att =
    raw.attachment && typeof raw.attachment === "object"
      ? ({
          name: String(raw.attachment.name || "file"),
          type: String(raw.attachment.type || "application/octet-stream"),
          ...(typeof raw.attachment.size === "number" ? { size: raw.attachment.size } : {}),
          ...(typeof raw.attachment.dataUrl === "string" ? { dataUrl: raw.attachment.dataUrl } : {}),
          ...(typeof raw.attachment.textContent === "string" ? { textContent: raw.attachment.textContent } : {}),
        } satisfies MemoryAttachment)
      : undefined;

  return {
    id,
    content: String(raw.content ?? ""),
    kind: String(raw.kind ?? "other"),
    created_at: String(raw.created_at ?? raw.createdAt ?? docObj.createTime ?? new Date().toISOString()),
    ...(att ? { attachment: att } : {}),
  };
}

let memoryFirestore429Until = 0;
const MEMORY_FIRESTORE_429_COOLDOWN_MS = 5 * 60_000;

function readLocalMemoriesForUser(userId: string): MemoryRow[] {
  const store = readLocalStore();
  const list = Array.isArray(store[userId]) ? [...store[userId]] : [];
  list.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
  return list;
}

function saveLocalMemoriesForUser(userId: string, rows: MemoryRow[]): void {
  const store = readLocalStore();
  store[userId] = rows;
  writeLocalStore(store);
}

async function firestoreFetch(pathUrl: string, token: string, init: RequestInit = {}): Promise<any> {
  if (!isFirebaseJwt(token)) {
    throw new Error("Cloud authentication token required for Firestore memory access");
  }
  if (Date.now() < memoryFirestore429Until) {
    const err = new Error("Firestore quota cooldown active") as Error & { status?: number };
    err.status = 429;
    throw err;
  }
  const res = await fetch(`${FIRESTORE_REST_BASE}${pathUrl}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
    signal: init.signal ?? AbortSignal.timeout(8000),
  });
  const text = await res.text().catch(() => "");
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    if (res.status === 429) {
      memoryFirestore429Until = Date.now() + MEMORY_FIRESTORE_429_COOLDOWN_MS;
    }
    const errMsg =
      (Array.isArray(json) ? json[0]?.error?.message : json?.error?.message) ||
      text.slice(0, 300) ||
      `Firestore HTTP ${res.status}`;
    const err = new Error(errMsg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return json;
}

interface MemoryCacheEntry {
  rows: MemoryRow[];
  freshUntil: number;
  staleUntil: number;
}

interface MemoryCacheStore {
  entries: Map<string, MemoryCacheEntry>;
  inFlight: Map<string, Promise<MemoryRow[]>>;
}

function getMemoryCacheStore(): MemoryCacheStore {
  const g = globalThis as typeof globalThis & { __igseekMemoryCache?: MemoryCacheStore };
  if (!g.__igseekMemoryCache) {
    g.__igseekMemoryCache = {
      entries: new Map<string, MemoryCacheEntry>(),
      inFlight: new Map<string, Promise<MemoryRow[]>>(),
    };
  }
  return g.__igseekMemoryCache;
}

const MEMORY_CACHE_FRESH_MS = 120_000;
const MEMORY_CACHE_STALE_MS = 15 * 60_000;

export function invalidateMemoryCache(userId?: string): void {
  const store = getMemoryCacheStore();
  if (userId) {
    store.entries.delete(userId);
    store.inFlight.delete(userId);
  } else {
    store.entries.clear();
    store.inFlight.clear();
  }
}

async function fetchMemoriesFromFirestore(userId: string, token: string): Promise<MemoryRow[]> {
  const store = getMemoryCacheStore();
  const existingReq = store.inFlight.get(userId);
  if (existingReq) return existingReq;

  const req = (async () => {
    const localRows = readLocalMemoriesForUser(userId);
    const syncedDocs = await listSyncedDocs(userId, "memories").catch(() => []);
    const byId = new Map<string, MemoryRow>();
    for (const r of localRows) {
      if (r.id) byId.set(r.id, r);
    }
    for (const d of syncedDocs) {
      const id = String(d.id || "");
      if (!id) continue;
      byId.set(id, {
        id,
        content: String(d.content ?? ""),
        kind: String(d.kind ?? "other"),
        created_at: String(d.created_at ?? d.createdAt ?? new Date().toISOString()),
        ...(d.attachment && typeof d.attachment === "object" ? { attachment: d.attachment } : {}),
      });
    }

    if (Date.now() < memoryFirestore429Until) {
      const fallbackList = Array.from(byId.values()).sort(
        (a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0),
      );
      return fallbackList;
    }

    const runOwnerQuery = (fieldPath: "user_id" | "userId") =>
      firestoreFetch(":runQuery", token, {
        method: "POST",
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: "memories" }],
            where: {
              fieldFilter: {
                field: { fieldPath },
                op: "EQUAL",
                value: { stringValue: userId },
              },
            },
          },
        }),
      }) as Promise<Array<{ document?: { name?: string; fields?: Record<string, any>; createTime?: string } }>>;

    let snakeRows: Array<{ document?: { name?: string; fields?: Record<string, any>; createTime?: string } }> = [];
    let snakeErr: unknown = null;
    try {
      snakeRows = (await runOwnerQuery("user_id")) || [];
    } catch (err) {
      snakeErr = err;
    }

    for (const r of snakeRows) {
      if (!r.document?.name) continue;
      const row = docToMemoryRow(r.document);
      if (row.id) {
        byId.set(row.id, row);
        void upsertSyncedDoc(userId, "memories", row.id, row).catch(() => {});
      }
    }

    // Only run legacy userId fallback if user_id returned empty and Firestore isn't 429
    if (snakeRows.length === 0 && Date.now() >= memoryFirestore429Until) {
      try {
        const camelRows = (await runOwnerQuery("userId")) || [];
        for (const r of camelRows) {
          if (!r.document?.name) continue;
          const row = docToMemoryRow(r.document);
          if (row.id) {
            byId.set(row.id, row);
          }
        }
      } catch {
        // Fallback to localRows below instead of throwing 429
      }
    }

    const memories = Array.from(byId.values());
    memories.sort((a, b) => {
      const ta = Date.parse(a.created_at) || 0;
      const tb = Date.parse(b.created_at) || 0;
      return tb - ta;
    });

    if (memories.length > 0 && !snakeErr) {
      saveLocalMemoriesForUser(userId, memories);
    }

    const now = Date.now();
    store.entries.set(userId, {
      rows: memories,
      freshUntil: now + MEMORY_CACHE_FRESH_MS,
      staleUntil: now + MEMORY_CACHE_STALE_MS,
    });
    return memories;
  })().finally(() => {
    if (store.inFlight.get(userId) === req) {
      store.inFlight.delete(userId);
    }
  });

  store.inFlight.set(userId, req);
  return req;
}

export async function listAllMemories(
  _client: unknown,
  userId: string,
  token?: string,
  opts?: { bypassCache?: boolean },
): Promise<MemoryRow[]> {
  if (token && isLocalFallbackToken(token)) {
    return readLocalMemoriesForUser(userId);
  }
  if (!token || !isFirebaseJwt(token)) {
    return readLocalMemoriesForUser(userId);
  }
  const store = getMemoryCacheStore();
  if (!opts?.bypassCache) {
    const cached = store.entries.get(userId);
    const now = Date.now();
    if (cached && cached.freshUntil > now) {
      return cached.rows;
    }
    if (cached && cached.staleUntil > now) {
      void fetchMemoriesFromFirestore(userId, token).catch(() => {});
      return cached.rows;
    }
  }

  return fetchMemoriesFromFirestore(userId, token);
}

// A Firestore receipt is sufficient when the backup is down. Without a
// receipt the backup must acknowledge the change before any local reader sees it.
async function commitMemory(userId: string, row: MemoryRow, firestoreConfirmed: boolean) {
  const backup = upsertSyncedDoc(userId, "memories", row.id, {
    ...row,
    attachment: row.attachment ?? null,
  });
  if (firestoreConfirmed) await backup.catch(() => {});
  else await backup;
  const store = readLocalStore();
  const list = Array.isArray(store[userId]) ? store[userId] : [];
  store[userId] = [row, ...list.filter((m) => m.id !== row.id)];
  writeLocalStore(store);
  invalidateMemoryCache(userId);
  return row;
}

const FREE_MEMORY_COUNT = 12;

/** Count identities only. Firestore plus the backup can contain disjoint legacy
 * rows; a partial/failed read is not evidence that a new slot exists. */
async function verifiedMemoryIds(userId: string, token: string): Promise<Set<string>> {
  const sources = await Promise.all((["user_id","userId"] as const).map(fieldPath =>
    firestoreFetch(":runQuery",token,{method:"POST",body:JSON.stringify({structuredQuery:{
      select:{fields:[{fieldPath:"__name__"}]},from:[{collectionId:"memories"}],
      where:{fieldFilter:{field:{fieldPath},op:"EQUAL",value:{stringValue:userId}}},limit:FREE_MEMORY_COUNT+1,
    }})})));
  const ids = new Set<string>();
  for (const rows of sources) {
    if (!Array.isArray(rows) || rows.some(row=>row?.error || (!row?.document?.name && !row?.readTime))) throw Error("unconfirmed memory index");
    for (const row of rows) if (row.document?.name) ids.add(String(row.document.name).split("/").at(-1)!);
  }
  if (isSyncStorageDurable()) {
    const backup = await listSyncedDocsWithStatus(userId,"memories");
    if (!backup.durable) throw Error("unconfirmed memory backup");
    for (const row of backup.docs) if(row.id) ids.add(String(row.id));
  }
  return ids;
}

/** All first-party memory creators, including sync batch members, share this lease.
 * A known existing ID may be edited even after downgrade. Deletion is always free. */
export async function withMemoryCapacity<T>(userId: string, token: string, suppliedTier: ToolPlan | undefined,
  existingId: string | null, write: ()=>Promise<T>): Promise<T> {
  const unavailable = () => new MemoryCapacityError(503,"memory_quota_unavailable","Не удалось проверить лимит памяти. Повторите позже.");
  let plan=suppliedTier;
  if (!plan) {
    const user=await getUserFromToken(token);
    if (!user?.isJwt || user.id!==userId) throw unavailable();
    const {resolveEffectiveUserTier}=await import("./subscription-server");
    plan=(await resolveEffectiveUserTier(user,null,{readOnly:true}).catch(()=>({tier:"free" as const}))).tier;
  }
  if (plan!=="free") return write();
  const {reserveMemoryWriteSlot}=await import("./tool-run-quota-server");
  const guard=await reserveMemoryWriteSlot(userId).catch(()=>{throw unavailable();});
  if (!guard) throw new MemoryCapacityError(409,"memory_write_busy","Память обновляется. Повторите через несколько секунд.");
  try {
    const ids=await verifiedMemoryIds(userId,token).catch(()=>{throw unavailable();});
    if (ids.size>=FREE_MEMORY_COUNT && !(existingId && ids.has(existingId)))
      throw new MemoryCapacityError(429,"free_memory_full","В Free можно сохранить 12 фактов. Удалите один, чтобы добавить новый.");
    return await write();
  } finally { await guard.release().catch(()=>{}); }
}

export async function createMemory(
  userId: string,
  token: string,
  input: {
    content: string;
    kind?: string;
    attachment?: MemoryAttachment | null;
  }, verifiedTier?: ToolPlan,
): Promise<MemoryRow> {
  return withMemoryCapacity(userId, token, verifiedTier, null, () => createMemoryUnchecked(userId,token,input));
}

async function createMemoryUnchecked(
  userId: string,
  token: string,
  input: {
    content: string;
    kind?: string;
    attachment?: MemoryAttachment | null;
  },
): Promise<MemoryRow> {
  const now = new Date().toISOString();
  const saveLocally = async (): Promise<MemoryRow> => {
    const row: MemoryRow = {
      id: `loc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      content: input.content.trim().slice(0, 4000),
      kind: (input.kind || "other").slice(0, 30),
      created_at: now,
      ...(input.attachment ? { attachment: input.attachment } : {}),
    };
    return commitMemory(userId, row, false);
  };

  if (isLocalFallbackToken(token) || Date.now() < memoryFirestore429Until) {
    return saveLocally();
  }

  const payload: Record<string, unknown> = {
    user_id: userId,
    userId,
    content: input.content.trim().slice(0, 4000),
    kind: (input.kind || "other").slice(0, 30),
    created_at: now,
    createdAt: now,
    updated_at: now,
    updatedAt: now,
  };
  if (input.attachment) {
    payload.attachment = input.attachment;
  }

  try {
    const created = await firestoreFetch("/memories", token, {
      method: "POST",
      body: JSON.stringify({ fields: encodeFields(payload) }),
    });
    const row = docToMemoryRow(created);
    return commitMemory(userId, row, true);
  } catch (error) {
    if([401,403].includes((error as {status?:number})?.status||0))throw error;
    return saveLocally();
  }
}

export async function updateMemory(
  userId: string,
  token: string,
  id: string,
  input: {
    content: string;
    kind?: string;
    attachment?: MemoryAttachment | null;
  },
): Promise<MemoryRow> {
  const now = new Date().toISOString();
  const updateLocally = async (): Promise<MemoryRow | null> => {
    const [backup] = await listSyncedDocs(userId, "memories", { docId: id });
    const previous = backup || readLocalMemoriesForUser(userId).find((row) => row.id === id);
    if (!previous) return null;
    return commitMemory(userId, {
      id,
      content: input.content.trim().slice(0, 4000),
      kind: (input.kind || previous.kind || "other").slice(0, 30),
      created_at: previous.created_at || now,
      attachment: input.attachment === null ? undefined : input.attachment ?? previous.attachment,
    }, false);
  };

  if (isLocalFallbackToken(token) || Date.now() < memoryFirestore429Until) {
    const localUpdated = await updateLocally();
    if (localUpdated) return localUpdated;
    throw new Error("Memory item not found");
  }

  const fieldsObj: Record<string, unknown> = {
    user_id: userId,
    userId,
    content: input.content.trim().slice(0, 4000),
    updated_at: now,
    updatedAt: now,
  };
  const maskPaths = ["user_id", "userId", "content", "updated_at", "updatedAt"];
  if (input.kind) {
    fieldsObj.kind = input.kind.slice(0, 30);
    maskPaths.push("kind");
  }
  if (input.attachment !== undefined) {
    maskPaths.push("attachment");
    if (input.attachment !== null) {
      fieldsObj.attachment = input.attachment;
    }
  }

  try {
    const existingDoc = await firestoreFetch(`/memories/${encodeURIComponent(id)}`, token, { method: "GET" });
    const docOwner = String(fromFirestoreValue(existingDoc?.fields?.user_id) || fromFirestoreValue(existingDoc?.fields?.userId) || "");
    if (docOwner !== userId) {
      throw new Error("Forbidden: memory does not belong to current user");
    }
    const qs = maskPaths.map((p) => `updateMask.fieldPaths=${encodeURIComponent(p)}`).join("&");
    const updated = await firestoreFetch(`/memories/${encodeURIComponent(id)}?${qs}`, token, {
      method: "PATCH",
      body: JSON.stringify({ fields: encodeFields(fieldsObj) }),
    });
    return commitMemory(userId, docToMemoryRow(updated), true);
  } catch (err) {
    if([401,403].includes((err as {status?:number})?.status||0)||String((err as Error)?.message).startsWith("Forbidden"))throw err;
    const localUpdated = await updateLocally();
    if (localUpdated) return localUpdated;
    throw err;
  }
}

export async function deleteMemory(token: string, id: string): Promise<void> {
  const user = await getUserFromToken(token).catch(() => null);
  if (!user?.id) {
    throw new Error("Требуется авторизация аккаунта.");
  }
  const userId = user.id;

  // Delete only the caller's copy. The previous implementation scanned every
  // user bucket and removed any memory with a matching id, which allowed one
  // account to erase another account's local memory mirror.
  const store = readLocalStore();
  const list = Array.isArray(store[userId]) ? store[userId] : [];
  const nextList = list.filter((m) => m.id !== id);
  if (nextList.length !== list.length) {
    store[userId] = nextList;
    writeLocalStore(store);
  }

  await deleteSyncedDocs(userId, "memories", { docId: id });
  invalidateMemoryCache(userId);

  if (!user.isJwt) return;
  if (Date.now() < memoryFirestore429Until) throw new Error("Cloud memory deletion not confirmed; retry later");
  try {
    const existingDoc = await firestoreFetch(`/memories/${encodeURIComponent(id)}`, token, { method: "GET" });
    const docOwner = String(fromFirestoreValue(existingDoc?.fields?.user_id) || fromFirestoreValue(existingDoc?.fields?.userId) || "");
    if (docOwner !== userId) {
      throw new Error("Forbidden: memory does not belong to current user");
    }
    await firestoreFetch(`/memories/${encodeURIComponent(id)}`, token, {
      method: "DELETE",
    });
  } catch (error) {
    if((error as {status?:number})?.status!==404)throw error;
  }
}

function normalizeForMatch(s: string): string {
  return s.toLowerCase().replace(/ё/g, "е");
}

export async function loadRelevantMemories(
  _client: unknown,
  userId: string,
  queryText: string,
  matchCount = 12,
  token?: string,
): Promise<MemoryRow[]> {
  try {
    const all = await listAllMemories(_client, userId, token);
    if (all.length === 0) return [];
    if (!queryText || all.length <= matchCount) {
      return all.slice(0, matchCount);
    }

    const qNorm = normalizeForMatch(queryText);
    const words = qNorm
      .split(/[\s,.;:!?()"'«»]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 3);

    const ranked = all.map((m, idx) => {
      let score = 0.25;
      if (m.kind === "name" || m.kind === "style" || m.kind === "preference") {
        score += 0.2;
      }
      const haystack = normalizeForMatch(
        `${m.content} ${m.kind} ${m.attachment?.name ?? ""} ${m.attachment?.textContent ?? ""}`,
      );
      for (const w of words) {
        const stem = w.length >= 5 ? w.slice(0, w.length - 1) : w;
        if (haystack.includes(w)) score += 0.3;
        else if (stem.length >= 3 && haystack.includes(stem)) score += 0.2;
      }
      score += Math.max(0, (all.length - idx) / Math.max(all.length, 1)) * 0.05;
      return { ...m, similarity: Math.min(1.0, score) };
    });

    ranked.sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0));
    return ranked.slice(0, matchCount);
  } catch (e) {
    console.error("loadRelevantMemories error", e);
    return [];
  }
}

type MemoryDecision =
  | { action: "create"; kind: MemoryKind; content: string }
  | { action: "update"; id: string; content: string; kind?: MemoryKind }
  | { action: "delete"; id: string }
  | { action: "noop" };

const ANALYZER_SYSTEM = `You maintain a compact, high-signal long-term memory notebook for a single user of an AI assistant.
You will receive: (1) the user's most recent message, (2) the assistant's reply, (3) the current memory list.
Return a JSON object: {"decisions": [<decision>, ...]} — 0 to 3 decisions, most of the time 0.

Each decision is one of:
- {"action":"create","kind":"<kind>","content":"<short factual statement about the user>"}
- {"action":"update","id":"<existing_id>","content":"<new statement>","kind":"<kind optional>"}
- {"action":"delete","id":"<existing_id>"}
- {"action":"noop"}

kind is one of: name, preference, tech, project, goal, device, interest, style, other.

RULES:
- Only save DURABLE facts about the user (name, contacts, preferences, tools, favorite tech, ongoing projects, goals, devices, interests, communication style, recurring context). Never save ephemeral chatter, questions, or single-session tasks.
- Do NOT save facts that are already present verbatim or nearly identically in CURRENT MEMORIES.
- Do NOT save the assistant's own suggestions, generated content, or code — only stable facts stated or clearly implied by the user.
- Prefer update over create when a similar memory already exists. Prefer delete when a memory is clearly outdated or contradicted.
- Keep each memory concise (under 240 chars), written as a plain fact, in the same language the user uses.
- If nothing meaningful or already stored, return {"decisions":[{"action":"noop"}]}.
- Output ONLY valid JSON, no prose.`;

export async function analyzeAndUpdateMemory(
  client: unknown,
  userId: string,
  userMessage: string,
  assistantMessage: string,
  token?: string,
  options?: { useFreeModel?: boolean; verifiedTier?: ToolPlan },
): Promise<boolean> {
  if (!token || (!isFirebaseJwt(token) && !isLocalFallbackToken(token))) return false;
  const trimmedMsg = userMessage.trim();
  const hasDurableMemorySignal =
    /(зовут|мо[её] имя|меня |я (работаю|живу|учусь|делаю|пишу|использую|люблю|предпочитаю|занимаюсь|создаю|разрабатываю|хочу|планирую)|у меня |мой |моя |мои |моё |запомни|забудь|контакт|мама|папа|босс|жена|муж|коллег|email|e-mail|почт|@|\+\d{7,}|my name|i am |i'm |i work|i live|i use|i prefer|i like|my (project|job|role|email|phone|goal|stack|style)|remember |forget )/i.test(
      trimmedMsg,
    );
  if (trimmedMsg.length < 10 || !hasDurableMemorySignal) {
    return false;
  }
  const useFreeModel = Boolean(options?.useFreeModel);
  if (!isOpenRouterConfigured()) return false;

  let existing: MemoryRow[] = [];
  try {
    existing = await listAllMemories(client, userId, token);
  } catch (e) {
    console.error("analyzeAndUpdateMemory list error", e);
    return false;
  }

  const existingSnippet =
    existing
      .slice(0, 60)
      .map((m) => `- [${m.id}] (${m.kind}) ${m.content}`)
      .join("\n") || "(empty)";

  const analysisPrompt = `USER MESSAGE:\n${userMessage.slice(0, 4000)}\n\nASSISTANT REPLY:\n${assistantMessage.slice(0, 2000)}\n\nCURRENT MEMORIES:\n${existingSnippet}\n\nRespond with ONLY a JSON object of shape {"decisions":[...]}. No prose.`;

  let decisions: MemoryDecision[] = [];
  try {
    const rawRaw = await callOpenRouterDeepSeekText({
      tier: useFreeModel ? "free" : "pro",
      messages: [
        { role: "system", content: ANALYZER_SYSTEM },
        { role: "user", content: analysisPrompt },
      ],
      maxTokens: 256,
      jsonMode: true,
    });
    if (!rawRaw) return false;
    const raw = rawRaw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```json\s*|```/gi, "").trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw) as { decisions?: MemoryDecision[] };
    decisions = Array.isArray(parsed.decisions) ? parsed.decisions : [];
  } catch (e) {
    console.error("memory analyzer parse error", e);
    return false;
  }

  let changed = false;
  const ownedIds = new Set(existing.map((m) => m.id));
  for (const d of decisions.slice(0, 3)) {
    try {
      if (d.action === "create") {
        const content = String(d.content || "").trim().slice(0, 400);
        if (!content) continue;
        const dup = existing.some(
          (m) => normalizeForMatch(m.content) === normalizeForMatch(content),
        );
        if (dup) continue;
        await createMemory(userId, token, {
          content,
          kind: d.kind || "other",
        }, options?.verifiedTier);
        changed = true;
      } else if (d.action === "update") {
        const content = String(d.content || "").trim().slice(0, 400);
        if (!content || !d.id || !ownedIds.has(d.id)) continue;
        await updateMemory(userId, token, d.id, {
          content,
          ...(d.kind ? { kind: d.kind } : {}),
        });
        changed = true;
      } else if (d.action === "delete") {
        if (!d.id || !ownedIds.has(d.id)) continue;
        await deleteMemory(token, d.id);
        changed = true;
      }
    } catch (e) {
      console.error("memory apply decision error", e);
    }
  }
  return changed;
}
