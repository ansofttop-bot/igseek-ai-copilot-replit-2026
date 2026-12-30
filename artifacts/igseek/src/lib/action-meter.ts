// Server side only. No duration, plan, UTC day or lease ID from phone input is trusted.
import { bounded } from "./isolated-text-http.ts";

export type ActionTier = "free" | "pro" | "ultra";
type Limited = Exclude<ActionTier,"ultra">;
export const ACTION_LIMIT_MS = {free:600_000, pro:10_800_000} as const;
const MAX_CALL = 35_000;
export type MeterInput = {
  p_op:"reserve"|"finish"; p_actor:string; p_tier:Limited; p_lease:string;
  p_day:string|null; p_elapsed_ms:number|null;
};
export type MeterRpc = (input:MeterInput)=>Promise<unknown>;

class ActionMeterError extends Error {
  response:Response;
  constructor(status:number, code:string, info:Record<string,unknown>={}, retryMs?:number) {
    super(code);
    const headers = new Headers({"cache-control":"private, no-store"});
    if (retryMs !== undefined) headers.set("retry-after",String(Math.max(1,Math.ceil(retryMs/1000))));
    this.response = Response.json({code,...info},{status,headers});
  }
}
export function actionMeterErrorResponse(err:unknown):Response|null {
  return err instanceof ActionMeterError ? err.response : null;
}
const down = () => new ActionMeterError(503,"action_quota_unavailable");
const int = (v:unknown, lo:number, hi:number):v is number => typeof v==="number" && Number.isSafeInteger(v) && v>=lo && v<=hi;

function snapshot(value:unknown, tier:Limited) {
  if (typeof value !== "object" || !value) throw down();
  const v=value as Record<string,unknown>;
  if (v.limitMs!==ACTION_LIMIT_MS[tier] || typeof v.day!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.day) ||
      typeof v.resetAt!=="string" || !Number.isFinite(Date.parse(v.resetAt)) ||
      Date.parse(v.resetAt)!==Date.parse(v.day+"T00:00:00.000Z")+86_400_000)
    throw down();
  return {v, day:v.day, resetAt:new Date(v.resetAt).toISOString()};
}
function exhausted(tier:Limited, resetAt:string) {
  return new ActionMeterError(429,"action_daily_quota_exhausted",{
    tier, limitSeconds:ACTION_LIMIT_MS[tier]/1000, resetAt
  },Date.parse(resetAt)-Date.now());
}
export async function meterAction<T>(actor:string, tier:ActionTier, parent:AbortSignal,
  rpc:MeterRpc, work:(active:AbortSignal)=>Promise<T>):Promise<{value:T;headers:Record<string,string>}> {
  parent.throwIfAborted();
  const headers:Record<string,string>={"x-igseek-action-tier":tier};
  if(tier==="ultra") return {value:await bounded(work(parent),parent),headers};
  const lease=crypto.randomUUID();
  const call = (op:MeterInput["p_op"],day:string|null,elapsed:number|null) =>
    rpc({p_op:op,p_actor:actor,p_tier:tier,p_lease:lease,p_day:day,p_elapsed_ms:elapsed}).catch(()=>{throw down();});
  const {v,day,resetAt}=snapshot(await call("reserve",null,null),tier);
  if(v.state==="retry" && int(v.retryMs,1,55_000))
    throw new ActionMeterError(409,"action_step_in_progress",{},v.retryMs);
  if(v.state==="exhausted") throw exhausted(tier,resetAt);
  if(v.state!=="reserved" || !int(v.heldMs,1,MAX_CALL) || !int(v.remainingMs,v.heldMs,ACTION_LIMIT_MS[tier]) ||
     typeof v.workDeadline!=="string" || !Number.isFinite(Date.parse(v.workDeadline))) throw down();
  const held=v.heldMs;
  // Do not bill time spent authenticating, obtaining a database lock, waiting for
  // a review, delivering an earlier response, or recording this settlement.
  const budget=Math.min(held,Date.parse(v.workDeadline)-Date.now());
  const clock=AbortSignal.timeout(Math.max(0,budget));
  const active=AbortSignal.any([parent,clock]);
  let start:number|undefined;
  let elapsed=0;
  let timedOut=false;
  let value:T|undefined;
  let failure:{err:unknown}|undefined;
  try {
    active.throwIfAborted();
    if(budget<=0) throw new DOMException("Action lease expired","TimeoutError");
    start=performance.now();
    value=await bounded(work(active),active);
    active.throwIfAborted();
  } catch(err) { failure={err}; }
  finally {
    if(start!==undefined) {
      const ms=Math.max(0,performance.now()-start);
      elapsed=Math.min(held,Math.ceil(ms));
      // A stalled event loop can resume work before a due timer callback runs.
      timedOut=ms>budget;
      if(timedOut && !failure) failure={err:new DOMException("Action budget exceeded","TimeoutError")};
    }
  }
  // Even an aborted / failed provider request consumed its measured running time.
  // Never run settlement with the cancelled request signal. No response containing
  // a proposal can be exposed if the meter is down or the lease was reclaimed.
  const done=snapshot(await call("finish",day,elapsed),tier);
  if(done.day!==day || done.v.state!=="done" || !int(done.v.remainingMs,0,ACTION_LIMIT_MS[tier])) throw down();
  if (failure) {
    if(!parent.aborted && (clock.aborted || timedOut) && done.v.remainingMs===0) throw exhausted(tier,resetAt);
    if(!parent.aborted && (clock.aborted || timedOut || budget<=0))
      throw new ActionMeterError(504,"action_step_timeout");
    throw failure.err;
  }
  headers["x-igseek-action-limit-seconds"]=String(ACTION_LIMIT_MS[tier]/1000);
  headers["x-igseek-action-remaining-seconds"]=String(Math.ceil(done.v.remainingMs/1000));
  headers["x-igseek-action-reset-at"]=resetAt;
  return {value:value as T,headers};
}
