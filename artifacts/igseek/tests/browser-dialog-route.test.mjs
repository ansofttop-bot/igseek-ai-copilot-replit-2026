// The actual public Chat/Kitsun SSE handler and takeover handler, in an offline
// harness. Only identity verification and the remote browser boundary are fixtures.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {randomUUID} from "node:crypto";
import {fileURLToPath} from "node:url";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {build} from "../../api-server/node_modules/esbuild/lib/main.js";
const root=fileURLToPath(new URL("../",import.meta.url));
const buildFile=await readFile(new URL("../../api-server/build.mjs",import.meta.url),"utf8");
const external=JSON.parse(buildFile.match(/const external = (\[[\s\S]*?\]);/)[1].replace(/,(\s*\])/g,"$1"));
const fixturePlugin={name:"dialog-browser-fixtures",setup(b){
 // Paid-feature fixture: real auth/ownership checks remain exercised. No credentials or live database.
 b.onLoad({filter:/[/\\]subscription-server\.ts$/},async a=>{
  const original=await readFile(a.path,"utf8");
  return {loader:"ts",contents:original.replace("export async function resolveEffectiveUserTier(", "async function actualFixtureOriginalTier(")+
   '\nexport async function resolveEffectiveUserTier(user){return user?.isJwt && user.signInProvider!=="anonymous"?{tier:"pro",isPro:true,isUltra:false,expiresAt:null}:{tier:"free",isPro:false,isUltra:false,expiresAt:null}}'};
 });
 b.onResolve({filter:/^@tanstack\/react-router$/},()=>({path:"router",namespace:"fixture"}));
 b.onResolve({filter:/^\.\/auth-server$/},args=>args.importer.endsWith("/lib/memory-server.ts")?{path:"auth",namespace:"fixture"}:undefined);
 b.onResolve({filter:/^\.\/debian-agent-runtime$/},args=>/assistant-browser-(?:control|tool)\.ts$/.test(args.importer)?{path:"browser",namespace:"fixture"}:undefined);
 b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:a.path==="router"?"export const createFileRoute=()=>x=>x":a.path==="auth"?
 'export const verifyFirebaseIdToken=t=>globalThis.__dialogAuth.get(t)': 'export const runDebianBrowser=p=>globalThis.__dialogBrowser(p);export const debianWorkspacePaths=()=>{throw Error("fixture workspace unavailable")}'}));
}};
const built=await build({stdin:{contents:`export {handleChatPost} from './src/routes/api/chat';export {handleAssistantBrowserControl} from './src/lib/assistant-browser-control';export {executeAssistantBrowser,verifiedBrowserScope} from './src/lib/assistant-browser-tool';`,resolveDir:root},platform:"node",bundle:true,format:"cjs",write:false,external,logLevel:"error",plugins:[fixturePlugin]});
const box={exports:{}};new Function("module","exports","require","__dirname","__filename",built.outputFiles[0].text)(box,box.exports,createRequire(import.meta.url),root,fileURLToPath(import.meta.url));
const {handleChatPost,handleAssistantBrowserControl,executeAssistantBrowser,verifiedBrowserScope}=box.exports;
const A=randomUUID(), B=randomUUID(),chat=randomUUID(),other=randomUUID(),as="assistant_"+A, delegate="assistant-"+A+"-"+randomUUID();
const jwt=n=>n+".fixture.signature";
globalThis.__dialogAuth=new Map([[jwt("a"),{uid:A,signInProvider:"password"}],[jwt("b"),{uid:B,signInProvider:"password"}],[jwt("g"),{uid:"guestId",signInProvider:"anonymous"}]]);
const states=new Map(), actions=[]; let creations=0;
globalThis.__dialogBrowser=async p=>{
 const {scope,action}=p;actions.push(action);
 let state=states.get(scope);
 if(action==="manual_close"||action==="close"){states.delete(scope);return {ok:true,action,active:false};}
 if(action==="status")return {ok:true,action,active:!!state};
 if(!state&&action==="open"){states.set(scope,state={history:[],idx:0,x:0,lease:""});creations++;}
 if(!state)return {ok:false,code:"browser_no_session"};
 if(action==="manual_takeover"){state.lease=randomUUID();return {ok:true,action,controlId:state.lease,frameId:randomUUID()};}
 if(action==="manual_release"){if(p.controlId!==state.lease)return {ok:false,code:"browser_manual_expired"};state.lease="";}
 else if(state.lease)return {ok:false,code:"browser_manual_control"};
 if(action==="open"){state.history.push(p.url);state.idx=state.history.length-1;}
 if(action==="back")state.idx=Math.max(0,state.idx-1);
 if(action==="scroll")state.x+=p.pixels;
 return {ok:true,action,url:state.history[state.idx],title:new URL(state.history[state.idx]).pathname+" y="+state.x,imageBase64:"/9j/AAAA",mimeType:"image/jpeg"};
};
const req=(token,path,body)=>new Request("https://fixture.invalid/api/"+path,{method:"POST",headers:{authorization:"Bearer "+jwt(token),"content-type":"application/json"},body:JSON.stringify(body)});
const cmd=async(who,dialog,txt,prior=[])=>{
 const isA=dialog?.startsWith("assistant");const r=await handleChatPost(req(who,"chat",{workspace:isA?"assistant":"chat",[isA?"browserThreadId":"browserChatId"]:dialog,messages:[...prior,{role:"user",content:txt}]}));
 assert.equal(r.status,200,await (r.status===200?"":r.text()));const body=await r.text();
 const frames=[...body.matchAll(/event: browser_preview\ndata: ([^\n]+)/g)].map(x=>JSON.parse(x[1]));assert.ok(frames.length,body.slice(0,600));return frames.at(-1);
};
const control=async(who,dialog,action,rest={})=>{const r=await handleAssistantBrowserControl(req(who,"browser-control",{threadId:dialog,action,...rest}));return {status:r.status,...await r.json()};};
test("actual Kitsun requests: stable page, Back, scroll, screen, manual reload/reacquire, guest separation, close and expiry",async t=>{
 t.after(()=>{delete globalThis.__dialogAuth;delete globalThis.__dialogBrowser;});
 for(const dialog of [as,delegate]){
  const prior=[{role:"user",content:"open https://example.com/first"},{role:"assistant",content:"Page opened."}];
  const before=creations;
  assert.equal((await cmd("a",dialog,"open https://example.com/first")).title,"/first y=0");
  assert.equal((await cmd("a",dialog,"open https://example.com/second",prior)).title,"/second y=0");
  assert.equal((await cmd("a",dialog,"go back",prior)).title,"/first y=0");
  assert.equal((await cmd("a",dialog,"scroll down 750 px",prior)).title,"/first y=750");
  const frame=await cmd("a",dialog,"take screenshot",prior);
  assert.equal(frame.title,"/first y=750");assert.equal(creations,before+1);
  assert.equal((await control("a",dialog,"status")).active,true);
  assert.equal((await control("a",dialog,"screenshot")).preview.title,frame.title);
  const old=await control("a",dialog,"manual_takeover");assert.ok(old.frameId);
  assert.equal((await control("a",dialog,"screenshot")).code,"browser_manual_control");
  const fresh=await control("a",dialog,"manual_takeover");assert.notEqual(fresh.controlId,old.controlId);
  assert.equal((await control("a",dialog,"manual_release",{controlId:old.controlId})).code,"browser_manual_expired");
  assert.equal((await control("a",dialog,"manual_release",{controlId:fresh.controlId})).ok,true);
  assert.equal((await control("a",dialog,"screenshot")).preview.title,frame.title);
  assert.equal((await cmd("a",dialog,"закрой браузер")).status,"closed");assert.equal(creations,before+1);
  assert.equal((await cmd("a",dialog,"take screenshot",prior)).status,"closed");assert.equal(creations,before+1,"no URL replay after session end");
 }
 await cmd("a",as,"open https://example.com/private");const n=actions.length;
 const block=await executeAssistantBrowser(verifiedBrowserScope(A,as),{action:"close"},{dialogAction:"model"});assert.equal(block.code,"browser_user_close_required");assert.equal(actions.length,n);
 assert.equal((await control("b",as,"status")).status,403);
 assert.equal((await cmd("a",delegate,"статус браузера")).status,"closed");
 const before=actions.length;
 for (const [who,dialog] of [["a",chat],["a","space-"+randomUUID()+"--"+randomUUID()],["g",other],["a",undefined]]) {
  const request = req(who,"chat",{workspace:"chat",browserChatId:dialog,messages:[{role:"user",content:"open https://example.com/private"}]});
  const result = await handleChatPost(request);
  assert.equal(result.status,200);const body=await result.text();
  assert.match(body,/event: tab_transition_event/);assert.doesNotMatch(body,/event: browser_preview|event: tool_activity/);
  if(dialog && who==="a") for(const action of ["status","screenshot","manual_takeover","close"]) assert.equal((await control(who,dialog,action)).status,403);
 }
 const optedOut=await handleChatPost(req("a","chat",{workspace:"chat",browserChatId:chat,messages:[{role:"user",content:"Запусти команду ls в терминале, не предлагай переход"}]}));
 const optoutBody=await optedOut.text();assert.equal(optedOut.status,200);assert.doesNotMatch(optoutBody,/event: tab_transition_event|event: tool_activity/);assert.match(optoutBody,/Никаких действий не выполнено/);
 assert.equal(actions.length,before,"an ordinary chat never opens, resumes or controls a browser");
 assert.equal((await cmd("g",as,"open https://example.com/anon")).status,"unavailable");

});

test("compatible production releases reuse a private VM name; previews and changed worker protocols do not",async()=>{
 const entry=fileURLToPath(new URL("../src/lib/vercel-sandbox-browser.ts",import.meta.url));
 const getName=async worker=>{
  const out=await build({entryPoints:[entry],define:{__IGSEEK_SANDBOX_WORKER__:JSON.stringify(worker)},bundle:true,format:"cjs",platform:"node",write:false,external:["@vercel/sandbox","playwright-core"]});
  const m={exports:{}};new Function("module","exports","require",out.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));return m.exports.managedBrowserName;
 };
 const names=["VERCEL_ENV","VERCEL_PROJECT_ID","VERCEL_DEPLOYMENT_ID"];
 const old=names.map(k=>process.env[k]);
 try {
  process.env.VERCEL_ENV="production";process.env.VERCEL_PROJECT_ID="test-project";process.env.VERCEL_DEPLOYMENT_ID="release-one";
  const name=await getName("worker-one"), a=name("a");process.env.VERCEL_DEPLOYMENT_ID="release-two";
  assert.equal(name("a"),a);assert.notEqual(name("b"),a);
  assert.notEqual((await getName("worker-two"))("a"),a);
  process.env.VERCEL_PROJECT_ID="other-test-project";assert.notEqual(name("a"),a);
  process.env.VERCEL_ENV="preview";const preview=name("a");assert.notEqual(preview,a);
  process.env.VERCEL_DEPLOYMENT_ID="release-three";assert.notEqual(name("a"),preview);
 } finally {names.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});}
});
