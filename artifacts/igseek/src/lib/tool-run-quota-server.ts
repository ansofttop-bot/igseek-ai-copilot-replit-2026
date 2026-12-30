import { createHash, randomUUID } from "node:crypto";
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import { getSupabaseRestConfig } from "./supabase-rest";
import { resolvePhotoQuotaActorKey } from "./photo-limits-server";

type Plan = "free" | "pro" | "ultra";
type Scope = "engine" | "flow" | "subagent" | "memory-write";
type Slot = { id: string; at: number };
type State = { slots: Slot[]; resetAt: number };
type Mutate = <T>(actor: string, scope: Scope, fn: (state: State, now: number) => T) => Promise<T>;
type Store = { mutate: Mutate };
export const FREE_WORKSPACE_LIMIT = 4;
export const FREE_WORKSPACE_WINDOW_MS = 12 * 60 * 60 * 1000;
// Vercel route maxDuration is 300s, while child work is bounded below that.
// A failed finalizer must not leave the account blocked indefinitely.
export const SUBAGENT_LEASE_MS = 5 * 60 * 1000;
export const MEMORY_WRITE_LEASE_MS = 2 * 60 * 1000;
const unavailable = "Tool quota storage is unavailable";
const empty = (): State => ({ slots: [], resetAt: 0 });
const bucket = (scope: Scope) => "igseek-tool:" + scope + ":v1";
const hashedActor = (actor: string) => "tool:v1:" + createHash("sha256").update(actor).digest("hex");

function validateState(raw: unknown): State {
  if (raw === null) return empty();
  if (!raw || typeof raw !== "object") throw Error(unavailable);
  const state = raw as State;
  if (!Array.isArray(state.slots) || !Number.isFinite(state.resetAt) ||
    state.slots.length > 50 || state.slots.some(s => !s || typeof s.id !== "string" ||
      !s.id || !Number.isFinite(s.at) || s.at < 0) || new Set(state.slots.map(s => s.id)).size !== state.slots.length)
    throw Error(unavailable);
  return structuredClone(state);
}
function prune(state: State, now: number, window: number) {
  state.slots = state.slots.filter(s => s.at > now - window).sort((a,b) => a.at - b.at);
  state.resetAt = state.slots.length ? state.slots[0].at + window : 0;
}
function claim(state: State, now: number, window: number, cap: number) {
  prune(state, now, window);
  if (state.slots.length >= cap) return { id: null, allowed: false, resetAt: state.slots[state.slots.length-cap].at + window };
  const id = randomUUID();
  state.slots.push({ id, at: now });
  prune(state, now, window);
  return { id, allowed: true, resetAt: state.slots.length >= cap ? state.resetAt : 0 };
}

// Shared database table and compare-and-swap function already deployed for photo quota.
// Disjoint actor/scope namespaces prevent collisions or access to existing photo rows.
// Never use a per-instance counter on Vercel or production, nor fall back after remote errors.
function supabaseStore(): Store | null {
  const cfg = getSupabaseRestConfig();
  if (!cfg) return null;
  const url = new URL(cfg.url + "/rest/v1/rpc/igseek_image_quota_cas");
  if (url.protocol !== "https:") throw Error(unavailable);
  async function send(body: unknown) {
    const r = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(6000),
      headers: { "content-type": "application/json", apikey: cfg!.key, authorization: "Bearer " + cfg!.key },
      body: JSON.stringify(body) });
    if (!r.ok) throw Error(unavailable);
    return r.json();
  }
  return { async mutate(actor,scope,fn) {
    const params = { p_actor: hashedActor(actor), p_kind: bucket(scope) };
    for(let i=0;i<12;i++){
      const before = await send(params);
      const next = validateState(before);
      const result = fn(next, Date.now());
      if (JSON.stringify(before)===JSON.stringify(next)) return result;
      const swapped=await send({...params,p_previous:before,p_next:next});
      if(swapped===true) return result;
      if(swapped!==false) throw Error(unavailable);
    }
    throw Error(unavailable);
  }};
}

let pgReady: Promise<unknown> | undefined;
function postgresStore(): Store {
  return { async mutate(actor,scope,fn){
    const pool=getPostgresPool();
    // Same schema as existing quota infrastructure. Existing rows are untouched.
    pgReady ??= pool.query("CREATE TABLE IF NOT EXISTS igseek_image_quota_v2 (actor text NOT NULL, kind text NOT NULL, state jsonb NOT NULL DEFAULT '{\"slots\":[],\"resetAt\":0}'::jsonb, PRIMARY KEY(actor,kind))").catch(error=>{pgReady=undefined;throw error;});
    await pgReady;
    const c=await pool.connect();
    const a=hashedActor(actor),kind=bucket(scope);
    try {
      await c.query("BEGIN");
      await c.query("INSERT INTO igseek_image_quota_v2(actor,kind) VALUES($1,$2) ON CONFLICT DO NOTHING",[a,kind]);
      const row=await c.query("SELECT state,(EXTRACT(EPOCH FROM clock_timestamp())*1000)::bigint AS now FROM igseek_image_quota_v2 WHERE actor=$1 AND kind=$2 FOR UPDATE",[a,kind]);
      const state=validateState(row.rows[0].state),now=Number(row.rows[0].now);
      if(!Number.isFinite(now))throw Error(unavailable);
      const res=fn(state,now);
      await c.query("UPDATE igseek_image_quota_v2 SET state=$3 WHERE actor=$1 AND kind=$2",[a,kind,JSON.stringify(state)]);
      await c.query("COMMIT");
      return res;
    } catch (e) { await c.query("ROLLBACK").catch(()=>{}); throw e; }
    finally { c.release(); }
  }};
}

/** Only for isolated test/development; production selection never reaches it. */
export function createLocalToolQuotaStore(now: ()=>number = Date.now): Store {
  const rows=new Map<string,State>();
  return {async mutate(actor,scope,fn){
    const key=hashedActor(actor)+":"+bucket(scope);
    const state=validateState(rows.get(key)??null);
    const result=fn(state,now());
    rows.set(key,state);
    return result;
  }};
}
const local=createLocalToolQuotaStore();
function selectedStore(): Store {
  if(isPostgresConfigured()) return postgresStore();
  const remote=supabaseStore();
  if(remote) return remote;
  if (process.env.VERCEL==="1" || process.env.NODE_ENV==="production" || process.env.AWS_LAMBDA_FUNCTION_NAME)
    throw Error(unavailable);
  return local;
}
function response(status:number,body:Record<string,unknown>){
  return Response.json(body,{status,headers:{"cache-control":"private, no-store"}});
}

/** Inject a store in tests; production callers cannot override it through HTTP. */
export function createToolRunQuota(storeForRequest:()=>Store = selectedStore) {
  return {
    async checkRunQuota(request:Request,user:{id:string;isJwt?:boolean;signInProvider?:string|null}|null|undefined,plan:Plan,scope:"engine"|"flow"):Promise<Response|null>{
      if(plan==="pro"||plan==="ultra") return null;
      const uid=user?.isJwt===true && user.signInProvider!=="anonymous" ? user.id : null;
      const actor=resolvePhotoQuotaActorKey(request,uid);
      try {
        const admitted=await storeForRequest().mutate(actor,scope,(s,now)=>claim(s,now,FREE_WORKSPACE_WINDOW_MS,FREE_WORKSPACE_LIMIT));
        return admitted.allowed?null:response(429,{error:"Free plan: 4 runs per 12 hours. / Free: 4 запуска за 12 часов.",code:"tool_run_quota_exceeded",scope,resetAt:admitted.resetAt,limit:FREE_WORKSPACE_LIMIT});
      } catch { return response(503,{error:"Unable to verify tool allowance. / Не удалось проверить лимит инструментов.",code:"tool_quota_unavailable"}); }
    },
    async reserveSubagentSlot(userId:string,tier:Plan):Promise<null|{release():Promise<void>}>{
      return reserveLease(userId,"subagent",tier==="ultra"?6:tier==="pro"?2:0,SUBAGENT_LEASE_MS,storeForRequest);
    },
    async reserveMemoryWriteSlot(userId:string):Promise<null|{release():Promise<void>}>{
      return reserveLease(userId,"memory-write",1,MEMORY_WRITE_LEASE_MS,storeForRequest);
    }
  };
}
async function reserveLease(userId:string,scope:Scope,cap:number,window:number,storeForRequest:()=>Store):Promise<null|{release():Promise<void>}>{
  if (!cap || typeof userId !== "string" || !userId.trim() || userId.length>256) return null;
  const store=storeForRequest(),actor="uid:"+userId.trim();
  const admitted=await store.mutate(actor,scope,(s,now)=>claim(s,now,window,cap));
  if(!admitted.id)return null;
  const id=admitted.id;
  let released=false;
  return {async release(){
    if(released)return;
    // Ambiguous release error does not allow re-execution; lease expires safely.
    released=true;
    await store.mutate(actor,scope,(s,now)=>{prune(s,now,window);s.slots=s.slots.filter(x=>x.id!==id);prune(s,now,window);});
  }};
}
export const {checkRunQuota,reserveSubagentSlot,reserveMemoryWriteSlot}=createToolRunQuota();
