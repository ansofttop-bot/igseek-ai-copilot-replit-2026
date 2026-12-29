// Exercise actual SSE without touching a provider, Firebase, Postgres or scheduler.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {build} from "../../api-server/node_modules/esbuild/lib/main.js";
const root=fileURLToPath(new URL("../",import.meta.url));
test("Kitsun standalone background commands reach verified scoped dispatcher with no provider call",async t=>{
  const calls=[];
  t.mock.method(globalThis,"fetch",async()=>{throw Error("no outbound fetch in offline route test");});
  globalThis.__dialogWatchCmd=(op,owner,scope,url)=>{calls.push({op,owner,scope,url});return {ok:true,watch:{state:op==="stop"?"stopped":"running",checks:0,changes:0,errors:0}};};
  t.after(()=>delete globalThis.__dialogWatchCmd);
  const external=JSON.parse((await readFile(new URL("../../api-server/build.mjs",import.meta.url),"utf8")).match(/const external = (\[[\s\S]*?\]);/)[1].replace(/,(\s*\])/g,"$1"));
  const plugin={name:"dialog-watch-fixture",setup(b){
    b.onResolve({filter:/^@tanstack\/react-router$/},()=>({path:"router",namespace:"fixture"}));
    b.onResolve({filter:/^\.\/auth-server$/},args=>args.importer.endsWith("/lib/memory-server.ts")?{path:"auth",namespace:"fixture"}:undefined);
    b.onResolve({filter:/^\.\/assistant-server\/dialog-watch$/},args=>args.importer.endsWith("/lib/assistant-browser-tool.ts")?{path:"watch",namespace:"fixture"}:undefined);
    b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:a.path==="router"?"export const createFileRoute=()=>x=>x":a.path==="auth"?'export const verifyFirebaseIdToken=t=>t==="owner.fixture.signature"?{uid:"owner",signInProvider:"password"}:null':'export const durableWatchCommand=(...p)=>globalThis.__dialogWatchCmd(...p)'}));
  }};
  const out=await build({stdin:{contents:"export {handleChatPost} from './src/routes/api/chat'",resolveDir:root},platform:"node",bundle:true,format:"cjs",write:false,external,logLevel:"error",plugins:[plugin]});
  const box={exports:{}};new Function("module","exports","require","__dirname","__filename",out.outputFiles[0].text)(box,box.exports,createRequire(import.meta.url),root,fileURLToPath(import.meta.url));
  for(const [text,op,reply] of [["следи постоянно за https://example.com/doc","start",/Первая проверка ещё не выполнена/],["статус постоянного мониторинга","status",/Проверок: 0/],["останови постоянный мониторинг","stop",/остановлен/]]){
    const req=new Request("https://fixture.invalid/api/chat",{method:"POST",headers:{authorization:"Bearer owner.fixture.signature","content-type":"application/json"},body:JSON.stringify({workspace:"assistant",browserThreadId:"assistant_owner",messages:[{role:"user",content:text}]})});
    const res=await box.exports.handleChatPost(req),body=await res.text();assert.equal(res.status,200);assert.match(body,reply);assert.equal(calls.at(-1)?.op,op);assert.equal(calls.at(-1).owner,"owner");assert.match(calls.at(-1).scope,/^[a-f0-9]{64}$/);
  }
  assert.equal(calls.length,3);assert.equal(calls[0].scope,calls[2].scope);
});
