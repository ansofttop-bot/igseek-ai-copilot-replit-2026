// Exercise the generated deployment handler. All identities and transports here
// are local test fixtures; no real providers, credentials or user data.
import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign,createHmac} from "node:crypto";
const project="tool-tier-fixture", secret="test-only-script-tier-secret-never-for-production", base="http://127.0.0.1:1/tier-fixture";
process.env.FIREBASE_PROJECT_ID=project;process.env.SUBSCRIPTION_SIGNING_SECRET=secret;
process.env.AIKEYS_API_KEY="fixture-not-a-key";process.env.AIKEYS_BASE_URL=base;
const {handleChatPost,handlePlaybookStepPost,handleAirRevisionPost}=await import("../../server/_handlers.mjs");
const {publicKey,privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const pack=data=>Buffer.from(JSON.stringify(data)).toString("base64url");
function credential(uid){
 const now=Math.floor(Date.now()/1000), data=pack({alg:"RS256",kid:"tier-fixture"})+"."+pack({iss:"https://securetoken.google.com/"+project,aud:project,sub:uid,iat:now,exp:now+3600,firebase:{sign_in_provider:"password"}});
 return data+"."+sign("RSA-SHA256",Buffer.from(data),privateKey).toString("base64url");
}
function proof(uid,plan){
 const now=Date.now(),data=pack({v:1,uid,plan,startedAt:now-1000,expiresAt:now+3600000,durationDays:1,txnId:"tier-fixture"});
 return data+"."+createHmac("sha256",secret).update(data).digest("base64url");
}
const req=(body,query="",headers={})=>new Request("http://site/api/chat"+query,{method:"POST",headers:{"content-type":"application/json",...headers},body:JSON.stringify(body)});
const turn=(text,extra={})=>({messages:[{role:"user",content:text}],...extra});
function fixture(t) {
 const calls=[];
 t.mock.method(globalThis,"fetch",async(target,opts)=>{
   const u=String(target);
   if(u.startsWith("https://www.googleapis.com/service_accounts/"))return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"tier-fixture",alg:"RS256",use:"sig"}]});
   if(u.startsWith("https://firestore.googleapis.com/"))return new Response(null,{status:404});
   if(u.startsWith("https://identitytoolkit.googleapis.com/"))return Response.json({users:[]});
   if(u===base+"/chat/completions"){
     const body=JSON.parse(opts.body);calls.push(body);
     if(body.stream) return new Response('data: '+JSON.stringify({choices:[{delta:{content:"Fixture output."},finish_reason:"stop"}]})+'\n\ndata: [DONE]\n\n',{headers:{"content-type":"text/event-stream"}});
     return Response.json({choices:[{finish_reason:"stop",message:{role:"assistant",content:"Fixture output."}}]});}
   throw Error("Unexpected test transport: "+u);
 });
 return calls;
}
test("Free cannot select paid native or isolated lanes through headers or body fields",async t=>{
 const calls=fixture(t);
 for(const [feature,query,b,h,handler=handleChatPost] of [
   ["cast","?purpose=cast",{}],["canon","?purpose=canon",{}],["guided","?purpose=guided",{}],
   ["playbook","",{}, {},handlePlaybookStepPost],["revision","",{}, {},handleAirRevisionPost],
   ["council","",turn("Explain this.",{councilMode:true,tier:"ultra"})],["enhance_prompt","",turn("Перепиши",{enhancePrompt:true})],
   ["audit_document","",turn("Проведи аудит договора: текст документа.")],
   ["debian_browser","",turn("Open https://example.com",{workspace:"assistant"})],
   ["deep_research","",turn("biology",{researchStage:"search"}),{"x-igseek-internal-research":"1"}],
   ["flagship_model","",turn("Hello",{ultraModel:"glm-5.4"})],
   ["advanced_assistant","",turn("Use these notes.",{workspace:"assistant",assistantSources:[{name:"notes",text:"x"}]})],
 ]) {
   const res=await handler(req(b,query,{"x-igseek-plan":"ultra","x-igseek-sub-proof":"invalid",...h}));
   assert.equal(res.status,403,feature);
   const detail=await res.json();assert.equal(detail.code,"tool_tier_required");assert.equal(detail.feature,feature);assert.equal(detail.requiredTier,feature==="flagship_model"?"ultra":"pro");
 }
 assert.deepEqual(calls,[]);
});
test("verified Pro can execute Playbook, but not a selected Ultra model",async t=>{
 const uid="paid-proof-fixture",headers={authorization:"Bearer "+credential(uid),"x-igseek-sub-proof":proof(uid,"pro")},calls=fixture(t);
 const b={workspace:"chat",textOnly:true,model:"instinct",reasoningEffort:"low",instruction:"Write a short note.",inputLabel:"Notes",input:"Meeting at 10:00."};
 const out=await handlePlaybookStepPost(req(b,"",headers));assert.equal(out.status,200,await out.text());assert.equal(calls.length,1);
 const denied=await handleChatPost(req(turn("Hello",{ultraModel:"glm-5.4"}),"",headers));assert.equal(denied.status,403);assert.equal((await denied.json()).requiredTier,"ultra");assert.equal(calls.length,1);
});
test("unsigned requests can still navigate to Kitsun and stop browser jobs without upsell",async t=>{
 const calls=fixture(t);
 const nav=await handleChatPost(req(turn("Открой https://example.com")));
 assert.equal(nav.status,200);assert.match(await nav.text(),/Kitsun/);
 const close=await handleChatPost(req(turn("stop background monitoring",{workspace:"assistant"})));
 assert.equal(close.status,200);assert.doesNotMatch(await close.text(),/tool_tier_required/);assert.deepEqual(calls,[]);
});

test("Assistant tool list is server-filtered even when the caller can select the workspace",async t=>{
 const calls=fixture(t);
 for(const [tier,headers] of [["free",{}],["pro",{authorization:"Bearer "+credential("assistant-pro"),"x-igseek-sub-proof":proof("assistant-pro","pro")}]]) {
   const start=calls.length;
   const res=await handleChatPost(req(turn("Hello",{workspace:"assistant",browserThreadId:"assistant_assistant-pro"}),"",headers));
   assert.equal(res.status,200);await res.text();
   const offered=calls.slice(start).flatMap(call=>(call.tools??[]).map(row=>row.function.name));
   assert.ok(offered.includes("send_push_notification"),tier+" retains free tools");
   for(const name of ["spawn_subagent","debian_terminal","debian_files"]) assert.equal(offered.includes(name),tier==="pro",tier+": "+name);
 }
});
