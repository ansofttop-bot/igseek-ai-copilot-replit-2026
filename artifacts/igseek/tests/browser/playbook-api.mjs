import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign,createHmac} from "node:crypto";

const project="playbook-fixture",uid="synthetic-revision",authority="https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const signing="playbook-fixture-only-not-a-real-signing-key";
process.env.SUBSCRIPTION_SIGNING_SECRET=signing;process.env.FIREBASE_PROJECT_ID=project;process.env.AIKEYS_API_KEY="fixture-not-a-key";process.env.AIKEYS_BASE_URL="http://127.0.0.1:1/revision-test";
const {POST}=await import("../../api/index.mjs");
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const pack=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
function credential(provider="password",subject=uid){
  const now=Math.floor(Date.now()/1000), data=pack({alg:"RS256",kid:"test"})+"."+pack({iss:"https://securetoken.google.com/"+project,aud:project,sub:subject,iat:now,exp:now+3600,...(provider?{firebase:{sign_in_provider:provider}}:{})});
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
const example=(fields={inputLabel:"Notes",input:"Meeting at 10:00."})=>({workspace:"chat",textOnly:true,
  model:"instinct",reasoningEffort:"low",instruction:"Write a short announcement.",...fields});
const call=(b=example(),token=credential(),headers={},signal,method="POST")=>POST(new Request("http://site/api/index?__path=playbook-step",{method,headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{}),...headers},...(method==="POST"?{body:JSON.stringify(b)}:{}),signal}));
test("compiled entry sends the actual edit, no old draft, tools, hidden history, storage or duplicate calls",async t=>{
  const {calls,other}=fixture(t);
  const step1=example({inputLabel:"Notes",input:"X".repeat(3990)+" PRIVATE!"}),step2=example({previous:"Meeting at 11:00."});
  for(const b of [step1,step2]){
    const r=await call(b);assert.equal(r.status,200);assert.deepEqual(await r.json(),{output:"На завтра."});assert.match(r.headers.get("cache-control"),/no-store/);
  }
  assert.equal(calls.length,2);assert.deepEqual(other,[]);
  for(let i=0;i<2;i++){
    const p=calls[i],b=[step1,step2][i];assert.equal(p.stream,false);assert.equal(p.tools,undefined);assert.equal(p.tool_choice,undefined);
    assert.deepEqual(p.messages.map(m=>m.role),["system","system","user"]);
    assert.equal(p.messages[2].content,b.instruction+"\n\n"+JSON.stringify(i===0?{label:b.inputLabel,value:b.input}:{approvedPrevious:b.previous},null,2));
  }
  assert.ok(!JSON.stringify(calls[1]).includes("PRIVATE!"));
});
test("strict step shape; no original data alongside approved output, no account bypass or tools",async t=>{
 const {calls,other}=fixture(t),b=example();
 for(const bad of [{...b,previous:"edited"},{...b,textOnly:false},{...b,workspace:"assistant"},{...b,tier:"ultra"},
   {...b,messages:[]},{...b,tools:[]},{...b,steps:[]},{...b,input:"x".repeat(4001)},{...b,inputLabel:"x".repeat(81)},
   {...b,instruction:"x".repeat(601)},{...b,input:"data:image/png;base64,NA=="},example({previous:""}),
   {...b,ultraModel:"unknown model"}])assert.equal((await call(bad)).status,400);
 assert.equal((await call(b,credential(),{"x-google-access-token":"test"})).status,400);assert.equal((await call(b,credential(),{"content-length":"59999"})).status,400);
 assert.equal((await call(b,credential(),{},undefined,"GET")).status,405);
 for(const token of ["","local_unverified",credential("anonymous"),credential("")])assert.equal((await call(b,token)).status,401);
 assert.equal((await call({...b,ultraModel:"gpt-6.3-astra"})).status,403);
 assert.deepEqual(calls,[]);assert.deepEqual(other,[]);
});
test("a same-origin hosting session is not an authenticated app owner",async t=>{
  const {calls,other}=fixture(t),headers={cookie:"fixture_host_session=approved"},valid=credential();
  const invalid=valid.split(".").slice(0,2).join(".")+".AA";
  for(const token of ["","local_unverified",invalid,credential("anonymous"),credential("")])
    assert.equal((await call(example(),token,headers)).status,401);
  assert.equal(calls.length,0);
  assert.equal((await call(example(),valid,headers)).status,200);
  assert.equal(calls.length,1);
  assert.deepEqual(other,[]);
});
const proof=(sub)=>{
 const now=Date.now(),payload={v:1,uid:sub,plan:"ultra",startedAt:now-1000,expiresAt:now+3600000,durationDays:1,txnId:"synthetic"};
 const encoded=pack(payload);return encoded+"."+createHmac("sha256",signing).update(encoded).digest("base64url");
};
test("fixed synthetic premium credential keeps requested model; mismatched proof never grants it; no hidden premium self-heal",async t=>{
 const {calls,other}=fixture(t),token=credential("password","playbook-premium");
 const b={...example(),ultraModel:"gpt-6.3-astra",reasoningEffort:"high"};
 const deny=await call(b,token,{"x-igseek-sub-proof":proof("other-account")});assert.equal(deny.status,403);
 const ok=await call(b,token,{"x-igseek-sub-proof":proof("playbook-premium")});assert.equal(ok.status,200);
 assert.equal(calls.length,1);assert.equal(calls[0].model,"gpt-6.3-astra");assert.deepEqual(other,[]);
});
test("incomplete or nontext replies are not a result; never retry or act",async t=>{
 let row;const {calls,other}=fixture(t,()=>row);
 for(const choice of [{finish_reason:"length",message:{content:"partial"}},{finish_reason:"tool_calls",message:{content:"ignored"}},
   {finish_reason:"stop",message:{content:"ok",tool_calls:[{name:"x"}]}},{finish_reason:"stop",message:{content:"x".repeat(4001)}},
   {finish_reason:"stop",message:{content:"",reasoning_content:"not_ok"}}]){
   row=Response.json({choices:[choice]});assert.equal((await call()).status,502);
 }
 row=new Response(null,{status:429});assert.equal((await call()).status,429);assert.equal(calls.length,6);assert.deepEqual(other,[]);
});
test("abort stops during provider, never returns a stale row",async t=>{
 let wake;const start=new Promise(r=>wake=r),ac=new AbortController();let aborted=false;
 const {calls,other}=fixture(t,opts=>{wake();return new Promise((_resolve,reject)=>opts.signal.addEventListener("abort",()=>{aborted=true;reject(Error("abort"));},{once:true}));});
 const work=call(example(),credential(),{},ac.signal);await start; ac.abort();
 assert.equal((await work).status,408);assert.equal(aborted,true);assert.equal(calls.length,1);assert.deepEqual(other,[]);
});

test("explicit Free Low avoids plan storage even on outage; cannot be combined with a proof, override or paid effort",async t=>{
  const calls=[],unexpected=[];
  t.mock.method(globalThis,"fetch",async(target,opts)=>{
    const dest=String(target);
    if(dest===authority)return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"test",alg:"RS256",use:"sig"}]});
    if(dest==="http://127.0.0.1:1/revision-test/chat/completions"){
      calls.push(JSON.parse(opts.body));return Response.json({choices:[{finish_reason:"stop",message:{content:"Ready."}}]});
    }
    unexpected.push(dest.split("?")[0]);return new Response(null,{status:429});
  });
  const b={...example(),freeBasic:true},token=credential("password","playbook-outage");
  for(const [body,headers] of [[{...b,reasoningEffort:"high"},{}],[{...b,ultraModel:"gpt-6.3-astra"},{}],[b,{"x-igseek-sub-proof":"any"}]])
    assert.equal((await call(body,token,headers)).status,400);
  assert.equal((await call(b,credential("anonymous"))).status,401);
  assert.equal((await call(b,token)).status,200);assert.equal(calls.length,1);
  assert.equal(calls[0].reasoning_effort,"low");assert.deepEqual(unexpected,[]);
});
