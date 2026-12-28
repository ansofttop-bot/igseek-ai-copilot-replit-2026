import { readBrowserPreview, type BrowserPreview } from "./browser-preview";
import { backgroundStatus, type BackgroundState } from "./background-chat-client";
import { readArtifactFrame, type Artifact } from "./artifact-payload";
import { VECTOR_ANIMATION_LANGUAGE, parseVectorAnimation } from "./vector-animation";
import { refreshCollection, requireOwner, uploadConfirmed } from "./sync-repair";
import { keepLocal, ownedBy } from "./sync-merge";
import {
  auth,
  db,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  collection,
  query,
  where,
  getDocs,
  onSnapshot,
  OperationType,
  handleFirestoreError,
  type Unsubscribe,
} from "./firebase";
import {
  confirmPrimary,
  readLocalCollection,
  writeLocalCollection,
  isFirestoreQuotaError,
  isClientFirestoreQuotaExceeded,
  tripClientFirestoreQuota,
  fetchDocsFromServerApi,
  fetchDocsFromServerApiWithStatus,
  getPendingSyncDocIds,
  pendingSyncRows,
  syncDocToServerApi,
  deleteDocsFromServerApi,
  restoreSessionImagesForDoc,
  markDocsDeleted,
  getDeletedDocIds,
} from "./firebase-service";

export const CLOUD_UID_KEY = "igseek:cloud_uid";
export const ENGINE_PROJ_PREFIX = "igseek:engine_proj_";
export const ENGINE_CHAT_IDS_KEY = "igseek:engine_chat_ids";
export const FLOW_TASKS_KEY = "igseek:flow_tasks";
export const FLOW_LIBRARY_KEY = "igseek:flow_library_files";

export interface SyncedLibraryFile {
  id: string;
  name: string;
  type: string;
  content: string;
  projectId: string | null;
  taskId?: string;
  taskTitle?: string;
  source: "flow" | "upload" | "library";
  createdAt: string;
  updatedAt: string;
}

export type CloudSyncStatus = "idle" | "syncing" | "synced" | "offline" | "error";

export interface CloudSyncState {
  uid: string | null;
  status: CloudSyncStatus;
  lastSyncedAt: string | null;
  error: string | null;
  counts: {
    projects: number;
    chats: number;
    library: number;
    memories: number;
  };
}

let cloudSyncState: CloudSyncState = {
  uid: null,
  status: "idle",
  lastSyncedAt: null,
  error: null,
  counts: { projects: 0, chats: 0, library: 0, memories: 0 },
};

const syncStateListeners = new Set<(state: CloudSyncState) => void>();

function emitCloudSyncState() {
  const snapshot: CloudSyncState = {
    ...cloudSyncState,
    counts: { ...cloudSyncState.counts },
  };
  for (const listener of syncStateListeners) {
    try {
      listener(snapshot);
    } catch {
    }
  }
}

export function getCloudSyncState(): CloudSyncState {
  return {
    ...cloudSyncState,
    counts: { ...cloudSyncState.counts },
  };
}

export function subscribeCloudSyncState(listener: (state: CloudSyncState) => void): () => void {
  syncStateListeners.add(listener);
  listener(getCloudSyncState());
  return () => {
    syncStateListeners.delete(listener);
  };
}

const confirmedDomains = new Set<keyof CloudSyncState["counts"]>();

export function resetCloudSyncState(): void {
  confirmedDomains.clear();
  cloudSyncState = {
    uid: null,
    status: "idle",
    lastSyncedAt: null,
    error: null,
    counts: { projects: 0, chats: 0, library: 0, memories: 0 },
  };
  emitCloudSyncState();
}

function patchCloudSyncDomain(
  uid: string,
  domain: keyof CloudSyncState["counts"],
  count: number,
  confirmed: boolean,
) {
  const isSameUid = cloudSyncState.uid === uid;
  if (!isSameUid) confirmedDomains.clear();
  if (confirmed) confirmedDomains.add(domain);
  else confirmedDomains.delete(domain);
  const previous = isSameUid ? cloudSyncState.status : "idle";
  const status = previous === "syncing" || previous === "error" ? previous
    : confirmedDomains.size === 4 ? "synced" : confirmed ? "idle" : "offline";
  cloudSyncState = {
    uid,
    status,
    lastSyncedAt: status === "synced" ? new Date().toISOString() : isSameUid ? cloudSyncState.lastSyncedAt : null,
    error: status === "error" ? cloudSyncState.error : null,
    counts: {
      ...(isSameUid ? cloudSyncState.counts : { projects: 0, chats: 0, library: 0, memories: 0 }),
      [domain]: count,
    },
  };
  emitCloudSyncState();
}

function setCloudSyncStatus(uid: string | null, status: CloudSyncStatus, error: string | null = null) {
  cloudSyncState = {
    ...cloudSyncState,
    uid: uid ?? cloudSyncState.uid,
    status,
    error,
    ...(status === "synced" ? { lastSyncedAt: new Date().toISOString() } : {}),
  };
  emitCloudSyncState();
}

export interface SyncedChatRow {
  id: string;
  title: string;
  updated_at: string;
  is_saved: boolean;
  project_id: string | null;
  chat_type?: string;
}

export interface SyncedProjectRow {
  id: string;
  name: string;
  updated_at: string;
}

export interface SyncedChatMessageRow {
  background_status?: BackgroundState;
  background_deadline?: string;
  background_preview?: BrowserPreview;
  id: string;
  chat_id: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string | null;
  artifacts?: any[] | null;
  images?: any[] | null;
  web_images?: any[] | null;
  calendar_events?: any[] | null;
  task_events?: any[] | null;
  gmail_events?: any[] | null;
  refusals?: any[] | null;
  tab_transitions?: any[] | null;
  memory_saved?: boolean | null;
  variants?: any[] | null;
  active_variant_index?: number | null;
  position: number;
  created_at: string;
}

export interface SyncedMemoryAttachment {
  name: string;
  type: string;
  size?: number;
  dataUrl?: string;
  textContent?: string;
}

export interface SyncedMemoryRow {
  id: string;
  content: string;
  kind: string;
  created_at: string;
  attachment?: SyncedMemoryAttachment;
}

export interface CloudEngineMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  filesUpdated?: string[];
  artifacts?: Artifact[];
  limitCooldown?: {
    scope: "engine" | "chat" | "flow" | "image";
    used?: number;
    limit?: number;
    resetAt: number;
  };
}

export interface CloudEngineProject {
  /** Derived on read, never trusted from the stored document. */
  canonOwnerConfirmed?: boolean;
  id: string;
  userId: string;
  title: string;
  projectId: string | null;
  activeFile: string;
  files: Record<string, string>;
  chatMessages: CloudEngineMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface CloudChatMessageForLibrary {
  id: string;
  chatId: string;
  content: string;
  images?: Array<{ id?: string; title?: string; prompt?: string; dataUrl: string }>;
  artifacts?: Array<{ id?: string; title?: string; language?: string; description?: string; content: string }>;
}

function cleanFirestorePayload<T>(obj: T): T {
  if (obj === undefined) return null as unknown as T;
  if (obj === null || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) {
    return obj.filter((v) => v !== undefined).map(cleanFirestorePayload) as unknown as T;
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj as Record<string, any>)) {
    if (v !== undefined) {
      out[k] = cleanFirestorePayload(v);
    }
  }
  return out as T;
}

function sanitizeDocId(rawId: string): string {
  const safe = rawId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
  return safe || `doc_${Date.now()}`;
}

export async function waitForCloudAuth(expectedUid?: string | null): Promise<string | null> {
  if (expectedUid && (expectedUid === "guest" || expectedUid.startsWith("local_"))) {
    return null;
  }
  if (auth.currentUser) {
    if (expectedUid && auth.currentUser.uid !== expectedUid) return null;
    return auth.currentUser.uid;
  }
  try {
    if (typeof (auth as any).authStateReady === "function") {
      await Promise.race([
        (auth as any).authStateReady(),
        new Promise<void>((resolve) => setTimeout(resolve, 2500)),
      ]);
    }
  } catch {
  }
  const currentUser = (auth as { currentUser: { uid: string } | null }).currentUser;
  const uid = currentUser?.uid ?? null;
  if (!uid || uid.startsWith("local_") || (expectedUid && uid!==expectedUid)) return null;
  return uid;
}

function parseIsoMs(val: unknown): number {
  if (typeof val !== "string" || !val) return 0;
  const ms = Date.parse(val);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Subscribes to user-owned documents on a collection, combining real-time local + `/api/sync`
 * server backup with Firestore listeners (and automatically falling back when Firestore hits 429 quota).
 *
 * When `opts.chatId` is given the Firestore listener is scoped to that chat only (instead of reading
 * every message of the account on each chat switch, which quickly burned the Firestore read quota and
 * silently switched the client into "local only" mode — the root cause of chats not syncing).
 */
function subscribeDualOwnerCollection(
  collectionName: string,
  uid: string,
  onDocs: (docs: Array<{ id: string; data: Record<string, any> }>, confirmed: boolean) => void,
  onError?: (err: unknown) => void,
  opts?: { chatId?: string; isCurrent?: () => boolean },
): Unsubscribe {
  if (!uid || uid === "guest" || uid.startsWith("local_")) {
    return () => {};
  }

  const chatCollection = collectionName === "chats" || collectionName === "chat_messages";
  const scopeChatId = opts?.chatId ? String(opts.chatId) : "";
  const matchesScope = (data: Record<string, any> | undefined | null) => {
    if (!scopeChatId) return true;
    return [data?.chat_id,data?.chatId].some(v=>v===scopeChatId) && [data?.chat_id,data?.chatId].every(v=>!v||v===scopeChatId);
  };

  let disposed = false;
  const isCurrent = () => !disposed && getActiveCloudUid() === uid && opts?.isCurrent?.() !== false;
  let unsubSnake: Unsubscribe | null = null;
  let unsubCamel: Unsubscribe | null = null;

  const snakeMap = new Map<string, Record<string, any>>();
  const camelMap = new Map<string, Record<string, any>>();
  const fallbackMap = new Map<string, Record<string, any>>();
  const backupMap = new Map<string, Record<string, any>>();
  let camelSynced = false;
  let snakeReady = false;
  let camelReady = false;
  let fallbackReady = false;
  let snakeFailed = false;
  let camelFailed = false;
  /** Firestore delivered at least one snapshot confirmed by the backend (not only from cache). */
  let firestoreServerSynced = false;
  /** Ids returned by the `/api/sync` backup (null until the fetch resolves). */
  let serverIds: Set<string> | null = null;
  let reconciled = false;

  const RECENT_LOCAL_WRITE_MS = 10 * 60_000;
  const docTimestampMs = (data: Record<string, any>) =>
    Math.max(
      parseIsoMs(data?.updated_at),
      parseIsoMs(data?.updatedAt),
      parseIsoMs(data?.created_at),
      parseIsoMs(data?.createdAt),
    );

  const refreshLocalFallback = () => {
    const store = readLocalCollection(collectionName);
    fallbackMap.clear();
    for (const [id, raw] of Object.entries(store)) {
      if (!raw || typeof raw !== "object") continue;
      if (ownedBy(raw, uid) && matchesScope(raw)) {
        fallbackMap.set(id, raw);
      }
    }
    fallbackReady = true;
  };

  const isFirestoreLive = () =>
    ((firestoreServerSynced && !snakeFailed) || (camelSynced && !camelFailed)) && !isClientFirestoreQuotaExceeded();

  const emit = () => {
    if (!isCurrent()) return;
    if (!snakeReady && !snakeFailed && !camelReady && !camelFailed && !fallbackReady) return;
    const deletedIds = getDeletedDocIds(collectionName);
    const pendingIds = getPendingSyncDocIds(collectionName);
    const live = isFirestoreLive();
    const now = Date.now();
    const merged = new Map<string, Record<string, any>>();
    for (const [id, data] of fallbackMap.entries()) {
      if (live && serverIds?.size && firestoreServerSynced && (!chatCollection || camelSynced) && !snakeMap.has(id) && !camelMap.has(id)) {
        // Hide a cached doc only when BOTH Firestore and the durable server store
        // answered and neither knows it (i.e. it was deleted on another device).
        // If the server store is unavailable or not durable, serverIds stays null
        // and local data is always kept — losing a chat is worse than a stale one.
        const isRecent = now - docTimestampMs(data) < RECENT_LOCAL_WRITE_MS;
        if (!isRecent && !serverIds.has(id) && !pendingIds.has(id)) continue;
      }
      merged.set(id, data);
    }
    for (const source of [backupMap, camelMap, snakeMap]) {
      for (const [id, data] of source) {
        if (!keepLocal(merged.get(id), data, pendingIds.has(id))) merged.set(id, data);
      }
    }
    for (const id of deletedIds) merged.delete(id);
    const list = Array.from(merged.entries()).map(([id, data]) => ({
      id,
      data: restoreSessionImagesForDoc(id, { ...data }),
    }));
    const primaryComplete = chatCollection ? firestoreServerSynced && camelSynced : live;
    const relevantPending=scopeChatId
      ? Array.from(pendingSyncRows(collectionName).values()).some(data=>ownedBy(data,uid)&&matchesScope(data))
      : pendingIds.size>0;
    onDocs(list, (primaryComplete || serverIds !== null) && !relevantPending);
  };

  /**
   * One-time two-way repair once both Firestore and the `/api/sync` backup answered:
   * - docs that only exist locally + on the backup (written while Firestore quota was exhausted)
   *   are pushed to Firestore so other browsers / the Android app can see them;
   * - Firestore docs missing on the backup are mirrored there.
   */
  let reconcileInFlight = false;
  const reconcile = async () => {
    if (reconciled || reconcileInFlight || !isCurrent() || !serverIds || !isFirestoreLive()) return;
    if (chatCollection && ((!firestoreServerSynced && !snakeFailed) || (!camelSynced && !camelFailed))) return;
    reconcileInFlight = true;
    const deletedIds = getDeletedDocIds(collectionName);
    const pushTasks: Array<() => Promise<unknown>> = [];
    for (const [id, data] of fallbackMap.entries()) {
      if (snakeMap.has(id) || camelMap.has(id) || deletedIds.has(id) || !serverIds.has(id)) continue;
      if ((data.user_id || data.userId) !== uid) continue;
      const { id: _omit, ...payload } = data;
      pushTasks.push(() => setDoc(doc(db, collectionName, id), payload, { merge: true }));
    }
    const mirrorTasks: Array<() => Promise<unknown>> = [];
    for (const [id, data] of new Map([...camelMap, ...snakeMap])) {
      if (serverIds.has(id) || deletedIds.has(id)) continue;
      mirrorTasks.push(async () => {
        const ok = await syncDocToServerApi(collectionName, id, { id, ...data });
        if (!ok) throw new Error("Cloud backup sync failed");
      });
    }
    let failed = false;
    try {
      // Reconcile every document, not an arbitrary first 25/30. Small batches avoid
      // flooding Firestore while ensuring large chat histories eventually converge.
      for (const tasks of [pushTasks, mirrorTasks]) {
        for (let i = 0; i < tasks.length; i += 20) {
          if (!isCurrent()) return;
          const results = await Promise.allSettled(tasks.slice(i, i + 20).map((task) => task()));
          for (const result of results) {
            if (result.status === "rejected") {
              failed = true;
              if (isFirestoreQuotaError(result.reason)) tripClientFirestoreQuota();
            }
          }
          if (disposed || isClientFirestoreQuotaExceeded()) {
            failed = true;
            break;
          }
        }
        if (failed) break;
      }
      reconciled = !failed;
    } finally {
      reconcileInFlight = false;
    }
  };

  const applySnapshotToLocal = (snap: any, target: Map<string, Record<string, any>>) => {
    target.clear();
    for (const d of snap.docs) {
      const data = d.data();
      if (ownedBy(data, uid) && matchesScope(data)) target.set(d.id, data);
    }
    if (!snap.metadata?.fromCache && !snap.metadata?.hasPendingWrites) confirmPrimary(uid, collectionName, target);
    const changes = typeof snap.docChanges === "function" ? snap.docChanges() : [];
    if (changes.length === 0) return;
    const store = readLocalCollection(collectionName);
    const pending = getPendingSyncDocIds(collectionName);
    const deleted = getDeletedDocIds(collectionName);
    let updatedLocal = false;
    const removedIds: string[] = [];
    for (const change of changes) {
      const id = change.doc.id;
      if (change.type === "removed") {
        if (!snap.metadata?.fromCache && !snap.metadata?.hasPendingWrites && !pending.has(id) && !snakeMap.has(id) && !camelMap.has(id) && (!chatCollection || (firestoreServerSynced && camelSynced && serverIds !== null && !serverIds.has(id) && !backupMap.has(id)))) {
          if (id in store) {
            delete store[id];
            updatedLocal = true;
          }
          removedIds.push(id);
        }
        continue;
      }
      const data = target.get(id);
      if (!data || deleted.has(id) || keepLocal(store[id], data, pending.has(id))) continue;
      store[id] = { ...(store[id] || {}), ...data, id };
      updatedLocal = true;
    }
    if (removedIds.length > 0) markDocsDeleted(collectionName, removedIds);
    if (updatedLocal) {
      writeLocalCollection(collectionName, store);
    }
  };

  // 1. Immediately emit cached local documents so UI is never blank
  refreshLocalFallback();
  if (fallbackMap.size > 0) {
    emit();
  }

  // 2. Listen for local / server-sync updates in real time
  const onLocalDbUpdated = (ev: Event) => {
    if (!isCurrent()) return;
    const detail = (ev as CustomEvent<{ table?: string; collection?: string }>)?.detail;
    const changedCol = detail?.collection || detail?.table;
    if (!changedCol || changedCol === collectionName) {
      refreshLocalFallback();
      emit();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("igseek:local-db-updated", onLocalDbUpdated);
  }

  // 3. Pull latest documents from `/api/sync` server database
  let lastServerPull = 0;
  let pulling = false;
  const pullFromServer = () => {
    if (pulling || !isCurrent()) return;
    pulling = true;
    lastServerPull = Date.now();
    void fetchDocsFromServerApiWithStatus(collectionName, { ...(scopeChatId ? { chatId: scopeChatId } : {}), isCurrent }).then(({ docs: serverDocs, durable }) => {
      if (!isCurrent()) return;
      if (durable) {
        // A full browser cache must not swallow a successful remote read.
        backupMap.clear();
        for (const data of serverDocs) {
          if (data.id && ownedBy(data, uid) && matchesScope(data)) backupMap.set(String(data.id), data);
        }
        serverIds = new Set(backupMap.keys());
      } else {
        serverIds = null;
      }
      refreshLocalFallback();
      emit();
      void reconcile();
    }).finally(() => { pulling = false; });
  };
  pullFromServer();
  const maybePull = (event?: Event) => {
    if (disposed || typeof document === "undefined" || document.visibilityState !== "visible") return;
    if ((snakeFailed || (!unsubSnake && !unsubCamel)) && !isClientFirestoreQuotaExceeded()) connect();
    const interval = chatCollection ? (event ? 750 : isFirestoreLive() ? 45000 : 12000)
      : isFirestoreLive() ? 300000 : 20000;
    if (Date.now() - lastServerPull >= interval) pullFromServer();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === "igseek:local_db:" + collectionName) {
      refreshLocalFallback();
      emit();
    }
  };
  const pullTimer = window.setInterval(maybePull, chatCollection ? 15000 : 45000);
  window.addEventListener("focus", maybePull);
  window.addEventListener("storage", onStorage);
  document.addEventListener("visibilitychange", maybePull);

  let generation = 0;
  const connect = () => {
    const attempt = ++generation;
    const stale = () => !isCurrent() || attempt !== generation;
    void waitForCloudAuth(uid).then((activeUid) => {
      if (stale() || !activeUid) return;
      if (!lastServerPull) pullFromServer();
      unsubSnake?.();
      unsubCamel?.();
      unsubSnake = unsubCamel = null;
      snakeFailed = camelFailed = false;
      firestoreServerSynced = camelSynced = false;

      if (isClientFirestoreQuotaExceeded()) {
        snakeFailed = true;
        camelFailed = true;
        refreshLocalFallback();
        emit();
        return;
      }

      const scopeConstraints = (ownerField: string, chatField: string) =>
        scopeChatId
          ? [where(ownerField, "==", activeUid), where(chatField, "==", scopeChatId)]
          : [where(ownerField, "==", activeUid)];

      const qSnake = query(collection(db, collectionName), ...scopeConstraints("user_id", "chat_id"));
      const attachCamelFallback = () => {
        if (disposed || unsubCamel || isClientFirestoreQuotaExceeded()) return;
        const qCamel = query(collection(db, collectionName), ...scopeConstraints("userId", "chatId"));
        unsubCamel = onSnapshot(
          qCamel,
          { includeMetadataChanges: true },
          (snap) => {
            if (stale()) return;
            camelSynced = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
            applySnapshotToLocal(snap, camelMap);
            camelReady = true;
            emit();
            void reconcile();
          },
          (err) => {
            if (stale()) return;
            camelFailed = true;
            void reconcile();
            if (isFirestoreQuotaError(err)) {
              tripClientFirestoreQuota();
              refreshLocalFallback();
              emit();
              return;
            }
            if (snakeFailed && onError) {
              onError(err);
            }
          },
        );
      };

      // Legacy and current rows coexist. An existing user_id row does not
      // imply that every conversation or message has been migrated.
      if (chatCollection) attachCamelFallback();
      unsubSnake = onSnapshot(
        qSnake,
        { includeMetadataChanges: true },
        (snap) => {
          if (stale()) return;
          firestoreServerSynced = !snap.metadata.fromCache && !snap.metadata.hasPendingWrites;
          applySnapshotToLocal(snap, snakeMap);
          snakeReady = true;
          // Other collections still use the legacy listener only as a fallback.
          if (snap.empty && !unsubCamel && !isClientFirestoreQuotaExceeded()) {
            attachCamelFallback();
          }
          emit();
          reconcile();
        },
        (err) => {
          if (stale()) return;
          snakeFailed = true;
          if (isFirestoreQuotaError(err)) {
            tripClientFirestoreQuota();
            refreshLocalFallback();
            emit();
            return;
          }
          attachCamelFallback();
          if (camelFailed && onError) {
            onError(err);
          } else {
            try {
              handleFirestoreError(err, OperationType.LIST, collectionName);
            } catch {
            }
          }
        },
      );
    });
  };
  const reconnect = () => {
    if (!isCurrent()) return;
    if (snakeFailed && !isClientFirestoreQuotaExceeded()) connect();
    pullFromServer();
  };
  window.addEventListener("online", reconnect);
  connect();

  return () => {
    window.removeEventListener("online", reconnect);
    disposed = true;
    if (typeof window !== "undefined") {
      window.removeEventListener("igseek:local-db-updated", onLocalDbUpdated);
      window.removeEventListener("focus", maybePull);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", maybePull);
      window.clearInterval(pullTimer);
    }
    try {
      unsubSnake?.();
    } catch {}
    try {
      unsubCamel?.();
    } catch {}
  };
}

export function clearLocalUserCaches(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(FLOW_LIBRARY_KEY);
    window.localStorage.removeItem(FLOW_TASKS_KEY);
    window.localStorage.removeItem(ENGINE_CHAT_IDS_KEY);
    window.localStorage.removeItem(CLOUD_UID_KEY);
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (
        key &&
        (key.startsWith(ENGINE_PROJ_PREFIX) ||
          key.startsWith("igseek:local_db:") ||
          key === "igseek:guest-store" ||
          key === "igseek:cloud_backup_queue_v1" ||
          key === "igseek:installed_plugins_v1" || key === "igseek:github_token" ||
          key === "igseek:github_user")
      ) {
        toRemove.push(key);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
    window.dispatchEvent(new CustomEvent("igseek:library-updated"));
    window.dispatchEvent(new CustomEvent("igseek:cloud-cache-cleared"));
  } catch {
  }
  resetCloudSyncState();
}

export function ensureAccountScope(uid: string): void {
  if (typeof window === "undefined" || !uid) return;
  try {
    const prevUid = window.localStorage.getItem(CLOUD_UID_KEY);
    if (prevUid && prevUid !== uid) {
      clearLocalUserCaches();
    }
    window.localStorage.setItem(CLOUD_UID_KEY, uid);
  } catch {
  }
}

export function getActiveCloudUid(): string | null {
  const uid = auth.currentUser?.uid ?? null;
  if (!uid || uid.startsWith("local_")) return null;
  return uid;
}

// ─── Real-Time Chats, Messages & Projects Sync ───────────────────────────────

export function subscribeCloudChats(
  uid: string,
  onChats: (chats: SyncedChatRow[]) => void,
): Unsubscribe {
  return subscribeDualOwnerCollection(
    "chats",
    uid,
    (docs, confirmed) => {
      const list: SyncedChatRow[] = docs
        .map(({ id, data }) => ({
          id,
          title: String(data.title || "New chat"),
          updated_at: String(data.updated_at || data.updatedAt || data.created_at || data.createdAt || new Date().toISOString()),
          is_saved: Boolean("is_saved" in data ? data.is_saved : (data.isSaved ?? false)),
          project_id: ("project_id" in data ? data.project_id : (data.projectId ?? null)) as string | null,
          chat_type: (data.chat_type ?? data.chatType) as string | undefined,
        }))
        .sort((a, b) => parseIsoMs(b.updated_at) - parseIsoMs(a.updated_at))
        .slice(0, 1000);
      patchCloudSyncDomain(uid, "chats", list.length, confirmed);
      onChats(list);
    },
    (err) => {
      setCloudSyncStatus(uid, "error", err instanceof Error ? err.message : String(err));
    },
  );
}

export function subscribeCloudProjects(
  uid: string,
  onProjects: (projects: SyncedProjectRow[]) => void,
): Unsubscribe {
  return subscribeDualOwnerCollection(
    "projects",
    uid,
    (docs, confirmed) => {
      const list: SyncedProjectRow[] = docs
        .map(({ id, data }) => ({
          id,
          name: String(data.name || "Untitled project"),
          updated_at: String(data.updated_at || data.updatedAt || data.created_at || data.createdAt || new Date().toISOString()),
        }))
        .sort((a, b) => parseIsoMs(b.updated_at) - parseIsoMs(a.updated_at));
      patchCloudSyncDomain(uid, "projects", list.length, confirmed);
      onProjects(list);
    },
    (err) => {
      setCloudSyncStatus(uid, "error", err instanceof Error ? err.message : String(err));
    },
  );
}

function mapChatDocuments(docs: Array<{id:string;data:Record<string,any>}>,chatId:string): SyncedChatMessageRow[] {
  const filtered: SyncedChatMessageRow[] = [];
  for (const { id, data } of docs) {
    const msgChatId = String(data.chat_id || data.chatId || "");
    if (msgChatId !== chatId) continue;
    filtered.push({
      id,
      chat_id: msgChatId,
      background_status: backgroundStatus(data.background_status),
      background_deadline: typeof data.background_deadline === "string" ? data.background_deadline : undefined,
      background_preview: data.background_preview ? readBrowserPreview(JSON.stringify(data.background_preview)) : undefined,
      role: data.role === "assistant" ? "assistant" : "user",
      content: String(data.content ?? ""),
      reasoning: data.reasoning ?? null,
      artifacts: Array.isArray(data.artifacts) ? data.artifacts : null,
      images: Array.isArray(data.images) ? data.images : null,
      web_images: Array.isArray(data.web_images ?? data.webImages) ? (data.web_images ?? data.webImages) : null,
      calendar_events: Array.isArray(data.calendar_events ?? data.calendarEvents) ? (data.calendar_events ?? data.calendarEvents) : null,
      task_events: Array.isArray(data.task_events ?? data.taskEvents) ? (data.task_events ?? data.taskEvents) : null,
      gmail_events: Array.isArray(data.gmail_events ?? data.gmailEvents) ? (data.gmail_events ?? data.gmailEvents) : null,
      refusals: Array.isArray(data.refusals) ? data.refusals : null,
      tab_transitions: Array.isArray(data.tab_transitions ?? data.tabTransitions) ? (data.tab_transitions ?? data.tabTransitions) : null,
      memory_saved: Boolean(data.memory_saved ?? data.memorySaved ?? false),
      variants: Array.isArray(data.variants) ? data.variants : null,
      active_variant_index:
        typeof (data.active_variant_index ?? data.activeVariantIndex) === "number"
          ? (data.active_variant_index ?? data.activeVariantIndex)
          : null,
      position: typeof data.position === "number" ? data.position : 0,
      created_at: String(data.created_at || data.createdAt || new Date().toISOString()),
    });
  }
  filtered.sort((a, b) => {
    if (a.position !== b.position) return a.position - b.position;
    return parseIsoMs(a.created_at) - parseIsoMs(b.created_at);
  });
  return filtered;
}

/** Read only this owner's selected conversation. Cache is useful before the
 * first remote listener frame, but never includes another owner or tombstones. */
export function readCachedChatMessages(uid:string,chatId:string): SyncedChatMessageRow[] {
  if (!uid || !chatId) return [];
  const deleted=getDeletedDocIds("chat_messages");
  return mapChatDocuments(Object.entries(readLocalCollection("chat_messages"))
    .filter(([id,data])=>data && typeof data==="object" && !deleted.has(id) && ownedBy(data,uid) && [data.chat_id,data.chatId].some(v=>v===chatId) && [data.chat_id,data.chatId].every(v=>!v||v===chatId))
    .map(([id,data])=>({id,data:restoreSessionImagesForDoc(id,{...data})})),chatId);
}

export function subscribeCloudChatMessages(
  uid: string,
  chatId: string,
  onMessages: (messages: SyncedChatMessageRow[], confirmed: boolean) => void,
  isCurrent?: () => boolean,
): Unsubscribe {
  if (!uid || !chatId || uid === "guest" || uid.startsWith("local_")) return () => {};
  return subscribeDualOwnerCollection("chat_messages", uid, (docs, confirmed) => {
    onMessages(mapChatDocuments(docs,chatId), confirmed);
  }, undefined, { chatId, isCurrent });
}

// ─── Real-Time Memories Sync (Direct Firestore Client SDK) ───────────────────

export function subscribeCloudMemories(
  uid: string,
  onMemories: (memories: SyncedMemoryRow[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  return subscribeDualOwnerCollection(
    "memories",
    uid,
    (docs, confirmed) => {
      const list: SyncedMemoryRow[] = docs
        .map(({ id, data }) => {
          const att =
            data.attachment && typeof data.attachment === "object"
              ? ({
                  name: String(data.attachment.name || "file"),
                  type: String(data.attachment.type || "application/octet-stream"),
                  ...(typeof data.attachment.size === "number" ? { size: data.attachment.size } : {}),
                  ...(typeof data.attachment.dataUrl === "string" ? { dataUrl: data.attachment.dataUrl } : {}),
                  ...(typeof data.attachment.textContent === "string" ? { textContent: data.attachment.textContent } : {}),
                } satisfies SyncedMemoryAttachment)
              : undefined;
          return {
            id,
            content: String(data.content ?? ""),
            kind: String(data.kind || "other"),
            created_at: String(data.created_at || data.createdAt || new Date().toISOString()),
            ...(att ? { attachment: att } : {}),
          };
        })
        .sort((a, b) => parseIsoMs(b.created_at) - parseIsoMs(a.created_at));
      patchCloudSyncDomain(uid, "memories", list.length, confirmed);
      onMemories(list);
    },
    (err) => {
      setCloudSyncStatus(uid, "error", err instanceof Error ? err.message : String(err));
      onError?.(err);
    },
  );
}

export async function createCloudMemory(
  uid: string,
  input: { content: string; kind?: string; attachment?: SyncedMemoryAttachment | null },
): Promise<SyncedMemoryRow | null> {
  const activeUid = (await waitForCloudAuth(uid)) || uid;
  if (!activeUid) return null;
  const now = new Date().toISOString();
  const generatedId = `mem_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const payload = cleanFirestorePayload({
    id: generatedId,
    user_id: activeUid,
    userId: activeUid,
    content: input.content.trim().slice(0, 4000),
    kind: (input.kind || "other").slice(0, 50),
    created_at: now,
    createdAt: now,
    updated_at: now,
    updatedAt: now,
    ...(input.attachment ? { attachment: input.attachment } : {}),
  });

  const store = readLocalCollection("memories");
  store[generatedId] = payload;
  writeLocalCollection("memories", store);
  void syncDocToServerApi("memories", generatedId, payload);

  if (!isClientFirestoreQuotaExceeded()) {
    try {
      await setDoc(doc(db, "memories", generatedId), payload, { merge: true });
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripClientFirestoreQuota();
      } else {
        try {
          handleFirestoreError(err, OperationType.CREATE, "memories");
        } catch {}
      }
    }
  }

  return {
    id: generatedId,
    content: payload.content,
    kind: payload.kind,
    created_at: now,
    ...(input.attachment ? { attachment: input.attachment } : {}),
  };
}

export async function updateCloudMemory(
  uid: string,
  id: string,
  input: { content: string; kind?: string; attachment?: SyncedMemoryAttachment | null },
): Promise<boolean> {
  const activeUid = (await waitForCloudAuth(uid)) || uid;
  if (!activeUid || !id) return false;
  const now = new Date().toISOString();
  const patch: Record<string, any> = {
    user_id: activeUid,
    userId: activeUid,
    content: input.content.trim().slice(0, 4000),
    updated_at: now,
    updatedAt: now,
  };
  if (input.kind) patch.kind = input.kind.slice(0, 50);
  if (input.attachment !== undefined) {
    patch.attachment = input.attachment;
  }

  const store = readLocalCollection("memories");
  const merged = { ...(store[id] || { id, created_at: now, createdAt: now }), ...cleanFirestorePayload(patch), id };
  store[id] = merged;
  writeLocalCollection("memories", store);
  void syncDocToServerApi("memories", id, merged);

  if (!isClientFirestoreQuotaExceeded()) {
    try {
      await updateDoc(doc(db, "memories", id), cleanFirestorePayload(patch));
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripClientFirestoreQuota();
      } else {
        try {
          handleFirestoreError(err, OperationType.UPDATE, `memories/${id}`);
        } catch {}
      }
    }
  }
  return true;
}

export async function deleteCloudMemory(id: string): Promise<boolean> {
  if (!id) return false;
  const store = readLocalCollection("memories");
  if (store[id]) {
    delete store[id];
    writeLocalCollection("memories", store);
  }
  void deleteDocsFromServerApi("memories", { docId: id });

  const activeUid = await waitForCloudAuth();
  if (activeUid && !isClientFirestoreQuotaExceeded()) {
    try {
      await deleteDoc(doc(db, "memories", id));
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripClientFirestoreQuota();
      } else {
        try {
          handleFirestoreError(err, OperationType.DELETE, `memories/${id}`);
        } catch {}
      }
    }
  }
  return true;
}

// ─── Engine Projects Real-Time Sync ──────────────────────────────────────────

export function subscribeCloudEngineProjectIds(
  uid: string,
  onIds: (ids: string[]) => void,
): Unsubscribe {
  return subscribeDualOwnerCollection("engine_projects", uid, (docs) => {
    onIds(docs.map((d) => d.id));
  });
}

export function subscribeCloudEngineProject(
  uid: string,
  chatId: string,
  onProject: (project: CloudEngineProject | null) => void,
): Unsubscribe {
  if (!uid || !chatId || uid === "guest" || uid.startsWith("local_")) {
    return () => {};
  }
  const docId = sanitizeDocId(chatId);
  let disposed = false;
  let unsub: Unsubscribe | null = null;

  void waitForCloudAuth(uid).then((activeUid) => {
    if (disposed || !activeUid) return;
    unsub = onSnapshot(
      doc(db, "engine_projects", docId),
      { includeMetadataChanges: true },
      (snap) => {
        if (disposed) return;
        if (!snap.exists()) {
          onProject(null);
          return;
        }
        const data = snap.data() as any;
        const owner = data.userId || data.user_id;
        if (owner && owner !== activeUid) { onProject(null); return; }
        onProject({
          id: snap.id,
          canonOwnerConfirmed: owner === activeUid && [data.userId, data.user_id].every(v => v == null || v === activeUid) && !snap.metadata.fromCache && !snap.metadata.hasPendingWrites,
          userId: owner || activeUid,
          title: String(data.title || "Engine project"),
          projectId: ("projectId" in data ? data.projectId : (data.project_id ?? null)) as string | null,
          activeFile: String(data.activeFile || "src/App.tsx"),
          files: (data.files && typeof data.files === "object" ? data.files : {}) as Record<string, string>,
          chatMessages: Array.isArray(data.chatMessages) ? data.chatMessages : [],
          createdAt: String(data.createdAt || data.created_at || new Date().toISOString()),
          updatedAt: String(data.updatedAt || data.updated_at || new Date().toISOString()),
        });
      },
      (err) => {
        if (!disposed) onProject(null);
        try {
          handleFirestoreError(err, OperationType.GET, `engine_projects/${docId}`);
        } catch {
        }
      },
    );
  });

  return () => {
    disposed = true;
    try {
      unsub?.();
    } catch {}
  };
}

export async function listCloudEngineProjectIds(uid: string): Promise<string[]> {
  const activeUid = await waitForCloudAuth(uid);
  if (!activeUid) return [];
  try {
    const [camelSnap, snakeSnap] = await Promise.all([
      getDocs(query(collection(db, "engine_projects"), where("userId", "==", activeUid))).catch(() => null),
      getDocs(query(collection(db, "engine_projects"), where("user_id", "==", activeUid))).catch(() => null),
    ]);
    const ids = new Set<string>();
    camelSnap?.docs.forEach((d) => ids.add(d.id));
    snakeSnap?.docs.forEach((d) => ids.add(d.id));
    return Array.from(ids);
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.LIST, "engine_projects");
    } catch {
    }
    return [];
  }
}

export async function loadCloudEngineProject(
  uid: string,
  chatId: string
): Promise<CloudEngineProject | null> {
  const activeUid = await waitForCloudAuth(uid);
  if (!activeUid || !chatId) return null;
  const docId = sanitizeDocId(chatId);
  try {
    const snap = await getDoc(doc(db, "engine_projects", docId));
    if (!snap.exists()) return null;
    const data = snap.data() as any;
    const owner = data.userId || data.user_id;
    if (owner && owner !== activeUid) return null;
    return {
      id: snap.id,
      canonOwnerConfirmed: owner === activeUid && [data.userId, data.user_id].every(v => v == null || v === activeUid) && !snap.metadata.fromCache && !snap.metadata.hasPendingWrites,
      userId: owner || activeUid,
      title: String(data.title || "Engine project"),
      projectId: data.projectId ?? data.project_id ?? null,
      activeFile: String(data.activeFile || "src/App.tsx"),
      files: (data.files && typeof data.files === "object" ? data.files : {}) as Record<string, string>,
      chatMessages: Array.isArray(data.chatMessages) ? data.chatMessages : [],
      createdAt: String(data.createdAt || new Date().toISOString()),
      updatedAt: String(data.updatedAt || new Date().toISOString()),
    };
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.GET, `engine_projects/${docId}`);
    } catch {
    }
    return null;
  }
}

export async function saveCloudEngineProject(
  uid: string,
  input: {
    id: string;
    title: string;
    projectId?: string | null;
    activeFile?: string;
    files: Record<string, string>;
    chatMessages: CloudEngineMessage[];
  }
): Promise<boolean> {
  const activeUid = await waitForCloudAuth(uid);
  if (!activeUid || !input.id) return false;
  const docId = sanitizeDocId(input.id);
  const now = new Date().toISOString();

  const sanitizedFiles: Record<string, string> = {};
  let totalBytes = 0;
  for (const [k, v] of Object.entries(input.files || {})) {
    const val = typeof v === "string" ? v : String(v ?? "");
    if (totalBytes + val.length > 750_000) continue;
    sanitizedFiles[k] = val;
    totalBytes += val.length;
  }

  let sceneBudget = Math.max(0, Math.min(80_000, 750_000-totalBytes));
  const engineScenes = (value: unknown) => {
    if(!Array.isArray(value))return [];
    const result:Artifact[]=[];
    for(const item of value.slice(0,4)){
      const a=readArtifactFrame(JSON.stringify(item));
      if(!a||a.language!==VECTOR_ANIMATION_LANGUAGE||a.content.length>sceneBudget||!parseVectorAnimation(a.content))continue;
      sceneBudget-=a.content.length;result.push(a);
    }
    return result;
  };
  const trimmedMessages = (input.chatMessages || []).slice(-200).map((m) => ({
    id: String(m.id || `msg_${Date.now()}`),
    role: m.role === "user" ? ("user" as const) : ("assistant" as const),
    content: String(m.content || "").slice(0, 60_000),
    ...(m.artifacts?.length?{artifacts:engineScenes(m.artifacts)}:{}),
    ...(Array.isArray(m.filesUpdated) && m.filesUpdated.length > 0
      ? { filesUpdated: m.filesUpdated.slice(0, 50) }
      : {}),
    ...(m.limitCooldown
      ? {
          limitCooldown: {
            scope: m.limitCooldown.scope,
            ...(m.limitCooldown.used !== undefined ? { used: m.limitCooldown.used } : {}),
            ...(m.limitCooldown.limit !== undefined ? { limit: m.limitCooldown.limit } : {}),
            resetAt: m.limitCooldown.resetAt,
          },
        }
      : {}),
  }));

  const payload = cleanFirestorePayload({
    id: docId,
    userId: activeUid,
    user_id: activeUid,
    title: (input.title || "Engine project").slice(0, 200),
    projectId: input.projectId ?? null,
    activeFile: (input.activeFile || "src/App.tsx").slice(0, 260),
    files: sanitizedFiles,
    chatMessages: trimmedMessages,
    updatedAt: now,
    createdAt: now,
  });

  const store = readLocalCollection("engine_projects");
  const prevCreated = store[docId]?.createdAt;
  if (prevCreated) payload.createdAt = prevCreated;
  store[docId] = payload;
  writeLocalCollection("engine_projects", store);
  return uploadConfirmed(activeUid, "engine_projects", docId, payload);
}

export async function deleteCloudEngineProject(uid: string, chatId: string): Promise<void> {
  if (!chatId) return;
  const docId = sanitizeDocId(chatId);
  const store = readLocalCollection("engine_projects");
  if (store[docId]) {
    delete store[docId];
    writeLocalCollection("engine_projects", store);
  }
  void deleteDocsFromServerApi("engine_projects", { docId });

  const activeUid = await waitForCloudAuth(uid);
  if (!activeUid || isClientFirestoreQuotaExceeded()) return;
  try {
    await deleteDoc(doc(db, "engine_projects", docId));
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      tripClientFirestoreQuota();
    }
  }
}

export async function deleteCloudAndLocalChat(
  uid: string,
  chatId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!chatId) return { ok: false, error: "Missing chatId" };

  if (typeof window !== "undefined") {
    try {
      const guestRaw = window.localStorage.getItem("igseek:guest-store");
      if (guestRaw) {
        const guest = JSON.parse(guestRaw);
        if (Array.isArray(guest?.chats)) {
          guest.chats = guest.chats.filter((c: any) => c?.id !== chatId);
        }
        if (guest?.messages && typeof guest.messages === "object") {
          delete guest.messages[chatId];
        }
        window.localStorage.setItem("igseek:guest-store", JSON.stringify(guest));
      }
    } catch {
    }

    try {
      const localChatsRaw = window.localStorage.getItem("igseek:local_db:chats");
      if (localChatsRaw) {
        const localChats = JSON.parse(localChatsRaw);
        if (localChats && typeof localChats === "object") {
          delete localChats[chatId];
          window.localStorage.setItem("igseek:local_db:chats", JSON.stringify(localChats));
        }
      }
      const localMsgsRaw = window.localStorage.getItem("igseek:local_db:chat_messages");
      if (localMsgsRaw) {
        const localMsgs = JSON.parse(localMsgsRaw);
        if (localMsgs && typeof localMsgs === "object") {
          for (const [k, v] of Object.entries<any>(localMsgs)) {
            if (v?.chat_id === chatId || v?.chatId === chatId) {
              delete localMsgs[k];
            }
          }
          window.localStorage.setItem("igseek:local_db:chat_messages", JSON.stringify(localMsgs));
        }
      }
    } catch {
    }

    try {
      window.localStorage.removeItem(`${ENGINE_PROJ_PREFIX}${chatId}`);
      const idsRaw = window.localStorage.getItem(ENGINE_CHAT_IDS_KEY);
      if (idsRaw) {
        const arr = JSON.parse(idsRaw);
        if (Array.isArray(arr)) {
          window.localStorage.setItem(
            ENGINE_CHAT_IDS_KEY,
            JSON.stringify(arr.filter((x: string) => x !== chatId))
          );
        }
      }
    } catch {
    }
  }

  const activeUid = await waitForCloudAuth(uid);
  if (!activeUid) {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("igseek:library-updated"));
    }
    return { ok: true };
  }

  try {
    const msgRefs: Array<ReturnType<typeof doc>> = [];
    const seenMsgIds = new Set<string>();
    for (const ownerField of ["user_id", "userId"] as const) {
      try {
        const chatField = ownerField === "user_id" ? "chat_id" : "chatId";
        const snap = await getDocs(
          query(collection(db, "chat_messages"), where(ownerField, "==", activeUid), where(chatField, "==", chatId))
        );
        for (const d of snap.docs) {
          if (seenMsgIds.has(d.id)) continue;
          const data = d.data() as any;
          if (data?.chat_id === chatId || data?.chatId === chatId) {
            seenMsgIds.add(d.id);
            msgRefs.push(d.ref);
          }
        }
      } catch {
      }
    }
    await Promise.all(msgRefs.map((ref) => deleteDoc(ref).catch(() => {})));

    try {
      const subSnap = await getDocs(collection(db, "chats", chatId, "messages"));
      await Promise.all(subSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
    } catch {
    }

    await deleteCloudEngineProject(activeUid, chatId);

    try {
      await deleteDoc(doc(db, "chats", chatId));
    } catch (err: any) {
      const code = String(err?.code || "");
      const msg = String(err?.message || "");
      let stillExists = false;
      if (code === "not-found" || code === "permission-denied" || msg.includes("permission")) {
        for (const ownerField of ["user_id", "userId"] as const) {
          try {
            const snap = await getDocs(
              query(collection(db, "chats"), where(ownerField, "==", activeUid))
            );
            const hit = snap.docs.find((d) => d.id === chatId);
            if (hit) {
              stillExists = true;
              await deleteDoc(hit.ref);
              stillExists = false;
              break;
            }
          } catch {
          }
        }
      } else {
        stillExists = true;
      }

      if (stillExists) {
        try {
          handleFirestoreError(err, OperationType.DELETE, `chats/${chatId}`);
        } catch {
        }
        return { ok: false, error: msg || "Cloud delete failed" };
      }
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("igseek:library-updated"));
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Failed to delete chat" };
  }
}

// ─── Real-Time Library Files Sync ────────────────────────────────────────────

export function subscribeCloudLibraryFiles(
  uid: string,
  onFiles: (files: SyncedLibraryFile[]) => void
): Unsubscribe {
  return subscribeDualOwnerCollection(
    "library_files",
    uid,
    (docs, confirmed) => {
      const list: SyncedLibraryFile[] = docs
        .map(({ id, data }) => {
          const rawSrc = String(data.source || "flow");
          const source: "flow" | "upload" | "library" =
            rawSrc === "upload" ? "upload" : rawSrc === "library" ? "library" : "flow";
          return {
            id,
            name: String(data.name || "file.txt"),
            type: String(data.type || "document"),
            content: String(data.content || ""),
            projectId: ("projectId" in data ? data.projectId : (data.project_id ?? null)) as string | null,
            taskId: data.taskId || undefined,
            taskTitle: data.taskTitle || undefined,
            source,
            createdAt: String(data.createdAt || data.created_at || new Date().toISOString()),
            updatedAt: String(data.updatedAt || data.updated_at || data.createdAt || new Date().toISOString()),
          };
        })
        .sort((a, b) => parseIsoMs(b.updatedAt) - parseIsoMs(a.updatedAt));
      patchCloudSyncDomain(uid, "library", list.length, confirmed);
      onFiles(list);
    },
    (err) => {
      setCloudSyncStatus(uid, "error", err instanceof Error ? err.message : String(err));
    },
  );
}

export async function upsertCloudLibraryFiles(
  uid: string,
  files: SyncedLibraryFile[]
): Promise<{ synced: number; failed: number }> {
  const activeUid = await waitForCloudAuth(uid);
  if (!activeUid || !files.length) return { synced: 0, failed: files.length };

  let synced = 0;
  let failed = 0;
  const store = readLocalCollection("library_files");

  await Promise.all(
    files.map(async (f) => {
      if (!f.id || !f.name) return;
      const docId = sanitizeDocId(f.id);
      const content = typeof f.content === "string" ? f.content : String(f.content ?? "");
      const safeContent = content.length > 850_000 ? content.slice(0, 850_000) : content;
      const now = new Date().toISOString();
      const payload = cleanFirestorePayload({
        id: docId,
        userId: activeUid,
        user_id: activeUid,
        name: f.name.slice(0, 260),
        type: (f.type || "document").slice(0, 50),
        content: safeContent,
        projectId: f.projectId ?? null,
        project_id: f.projectId ?? null,
        taskId: f.taskId ?? null,
        taskTitle: f.taskTitle ? f.taskTitle.slice(0, 200) : null,
        source: (f.source || "flow").slice(0, 40),
        createdAt: f.createdAt || now,
        created_at: f.createdAt || now,
        updatedAt: f.updatedAt || now,
        updated_at: f.updatedAt || now,
      });

      store[docId] = payload;
      if (await uploadConfirmed(activeUid, "library_files", docId, payload)) synced++;
      else failed++;
    }),
  );

  if (getActiveCloudUid() === activeUid) {
    const current = readLocalCollection("library_files");
    const deleted = getDeletedDocIds("library_files");
    for (const file of files) {
      if (!file.id) continue;
      const id = sanitizeDocId(file.id);
      if (store[id] && !deleted.has(id) && !keepLocal(current[id], store[id], false)) current[id] = store[id];
    }
    writeLocalCollection("library_files", current);
  }
  return { synced, failed };
}

export async function renameCloudLibraryFile(
  uid: string,
  fileId: string,
  newName: string
): Promise<boolean> {
  const activeUid = (await waitForCloudAuth(uid)) || uid;
  if (!activeUid || !fileId || !newName) return false;
  const docId = sanitizeDocId(fileId);
  const now = new Date().toISOString();
  const store = readLocalCollection("library_files");
  if (store[docId]) {
    store[docId] = { ...store[docId], name: newName.slice(0, 260), updatedAt: now, updated_at: now };
    writeLocalCollection("library_files", store);
    void syncDocToServerApi("library_files", docId, store[docId]);
  }
  if (!isClientFirestoreQuotaExceeded()) {
    try {
      await updateDoc(doc(db, "library_files", docId), {
        name: newName.slice(0, 260),
        updatedAt: now,
      });
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripClientFirestoreQuota();
      } else {
        try {
          handleFirestoreError(err, OperationType.UPDATE, `library_files/${docId}`);
        } catch {}
      }
    }
  }
  return true;
}

export async function deleteCloudLibraryFile(uid: string, fileId: string): Promise<boolean> {
  if (!fileId) return false;
  const docId = sanitizeDocId(fileId);
  const store = readLocalCollection("library_files");
  if (store[docId]) {
    delete store[docId];
    writeLocalCollection("library_files", store);
  }
  void deleteDocsFromServerApi("library_files", { docId });

  const activeUid = await waitForCloudAuth(uid);
  if (activeUid && !isClientFirestoreQuotaExceeded()) {
    try {
      await deleteDoc(doc(db, "library_files", docId));
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripClientFirestoreQuota();
      } else {
        try {
          handleFirestoreError(err, OperationType.DELETE, `library_files/${docId}`);
        } catch {}
      }
    }
  }
  return true;
}

export async function assignCloudLibraryFileProject(
  uid: string,
  fileId: string,
  projectId: string | null,
): Promise<boolean> {
  const activeUid = (await waitForCloudAuth(uid)) || uid;
  if (!activeUid || !fileId) return false;
  const docId = sanitizeDocId(fileId);
  const now = new Date().toISOString();
  const store = readLocalCollection("library_files");
  if (store[docId]) {
    store[docId] = {
      ...store[docId],
      projectId: projectId ?? null,
      project_id: projectId ?? null,
      updatedAt: now,
      updated_at: now,
    };
    writeLocalCollection("library_files", store);
    void syncDocToServerApi("library_files", docId, store[docId]);
  }
  if (!isClientFirestoreQuotaExceeded()) {
    try {
      await updateDoc(doc(db, "library_files", docId), {
        projectId: projectId ?? null,
        project_id: projectId ?? null,
        updatedAt: now,
        updated_at: now,
      });
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        tripClientFirestoreQuota();
      } else {
        try {
          handleFirestoreError(err, OperationType.UPDATE, `library_files/${docId}`);
        } catch {}
      }
    }
  }
  return true;
}

export async function unlinkProjectCloudAssets(uid: string, projectId: string): Promise<void> {
  const activeUid = await waitForCloudAuth(uid);
  if (!activeUid || !projectId) return;
  const now = new Date().toISOString();

  const unlinkCollection = async (colName: "library_files" | "engine_projects" | "chats") => {
    const seen = new Set<string>();
    const updates: Promise<unknown>[] = [];
    for (const ownerField of ["user_id", "userId"] as const) {
      try {
        const snap = await getDocs(query(collection(db, colName), where(ownerField, "==", activeUid)));
        for (const d of snap.docs) {
          if (seen.has(d.id)) continue;
          seen.add(d.id);
          const data = d.data() as any;
          if (data?.projectId === projectId || data?.project_id === projectId) {
            updates.push(
              updateDoc(d.ref, {
                projectId: null,
                project_id: null,
                updatedAt: now,
                updated_at: now,
              }).catch(() => {}),
            );
          }
        }
      } catch {
      }
    }
    await Promise.all(updates);
  };

  await Promise.all([
    unlinkCollection("library_files"),
    unlinkCollection("engine_projects"),
    unlinkCollection("chats"),
  ]);
}

export function subscribeCloudChatMediaForLibrary(
  uid: string,
  onMedia: (items: CloudChatMessageForLibrary[]) => void,
): Unsubscribe {
  return subscribeDualOwnerCollection("chat_messages", uid, (docs) => {
    const items: CloudChatMessageForLibrary[] = [];
    for (const { id, data } of docs) {
      const content = String(data.content || "");
      const hasInlineDataUrl = /!\[[^\]]*\]\(data:[^)]+\)/.test(content);
      const images = Array.isArray(data.images) ? data.images : undefined;
      const artifacts = Array.isArray(data.artifacts) ? data.artifacts : undefined;
      if (hasInlineDataUrl || (images && images.length > 0) || (artifacts && artifacts.length > 0)) {
        items.push({
          id,
          chatId: String(data.chat_id || data.chatId || ""),
          content,
          images,
          artifacts,
        });
      }
    }
    onMedia(items);
  });
}

export async function fetchCloudChatMessagesForLibrary(
  uid: string
): Promise<CloudChatMessageForLibrary[]> {
  const activeUid = await waitForCloudAuth(uid);
  if (!activeUid) return [];
  try {
    const [snakeSnap, camelSnap] = await Promise.all([
      getDocs(query(collection(db, "chat_messages"), where("user_id", "==", activeUid))).catch(() => null),
      getDocs(query(collection(db, "chat_messages"), where("userId", "==", activeUid))).catch(() => null),
    ]);
    const seen = new Set<string>();
    const items: CloudChatMessageForLibrary[] = [];
    const processSnap = (snap: any) => {
      if (!snap) return;
      for (const d of snap.docs) {
        if (seen.has(d.id)) continue;
        seen.add(d.id);
        const data = d.data() as any;
        const content = String(data.content || "");
        const hasInlineDataUrl = /!\[[^\]]*\]\(data:[^)]+\)/.test(content);
        const images = Array.isArray(data.images) ? data.images : undefined;
        const artifacts = Array.isArray(data.artifacts) ? data.artifacts : undefined;
        if (hasInlineDataUrl || (images && images.length > 0) || (artifacts && artifacts.length > 0)) {
          items.push({
            id: d.id,
            chatId: String(data.chat_id || data.chatId || ""),
            content,
            images,
            artifacts,
          });
        }
      }
    };
    processSnap(snakeSnap);
    processSnap(camelSnap);
    return items;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.LIST, "chat_messages");
    } catch {
    }
    return [];
  }
}

export async function renameCloudChatMediaItem(
  msgId: string,
  oldName: string,
  newName: string
): Promise<boolean> {
  if (!msgId || !oldName || !newName) return false;
  const activeUid = await waitForCloudAuth();
  if (!activeUid) return false;
  try {
    const ref = doc(db, "chat_messages", msgId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;
    const data = snap.data() as any;
    let content = String(data.content || "");
    if (content.includes(`![${oldName}]`)) {
      content = content.replaceAll(`![${oldName}]`, `![${newName}]`);
    }
    const images = Array.isArray(data.images)
      ? data.images.map((img: any) => (img?.title === oldName ? { ...img, title: newName } : img))
      : undefined;
    const artifacts = Array.isArray(data.artifacts)
      ? data.artifacts.map((art: any) => (art?.title === oldName ? { ...art, title: newName } : art))
      : undefined;

    const patch: Record<string, any> = { content };
    if (images !== undefined) patch.images = images;
    if (artifacts !== undefined) patch.artifacts = artifacts;
    await updateDoc(ref, patch);
    return true;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.UPDATE, `chat_messages/${msgId}`);
    } catch {
    }
    return false;
  }
}

export async function deleteCloudChatMediaItem(
  msgId: string,
  fileName: string
): Promise<boolean> {
  if (!msgId || !fileName) return false;
  const activeUid = await waitForCloudAuth();
  if (!activeUid) return false;
  try {
    const ref = doc(db, "chat_messages", msgId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;
    const data = snap.data() as any;
    let content = String(data.content || "");
    const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    content = content.replace(new RegExp(`!\\[${escaped}\\]\\(data:[^)]+\\)\\n?`, "g"), "").trim();
    const images = Array.isArray(data.images)
      ? data.images.filter((img: any) => img?.title !== fileName)
      : undefined;
    const artifacts = Array.isArray(data.artifacts)
      ? data.artifacts.filter(
          (art: any) => art?.title !== fileName && `${art?.title}.${art?.language}` !== fileName
        )
      : undefined;

    const patch: Record<string, any> = { content };
    if (images !== undefined) patch.images = images;
    if (artifacts !== undefined) patch.artifacts = artifacts;
    await updateDoc(ref, patch);
    return true;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.UPDATE, `chat_messages/${msgId}`);
    } catch {
    }
    return false;
  }
}

// ─── Account-Bound Migration & Full On-Demand Cloud Sync ─────────────────────

const migrationInFlight = new Map<string, Promise<MigrationSummary>>();

export interface MigrationSummary {
  projects: number;
  chats: number;
  messages: number;
  engineProjects: number;
  libraryFiles: number;
  memories: number;
}

/**
 * Idempotently migrates any pre-existing local/guest Projects, Chats, Messages,
 * Engine Projects, and Library Files into Firebase Firestore bound to `uid`.
 */
export async function migrateLocalDataToCloud(
  uid: string,
  opts?: { force?: boolean },
): Promise<MigrationSummary> {
  const empty: MigrationSummary = {
    projects: 0,
    chats: 0,
    messages: 0,
    engineProjects: 0,
    libraryFiles: 0,
    memories: 0,
  };
  if (typeof window === "undefined" || !uid || uid === "guest" || uid.startsWith("local_")) {
    return empty;
  }

  const markerKey = `igseek:cloud_migrated_v1:${uid}`;
  if (!opts?.force) {
    try {
      if (window.localStorage.getItem(markerKey) === "1") {
        return empty;
      }
    } catch {
    }
  }

  const existingPromise = migrationInFlight.get(uid);
  if (existingPromise) return opts?.force ? existingPromise : existingPromise.catch(() => empty);

  // Fast-path: inspect localStorage BEFORE touching Firestore so new/clean devices perform 0 scans
  if (!opts?.force) {
    let hasAnyLocalData = false;
    try {
      for (const k of [
        "igseek:guest-projects",
        "igseek:local_db:projects",
        "igseek:guest-store",
        "igseek:local_db:chats",
        "igseek:local_db:chat_messages",
        FLOW_LIBRARY_KEY,
      ]) {
        const val = window.localStorage.getItem(k);
        if (val && val.length > 4 && val !== "[]" && val !== "{}") {
          hasAnyLocalData = true;
          break;
        }
      }
      if (!hasAnyLocalData) {
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith(ENGINE_PROJ_PREFIX)) {
            hasAnyLocalData = true;
            break;
          }
        }
      }
    } catch {
      hasAnyLocalData = false;
    }
    if (!hasAnyLocalData) {
      try {
        window.localStorage.setItem(markerKey, "1");
      } catch {}
      return empty;
    }
  }

  const task = (async (): Promise<MigrationSummary> => {
    const activeUid = await waitForCloudAuth(uid);
    if (!activeUid) return empty;

    setCloudSyncStatus(activeUid, "syncing", null);
    const summary: MigrationSummary = { ...empty };
    const now = new Date().toISOString();

    try {
      const [existingProjects, existingChats, existingMsgs, existingEngine, existingLib, existingMemories] =
        await Promise.all(["projects", "chats", "chat_messages", "engine_projects", "library_files", "memories", "profiles"]
          .map(name => refreshCollection(activeUid, name)));
      requireOwner(activeUid);
      const guestProjects = window.localStorage.getItem("igseek:guest-projects");
      const guestStore = window.localStorage.getItem("igseek:guest-store");
      const save = async (name: string, id: string, data: Record<string, any>) => {
        if (!await uploadConfirmed(activeUid, name, id, data)) throw new Error("Upload pending: " + name);
        requireOwner(activeUid);
        const store = readLocalCollection(name);
        store[id] = data;
        writeLocalCollection(name, store);
      };
      // The signed-in cache was already reconciled by refreshCollection.
      // Only import explicitly guest data here, never another account's cache.
      const localProjects: Array<{ id: string; name: string; created_at?: string; updated_at?: string }> = [];
      try {
        const guestProjsRaw = guestProjects;
        if (guestProjsRaw) {
          const parsed = JSON.parse(guestProjsRaw);
          if (Array.isArray(parsed)) {
            for (const p of parsed) {
              if (p?.id && p?.name) localProjects.push(p);
            }
          }
        }
      } catch {}
      const canImport = (row: any) => [row?.ownerUid, row?.user_id, row?.userId]
        .every(value => !value || value === "guest" || value === activeUid);
      const deletedProjects = getDeletedDocIds("projects");
      const deletedChats = getDeletedDocIds("chats");
      const deletedMessages = getDeletedDocIds("chat_messages");
      const seenProjIds = new Set<string>();
      for (const proj of localProjects) {
        if (!canImport(proj) || deletedProjects.has(proj.id)) continue;
        const docId = sanitizeDocId(proj.id);
        if (seenProjIds.has(docId) || existingProjects.has(docId)) continue;
        seenProjIds.add(docId);
        const created = String(proj.created_at || proj.updated_at || now).slice(0, 64);
        const updated = String(proj.updated_at || now).slice(0, 64);
        const projPayload = cleanFirestorePayload({
          id: docId,
          user_id: activeUid,
          userId: activeUid,
          name: String(proj.name).trim().slice(0, 100) || "Untitled project",
          created_at: created,
          createdAt: created,
          updated_at: updated,
          updatedAt: updated,
        });
        await save("projects", docId, projPayload);
        summary.projects += 1;
      }

      // Import guest chats before their messages.
      const localChats: Array<any> = [];
      const localMessages: Array<any> = [];
      try {
        const guestStoreRaw = guestStore;
        if (guestStoreRaw) {
          const parsed = JSON.parse(guestStoreRaw);
          if (Array.isArray(parsed?.chats)) {
            localChats.push(...parsed.chats);
          }
          if (parsed?.messages && typeof parsed.messages === "object") {
            for (const [chatId, msgs] of Object.entries<any>(parsed.messages)) {
              if (!Array.isArray(msgs)) continue;
              msgs.forEach((m: any, idx: number) => {
                if (m?.id) {
                  localMessages.push({ ...m, chat_id: chatId, position: typeof m.position === "number" ? m.position : idx });
                }
              });
            }
          }
        }
      } catch {}
      const seenChatIds = new Set<string>();
      for (const c of localChats) {
        if (!c?.id || !canImport(c) || deletedChats.has(c.id)) continue;
        const docId = sanitizeDocId(c.id);
        if (seenChatIds.has(docId) || existingChats.has(docId)) continue;
        seenChatIds.add(docId);
        const created = String(c.created_at || c.createdAt || c.updated_at || c.updatedAt || now).slice(0, 64);
        const updated = String(c.updated_at || c.updatedAt || now).slice(0, 64);
        const chatType = c.chat_type === "engine" || c.chatType === "engine" || docId.startsWith("engine-") ? "engine" : "chat";
        const projectId = c.project_id ?? c.projectId ?? null;
        const chatPayload = cleanFirestorePayload({
          id: docId,
          user_id: activeUid,
          userId: activeUid,
          title: String(c.title || "New chat").slice(0, 200),
          chat_type: chatType,
          chatType,
          is_saved: Boolean(c.is_saved ?? c.isSaved ?? false),
          isSaved: Boolean(c.is_saved ?? c.isSaved ?? false),
          project_id: projectId ? sanitizeDocId(String(projectId)) : null,
          projectId: projectId ? sanitizeDocId(String(projectId)) : null,
          created_at: created,
          createdAt: created,
          updated_at: updated,
          updatedAt: updated,
        });
        await save("chats", docId, chatPayload);
        summary.chats += 1;
      }

      const seenMsgIds = new Set<string>();
      for (const m of localMessages) {
        if (!m?.id || !canImport(m) || deletedMessages.has(m.id) || !(m.chat_id || m.chatId)) continue;
        const parent = sanitizeDocId(String(m.chat_id || m.chatId));
        if (deletedChats.has(parent) || !(seenChatIds.has(parent) || existingChats.has(parent))) continue;
        const docId = sanitizeDocId(m.id);
        if (seenMsgIds.has(docId) || existingMsgs.has(docId)) continue;
        seenMsgIds.add(docId);
        const targetChatId = sanitizeDocId(String(m.chat_id || m.chatId));
        const created = String(m.created_at || m.createdAt || now).slice(0, 64);
        const msgPayload = cleanFirestorePayload({
          id: docId,
          user_id: activeUid,
          userId: activeUid,
          chat_id: targetChatId,
          chatId: targetChatId,
          role: m.role === "assistant" ? "assistant" : "user",
          content: String(m.content ?? "").slice(0, 800_000),
          ...(typeof m.reasoning === "string" ? { reasoning: m.reasoning.slice(0, 400_000) } : {}),
          ...(Array.isArray(m.artifacts) ? { artifacts: m.artifacts.slice(0, 50) } : {}),
          ...(Array.isArray(m.images) ? { images: m.images.slice(0, 20) } : {}),
          ...(Array.isArray(m.webImages ?? m.web_images) ? { web_images: (m.webImages ?? m.web_images).slice(0, 20) } : {}),
          ...(Array.isArray(m.calendarEvents ?? m.calendar_events) ? { calendar_events: (m.calendarEvents ?? m.calendar_events).slice(0, 20) } : {}),
          ...(Array.isArray(m.taskEvents ?? m.task_events) ? { task_events: (m.taskEvents ?? m.task_events).slice(0, 20) } : {}),
          ...(Array.isArray(m.gmailEvents ?? m.gmail_events) ? { gmail_events: (m.gmailEvents ?? m.gmail_events).slice(0, 20) } : {}),
          ...(Array.isArray(m.refusals) ? { refusals: m.refusals.slice(0, 20) } : {}),
          ...(Array.isArray(m.tabTransitions ?? m.tab_transitions) ? { tab_transitions: (m.tabTransitions ?? m.tab_transitions).slice(0, 20) } : {}),
          ...(m.memorySaved || m.memory_saved ? { memory_saved: true, memorySaved: true } : {}),
          ...(Array.isArray(m.variants) ? { variants: m.variants.slice(0, 30) } : {}),
          ...(typeof (m.active_variant_index ?? m.activeVariantIndex) === "number"
            ? {
                active_variant_index: m.active_variant_index ?? m.activeVariantIndex,
                activeVariantIndex: m.active_variant_index ?? m.activeVariantIndex,
              }
            : {}),
          position: typeof m.position === "number" ? m.position : 0,
          created_at: created,
          createdAt: created,
          updated_at: created,
          updatedAt: created,
        });
        await save("chat_messages", docId, msgPayload);
        summary.messages += 1;
      }

      // 3. Collect local Engine Projects (igseek:engine_proj_*)
      try {
        for (let i = 0; i < window.localStorage.length; i++) {
          const key = window.localStorage.key(i);
          if (!key || !key.startsWith(ENGINE_PROJ_PREFIX)) continue;
          const rawId = key.slice(ENGINE_PROJ_PREFIX.length);
          const docId = sanitizeDocId(rawId);
          if (!rawId || existingEngine.has(docId) || getDeletedDocIds("engine_projects").has(docId)) continue;
          const raw = window.localStorage.getItem(key);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          if (!parsed?.files || typeof parsed.files !== "object") continue;
          if (!canImport(parsed)) continue;
          const saved = await saveCloudEngineProject(activeUid, {
            id: docId,
            title: String(parsed.title || "Engine project"),
            projectId: parsed.projectId ?? null,
            activeFile: String(parsed.activeFile || "src/App.tsx"),
            files: parsed.files,
            chatMessages: Array.isArray(parsed.chatMessages) ? parsed.chatMessages : [],
          });
          if (!saved) throw new Error("Engine upload pending");
          summary.engineProjects += 1;
        }
      } catch (err) { if (!(err instanceof SyntaxError)) throw err; }

      // 4. Collect local Library Files (igseek:flow_library_files)
      try {
        const libRaw = window.localStorage.getItem(FLOW_LIBRARY_KEY);
        if (libRaw) {
          const parsed = JSON.parse(libRaw);
          if (Array.isArray(parsed)) {
            const deletedFiles = getDeletedDocIds("library_files");
            const missingFiles = parsed.filter((f: any) => f?.id && f?.name && canImport(f) &&
              !deletedFiles.has(sanitizeDocId(f.id)) && !existingLib.has(sanitizeDocId(f.id)));
            if (missingFiles.length > 0) {
              const res = await upsertCloudLibraryFiles(activeUid, missingFiles);
              if (res.failed) throw new Error("Library upload pending");
              summary.libraryFiles = res.synced;
            }
          }
        }
      } catch (err) { if (!(err instanceof SyntaxError)) throw err; }

      requireOwner(activeUid);
      if (summary.projects && guestProjects === window.localStorage.getItem("igseek:guest-projects")) {
        window.localStorage.removeItem("igseek:guest-projects");
      }
      if ((summary.chats || summary.messages) && guestStore === window.localStorage.getItem("igseek:guest-store")) {
        window.localStorage.removeItem("igseek:guest-store");
      }

      cloudSyncState.counts = {
        projects: existingProjects.size + summary.projects,
        chats: existingChats.size + summary.chats,
        library: existingLib.size + summary.libraryFiles,
        memories: existingMemories.size,
      };
      try {
        window.localStorage.setItem(markerKey, "1");
      } catch {}

      if (!opts?.force) setCloudSyncStatus(activeUid, "synced", null);
      return summary;
    } catch (err) {
      if (getActiveCloudUid() === activeUid) setCloudSyncStatus(activeUid, "error", err instanceof Error ? err.message : String(err));
      throw err;
    }
  })().finally(() => {
    migrationInFlight.delete(uid);
  });

  migrationInFlight.set(uid, task);
  return opts?.force ? task : task.catch(() => empty);
}

/**
 * Forces a full bidirectional sync across Projects, Library, Memory, and Chats
 * for the authenticated Firebase user.
 */
export async function forceCloudSync(uid: string, refreshSubscription?: () => Promise<void>): Promise<{
  ok: boolean;
  migrated: MigrationSummary;
  counts: CloudSyncState["counts"];
  error?: string;
}> {
  const activeUid = await waitForCloudAuth(uid);
  if (!activeUid) {
    return {
      ok: false,
      migrated: { projects: 0, chats: 0, messages: 0, engineProjects: 0, libraryFiles: 0, memories: 0 },
      counts: getCloudSyncState().counts,
      error: "Not authenticated with Firebase",
    };
  }

  if (getActiveCloudUid() !== activeUid) {
    return { ok: false, error: "Sync account changed", counts: getCloudSyncState().counts,
      migrated: { projects: 0, chats: 0, messages: 0, engineProjects: 0, libraryFiles: 0, memories: 0 } };
  }
  setCloudSyncStatus(activeUid, "syncing", null);
  try {
    const migrated = await migrateLocalDataToCloud(activeUid, { force: true });
    requireOwner(activeUid);
    await refreshSubscription?.();
    requireOwner(activeUid);
    setCloudSyncStatus(activeUid, "synced");
    const counts = getCloudSyncState().counts;
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("igseek:library-updated"));
      window.dispatchEvent(new CustomEvent("igseek:memory-updated"));
    }
    return { ok: true, migrated, counts };
  } catch (err: any) {
    const msg = err?.message || "Cloud sync failed";
    if (getActiveCloudUid() === activeUid) setCloudSyncStatus(activeUid, "error", msg);
    return {
      ok: false,
      migrated: { projects: 0, chats: 0, messages: 0, engineProjects: 0, libraryFiles: 0, memories: 0 },
      counts: getCloudSyncState().counts,
      error: msg,
    };
  }
}
