import assert from "node:assert/strict";
import test from "node:test";
import {createLocalToolQuotaStore,createToolRunQuota,FREE_WORKSPACE_WINDOW_MS,SUBAGENT_LEASE_MS} from "../src/lib/tool-run-quota-server.ts";
const user={id:"test-uid",isJwt:true,signInProvider:"password"};
const req=()=>new Request("https://example.invalid/api/chat");
test("Free Engine and Flow separately enforce 4 rolling launches, then reset",async()=>{
  let now=1_000_000;
  const store=createLocalToolQuotaStore(()=>now),quota=createToolRunQuota(()=>store);
  const admit=(scope:"engine"|"flow")=>quota.checkRunQuota(req(),user,"free",scope);
  for(let i=0;i<4;i++){assert.equal(await admit("engine"),null);now+=1;}
  const rejected=await admit("engine");assert.equal(rejected?.status,429);
  assert.equal((await rejected!.json()).resetAt,1_000_000+FREE_WORKSPACE_WINDOW_MS);
  for(let i=0;i<4;i++)assert.equal(await admit("flow"),null);
  assert.equal((await admit("flow"))?.status,429);
  assert.equal(await quota.checkRunQuota(req(),user,"pro","engine"),null);
  assert.equal(await quota.checkRunQuota(req(),user,"ultra","flow"),null);
  now=1_000_000+FREE_WORKSPACE_WINDOW_MS;assert.equal(await admit("engine"),null);
  assert.equal(await quota.checkRunQuota(req(),{...user,id:"another"},"free","engine"),null);
});
test("concurrent free launches share one quota",async()=>{
  const store=createLocalToolQuotaStore(),q=createToolRunQuota(()=>store);
  const results=await Promise.all(Array.from({length:8},()=>q.checkRunQuota(req(),user,"free","engine")));
  assert.equal(results.filter(x=>x===null).length,4);assert.equal(results.filter(x=>x?.status===429).length,4);
});
test("subagent slots are shared across requests: Free 0, Pro 2, Ultra 6, release is idempotent",async()=>{
  let now=1_000_000; const store=createLocalToolQuotaStore(()=>now),q=createToolRunQuota(()=>store);
  assert.equal(await q.reserveSubagentSlot("a","free"),null);
  const first=await Promise.all(Array.from({length:7},()=>q.reserveSubagentSlot("a","pro")));assert.equal(first.filter(Boolean).length,2);
  const lease=first.find(Boolean)!;await lease.release();await lease.release();
  assert.ok(await q.reserveSubagentSlot("a","pro"));assert.equal(await q.reserveSubagentSlot("a","pro"),null);
  const ultra=await Promise.all(Array.from({length:8},()=>q.reserveSubagentSlot("b","ultra")));assert.equal(ultra.filter(Boolean).length,6);
  assert.ok(await q.reserveSubagentSlot("c","ultra"));
  now+=SUBAGENT_LEASE_MS;assert.ok(await q.reserveSubagentSlot("a","pro"));
});
test("missing durable storage refuses Free launch and subagent, paid runs remain available",async()=>{
  const q=createToolRunQuota(()=>{throw Error("DB unavailable");});
  assert.equal((await q.checkRunQuota(req(),user,"free","engine"))?.status,503);
  assert.equal(await q.checkRunQuota(req(),user,"pro","engine"),null);
  await assert.rejects(q.reserveSubagentSlot("a","pro"));
});
test("memory writer lock is distinct from other scopes and serializes per user",async()=>{
  let now=1_000_000;const store=createLocalToolQuotaStore(()=>now),q=createToolRunQuota(()=>store);
  const a=await q.reserveMemoryWriteSlot("same");assert.ok(a);assert.equal(await q.reserveMemoryWriteSlot("same"),null);
  assert.ok(await q.reserveMemoryWriteSlot("other"));assert.ok(await q.reserveSubagentSlot("same","pro"));
  await a!.release();assert.ok(await q.reserveMemoryWriteSlot("same"));now+=120000;assert.ok(await q.reserveMemoryWriteSlot("same"));
});
test("REST durable CAS isolates tool namespaces, rejects concurrent overuse, never touches image rows",async t=>{
  const saved=process.env;
  process.env={NODE_ENV:"production",VERCEL:"1",SUPABASE_URL:"https://quota.example.invalid",SUPABASE_SECRET_KEY:"test-only"};
  t.after(()=>{process.env=saved;});
  const rows=new Map<string,any>([["uid:test-uid|free",{slots:[{id:"old-image",at:Date.now()}],resetAt:1}]]);
  t.mock.method(globalThis,"fetch",async(input:URL|string,init:RequestInit)=>{
    assert.equal(String(input),"https://quota.example.invalid/rest/v1/rpc/igseek_image_quota_cas");
    const {p_actor,p_kind,p_previous,p_next}=JSON.parse(String(init.body));
    assert.match(p_actor,/^tool:v1:[0-9a-f]{64}$/);assert.match(p_kind,/^igseek-tool:(engine|flow|subagent|memory-write):v1$/);
    const key=p_actor+"|"+p_kind,before=rows.get(key)??null;
    if(p_next===undefined)return Response.json(structuredClone(before));
    if(JSON.stringify(before)!==JSON.stringify(p_previous))return Response.json(false);
    rows.set(key,structuredClone(p_next));return Response.json(true);
  });
  const a=createToolRunQuota(),b=createToolRunQuota();
  const result=await Promise.all(Array.from({length:8},(_,i)=>(i%2?a:b).checkRunQuota(req(),user,"free","engine")));
  assert.equal(result.filter(x=>x===null).length,4);
  assert.equal(result.filter(x=>x?.status===429).length,4);
  const leases=await Promise.all(Array.from({length:4},(_,i)=>(i%2?a:b).reserveSubagentSlot(user.id,"pro")));
  assert.equal(leases.filter(Boolean).length,2);
  assert.equal(rows.get("uid:test-uid|free").slots[0].id,"old-image");
});
