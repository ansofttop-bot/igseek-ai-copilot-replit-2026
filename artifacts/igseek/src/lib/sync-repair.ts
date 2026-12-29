import {
  auth, collection, db, doc, getDocFromServer, getDocsFromServer, onSnapshot, query, setDoc, where,
} from "./firebase";
import {
  confirmPrimary, fetchDocsFromServerApiWithStatus, getDeletedDocIds, getPendingSyncDocIds, pendingSyncRows,
  isClientFirestoreQuotaExceeded, isFirestoreQuotaError, readLocalCollection,
  syncDocToServerApi, flushSyncOutbox, tripClientFirestoreQuota, writeLocalCollection,
} from "./firebase-service";
import { bounded, keepLocal, ownedBy, syncTimestamp } from "./sync-merge";

type Row = Record<string, any>;

export function requireOwner(uid: string) {
  if (!uid || auth.currentUser?.uid !== uid) throw new Error("Sync account changed");
}

// Only a remote acknowledgement counts. SDK writes may remain pending
// indefinitely while offline, so let either transport complete the operation.
export async function uploadConfirmed(uid: string, name: string, id: string, data: Row) {
  requireOwner(uid);
  if (!ownedBy(data, uid) || getDeletedDocIds(name).has(id)) return false;
  const attempts = [
    syncDocToServerApi(name, id, data).then(ok => {
      if (!ok) throw new Error("Backup unavailable");
    }),
  ];
  if (!isClientFirestoreQuotaExceeded()) {
    attempts.push(setDoc(doc(db, name, id), data, { merge: true })
      .then(() => confirmPrimary(uid, name, new Map([[id, data]])))
      .catch(err => {
        if (isFirestoreQuotaError(err)) tripClientFirestoreQuota();
        throw err;
      }));
  }
  try {
    await bounded(Promise.any(attempts));
    requireOwner(uid);
    return true;
  } catch {
    return false;
  }
}

async function primaryRows(uid: string, name: string): Promise<Row[] | null> {
  if (isClientFirestoreQuotaExceeded()) return null;
  try {
    if (name === "profiles") {
      const snap = await bounded(getDocFromServer(doc(db, name, uid)));
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return null;
      return snap.exists() ? [{ ...snap.data(), id: uid }] : [];
    }
    const fields = name === "chats" || name === "chat_messages" ? ["user_id", "userId"] : ["user_id"];
    const results = await Promise.allSettled(fields.map(field =>
      bounded(getDocsFromServer(query(collection(db, name), where(field, "==", uid))))));
    const rows = new Map<string,Row>();
    let confirmed = false;
    for (const result of results) {
      if (result.status === "rejected") {
        if (isFirestoreQuotaError(result.reason)) tripClientFirestoreQuota();
        continue;
      }
      const snap = result.value;
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) continue;
      confirmed = true;
      for (const d of snap.docs) {
        const data = d.data();
        if (ownedBy(data, uid) && (!rows.has(d.id) || syncTimestamp(rows.get(d.id)) < syncTimestamp(data))) {
          rows.set(d.id,{...data,id:d.id});
        }
      }
    }
    return confirmed ? [...rows.values()] : null;
  } catch (err) {
    if (isFirestoreQuotaError(err)) tripClientFirestoreQuota();
    return null;
  }
}

// Never write a locally cached plan, proof, entitlement or usage counter back
// to the profile while repairing ordinary preferences.
export function profilePrefs(row: Row): Row {
  const keys = ["display_name", "theme", "accent", "lang", "model", "agent", "ai_style", "ai_creativity", "ai_length", "new_chat_layout"];
  return Object.fromEntries(keys.filter(k => typeof row[k] === "string").map(k => [k, row[k]]));
}

export async function refreshCollection(uid: string, name: string): Promise<Set<string>> {
  requireOwner(uid);
  const profile = name === "profiles";
  const [primary, backup] = await Promise.all([
    primaryRows(uid, name),
    fetchDocsFromServerApiWithStatus(name, profile ? { docId: uid } : undefined),
  ]);
  requireOwner(uid);
  if (!primary && !backup.durable) throw new Error("Cloud unavailable: " + name);

  const deleted = getDeletedDocIds(name);
  if (primary) confirmPrimary(uid, name, new Map(primary.map(row => [row.id, row])));
  const pending = pendingSyncRows(name);
  const remote = new Map<string, Row>();
  for (const row of [...(primary ?? []), ...(backup.durable ? backup.docs : [])]) {
    const id = row.id;
    if (!id || deleted.has(id) || (profile ? id !== uid : !ownedBy(row, uid))) continue;
    if (!remote.has(id) || syncTimestamp(row) > syncTimestamp(remote.get(id))) remote.set(id, row);
  }

  const store = readLocalCollection(name);
  let changed = false;
  for (const [id, data] of remote) {
    if (keepLocal(store[id] ?? pending.get(id), data, pending.has(id))) continue;
    store[id] = { ...store[id], ...data };
    changed = true;
  }
  if (changed) writeLocalCollection(name, store);

  // Only retry this account's unsent edits. A cache entry by itself is
  // neither a remote receipt nor permission to recreate a deleted document.
  for (const [id, queued] of pending) {
    requireOwner(uid);
    const local = readLocalCollection(name)[id] ?? queued;
    if (!local || getDeletedDocIds(name).has(id) || (profile ? id !== uid : !ownedBy(local, uid))) continue;
    const current = remote.get(id);
    if (current && syncTimestamp(current) >= syncTimestamp(local)) continue;
    const payload = profile
      ? { ...profilePrefs(local), updated_at: local.updated_at || new Date().toISOString(), user_id: uid, userId: uid }
      : local;
    if (!await uploadConfirmed(uid, name, id, payload)) throw new Error("Upload pending: " + name);
    requireOwner(uid);
    const latest = readLocalCollection(name);
    if (!latest[id] && !getDeletedDocIds(name).has(id)) {
      latest[id] = payload;
      writeLocalCollection(name, latest);
    }
    remote.set(id, payload);
  }
  requireOwner(uid);
  return new Set(remote.keys());
}

// A profile is a document keyed by UID, not an owner-filtered collection.
// Listen for preferences, but use an entitlement change only as a signal to
// refresh the signed subscription endpoint.
export function subscribeCloudProfile(
  uid: string,
  apply: (prefs: Row) => void,
  revalidate: () => void,
) {
  let stopped = false;
  let unsubscribe: (() => void) | undefined;
  let lastPrefs = "";
  let lastProof: string | undefined;
  const active = () => !stopped && auth.currentUser?.uid === uid;
  const accept = (data: Row) => {
    if (!active()) return;
    const prefs = profilePrefs(data);
    const signature = JSON.stringify(prefs);
    if (signature !== lastPrefs) {
      lastPrefs = signature;
      apply(prefs);
    }
    const proof = data.subscription_proof ?? data.subscriptionProof;
    if (typeof proof === "string" && proof !== lastProof) revalidate();
    else if (!proof && lastProof) revalidate();
    lastProof = proof;
  };
  const local = (event: Event) => {
    if ((event as CustomEvent).detail?.collection !== "profiles") return;
    const row = readLocalCollection("profiles")[uid];
    if (row) accept(row);
  };
  const listen = () => {
    if (!active() || unsubscribe || isClientFirestoreQuotaExceeded()) return;
    unsubscribe = onSnapshot(doc(db, "profiles", uid), { includeMetadataChanges: true }, snap => {
      if (!active() || !snap.exists() || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
      const incoming = snap.data();
      confirmPrimary(uid, "profiles", new Map([[uid, incoming]]));
      const store = readLocalCollection("profiles");
      if (keepLocal(store[uid], incoming, getPendingSyncDocIds("profiles").has(uid))) return;
      store[uid] = { ...store[uid], ...incoming };
      writeLocalCollection("profiles", store);
      accept(incoming);
    }, err => {
      if (!active()) return;
      if (isFirestoreQuotaError(err)) tripClientFirestoreQuota();
      unsubscribe = undefined;
    });
  };
  const refresh = () => {
    if (!active() || document.visibilityState !== "visible") return;
    listen();
    void fetchDocsFromServerApiWithStatus("profiles", { docId: uid });
  };
  window.addEventListener("igseek:local-db-updated", local);
  window.addEventListener("online", refresh);
  window.addEventListener("focus", refresh);
  const retry = window.setInterval(() => { if (!unsubscribe) refresh(); }, 45000);
  refresh();
  return () => {
    stopped = true;
    unsubscribe?.();
    window.clearInterval(retry);
    window.removeEventListener("igseek:local-db-updated", local);
    window.removeEventListener("online", refresh);
    window.removeEventListener("focus", refresh);
  };
}

// Retry only collections with unacknowledged edits, including edits made
// during a quota pause. A clean reconnect performs no account-wide scans.
export function recoverCloudWrites(uid: string) {
  let stopped = false;
  let running = false;
  const recover = async () => {
    if (stopped || running || auth.currentUser?.uid !== uid ||
        document.visibilityState !== "visible") return;
    running = true;
    try {
      // The backup transport is independent of Firestore quota and also
      // runs after auth on reload, when the initial startup timer may have missed it.
      await flushSyncOutbox();
      for (const name of ["profiles", "projects", "chats", "chat_messages", "memories", "library_files", "engine_projects"]) {
        if (stopped || auth.currentUser?.uid !== uid || isClientFirestoreQuotaExceeded()) break;
        if (getPendingSyncDocIds(name).size) await refreshCollection(uid, name).catch(() => {});
      }
    } finally {
      running = false;
    }
  };
  window.addEventListener("online", recover);
  window.addEventListener("focus", recover);
  document.addEventListener("visibilitychange", recover);
  const timer = window.setInterval(recover, 45000);
  void recover();
  return () => {
    stopped = true;
    window.removeEventListener("online", recover);
    window.removeEventListener("focus", recover);
    document.removeEventListener("visibilitychange", recover);
    window.clearInterval(timer);
  };
}
