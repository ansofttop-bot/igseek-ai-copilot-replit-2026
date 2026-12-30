import { getSupabaseRestConfig } from "./supabase-rest";
import crypto from "node:crypto";
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import {
  FREE_IMAGE_LIMIT,
  PRO_ADVANCED_IMAGE_LIMIT,
  IMAGE_WINDOW_MS,
  normalizeImageQuotaState,
  mutateLocalImageQuota,
  type ImageQuotaState as State,
} from "./photo-limits-server";
type Kind = "free" | "pro";
type Store = "postgres" | "supabase" | "redis" | "local";
export type ImageReservation = { id: string | null; allowed: boolean; used: number; limit: number; resetAt: number };
let ready: Promise<unknown> | undefined;
const reservations = new Map<string,{actor:string;kind:Kind;store:Store;at:number}>();
async function init() {
  ready ??= getPostgresPool()
    .query(
      'CREATE TABLE IF NOT EXISTS igseek_image_quota_v2 (actor text NOT NULL, kind text NOT NULL, state jsonb NOT NULL DEFAULT \'{"slots":[],"resetAt":0}\'::jsonb, PRIMARY KEY(actor,kind))',
    )
    .catch((e) => {
      ready = undefined;
      throw e;
    });
  await ready;
}
const unavailable =
  "Не удалось проверить лимит изображений. Проверьте подключение хранилища квот на сервере.";
function redisConfig() {
  for (const prefix of ["KV_REST_API", "UPSTASH_REDIS_REST"]) {
    const url = process.env[prefix + "_URL"]?.trim();
    const token = process.env[prefix + "_TOKEN"]?.trim();
    if (url && token) return { url, token };
  }
  return null;
}

function remoteStore():Store {
  if(isPostgresConfigured())return "postgres";
  if(getSupabaseRestConfig())return "supabase";
  if(redisConfig())return "redis";
  // A production instance-local counter is not a real account-wide quota.
  if(process.env.VERCEL==="1"||process.env.AWS_LAMBDA_FUNCTION_NAME||process.env.NODE_ENV==="production")
    throw new Error(unavailable);
  return "local";
}
function limitFor(kind:Kind){return kind==="free"?FREE_IMAGE_LIMIT:PRO_ADVANCED_IMAGE_LIMIT;}
function quotaState(s:State,kind:Kind,now:number,id:string|null,allowed:boolean):ImageReservation {
  normalizeImageQuotaState(s,now);
  const limit=limitFor(kind),used=s.slots.length;
  // At quota, the earliest timestamp that restores at least one slot.
  // If a legacy row contains > limit slots, wait for enough slots to expire.
  const next=used>=limit?s.slots[used-limit].at+IMAGE_WINDOW_MS:0;
  return {id,allowed,used,limit,resetAt:next};
}
// Compare and swap the complete previous state. A concurrent writer forces a
// fresh read. Never retry an ambiguous network failure or switch stores mid-call.
async function mutateRemote<T>(actor: string, kind: Kind, fn: (s: State, now: number) => T): Promise<T> {
  const supabase = getSupabaseRestConfig();
  const config = supabase
    ? { url: supabase.url + "/rest/v1/rpc/igseek_image_quota_cas", token: supabase.key }
    : redisConfig();
  if (!config || new URL(config.url).protocol !== "https:") throw new Error(unavailable);
  const { url, token } = config;
  const key = "igseek:image:v2:" + kind + ":" + crypto.createHash("sha256").update(actor).digest("hex");
  async function send(command: unknown) {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        ...(supabase ? { apikey: supabase.key } : {}),
      },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify(command),
    });
    if (!response.ok) throw new Error(unavailable);
    return response.json();
  }
  const cas =
    "if (redis.call('GET',KEYS[1]) or '') ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]); return 1";
  for (let attempt = 0; attempt < 12; attempt++) {
    const params = { p_actor: actor, p_kind: kind };
    const raw = supabase ? await send(params) : (await send(["GET", key])).result;
    const previous = !supabase && typeof raw === "string" ? JSON.parse(raw) : raw;
    if (previous !== null && (!Array.isArray(previous?.slots) || !Number.isFinite(previous.resetAt)))
      throw new Error(unavailable);
    const state: State = previous ? structuredClone(previous) : { slots: [], resetAt: 0 };
    const now = Date.now();
    normalizeImageQuotaState(state, now);
    const result = fn(state, now);
    if (JSON.stringify(previous) === JSON.stringify(state)) return result;
    const ok = supabase
      ? (await send({ ...params, p_previous: previous, p_next: state })) === true
      : (await send(["EVAL", cas, 1, key, raw ?? "", JSON.stringify(state)])).result === 1;
    if (ok) return result;
  }
  throw new Error(unavailable);
}
async function mutate<T>(store:Store,actor: string, kind: Kind, fn: (s: State, now: number) => T): Promise<T> {
  if(store==="local")return mutateLocalImageQuota(actor,kind,fn);
  if (store!=="postgres")
    return mutateRemote(actor, kind, fn).catch(() => {
      throw new Error(unavailable);
    });
  await init();
  const c = await getPostgresPool().connect();
  try {
    await c.query("BEGIN");
    await c.query("INSERT INTO igseek_image_quota_v2(actor,kind) VALUES($1,$2) ON CONFLICT DO NOTHING", [
      actor,
      kind,
    ]);
    const q = await c.query(
      "SELECT state, (EXTRACT(EPOCH FROM clock_timestamp())*1000)::bigint AS now FROM igseek_image_quota_v2 WHERE actor=$1 AND kind=$2 FOR UPDATE",
      [actor, kind],
    );
    const now = Number(q.rows[0].now);
    const s = q.rows[0].state as State;
    normalizeImageQuotaState(s, now);
    const result = fn(s, now);
    await c.query("UPDATE igseek_image_quota_v2 SET state=$3 WHERE actor=$1 AND kind=$2", [
      actor,
      kind,
      JSON.stringify(s),
    ]);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
export async function reserveImageSlot(actor:string,kind:Kind):Promise<ImageReservation>{
  try{
    const store=remoteStore();
    // Discard process-local handles only after their rolling slot would expire.
    for(const [id,r] of reservations)if(r.at<=Date.now()-IMAGE_WINDOW_MS)reservations.delete(id);
    const result=await mutate(store,actor,kind,(s,now)=>{
      const allowed=s.slots.length<limitFor(kind),id=allowed?crypto.randomUUID():null;
      if(id)s.slots.push({id,at:now});
      return quotaState(s,kind,now,id,allowed);
    });
    if(result.id)reservations.set(result.id,{actor,kind,store,at:Date.now()});
    return result;
  }catch{throw new Error(unavailable);}
}
export async function refundImageSlot(actor:string,kind:Kind,id:string):Promise<void>{
  const r=reservations.get(id);
  if(!r||r.actor!==actor||r.kind!==kind)return;
  // Only reservations from an unfinished operation are refundable; never
  // refund a completed receipt or another account's slot. Cancel the handle
  // before making the CAS so an ambiguous network failure cannot be retried.
  reservations.delete(id);
  if(remoteStore()!==r.store)throw new Error(unavailable);
  await mutate(r.store,actor,kind,(s,now)=>{
    s.slots=s.slots.filter(x=>x.id!==id);
    normalizeImageQuotaState(s,now);
  });
}
/** Convert a held reservation into a successful generation timestamp
 * immediately before emitting verified provider bytes. The same slot ID is
 * retained, so no additional allowance is consumed and CAS protects peers. */
export async function finalizeImageSlot(actor:string,kind:Kind,id:string):Promise<ImageReservation>{
  const r=reservations.get(id);
  if(!r||r.actor!==actor||r.kind!==kind||remoteStore()!==r.store)throw new Error(unavailable);
  try{
    return await mutate(r.store,actor,kind,(s,now)=>{
      const slot=s.slots.find(x=>x.id===id);
      if(!slot)throw new Error(unavailable);
      slot.at=now;
      return quotaState(s,kind,now,id,true);
    });
  }catch{throw new Error(unavailable);}
}
export function completeImageSlot(id:string|null){
  if(id)reservations.delete(id);
}
