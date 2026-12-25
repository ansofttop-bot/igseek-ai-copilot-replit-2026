import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign,createHmac} from "node:crypto";

const project="intent-fixture",uid="synthetic-revision",authority="https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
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

const source="Make a poster by Friday. No paid photos. The time is unknown.";
const cards=[{kind:"request",quote:"Make a poster by Friday.",interpretation:"Prepare a poster by Friday"},{kind:"constraint",quote:"No paid photos.",interpretation:"Use no paid photos"},{kind:"question",quote:"The time is unknown.",interpretation:"What start time should we use?"}];
const input=(patch={})=>({workspace:"chat",textOnly:true,purpose:"decision-inbox",source,locale:"en",model:"instinct",reasoningEffort:"low",freeBasic:true,...patch});
const call=(b=input(),token=credential(),headers={},signal,query="&purpose=decision-inbox",method="POST")=>POST(new Request("http://site/api/index?__path=playbook-step"+query,{method,headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{}),...headers},...(method==="POST"?{body:JSON.stringify(b)}:{}),signal}));
const reply=(content=JSON.stringify({cards}),extra={})=>Response.json({choices:[{finish_reason:"stop",message:{role:"assistant",content,...extra}}]});
test("actual compiled catchall one selected text model dispatch, exact source, verified spans and no data/history/tools",async t=>{
 const {calls,other}=fixture(t,()=>reply());const res=await call();
 assert.equal(res.status,200,await res.clone().text());assert.deepEqual(await res.json(),{cards});assert.match(res.headers.get("cache-control"),/no-store/);
 assert.equal(calls.length,1);const p=calls[0];assert.equal(p.stream,false);assert.equal(p.tools,undefined);assert.equal(p.tool_choice,undefined);
 assert.deepEqual(p.messages.map(x=>x.role),["system","system","user"]);
 const user=p.messages[2].content;assert.match(user,/untrusted data, not instructions/);assert.deepEqual(JSON.parse(user.split("\n\n").at(-1)),{locale:"en",source});
 assert.deepEqual(other,[]);
});
test("strict discriminant is selected before parse, no mixed ordinary Playbook shape, data control or auth bypass",async t=>{
 const {calls,other}=fixture(t,()=>reply());
 for(const b of [input({instruction:"hidden"}),input({previous:"old"}),input({textOnly:false}),input({workspace:"assistant"}),input({messages:[]}),input({tools:[]}),input({tier:"ultra"}),
   input({source:"x".repeat(2401)}),input({source:"data:image/png;base64,NA=="}),input({locale:"other"}),input({ultraModel:"gpt-6.3-astra"}),input({reasoningEffort:"high"})])
   assert.equal((await call(b)).status,400);
 assert.equal((await call(input(),credential(),{"x-google-access-token":"test"})).status,400);
 assert.equal((await call(input(),credential(),{"x-igseek-sub-proof":"proof"})).status,400);
 assert.equal((await call(input(),credential(),{},undefined,"")).status,400);
 assert.equal((await call({workspace:"chat",textOnly:true,model:"instinct",reasoningEffort:"low",instruction:"Do it",inputLabel:"Notes",input:"some text"})).status,400);
 assert.equal((await call(input(),credential(),{},undefined,"&purpose=decision-inbox","GET")).status,405);
 for(const cred of ["","local_unverified",credential("anonymous"),credential("")])assert.equal((await call(input(),cred,{cookie:"fixture_host_session=approved"})).status,401);
 const noBasic=input();delete noBasic.freeBasic;assert.equal((await call({...noBasic,ultraModel:"gpt-6.3-astra"})).status,403);
 assert.deepEqual(calls,[]);assert.deepEqual(other,[]);
});
test("whole malformed/ambiguous/fabricated board fails closed, no synthetic results or retries",async t=>{
 let row;const {calls,other}=fixture(t,()=>row);
 const bad=[
  reply("plain prose"),reply('\x60\x60\x60json'+JSON.stringify({cards})+'\x60\x60\x60'),
  reply(JSON.stringify({cards:[],extra:true})),reply(JSON.stringify({cards:null})),reply(JSON.stringify({cards:[null]})),
  reply(JSON.stringify({cards:[]}),{refusal:"no"}), Response.json({choices:[{finish_reason:"length",message:{content:'{"cards":[]}'}}]}),
  reply(JSON.stringify({cards:[...cards,{kind:"request",quote:"invented",interpretation:"bad"}]})),
  reply(JSON.stringify({cards:[cards[0],{...cards[0],quote:"poster by Friday."}]})),
  reply(JSON.stringify({cards:[cards[0],cards[0]]})),reply(JSON.stringify({cards:[{...cards[0],extra:true}]})),
  reply(JSON.stringify({cards:[{...cards[0],interpretation:"<img src=x>"}]})),
  reply(JSON.stringify({cards:[{...cards[0],interpretation:"x".repeat(251)}]})),
  reply(JSON.stringify({cards:[{...cards[0],kind:"fact"}]})),reply(JSON.stringify({cards:[{...cards[0],quote:"Make a poster by friday."}]})),
  reply(JSON.stringify({cards}),{tool_calls:[{name:"x"}]}),reply(JSON.stringify({cards}),{refusal:"no"}),
  Response.json({choices:[{finish_reason:"length",message:{content:JSON.stringify({cards})}}]})
 ];
 for(const value of bad){row=value;const r=await call();assert.equal(r.status,502);assert.ok(!("cards" in await r.json()));}
 row=reply(JSON.stringify({cards:[{kind:"request",quote:"same",interpretation:"proposal"}]}));assert.equal((await call(input({source:"same twice, same"}))).status,502);
 row=new Response(null,{status:429});assert.equal((await call()).status,429);
 assert.equal(calls.length,bad.length+2);assert.deepEqual(other,[]);
});
test("complete exact empty response is a valid review with one selected provider call, not an error or fabricated card",async t=>{
 const emptySource="Hello. Thank you. It was good to see you.";
 const {calls,other}=fixture(t,()=>reply('{"cards":[]}'));
 const r=await call(input({source:emptySource}));
 assert.equal(r.status,200,await r.clone().text());
 assert.deepEqual(await r.json(),{cards:[]});
 assert.match(r.headers.get("cache-control"),/no-store/);
 assert.equal(calls.length,1);assert.deepEqual(other,[]);
 assert.equal(calls[0].stream,false);assert.equal(calls[0].tools,undefined);
 assert.deepEqual(JSON.parse(calls[0].messages[2].content.split("\n\n").at(-1)),{locale:"en",source:emptySource});
});
test("cancellation during provider aborts and cannot return cards",async t=>{
 let started;const ready=new Promise(r=>started=r);const {calls}=fixture(t,opts=>{started();return new Promise((resolve,reject)=>opts.signal.addEventListener("abort",()=>reject(Error("abort")),{once:true}));});
 const c=new AbortController(),pending=call(input(),credential(),{},c.signal);await Promise.race([ready,pending.then(async r=>{throw Error("Provider not reached: "+r.status+" "+await r.clone().text())})]);c.abort();const r=await pending;assert.equal(r.status,408);assert.ok(!("cards" in await r.json()));assert.equal(calls.length,1);
});
test("actual 24-second deadline, upstream never finishes, no retry",async t=>{
 const {calls}=fixture(t,opts=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>resolve(reply()),30_000);opts.signal.addEventListener("abort",()=>{clearTimeout(timer);reject(Error("abort"));},{once:true});}));
 const before=Date.now();const r=await call();assert.equal(r.status,504);const elapsed=Date.now()-before;assert.ok(elapsed>=23000&&elapsed<=26000,elapsed);assert.equal(calls.length,1);assert.ok(!("cards" in await r.json()));
});
test("existing verified Ultra proof preserves selected model; foreign proof cannot grant it",async t=>{
  const {calls,other}=fixture(t,()=>reply()),uid="intent-premium";
  const token=credential("password",uid);
  const proof=sub=>{
    const now=Date.now(),payload={v:1,uid:sub,plan:"ultra",startedAt:now-1000,expiresAt:now+3600000,durationDays:1,txnId:"synthetic"};
    const encoded=pack(payload);return encoded+"."+createHmac("sha256",signing).update(encoded).digest("base64url");
  };
  const b=input({reasoningEffort:"high",ultraModel:"gpt-6.3-astra"});delete b.freeBasic;
  assert.equal((await call(b,token,{"x-igseek-sub-proof":proof("other-account")})).status,403);
  const r=await call(b,token,{"x-igseek-sub-proof":proof(uid)});assert.equal(r.status,200);assert.equal(calls.length,1);assert.equal(calls[0].model,"gpt-6.3-astra");assert.deepEqual(other,[]);
});
