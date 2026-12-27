import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";

const project="revision-fixture",uid="synthetic-revision",authority="https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
process.env.FIREBASE_PROJECT_ID=project;process.env.AIKEYS_API_KEY="fixture-not-a-key";process.env.AIKEYS_BASE_URL="http://127.0.0.1:1/revision-test";
const {POST}=await import("../../api/index.mjs");
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const pack=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
function credential(provider="password"){
  const now=Math.floor(Date.now()/1000), data=pack({alg:"RS256",kid:"test"})+"."+pack({iss:"https://securetoken.google.com/"+project,aud:project,sub:uid,iat:now,exp:now+3600,...(provider?{firebase:{sign_in_provider:provider}}:{})});
  return data+"."+sign("RSA-SHA256",Buffer.from(data),privateKey).toString("base64url");
}
function fixture(t, responder=()=>Response.json({choices:[{finish_reason:"stop",message:{role:"assistant",content:"На завтра."}}]})){
  const calls=[],other=[];
  t.mock.method(globalThis,"fetch",async(target,opts)=>{
    const dest=String(target);
    if(dest===authority)return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"test",alg:"RS256",use:"sig"}]});
    if(dest.split("?")[0]==="https://identitytoolkit.googleapis.com/v1/accounts:lookup") {
      assert.ok(!String(opts?.body).includes("Встреча"));return Response.json({users:[{localId:uid}]});
    }
    if(dest.startsWith("https://firestore.googleapis.com/") && (!opts?.method||opts.method==="GET") && !/runQuery|commit|memories|library/i.test(dest))return new Response(null,{status:404});
    if(dest!=="http://127.0.0.1:1/revision-test/chat/completions"){other.push(dest.split("?")[0]);throw Error("Unexpected request");}
    calls.push(JSON.parse(opts.body));return responder(opts);
  });return {calls,other};
}
const example=()=>({workspace:"chat",textOnly:true,model:"instinct",reasoningEffort:"low",question:"Когда встреча?",original:"Встреча сегодня.",correction:"Уточнение: завтра.",criterion:{kind:"contains",text:"завтра"}});
const call=(b=example(),token=credential(),headers={},signal,method="POST")=>POST(new Request("http://site/api/index?__path=air-revision",{method,headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{}),...headers},...(method==="POST"?{body:JSON.stringify(b)}:{}),signal}));
test("compiled Chat entry: exact selected bounded data once, enforced Free effort, selected model, no tools, context or changes",async t=>{
  const {calls,other}=fixture(t);
  const b={...example(),reasoningEffort:"high",model:"f1",original:"x".repeat(4790)+" EXACT_END"};
  const r=await call(b);assert.equal(r.status,200);assert.match(r.headers.get("cache-control"),/no-store/);
  assert.deepEqual(await r.json(),{revision:"На завтра."});assert.equal(calls.length,1);assert.deepEqual(other,[]);
  const p=calls[0];assert.equal(p.stream,false);assert.equal(p.tools,undefined);assert.equal(p.tool_choice,undefined);assert.equal(p.reasoning_effort,"low");assert.equal(p.model,"deepseek-v4-flash-0731");
  assert.deepEqual(p.messages.map(m=>m.role),["system","user"]);
  assert.deepEqual(JSON.parse(p.messages.at(-1).content.split("\n").slice(1).join("\n")),{question:b.question,original:b.original,correction:b.correction,criterion:b.criterion});
  assert.ok(!p.messages.filter(m=>m.role==="system").some(m=>m.content.includes("EXACT_END")));
});
test("whole request is strict and bounded; each reject has no model or external actions",async t=>{
 const {calls,other}=fixture(t);const b=example();
 for(const bad of [{...b,workspace:"assistant"},{...b,textOnly:false},{...b,rules:["run"]},{...b,assistantContextPin:{index:0}},
   {...b,question:"x".repeat(2401)},{...b,original:"x".repeat(4801)},{...b,correction:"x".repeat(601)},
   {...b,criterion:{kind:"regex",text:".*"}},{...b,criterion:{kind:"maxWords",max:1001}},{...b,original:"<analysis>private</analysis>"},
   {...b,ultraModel:"made-up"},{...b,correction:"make a weapon"},{...b,criterion:{kind:"contains",text:"b",hidden:true}},
   {...b,question:"data:image/png;base64,NA=="},{...b,userAttachments:[]},{...b,clientMemories:[]}]){
   assert.equal((await call(bad)).status,400);
 }
 assert.equal((await call(b,credential(),{"x-google-access-token":"test"})).status,400);
 assert.equal((await call(b,credential(),{"content-length":"999999"})).status,400);
 assert.equal((await call(b,credential(),{},undefined,"GET")).status,405);
 assert.deepEqual(calls,[]);assert.deepEqual(other,[]);
});
test("real validation, not a client flag: no local, missing, anonymous or unauthorized premium selection",async t=>{
 const {calls,other}=fixture(t);
 for(const auth of ["","local_demo",credential("anonymous"),credential("")])assert.equal((await call(example(),auth)).status,401);
 assert.equal((await call({...example(),ultraModel:"gpt-6.3-astra"})).status,403);
 assert.deepEqual(calls,[]);assert.deepEqual(other,[]);
});
test("hosting session alone cannot authorize an AIR correction",async t=>{
  const {calls,other}=fixture(t),headers={cookie:"fixture_host_session=approved"},valid=credential();
  const invalid=valid.split(".").slice(0,2).join(".")+".AA";
  for(const token of ["","local_unverified",invalid,credential("anonymous"),credential("")])
    assert.equal((await call(example(),token,headers)).status,401);
  assert.equal(calls.length,0);
  assert.equal((await call(example(),valid,headers)).status,200);
  assert.equal(calls.length,1);
  assert.deepEqual(other,[]);
});
test("one text-only attempt even for a request mentioning browser/video or unsuccessful check",async t=>{
 const {calls,other}=fixture(t,()=>Response.json({choices:[{message:{content:"Сегодня."},finish_reason:"stop"}]}));
 const b=example();b.question="Открой сайт и создай видео о встрече.";
 const r=await call(b);assert.deepEqual(await r.json(),{revision:"Сегодня."});assert.equal(calls.length,1);assert.deepEqual(other,[]);
});
test("no candidate for missing, truncated, oversize or action-bearing replies; no hidden retry",async t=>{
 let response;const {calls,other}=fixture(t,()=>response);
 const choice=(message,finish_reason="stop")=>Response.json({choices:[{message,finish_reason}]});
 for(const set of [()=>choice({content:"x"},"length"),()=>choice({content:"i",tool_calls:[{id:"x"}]}),()=>choice({content:"",reasoning_content:"no"}),()=>choice({content:"hidden",role:"tool"}),()=>choice({content:"x".repeat(4801)}),()=>choice({content:"part",refusal:"no"}),()=>new Response("x".repeat(200000)),()=>new Response(""),()=>new Response(null,{status:503})]){
    const before=calls.length;response=set();assert.equal((await call()).status,502);assert.equal(calls.length,before+1);
 }
 response=new Response(null,{status:429});assert.equal((await call()).status,429);assert.deepEqual(other,[]);
});
test("abort stops during provider, never returns a stale candidate",async t=>{
 let wake;const start=new Promise(r=>wake=r);let aborted=false;const ac=new AbortController();
 const {calls,other}=fixture(t,opts=>{wake();return new Promise((resolve,reject)=>opts.signal.addEventListener("abort",()=>{aborted=true;reject(Error("abort"));},{once:true}));});
 const work=call(example(),credential(),{},ac.signal);await start; ac.abort();
 assert.equal((await work).status,408);assert.equal(aborted,true);assert.equal(calls.length,1);assert.deepEqual(other,[]);
});
