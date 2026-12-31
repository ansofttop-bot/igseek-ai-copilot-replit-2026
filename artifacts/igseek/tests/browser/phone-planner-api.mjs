import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign,createHmac} from "node:crypto";
const project="phone-planner-fixture", secret="test-only-phone-plan-fixture-never-for-production", base="http://127.0.0.1:1/phone-fixture";
process.env.FIREBASE_PROJECT_ID=project;process.env.SUBSCRIPTION_SIGNING_SECRET=secret;
process.env.AIKEYS_API_KEY="fixture-not-a-key";process.env.AIKEYS_BASE_URL=base;
const {handleChatPost}=await import("../../server/_handlers.mjs");
const {publicKey,privateKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const pack=data=>Buffer.from(JSON.stringify(data)).toString("base64url");
const uid="phone-fixture-ultra";
function credential(){
 const now=Math.floor(Date.now()/1000), data=pack({alg:"RS256",kid:"phone-fixture"})+"."+pack({iss:"https://securetoken.google.com/"+project,aud:project,sub:uid,iat:now,exp:now+3600,firebase:{sign_in_provider:"password"}});
 return data+"."+sign("RSA-SHA256",Buffer.from(data),privateKey).toString("base64url");
}
function proof(){
 const now=Date.now(),data=pack({v:1,uid,plan:"ultra",startedAt:now-1000,expiresAt:now+3600000,durationDays:1,txnId:"phone-fixture"});
 return data+"."+createHmac("sha256",secret).update(data).digest("base64url");
}
const req=(screen,goal,headers={})=>new Request("http://site/api/chat?purpose=phone-apps",{method:"POST",
 headers:{"content-type":"application/json",authorization:"Bearer "+credential(),"x-igseek-sub-proof":proof(),...headers},
 body:JSON.stringify({workspace:"assistant",threadId:"assistant_"+uid,goal,screen,model:"chat",effort:"high"})});
const frame=(label,steps=0,last="",clickable=true)=>({frame:crypto.randomUUID(),app:"Telegram",steps,last,rows:[{id:0,label,role:"Button",actions:clickable?["tap"]:[]}]});
test("real route uses fast UI controls, compact no-reasoning planner and recovery",async t=>{
  const calls=[];
  t.mock.method(globalThis,"fetch",async(target,opts)=>{
    const u=String(target);
    if(u.startsWith("https://www.googleapis.com/service_accounts/"))return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"phone-fixture",alg:"RS256",use:"sig"}]});
    if(u.startsWith("https://firestore.googleapis.com/"))return new Response(null,{status:404});
    if(u.startsWith("https://identitytoolkit.googleapis.com/"))return Response.json({users:[]});
    if(u===base+"/chat/completions"){
      const body=JSON.parse(opts.body);calls.push(body);
      if(calls.length===3)return new Response(null,{status:422});
      return Response.json({choices:[{finish_reason:"stop",message:{content:calls.length===1?'{"op":"tap","id":99}':'{"op":"answer","text":"Открыт ваш профиль."}'}}]});
    }
    throw Error("Unexpected fixture request");
  });
  const goal="Привет! Открой приложение telegram и страницу открой моего профиля.";
  let last="";
  for(const [steps,label] of ["Назад","Открыть меню навигации","Мой профиль"].entries()){
    const out=await handleChatPost(req(frame(label,steps,last),goal));
    assert.equal(out.status,200,await out.clone().text());assert.equal(out.headers.get("x-igseek-action-tier"),"ultra");
    assert.equal(out.headers.get("x-igseek-action-planner"),"local");
    assert.deepEqual(await out.json(),{op:"tap",id:0});last="Нажать «"+label+"»";
  }
  assert.equal(calls.length,0);
  const out=await handleChatPost(req(frame("Мой профиль",3,last,false),goal));
  assert.equal(out.status,200,await out.clone().text());
  assert.deepEqual(await out.json(),{op:"answer",text:"Открыт ваш профиль."});
  assert.equal(calls.length,2);
  assert.deepEqual(calls.map(c=>c.reasoning_effort),["none","low"]);
  assert.deepEqual(calls.map(c=>c.max_tokens),[640,1000]);
  assert.ok(calls.every(c=>c.messages.length===2&&c.messages[0].content.length<1800&&c.stream===false&&!c.tools));
  assert.ok(calls.every(c=>c.messages[0].content.startsWith("Android navigation planner.")));
  // The API must not allow a fabricated prior label or sensitive draft in the trace.
  const packet={...frame("Пример"),progress:{v:1,canCompose:false,awaiting:"idle",trail:[],waits:0,replies:0,sent:0,typed:0}};
  for (const trace of [
    {questions:[],recent:[{op:"tap",target:"other",match:"Чужой текст",changed:true,outcome:"accepted"}]},
    {questions:["password: sensitive"],recent:[]},
    {questions:["Диалог"],recent:[]},
    {questions:[],recent:[],rawHistory:["bad"]},
  ]){
    const original=req(packet,goal);
    const bad=new Request(original.url,{method:"POST",headers:original.headers,body:JSON.stringify({...await original.json(),trace})});
    assert.equal((await handleChatPost(bad)).status,400);
  }
  assert.equal(calls.length,2);
  const compatible=await handleChatPost(req(frame("Мой профиль",3,last,false),goal));
  assert.equal(compatible.status,200);
  assert.equal(calls.length,4);
  assert.equal(calls[2].reasoning_effort,"none");
  assert.ok(!("reasoning_effort" in calls[3]));
  assert.equal(calls[2].model,calls[3].model);
});
