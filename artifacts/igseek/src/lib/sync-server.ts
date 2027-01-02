import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import { getSpacePool } from "./space-store";
import { writeDurableEditBranch } from "./durable-edit-branch";
import { readPrimaryEditSource } from "./primary-edit-branch";
import type { SyncBranchRequest } from "./sync-contract";
import { BranchFailure } from "./chat-edit-branch";
import { getWritableDataDir } from "./server-data-dir";
import {
  isSupabaseRestConfigured,
  supabaseRestDelete,
  supabaseRestSelect,
  supabaseRestUpsert,
} from "./supabase-rest";

export const ALLOWED_SYNC_COLLECTIONS = new Set([
  "profiles",
  "chats",
  "chat_messages",
  "projects",
  "memories",
  "library_files",
  "engine_projects",
]);

export type SyncCollectionName =
  | "profiles"
  | "chats"
  | "chat_messages"
  | "projects"
  | "memories"
  | "library_files"
  | "engine_projects";

const SYNC_DOCS_FILE = path.join(getWritableDataDir(), "cloud-sync-docs.json");

type LocalSyncStore = Record<string, Record<string, Record<string, Record<string, any>>>>;
// Shape: store[userId][collection][docId] = docData

const SYNC_FIELD_RE = /^[A-Za-z0-9_]{1,64}$/;

function isSyncScalar(value: unknown): value is string | number | boolean | null {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function syncDocTimestamp(doc: Record<string, any> | undefined): number {
  if (!doc) return 0;
  for (const candidate of [doc.updated_at, doc.updatedAt, doc.created_at, doc.createdAt]) {
    const ms =
      typeof candidate === "number"
        ? candidate
        : typeof candidate === "string"
          ? Date.parse(candidate)
          : NaN;
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return 0;
}

/**
 * Merges a document from one storage tier into the result map.
 * When both remote stores are enabled the most recently edited
 * copy must win regardless of read order; otherwise a stale Postgres row can
 * overwrite a newer Supabase save (or vice versa) and deleted/edited messages
 * reappear after a refresh.
 */
function mergeSyncedDoc(
  byId: Map<string, Record<string, any>>,
  id: string,
  doc: Record<string, any>,
): void {
  const existing = byId.get(id);
  if (!existing) {
    byId.set(id, doc);
    return;
  }
  const existingTs = syncDocTimestamp(existing);
  const incomingTs = syncDocTimestamp(doc);
  // On a tie keep the first confirmed version.
  if (incomingTs > existingTs) {
    byId.set(id, doc);
  }
}

function getMemorySyncStore(): LocalSyncStore {
  const g = globalThis as typeof globalThis & { __igseekCloudSyncStore?: LocalSyncStore };
  if (!g.__igseekCloudSyncStore) {
    try {
      if (fs.existsSync(SYNC_DOCS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(SYNC_DOCS_FILE, "utf-8"));
        if (parsed && typeof parsed === "object") {
          g.__igseekCloudSyncStore = parsed as LocalSyncStore;
        }
      }
    } catch {
      // ignore disk read error
    }
    if (!g.__igseekCloudSyncStore) {
      g.__igseekCloudSyncStore = {};
    }
  }
  return g.__igseekCloudSyncStore;
}

function persistLocalSyncStore(store: LocalSyncStore): boolean {
  try {
    const dir = path.dirname(SYNC_DOCS_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpFile = `${SYNC_DOCS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store), "utf-8");
    fs.renameSync(tmpFile, SYNC_DOCS_FILE);
    return true;
  } catch {
    // Non-fatal only when remote persistence confirms the write.
    return false;
  }
}

// Reuse the owner-authorized free database via an independently private
// schema. Never expose private sync documents through Space or PostgREST.
function dedicatedSyncConfigured(){return Boolean((process.env.SPACE_POSTGRES_URL||process.env.SPACE_POSTGRES_PRISMA_URL||process.env.SPACE_POSTGRES_URL_NON_POOLING||"").trim());}
function usingPrivateSchema(){return !isPostgresConfigured()&&dedicatedSyncConfigured();}
function syncPgConfigured(){return isPostgresConfigured()||dedicatedSyncConfigured();}
function syncPool(){return usingPrivateSchema()?getSpacePool():getPostgresPool();}
function syncTable(){return usingPrivateSchema()?"igseek_sync.igseek_cloud_docs":"igseek_cloud_docs";}
// Use only the same durable PG connection/table as account sync; no local/cache fallback or schema writes.
export async function originReadSyncedText(uid:string,source:"memories"|"library_files",term:string){
  if(!syncPgConfigured())throw Error("Origin source unavailable");
  const {queryOriginSyncText}=await import("./origin14-sync-read.server");
  return queryOriginSyncText(syncPool(),syncTable(),uid,source,term);
}
async function initializePrivateSync(){
 const c=await syncPool().connect();
 try{
  await c.query("BEGIN");
  await c.query("SET LOCAL statement_timeout='8000ms'; SET LOCAL lock_timeout='5000ms'; SET LOCAL search_path=pg_catalog,pg_temp");
  await c.query("SELECT pg_advisory_xact_lock(733821420,3)");
  const role=(await c.query("SELECT current_user AS role")).rows[0]?.role;
  if(!role||["anon","authenticated","service_role"].includes(role))throw Error("Invalid private sync role");
  await c.query(`CREATE SCHEMA IF NOT EXISTS igseek_sync;
    CREATE TABLE IF NOT EXISTS igseek_sync.igseek_cloud_docs (
      user_id TEXT NOT NULL, collection TEXT NOT NULL, doc_id TEXT NOT NULL, chat_id TEXT,
      data JSONB NOT NULL CHECK(octet_length(data::text)<=2000000), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(user_id,collection,doc_id));
    CREATE INDEX IF NOT EXISTS idx_igseek_cloud_docs_lookup ON igseek_sync.igseek_cloud_docs(user_id,collection,chat_id);
    ALTER TABLE igseek_sync.igseek_cloud_docs ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON SCHEMA igseek_sync FROM PUBLIC;
    REVOKE ALL ON igseek_sync.igseek_cloud_docs FROM PUBLIC;`);
  const owner=await c.query("SELECT 1 FROM pg_namespace n JOIN pg_class t ON t.relnamespace=n.oid WHERE n.nspname='igseek_sync' AND t.relname='igseek_cloud_docs' AND n.nspowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) AND t.relowner=n.nspowner");
  if(owner.rowCount!==1)throw Error("Unexpected private sync schema owner");
  const policies=await c.query("SELECT 1 FROM pg_policies WHERE schemaname='igseek_sync' AND tablename='igseek_cloud_docs' LIMIT 1");
  if(policies.rowCount)throw Error("Unexpected private sync policy");
  for(const name of ["anon","authenticated","service_role"]){
   if(!(await c.query("SELECT 1 FROM pg_roles WHERE rolname=$1",[name])).rowCount)continue;
   await c.query(`REVOKE ALL ON SCHEMA igseek_sync FROM ${name}; REVOKE ALL ON igseek_sync.igseek_cloud_docs FROM ${name}`);
   const check=await c.query("SELECT has_schema_privilege($1::name,'igseek_sync','USAGE') OR has_table_privilege($1::name,'igseek_sync.igseek_cloud_docs','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS exposed",[name]);
   if(check.rows[0]?.exposed)throw Error("Private sync role grant remains exposed");
  }
  await c.query("COMMIT");
 }catch(e){try{await c.query("ROLLBACK");}catch{}throw e;}finally{c.release();}
}
let pgSyncTablePromise: Promise<void> | null = null;

async function ensurePostgresSyncTable(): Promise<boolean> {
  if (!syncPgConfigured()) return false;
  if (!pgSyncTablePromise) {
    pgSyncTablePromise = (async () => {
      if(usingPrivateSchema()){await initializePrivateSync();return;}
      const pool = syncPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS igseek_cloud_docs (
          user_id TEXT NOT NULL,
          collection TEXT NOT NULL,
          doc_id TEXT NOT NULL,
          chat_id TEXT,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (user_id, collection, doc_id)
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_igseek_cloud_docs_lookup
        ON igseek_cloud_docs (user_id, collection, chat_id);
      `);
    })().catch((err) => {
      pgSyncTablePromise = null;
      throw err;
    });
  }
  try {
    await pgSyncTablePromise;
    return true;
  } catch {
    return false;
  }
}

function isServerlessRuntime(): boolean {
  return process.env.VERCEL === "1" || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
}

/**
 * True when synced docs survive across server instances and restarts.
 * On serverless hosts the disk/memory tier lives in a per-instance /tmp, so
 * without Postgres/Supabase it is NOT a reliable source of truth — clients
 * must never hide or drop their own data because this store looks empty.
 */
export function isSyncStorageDurable(): boolean {
  if (syncPgConfigured() || isSupabaseRestConfigured()) return true;
  if ((process.env.DATA_DIR || "").trim()) return true;
  return !isServerlessRuntime();
}

export async function listSyncedDocs(
  userId: string,
  collection: string,
  opts?: { chatId?: string | null; docId?: string | null },
): Promise<Array<Record<string, any>>> {
  return (await listSyncedDocsWithStatus(userId, collection, opts)).docs;
}

export async function listSyncedDocsWithStatus(
  userId: string,
  collection: string,
  opts?: { chatId?: string | null; docId?: string | null },
): Promise<{ docs: Array<Record<string, any>>; durable: boolean }> {
  if (!userId || !ALLOWED_SYNC_COLLECTIONS.has(collection)) return { docs: [], durable: false };
  let durable = isSyncStorageDurable();
  if (!durable) return { docs: [], durable: false };
  let remoteReadOk = false;

  const byId = new Map<string, Record<string, any>>();

  // Instance caches are only authoritative on disk-only installations.
  // A second worker may have removed a row since this worker's last write.
  if (!isSupabaseRestConfigured() && !syncPgConfigured()) {
    const userCol = getMemorySyncStore()[userId]?.[collection] || {};
    for (const [id, raw] of Object.entries(userCol)) {
      if (opts?.docId && id !== opts.docId) continue;
      if (opts?.chatId && String(raw?.chat_id || raw?.chatId || "") !== opts.chatId) continue;
      mergeSyncedDoc(byId, id, { ...raw, id });
    }
  }

  // 2. Merge from Supabase PostgREST if configured
  if (isSupabaseRestConfigured()) {
    const queryParams: Record<string, string> = {
      select: "doc_id,data",
      user_id: `eq.${userId}`,
      collection: `eq.${collection}`,
      order: "updated_at.desc",
      limit: "10000",
    };
    if (opts?.docId) queryParams.doc_id = `eq.${opts.docId}`;
    if (opts?.chatId) queryParams.chat_id = `eq.${opts.chatId}`;
    const restRows = await supabaseRestSelect<{ doc_id?: string; data?: Record<string, any> }>(
      "igseek_cloud_docs",
      queryParams,
      { "x-igseek-tenant": userId },
    );
    if (Array.isArray(restRows)) {
      remoteReadOk = true;
      for (const r of restRows) {
        const id = String(r?.doc_id || "");
        const data = r?.data && typeof r.data === "object" ? r.data : {};
        if (id) {
          mergeSyncedDoc(byId, id, { id, ...data });
        }
      }
    }
  }

  // 3. Merge from direct PostgreSQL if DATABASE_URL / POSTGRES_URL is configured
  if (await ensurePostgresSyncTable()) {
    try {
      const pool = syncPool();
      let queryText = `SELECT doc_id, data FROM ${syncTable()} WHERE user_id = $1 AND collection = $2`;
      const params: any[] = [userId, collection];
      if (opts?.docId) {
        params.push(opts.docId);
        queryText += ` AND doc_id = $${params.length}`;
      }
      if (opts?.chatId) {
        params.push(opts.chatId);
        queryText += ` AND chat_id = $${params.length}`;
      }
      queryText += ` ORDER BY updated_at DESC`;
      const { rows } = await pool.query(queryText, params);
      remoteReadOk = true;
      for (const r of rows) {
        const id = String(r.doc_id || "");
        const data = r.data && typeof r.data === "object" ? r.data : {};
        if (id) {
          mergeSyncedDoc(byId, id, { id, ...data });
        }
      }
    } catch (err) {
      console.error("[sync] Postgres read failed");
    }
  }

  // A successful empty read is a valid connection (e.g. a new account).
  // The client must never infer a deletion from an empty collection.
  if ((isSupabaseRestConfigured() || syncPgConfigured()) && !remoteReadOk) {
    durable = false;
  }

  return { docs: Array.from(byId.values()), durable };
}

export async function upsertSyncedDoc(
  userId: string,
  collection: string,
  docId: string,
  data: Record<string, any>,
): Promise<Record<string, any>> {
  if (!userId || !ALLOWED_SYNC_COLLECTIONS.has(collection)) {
    throw new Error("Invalid sync collection");
  }
  if (!isSyncStorageDurable()) throw new Error("Durable cloud storage unavailable");
  const cleanId = String(docId || `${collection}_${crypto.randomUUID()}`);
  if(!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)||["__proto__","constructor","prototype"].includes(cleanId))throw new Error("Invalid sync document ID");
  const nowIso = new Date().toISOString();

  const store = getMemorySyncStore();
  if (!store[userId]) store[userId] = {};
  if (!store[userId][collection]) store[userId][collection] = {};

  // Postgres merges the patch atomically with the database row. Never
  // include stale fields from this worker when applying another device's edit.
  const existing = syncPgConfigured() && !isSupabaseRestConfigured()
    ? {} : store[userId][collection][cleanId] || {};
  const merged: Record<string, any> = {
    ...existing,
    ...data,
    id: cleanId,
    user_id: userId,
    userId,
    updated_at: data.updated_at || data.updatedAt || nowIso,
    updatedAt: data.updatedAt || data.updated_at || nowIso,
    created_at: data.created_at || data.createdAt || existing.created_at || existing.createdAt || nowIso,
    createdAt: data.createdAt || data.created_at || existing.createdAt || existing.created_at || nowIso,
  };
  if (merged.chat_id && !merged.chatId) merged.chatId = merged.chat_id;
  if (merged.chatId && !merged.chat_id) merged.chat_id = merged.chatId;

  const chatId = merged.chat_id || merged.chatId || null;
  let persistedRemotely = false;

  if (isSupabaseRestConfigured()) {
    const sbRes = await supabaseRestUpsert(
      "igseek_cloud_docs",
      {
        user_id: userId,
        collection,
        doc_id: cleanId,
        chat_id: chatId,
        data: merged,
        updated_at: nowIso,
      },
      "user_id,collection,doc_id",
      { "x-igseek-tenant": userId },
    );
    if (sbRes.ok) {
      persistedRemotely = true;
    } else {
      console.error("[sync] Supabase upsert failed:", sbRes.status);
    }
  }

  if (await ensurePostgresSyncTable()) {
    try {
      const pool = syncPool();
      const result = await pool.query(
        `INSERT INTO ${syncTable()} AS existing (user_id, collection, doc_id, chat_id, data, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, NOW())
         ON CONFLICT (user_id, collection, doc_id) DO UPDATE SET
           chat_id = COALESCE(EXCLUDED.chat_id, existing.chat_id),
           data = existing.data || CASE WHEN $6::boolean THEN EXCLUDED.data
             ELSE EXCLUDED.data - 'created_at' - 'createdAt' END,
           updated_at = NOW()
         RETURNING data`,
        [userId, collection, cleanId, chatId, JSON.stringify(merged), Boolean(data.created_at || data.createdAt)],
      );
      Object.assign(merged, result.rows[0].data);
      persistedRemotely = true;
    } catch (err) {
      console.error("[sync] Postgres write failed");
    }
  }

  // Surface failure when durable remote backends are configured but none confirmed the write,
  // so the client keeps the document in its retry outbox instead of dropping it silently.
  if ((isSupabaseRestConfigured() || syncPgConfigured()) && !persistedRemotely) {
    throw new Error("Cloud storage write failed");
  }

  if (usingPrivateSchema() && persistedRemotely) return merged;

  // Never publish an unacknowledged write in the instance cache. On disk-only
  // installs restore the previous version if the atomic file write failed.
  const bucket = store[userId][collection];
  const previous = bucket[cleanId];
  bucket[cleanId] = merged;
  if (!persistLocalSyncStore(store) && !persistedRemotely) {
    if (previous) bucket[cleanId] = previous;
    else delete bucket[cleanId];
    throw new Error("Durable cloud storage unavailable");
  }
  return merged;
}

export async function deleteSyncedDocs(
  userId: string,
  collection: string,
  opts: { docId?: string | null; chatId?: string | null; field?: string | null; value?: any },
): Promise<number> {
  if (!userId || !ALLOWED_SYNC_COLLECTIONS.has(collection)) return 0;
  let removed = 0;

  const safeField =
    opts.field && SYNC_FIELD_RE.test(opts.field) && isSyncScalar(opts.value)
      ? opts.field
      : null;
  const store = getMemorySyncStore();
  const userCol = store[userId]?.[collection];
  const deleteIds:string[]=[];
  if (userCol) {
    for (const [id, raw] of Object.entries(userCol)) {
      const matchDoc = opts.docId && id === opts.docId;
      const matchChat =
        opts.chatId && (raw?.chat_id === opts.chatId || raw?.chatId === opts.chatId || (collection === "chats" && id === opts.chatId));
      const matchField = safeField && raw?.[safeField] === opts.value;
      if (matchDoc || matchChat || matchField) {
        deleteIds.push(id);
        removed += 1;
      }
    }
  }

  const SAFE_FILTER_ID_RE = /^[a-zA-Z0-9_.:-]{1,128}$/;
  if(!opts.docId&&!opts.chatId&&!safeField)throw new Error("Missing delete selector");
  if((opts.docId&&!SAFE_FILTER_ID_RE.test(opts.docId))||(opts.chatId&&!SAFE_FILTER_ID_RE.test(opts.chatId)))throw new Error("Invalid delete selector");
  let restOk=!isSupabaseRestConfigured();
  let pgOk=!syncPgConfigured();
  if (isSupabaseRestConfigured()) {
    if (opts.docId && SAFE_FILTER_ID_RE.test(opts.docId)) {
      restOk = await supabaseRestDelete(
        "igseek_cloud_docs",
        {
          user_id: `eq.${userId}`,
          collection: `eq.${collection}`,
          doc_id: `eq.${opts.docId}`,
        },
        { "x-igseek-tenant": userId },
      );
    } else if (opts.chatId && SAFE_FILTER_ID_RE.test(opts.chatId)) {
      restOk = await supabaseRestDelete(
        "igseek_cloud_docs",
        {
          user_id: `eq.${userId}`,
          collection: `eq.${collection}`,
          or: `(chat_id.eq.${opts.chatId},doc_id.eq.${opts.chatId})`,
        },
        { "x-igseek-tenant": userId },
      );
    } else if (
      opts.field &&
      SYNC_FIELD_RE.test(opts.field) &&
      opts.value !== undefined &&
      isSyncScalar(opts.value)
    ) {
      // Bulk deletes (e.g. all messages of a chat) must reach the remote tiers,
      // otherwise removed documents are re-downloaded on the next sync.
      const filter: Record<string, string> = {
        user_id: `eq.${userId}`,
        collection: `eq.${collection}`,
        [`data->>${opts.field}`]: opts.value === null ? "is.null" : `eq.${String(opts.value)}`,
      };
      restOk = await supabaseRestDelete("igseek_cloud_docs", filter, {
        "x-igseek-tenant": userId,
      });
    }
  }

  if (await ensurePostgresSyncTable()) {
    try {
      const pool = syncPool();
      if (opts.docId) {
        await pool.query(
          `DELETE FROM ${syncTable()} WHERE user_id = $1 AND collection = $2 AND doc_id = $3`,
          [userId, collection, opts.docId],
        );
      } else if (opts.chatId) {
        await pool.query(
          `DELETE FROM ${syncTable()} WHERE user_id = $1 AND collection = $2 AND (chat_id = $3 OR doc_id = $3)`,
          [userId, collection, opts.chatId],
        );
      } else if (
        opts.field &&
        SYNC_FIELD_RE.test(opts.field) &&
        opts.value !== undefined &&
        isSyncScalar(opts.value)
      ) {
        if (opts.value === null) {
          await pool.query(
            `DELETE FROM ${syncTable()} WHERE user_id = $1 AND collection = $2 AND (data->>$3::text) IS NULL`,
            [userId, collection, opts.field],
          );
        } else {
          await pool.query(
            `DELETE FROM ${syncTable()} WHERE user_id = $1 AND collection = $2 AND (data->>$3::text) = $4`,
            [userId, collection, opts.field, String(opts.value)],
          );
        }
      }
      pgOk=true;
    } catch (error) { console.error("[sync] remote delete failed"); }
  }
  if(!restOk||!pgOk)throw new Error("Cloud deletion not confirmed; retry required");
  if(userCol){for(const id of deleteIds)delete userCol[id];persistLocalSyncStore(store);}
  return removed;
}

// Atomic edit forks use the same verified owner-scoped durable SQL backend as sync.
// Do not replay a failed transaction in a different store. Legacy installations
// without SQL may continue to use their existing Firestore transaction.
export async function persistSyncedEditBranch(uid:string, request:SyncBranchRequest, token:string) {
  if(!syncPgConfigured()) return null;
  if(!await ensurePostgresSyncTable()) throw new BranchFailure("unavailable");
  const commit=async(primary?:Awaited<ReturnType<typeof readPrimaryEditSource>>)=>{
    const sql=await syncPool().connect();
    try{return await writeDurableEditBranch(sql,syncTable(),uid,request,primary);}finally{sql.release();}
  };
  try{return await commit();}catch(error){
    // Only the explicit missing-source result comes from a rolled-back SQL
    // transaction. If an old chat exists only in Firestore, prove the exact
    // source there and retry SQL with the SAME IDs. Never retry a mismatch,
    // timeout or unknown commit through either backend.
    if(!(error instanceof BranchFailure)||error.message!=="missing")throw error;
    const primary=await readPrimaryEditSource(uid,token,request);
    return commit(primary);
  }
}

// Atomic import from an acquired Space copy into the actual private chat store.
let acquisitionStore: import('./space-store').PostgresSpaceStore | undefined;
export async function importSyncedSpaceChat(uid:string,copyId:string) {
  const {commitAcquiredChat,ImportFailure}=await import('./space-chat-import-server');
  if(!await ensurePostgresSyncTable())throw new ImportFailure('unavailable');
  const {PostgresSpaceStore}=await import('./space-store');
  acquisitionStore ??= new PostgresSpaceStore();
  const copy=await acquisitionStore.copy(uid,copyId);
  const sql=await syncPool().connect();
  try{return await commitAcquiredChat(sql,syncTable(),uid,copyId,copy);}finally{sql.release();}
}

export async function checkSyncStorageHealth():Promise<boolean>{
 if(!(await ensurePostgresSyncTable()))return false;
 try{
  if(usingPrivateSchema()&&process.env.VERCEL_ENV==="preview"){
   const c=await syncPool().connect();const owner="sync-health-"+crypto.randomUUID(),id=crypto.randomUUID();
   try{
    await c.query("BEGIN");
    const test=await c.query(`INSERT INTO igseek_sync.igseek_cloud_docs(user_id,collection,doc_id,chat_id,data) VALUES($1,'chat_messages',$2,$2,'{"health":true}'::jsonb) RETURNING updated_at::text AS version`,[owner,id]);
    const read=await c.query(`SELECT data FROM igseek_sync.igseek_cloud_docs WHERE user_id=$1 AND collection='chat_messages' AND doc_id=$2`,[owner,id]);
    const other=await c.query(`SELECT data FROM igseek_sync.igseek_cloud_docs WHERE user_id=$1 AND collection='chat_messages' AND doc_id=$2`,[owner+'-other',id]);
    const updated=await c.query(`UPDATE igseek_sync.igseek_cloud_docs SET data='{"health":true,"updated":true}'::jsonb WHERE user_id=$1 AND collection='chat_messages' AND doc_id=$2 AND updated_at=$3::timestamptz`,[owner,id,test.rows[0].version]);
    return read.rows[0]?.data?.health===true&&other.rowCount===0&&updated.rowCount===1;
   }finally{try{await c.query("ROLLBACK");}finally{c.release();}}
  }
  await syncPool().query(`SELECT 1 FROM ${syncTable()} LIMIT 1`);return true;
 }catch{return false;}
}

// A server-accepted background response must survive a tab reload even when
// Firestore is out of quota. The owner was verified by the calling route.
// Compare-and-set uses exact PostgreSQL timestamp text (microsecond precision).
export function privateBackgroundSyncStore(owner:string){
 if(!usingPrivateSchema()||!owner)return null;
 const pool=async()=>{if(!await ensurePostgresSyncTable())throw Error('Background sync unavailable');return syncPool();};
 return {
  create:async(id:string,row:Record<string,unknown>)=>{
   if(row.user_id!==owner)throw Error('Invalid background owner');
   const r=await (await pool()).query(`INSERT INTO igseek_sync.igseek_cloud_docs(user_id,collection,doc_id,chat_id,data,updated_at)
    VALUES($1,'chat_messages',$2,$3,$4::jsonb,clock_timestamp()) ON CONFLICT DO NOTHING RETURNING updated_at::text AS version`,[owner,id,row.chat_id,JSON.stringify(row)]);
   return r.rowCount===1?{version:'pg:'+r.rows[0].version}:false as const;
  },
  read:async(id:string)=>{
   const r=await (await pool()).query(`SELECT data,updated_at::text AS version FROM igseek_sync.igseek_cloud_docs WHERE user_id=$1 AND collection='chat_messages' AND doc_id=$2`,[owner,id]);
   return r.rowCount?{row:r.rows[0].data as Record<string,unknown>,version:'pg:'+r.rows[0].version}:null;
  },
  patch:async(id:string,row:Record<string,unknown>,version:string)=>{
   if(!version.startsWith('pg:')||'user_id' in row||'userId' in row||'chat_id' in row||'chatId' in row)return false;
   const result=await (await pool()).query(`UPDATE igseek_sync.igseek_cloud_docs SET data=data||$3::jsonb,updated_at=clock_timestamp()
    WHERE user_id=$1 AND collection='chat_messages' AND doc_id=$2 AND updated_at=$4::timestamptz AND data->>'background_status'='running'`,[owner,id,JSON.stringify(row),version.slice(3)]);
   return result.rowCount===1;
  },
  list:async(uid:string,chatId:string)=>{
   if(uid!==owner)return [];
   const r=await (await pool()).query(`SELECT data FROM igseek_sync.igseek_cloud_docs WHERE user_id=$1 AND collection='chat_messages' AND chat_id=$2 AND data ? 'background_status' ORDER BY updated_at DESC LIMIT 200`,[owner,chatId]);
   return r.rows.map(r=>r.data as Record<string,unknown>);
  },
 };
}
