import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {readAssistantStream} from "../../src/lib/assistant-stream.ts";
const project="browser-direct-fixture",uid="direct-owner";
process.env.FIREBASE_PROJECT_ID=project;
for(const env of ["AIKEYS_API_KEY","KEYVAULT24_API_KEY","OPENROUTER_API_KEY","IGSEEK_BROWSER_BACKEND","VERCEL"])delete process.env[env];
process.env.IGSEEK_BROWSER_ENABLED="0";
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const {POST}=await import("../../api/index.mjs");
const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
function token(){
 const now=Math.floor(Date.now()/1000), bytes=enc({alg:"RS256",kid:"direct"})+"."+enc({iss:"https://securetoken.google.com/"+project,aud:project,sub:uid,iat:now,exp:now+600});
 return bytes+"."+sign("RSA-SHA256",Buffer.from(bytes),privateKey).toString("base64url");
}
test("normal chat direct URL and screenshot route execute a real tool without a provider key, only verified receipt is displayed",async t=>{
 const mock=t.mock.method(globalThis,"fetch",async target=>{
  const url=String(target);
  if(url==="https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"direct",alg:"RS256",use:"sig"}]});
  throw Error("Unexpected upstream request: "+url);
 });
 async function drive(messages){
  const res=await POST(new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",headers:{authorization:"Bearer "+token(),"content-type":"application/json"},body:JSON.stringify({workspace:"chat",model:"instinct",browserChatId:"c5f1fc0c-060f-4d24-8cfe-ff6d012baa1b",messages})}));
  assert.equal(res.status,200);
  const frames=[];
  await readAssistantStream(res,new AbortController().signal,true,frame=>frames.push(frame));
  return frames;
 }
 const open=await drive([{role:"user",content:"www.google.com"}]);
 const screenshot=await drive([{role:"user",content:"www.google.com"},{role:"assistant",content:"Страница открыта."},{role:"user",content:"Покажи превью"}]);
 for(const frames of [open,screenshot]){
  assert.ok(frames.some(f=>f.event==="browser_preview"&&JSON.parse(f.data).status==="unavailable"));
  assert.ok(frames.some(f=>f.event==="delta"&&/Не удалось запустить|could not start/.test(f.data)));
 }
 assert.ok(mock.mock.calls.length<=2,"only JWT verification allowed");
});
