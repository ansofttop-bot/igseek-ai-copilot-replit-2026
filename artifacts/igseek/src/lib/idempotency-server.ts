import {getPostgresPool,isPostgresConfigured} from "../db/postgres";
let durableReady:Promise<unknown>|undefined;
async function durableExecution<T>(key:string,ttlMs:number,work:()=>Promise<T>):Promise<IdempotentResult<T>>{
  const pool=getPostgresPool();
  durableReady??=pool.query("CREATE TABLE IF NOT EXISTS igseek_idempotency_v2 (key text PRIMARY KEY, status text NOT NULL, result jsonb, expires_at timestamptz NOT NULL)").catch(e=>{durableReady=undefined;throw e;});await durableReady;
  const claim=await pool.query("INSERT INTO igseek_idempotency_v2(key,status,expires_at) VALUES($1,'pending',now()+interval '1 day') ON CONFLICT(key) DO UPDATE SET status='pending',result=NULL,expires_at=now()+interval '1 day' WHERE igseek_idempotency_v2.status='completed' AND igseek_idempotency_v2.expires_at<=now() RETURNING key",[key]);
  if(!claim.rowCount){const found=await pool.query("SELECT status,result FROM igseek_idempotency_v2 WHERE key=$1",[key]);if(found.rows[0]?.status==="completed")return {value:found.rows[0].result as T,replayed:true};throw new Error("Request already in progress or result uncertain; check status before retrying");}
  // An ambiguous failure is not automatically replayed. A new explicit action may use a new key.
  const value=await work();await pool.query("UPDATE igseek_idempotency_v2 SET status='completed',result=$2,expires_at=now()+($3::bigint*interval '1 millisecond') WHERE key=$1",[key,JSON.stringify(value),ttlMs]);return {value,replayed:false};
}
export interface IdempotentResult<T> {
  value: T;
  replayed: boolean;
}

interface CachedRecord {
  status: "pending" | "completed";
  expiresAtMs: number;
  promise?: Promise<unknown>;
  value?: unknown;
}

interface IdempotencyStoreState {
  records: Map<string, CachedRecord>;
}

function getStore(): IdempotencyStoreState {
  const g = globalThis as typeof globalThis & { __igseekIdempotencyStore?: IdempotencyStoreState };
  if (!g.__igseekIdempotencyStore) {
    g.__igseekIdempotencyStore = {
      records: new Map<string, CachedRecord>(),
    };
  }
  return g.__igseekIdempotencyStore;
}

function pruneExpired(store: IdempotencyStoreState, now: number): void {
  if (store.records.size < 400) return;
  for (const [k, rec] of store.records.entries()) {
    if (rec.expiresAtMs <= now && rec.status === "completed") {
      store.records.delete(k);
    }
  }
}

export function extractIdempotencyKey(
  request: Request,
  body?: Record<string, unknown> | null,
): string | null {
  const headerVal =
    request.headers.get("idempotency-key") ||
    request.headers.get("x-idempotency-key") ||
    "";
  const bodyVal = typeof body?.idempotencyKey === "string" ? body.idempotencyKey : "";
  const raw = (headerVal || bodyVal).trim();
  if (!raw || raw.length > 160) return null;
  if (!/^[a-zA-Z0-9._:-]+$/.test(raw)) return null;
  return raw;
}

/**
 * Within this process, concurrent or repeated calls sharing (scope, actorId, key)
 * execute `work()` at most once within `ttlMs` and return the same result.
 * Failures are evicted immediately so legitimate retries can proceed.
 */
export async function withIdempotentExecution<T>(
  opts: {
    scope: string;
    actorId: string;
    key: string | null | undefined;
    ttlMs?: number;
  },
  work: () => Promise<T>,
): Promise<IdempotentResult<T>> {
  const cleanKey = (opts.key || "").trim();
  if (!cleanKey) {
    const value = await work();
    return { value, replayed: false };
  }

  const store = getStore();
  const now = Date.now();
  pruneExpired(store, now);

  const compositeKey = JSON.stringify([opts.scope,opts.actorId,cleanKey]);
  const ttlMs = Math.max(5_000, opts.ttlMs ?? 5 * 60_000);
  if(isPostgresConfigured())return durableExecution(compositeKey,ttlMs,work);
  const existing = store.records.get(compositeKey);

  if (existing && (existing.status === "pending" || existing.expiresAtMs > now)) {
    if (existing.status === "completed") {
      return { value: existing.value as T, replayed: true };
    }
    if (existing.promise) {
      const val = (await existing.promise) as T;
      return { value: val, replayed: true };
    }
  }

  const execPromise = (async () => {
    try {
      const value = await work();
      store.records.set(compositeKey, {
        status: "completed",
        expiresAtMs: Date.now() + ttlMs,
        value,
      });
      return value;
    } catch (err) {
      store.records.delete(compositeKey);
      throw err;
    }
  })();

  store.records.set(compositeKey, {
    status: "pending",
    expiresAtMs: now + ttlMs,
    promise: execPromise,
  });

  const value = await execPromise;
  return { value, replayed: false };
}

export function clearIdempotencyStore(): void {
  getStore().records.clear();
}
