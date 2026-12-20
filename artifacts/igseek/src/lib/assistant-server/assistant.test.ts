import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { getFirebaseProjectId } from "../auth-server";
import { signSubscriptionProof } from "../subscription-server";
import { getPostgresPool } from "../../db/postgres";
import { StepSchema, type AssistantPlan } from "../assistant-contract";
import { handleAssistantRequest } from "./index";
import { aiJson, buildPlan, calendarConflicts, collectSources, newPlan } from "./intelligence";
import { executePlan, savePlan } from "./execution";
import { AssistantError, decrypt, encrypt, initStore, localClock, read, write } from "./store";
import { deliverToDevices, savePush } from "./background";
import { finishGoogle } from "./google";
import { z } from "zod";

const prefix=`assistant-test-${randomUUID()}`;
const owner=`${prefix}-pro`,other=`${prefix}-other`;
const originalFetch=globalThis.fetch;
const {publicKey,privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const jwk={...publicKey.export({format:"jwk"}),kid:"assistant-tests",alg:"RS256",use:"sig"};
const now=Math.floor(Date.now()/1000),project=getFirebaseProjectId();
function jwt(uid=owner) {
  const header=Buffer.from(JSON.stringify({alg:"RS256",kid:"assistant-tests"})).toString("base64url");
  const body=Buffer.from(JSON.stringify({sub:uid,aud:project,iss:`https://securetoken.google.com/${project}`,iat:now,exp:now+3600,email:"assistant-test@example.invalid",email_verified:true})).toString("base64url");
  return `${header}.${body}.${sign("RSA-SHA256",Buffer.from(`${header}.${body}`),privateKey).toString("base64url")}`;
}
const proof=signSubscriptionProof({uid:owner,plan:"pro",txnId:"test-only",startedAt:Date.now()-1000,expiresAt:Date.now()+3600000,durationDays:1});
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json"}});
function mock(handler?:(url:string,init?:RequestInit)=>Response|Promise<Response>|undefined) {
  globalThis.fetch=async(input,init)=>{
    const url=String(input);
    if(url.includes("service_accounts/v1/jwk/securetoken")) return response({keys:[jwk]});
    const result=await handler?.(url,init);
    if(result) return result;
    // Never let a test perform real third-party writes or read real email.
    return response({error:"test network blocked"},404);
  };
}
async function api(action:string,data:unknown={},options:{uid?:string;proof?:string;google?:string}={}) {
  const headers:Record<string,string>={"content-type":"application/json",authorization:`Bearer ${jwt(options.uid)}`,"x-igseek-sub-proof":options.proof??proof};
  if(options.google) headers["x-google-access-token"]=options.google;
  return handleAssistantRequest(new Request("https://example.invalid/api/assistant",{method:"POST",headers,body:JSON.stringify({action,data})}));
}
after(async()=>{
  globalThis.fetch=originalFetch;
  await getPostgresPool().query("DELETE FROM igseek_assistant_records WHERE owner_id LIKE $1 OR (owner_id='oauth' AND data->>'owner' LIKE $1)",[`${prefix}%`]);
  await getPostgresPool().end();
});

test("auth: missing/forged credentials cannot reach the assistant",async()=>{
  mock();
  const res=await handleAssistantRequest(new Request("https://example.invalid/api/assistant",{method:"POST",body:'{"action":"status"}'}));
  assert.equal(res.status,401);
  const bad=await handleAssistantRequest(new Request("https://example.invalid/api/assistant",{method:"POST",headers:{authorization:"Bearer local_fake_token"},body:'{"action":"status"}'}));
  assert.equal(bad.status,401);
});
test("without storage a verified Pro user can connect and read Google but cannot execute plans",async()=>{
  const keys = ["SUPABASE_DB_URL","SUPABASE_POSTGRES_URL","POSTGRES_URL","POSTGRES_DATABASE_URL",
    "NEON_DATABASE_URL","POSTGRES_PRISMA_URL","POSTGRES_URL_NON_POOLING","DATABASE_URL",
    "DATABASE_URL_UNPOOLED","PG_CONNECTION_STRING","PGHOST"];
  const old = keys.map(k=>process.env[k]);
  try {
    keys.forEach(k=>delete process.env[k]);
    mock((url,init)=>{
      assert.equal(init?.method ?? "GET","GET");
      if(url.endsWith("/userinfo")) return response({verified_email:true,email:"assistant-test@example.invalid"});
      if(url.includes("/events?")) return response({items:[]});
      if(url.includes("/lists?")) return response({items:[]});
      if(url.includes("/messages?")) return response({messages:[{id:"mail"}]});
      if(url.includes("/messages/mail?")) return response({id:"mail",snippet:"Fixture",payload:{headers:[]}});
    });
    const status = (await (await api("status")).json()).data;
    assert.equal(status.isPro,true);
    assert.equal(status.storageReady,false);
    assert.equal(status.googleConnected,false);
    assert.equal(status.backgroundReady,false);
    assert.equal((await api("briefing")).status,401);
    const preview = await api("briefing",{timezone:"UTC"},{google:"fixture"});
    assert.equal(preview.status,200);
    assert.equal((await preview.json()).data.sources[0].id,"email:mail");
    const inbox = await api("inbox",{},{google:"fixture"});
    assert.equal((await inbox.json()).data.items[0].summary,"Fixture");
    assert.equal((await api("execute",{confirmed:true,planId:randomUUID()},{google:"fixture"})).status,503);
    mock(url=>url.endsWith("/userinfo")?response({verified_email:true,email:"someone-else@example.invalid"}):undefined);
    assert.equal((await api("inbox",{},{google:"fixture"})).status,403);
  } finally {
    keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});
  }
});
test("a public request cannot run scheduled briefings",async()=>{
  assert.equal((await handleAssistantRequest(new Request("https://example.invalid/api/assistant/cron"))).status,401);
});
test("status authenticates real signatures; forged Pro proof for another owner fails",async()=>{
  mock();
  const res=await api("status");
  assert.equal(res.status,200);
  const data=(await res.json()).data;
  assert.equal(data.isPro,true);
  assert.equal("proof" in data.settings,false);
  const res2=await api("execute",{planId:randomUUID(),confirmed:true},{uid:other,proof});
  assert.equal(res2.status,403);
});
test("timezone: local date and DST transitions are stable",()=>{
  assert.deepEqual(localClock("Europe/Moscow",new Date("2026-12-06T22:30:00Z")),{date:"2026-12-07",time:"01:30"});
  assert.equal(localClock("America/New_York",new Date("2026-03-08T06:59:00Z")).time,"01:59");
  assert.equal(localClock("America/New_York",new Date("2026-03-08T07:00:00Z")).time,"03:00");
  assert.throws(()=>localClock("not/a-zone"));
});
test("encrypted credentials are bound to their owner and detect tampering",()=>{
  const value=encrypt(owner,{refresh_token:"test-only"});
  assert.equal(value.includes("test-only"),false);
  assert.deepEqual(decrypt(owner,value),{refresh_token:"test-only"});
  assert.throws(()=>decrypt(other,value));
  const chunks=value.split(".");chunks[1]=Buffer.alloc(16).toString("base64url");
  assert.throws(()=>decrypt(owner,chunks.join(".")));
});
test("calendar conflicts use intervals and not AI guesses",()=>{
  const base={kind:"event" as const,title:"test",text:"",url:"https://calendar.google.com"};
  const result=calendarConflicts([{...base,id:"a",start:"2026-12-06T12:00:00+03:00",end:"2026-12-06T13:00:00+03:00"},{...base,id:"b",start:"2026-12-06T09:30:00Z",end:"2026-12-06T10:30:00Z"},{...base,id:"c",start:"2026-12-06T10:30:00Z",end:"2026-12-06T11:30:00Z"}]);
  assert.deepEqual(result,[{first:"a",second:"b"}]);
});
test("settings: invalid timezone rejected and responses do not leak subscription proof",async()=>{
  mock();
  const bad=await api("settings",{enabled:true,time:"08:30",timezone:"bad",style:"short"});
  assert.equal(bad.status,400);
  const good=await api("settings",{enabled:false,time:"08:30",timezone:"Europe/Moscow",style:"short"});
  assert.equal(good.status,200);
  const result=await good.json();assert.equal(JSON.stringify(result).includes(proof),false);
});
test("plans: owner isolation, server review and explicit confirmation",async()=>{
  mock();
  const p=await newPlan(owner,"review test",[{id:randomUUID(),kind:"task",title:"test"}]);
  const unauth=await api("execute",{planId:p.id,confirmed:false});
  assert.equal(unauth.status,409);
  await assert.rejects(()=>executePlan(other,"mock",p.id,"0".repeat(64)),e=>e instanceof AssistantError&&e.status===404);
  await assert.rejects(()=>executePlan(owner,"mock",p.id,"0".repeat(64)),e=>e instanceof AssistantError&&e.status===409);
});
test("plan validation rejects header injection, invalid dates and forward dependencies",async()=>{
  mock();
  const p=await newPlan(owner,"invalid",[{id:randomUUID(),kind:"email",title:"test",to:"user@example.invalid",body:"test"}]);
  await assert.rejects(()=>savePlan(owner,p.id,p.title,[{...p.steps[0],title:"test\r\nBcc:bad@example.invalid"}]));
  const q=await newPlan(owner,"date",[{id:randomUUID(),kind:"event",title:"test",start:"2026-12-06T12:00:00",end:"2026-12-06T13:00:00"}]);
  await assert.rejects(()=>savePlan(owner,q.id,q.title,q.steps));
  await assert.rejects(()=>newPlan(owner,"dependency",[{id:randomUUID(),kind:"task",title:"test",dependsOn:[randomUUID()]}]));
});
test("an execution must match the reviewed steps and receipts, including legacy saved plans", async () => {
  let creates = 0;
  mock((url, init) => {
    if (url.endsWith("/userinfo")) return response({verified_email:true, email:"assistant-test@example.invalid"});
    if (url.endsWith("/tasks")) {
      assert.equal(init?.method,"POST");
      assert.equal(JSON.parse(String(init?.body)).title,"Revised on another device");
      creates++; return response({id:"local-task"});
    }
  });
  const p = await newPlan(owner,"revision",[{id:randomUUID(),kind:"task",title:"Original"}]);
  const initial = await savePlan(owner,p.id,p.title,p.steps);
  assert.equal(initial.reviewed, true);
  assert.match(initial.reviewRevision!, /^[0-9a-f]{64}$/);
  const missing = await api("execute", { planId:p.id, confirmed:true });
  assert.equal(missing.status,409);
  // Simulate a previous release's record: no revision is stored in the database.
  const stored = await read<AssistantPlan>(owner,`plan:${p.id}`);
  assert.equal(stored?.reviewRevision, undefined);
  const fetched = (await (await api("status")).json()).data.plans.find((item:AssistantPlan) => item.id === p.id);
  assert.equal(fetched.reviewRevision, initial.reviewRevision);
  const edited = await savePlan(owner,p.id,p.title,[{...p.steps[0],title:"Revised on another device"}]);
  assert.notEqual(edited.reviewRevision, initial.reviewRevision);
  // Go through the HTTP handler as the UI does, not directly to the execution helper.
  const execute = (revision: string) => api("execute", { planId:p.id, confirmed:true, reviewRevision:revision }, { google:"fixture" });
  assert.equal((await execute(initial.reviewRevision!)).status,409);
  assert.equal(creates,0);
  const applied = await execute(edited.reviewRevision!);
  assert.equal(applied.status,200);
  const receipt = (await applied.json()).data;
  assert.equal(creates,1);
  assert.notEqual(receipt.reviewRevision, edited.reviewRevision);
  assert.equal((await execute(edited.reviewRevision!)).status,409);
  assert.equal(creates,1);
});
test("sequential execution persists results; retries skip successful writes",async()=>{
  let creates=0,patches=0;
  mock((url)=>{
    if(url.includes("/tasks/v1/lists/")&&url.endsWith("/tasks")) {creates++;return response({id:"task-result"});}
    if(url.includes("/calendar/v3/")) {patches++;return response({},patches===1?401:200);}
  });
  const p=await newPlan(owner,"retry",[
    {id:randomUUID(),kind:"task",title:"task"},
    {id:randomUUID(),kind:"event",title:"meeting",start:"2030-01-02T10:00:00+03:00",end:"2030-01-02T11:00:00+03:00"},
  ]);
  const saved=await savePlan(owner,p.id,p.title,p.steps);
  const result=await executePlan(owner,"mock",p.id,saved.reviewRevision!);
  assert.equal(result.results[p.steps[0].id].state,"done");
  assert.equal(result.results[p.steps[1].id].state,"failed");
  await executePlan(owner,"mock",p.id,result.reviewRevision!);
  assert.equal(creates,1);assert.equal(patches,2);
  assert.equal((await read<AssistantPlan>(owner,`plan:${p.id}`))!.results[p.steps[0].id].id,"task-result");
});
test("ambiguous email response is never automatically replayed, even after reload",async()=>{
  let sends=0;
  mock((url)=>{if(url.endsWith("/messages/send")) {sends++;throw new Error("connection lost");}});
  const p=await newPlan(owner,"send",[{id:randomUUID(),kind:"email",title:"test",to:"user@example.invalid",body:"test message"}]);
  const saved=await savePlan(owner,p.id,p.title,p.steps);
  const first=await executePlan(owner,"mock",p.id,saved.reviewRevision!);
  assert.equal(first.results[p.steps[0].id].state,"uncertain");
  await executePlan(owner,"mock",p.id,first.reviewRevision!);
  assert.equal(sends,1);
  await assert.rejects(()=>savePlan(owner,p.id,"changed",p.steps));
});
test("parallel clicks cannot execute a plan twice",async()=>{
  let sends=0;
  mock(async(url)=>{if(url.endsWith("/messages/send")){sends++;await new Promise(r=>setTimeout(r,40));return response({id:"email-result"});}});
  const p=await newPlan(owner,"parallel",[{id:randomUUID(),kind:"email",title:"test",to:"user@example.invalid",body:"test"}]);
  const saved=await savePlan(owner,p.id,p.title,p.steps);
  await Promise.allSettled([executePlan(owner,"mock",p.id,saved.reviewRevision!),executePlan(owner,"mock",p.id,saved.reviewRevision!)]);
  assert.equal(sends,1);
});
test("missing KeyVault24 key fails clearly, never returns a fabricated result",async()=>{
  mock(); await initStore();
  // The test process only; no workspace secret is modified.
  const previous=process.env.KEYVAULT24_API_KEY, previousAlias=process.env.AIKEYS_API_KEY;delete process.env.KEYVAULT24_API_KEY;delete process.env.AIKEYS_API_KEY;
  try {await assert.rejects(()=>aiJson(owner,"test",{},z.object({body:z.string()})),e=>e instanceof AssistantError && e.status===503 && e.message.includes("KEYVAULT24_API_KEY"));}
  finally {if(previous!==undefined) process.env.KEYVAULT24_API_KEY=previous; if(previousAlias!==undefined) process.env.AIKEYS_API_KEY=previousAlias;}
});
test("KeyVault24 JSON requests omit unsupported response_format and still validate the result",async()=>{
  const previous=process.env.KEYVAULT24_API_KEY;
  process.env.KEYVAULT24_API_KEY="unit-test-only";
  let called=false;
  mock((url,init)=>{
    if(url.includes("/chat/completions")) {
      const body=JSON.parse(String(init?.body));
      assert.equal("response_format" in body,false);
      called=true;
      return response({choices:[{message:{content:'{"body":"validated"}'}}]});
    }
  });
  try {
    const result=await aiJson(owner,"Return body",{},z.object({body:z.string()}));
    assert.equal(called,true);
    assert.equal(result.body,"validated");
  } finally {
    if(previous!==undefined) process.env.KEYVAULT24_API_KEY=previous; else delete process.env.KEYVAULT24_API_KEY;
  }
});
test("Google collection surfaces partial errors instead of presenting failed services as empty",async()=>{
  mock(url=>{
    if(url.includes("/calendar/v3/")) return response({items:[]});
    if(url.includes("/tasks/v1/")) return response({},403);
    if(url.includes("/gmail/v1/")) return response({},401);
  });
  const result=await collectSources("mock","Europe/Moscow");
  assert.equal(result.sources.length,0);
  assert.equal(result.warnings.length,2);
});
test("push endpoint validation rejects internal and arbitrary network addresses",async()=>{
  await assert.rejects(()=>savePush(owner,{endpoint:"https://127.0.0.1/secret",keys:{p256dh:"a".repeat(60),auth:"b".repeat(20)}}),e=>e instanceof AssistantError&&e.status===400);
  await assert.rejects(()=>savePush(owner,{endpoint:"https://evil.invalid/",keys:{p256dh:"a".repeat(60),auth:"b".repeat(20)}}));
});
test("OAuth state is expiring and consumed exactly once",async()=>{
  mock();
  const state=randomUUID(),hash=createHash("sha256").update(state).digest("hex");
  await write("oauth",hash,"oauth",{owner,expires:Date.now()-1000});
  await assert.rejects(()=>finishGoogle(new URL(`https://example.invalid/api/assistant/oauth/callback?state=${state}&code=test`)),e=>e instanceof AssistantError&&e.status===400);
  assert.equal(await read("oauth",hash),null);
});

test("status and tier remain readable without Postgres, writes fail closed",async()=>{
  mock();
  const url=process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const free=await api("status",{}, {uid:other,proof:""});
    assert.equal(free.status,200);
    const freeData=(await free.json()).data;
    assert.equal(freeData.isPro,false);
    assert.equal(freeData.storageReady,false);
    const pro=await api("status");
    const status=(await pro.json()).data;
    assert.equal(status.isPro,true);
    assert.equal(status.storageReady,false);
    assert.equal(status.backgroundReady,false);
    assert.equal((await api("execute",{confirmed:true})).status,503);
    assert.equal((await api("briefing",{},{uid:other,proof:""})).status,403);
  } finally { if(url)process.env.DATABASE_URL=url; }
});

test("a new signed proof overrides a previously cached free tier",async()=>{
  mock();
  const uid=prefix+"-upgraded";
  const first=await api("status",{}, {uid,proof:""});
  assert.equal((await first.json()).data.isPro,false);
  const proof=signSubscriptionProof({uid,plan:"pro",txnId:"test-upgrade",startedAt:Date.now()-1000,expiresAt:Date.now()+3600000,durationDays:1});
  const upgraded=await api("status",{}, {uid,proof});
  assert.equal((await upgraded.json()).data.isPro,true);
});


test("Web Push keeps the phone when a second browser subscribes and drops only expired endpoints", async () => {
  const uid = prefix + "-devices";
  const phone = { endpoint: "https://fcm.googleapis.com/phone", keys: { p256dh: "a".repeat(60), auth: "b".repeat(20) } };
  const laptop = { ...phone, endpoint: "https://updates.push.services.mozilla.com/laptop" };
  await write(uid, "push", "credential", { value: encrypt(uid, phone) });
  await savePush(uid, laptop);
  await savePush(uid, laptop);
  const sent: string[] = [];
  await deliverToDevices(uid, async device => {
    sent.push(device.endpoint);
    if (device.endpoint === laptop.endpoint) throw { statusCode: 410 };
  });
  assert.deepEqual(sent.sort(), [phone.endpoint, laptop.endpoint].sort());
  await assert.rejects(deliverToDevices(uid, async () => { throw { statusCode: 503 }; }), AssistantError);
  const remaining: string[] = [];
  await deliverToDevices(uid, async device => remaining.push(device.endpoint));
  assert.deepEqual(remaining, [phone.endpoint]);
  await assert.rejects(deliverToDevices(uid, async () => { throw { statusCode: 404 }; }), AssistantError);
  assert.equal(await read(uid, "push"), null);
});
