import { test } from "node:test";
import assert from "node:assert/strict";
import { meterAction, actionMeterErrorResponse, ACTION_LIMIT_MS, type MeterInput, type MeterRpc } from "../src/lib/action-meter.ts";

const day=new Date().toISOString().slice(0,10);
const resetAt=new Date(Date.parse(day+"T00:00:00Z")+86_400_000).toISOString();
const reserve=(held:number, remaining=held) => ({state:"reserved",limitMs:600_000,remainingMs:remaining,heldMs:held,
  day,resetAt,workDeadline:new Date(Date.now()+held+10_000).toISOString()});
const finish=(remaining:number) => ({state:"done",day,resetAt,limitMs:600_000,remainingMs:remaining});
const delay=(ms:number) => new Promise(resolve=>setTimeout(resolve,ms));
const ordinary=()=>new AbortController().signal;
test("meter measures work only, preserves plan response, excludes storage latency",async()=>{
  const seen:MeterInput[]=[];
  const rpc:MeterRpc=async a=>{
    seen.push(a);await delay(60);
    return a.p_op==="reserve"?reserve(35000,600_000):finish(600000-a.p_elapsed_ms!);
  };
  const out=await meterAction("verified-uid","free",ordinary(),rpc, async()=>{await delay(5);return {op:"answer"};});
  assert.deepEqual(out.value,{op:"answer"});
  assert.equal(out.headers["x-igseek-action-limit-seconds"],"600");
  assert.equal(out.headers["x-igseek-action-reset-at"],resetAt);
  assert.equal(seen.length,2);assert.equal(seen[0].p_elapsed_ms,null);
  assert.equal(seen[0].p_lease,seen[1].p_lease);assert.equal(seen[1].p_day,day);
  assert.ok(seen[1].p_elapsed_ms!>=1 && seen[1].p_elapsed_ms!<60);
});
test("daily cap cuts short running model and returns quota-specific 429 with UTC reset", async()=>{
  const a:MeterInput[]=[]; let aborted=false;
  await assert.rejects(meterAction("uid","free",ordinary(),async x=>{
    a.push(x);return x.p_op==="reserve"?reserve(15):finish(0);
  },async signal=>{ await new Promise(resolve=>{signal.addEventListener("abort",()=>{aborted=true;resolve(null);});
    setTimeout(resolve,50);});}),err=>{
      const r=actionMeterErrorResponse(err);return r?.status===429 && r.headers.has("retry-after");
    });
  assert.equal(aborted,true);assert.ok(a[1].p_elapsed_ms!>0 && a[1].p_elapsed_ms!<=15);
});
test("parent cancellation and upstream errors settle then rethrow",async()=>{
  for(const kind of ["cancel","provider"]){
    const c=new AbortController();let charged:number|null=null;
    const err=Error(kind);
    await assert.rejects(meterAction("uid","free",c.signal,async a=>{
      if(a.p_op==="reserve")return reserve(1000);
      charged=a.p_elapsed_ms;return finish(1000-charged!);
    },async()=>{await delay(4);if(kind==="cancel")c.abort(err);throw err;}),err);
    assert.ok(charged!==null&&charged>0);
  }
});
test("storage failure or corrupt response fails closed; lost settlement never returns proposal",async()=>{
  for (const phase of ["reserve","bad","lost","finish"]) {
    let dispatches=0;
    await assert.rejects(meterAction("uid","free",ordinary(),async a=>{
      if(phase===a.p_op)throw Error("offline");
      if (a.p_op==="reserve")return phase==="bad"?{state:"reserved"}:reserve(1000);
      return {...finish(1000),state:"lost"};
    },async()=>++dispatches),err=>actionMeterErrorResponse(err)?.status===503);
    assert.equal(dispatches,["lost","finish"].includes(phase)?1:0);
  }
});
test("exhausted or concurrent call never dispatches, Pro upgrade does not reset account usage",async()=>{
  for (const [state,status] of [["exhausted",429],["retry",409]] as const) {
    await assert.rejects(meterAction("uid","pro",ordinary(),async a=>{
      assert.equal(a.p_tier,"pro");
      return {day,resetAt,state,retryMs:1000,limitMs:ACTION_LIMIT_MS.pro};
    },async()=>assert.fail("should not dispatch")),err=>actionMeterErrorResponse(err)?.status===status);
  }
});
test("verified Ultra has no daily counter or storage dependency; caller abort prevents work",async()=>{
  const bad=async()=>{throw Error("must not access meter")};
  assert.deepEqual(await meterAction("uid","ultra",ordinary(),bad,async()=>123),
    {value:123,headers:{"x-igseek-action-tier":"ultra"}});
  const aborted=AbortSignal.abort();
  await assert.rejects(meterAction("uid","ultra",aborted,bad,bad),{name:"AbortError"});
});
