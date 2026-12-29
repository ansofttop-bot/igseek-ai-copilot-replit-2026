import test from "node:test";
import assert from "node:assert/strict";
import {durableWatchCommand,tickOneWatch} from "../src/lib/assistant-server/dialog-watch.ts";
import {directBrowserCommand,browserReceiptText} from "../src/lib/browser-intent.ts";
import {executeAssistantBrowser} from "../src/lib/assistant-browser-tool.ts";
const scope="f".repeat(64),other="0".repeat(64),url="https://example.com/doc";const M=60000;
function setup(){
 let now=1900000000000;const rows=new Map(),plain=new Map();
 const db={now:()=>now, configured:()=>true,persisted:()=>true,
  read:async owner=>structuredClone(rows.get(owner)||null),save:async(owner,row)=>rows.set(owner,structuredClone(row)),
  lock:async(_owner,fn)=>fn(),seal:(owner,v)=>{plain.set(owner,v);return "ciphertext";},unseal:owner=>plain.get(owner),
  heartbeat:async()=>({last:now-1000,prior:now-61000}),revision:async()=>"revision-one"};
 const cmd=(op,owner="one",id=scope,u=url)=>durableWatchCommand(op,owner,id,u,db);
 return {rows,db,cmd,advance:ms=>{now+=ms;}};
}
test("a fresh actual scheduler is necessary; a queued watch is not a successful check",async()=>{
 const x=setup(),h=x.db.heartbeat;
 x.db.heartbeat=async()=>null;assert.equal((await x.cmd("start")).code,"browser_watch_scheduler_unavailable");
 x.db.heartbeat=async()=>({last:x.db.now(),prior:x.db.now()});assert.equal((await x.cmd("start")).ok,false);
 assert.equal(x.rows.size,0);x.db.heartbeat=h;
 assert.equal((await x.cmd("start")).watch.checks,0);assert.equal(x.rows.get("one").target,"ciphertext");
 assert.equal((await x.cmd("start","one",other)).code,"browser_watch_long_busy");
 assert.equal((await x.cmd("status","one",other)).watch.state,"none");
 assert.equal((await x.cmd("stop","one",other)).watch.state,"none");assert.equal((await x.cmd("status","two")).watch.state,"none");
 assert.equal((await x.cmd("start","two",other,"https://127.0.0.1/")).code,"browser_watch_target");
 x.db.heartbeat=async()=>null;assert.equal((await x.cmd("status")).watch.state,"paused");
});
test("jobs survive replacement of process state, skip missed intervals, and expire without saving content",async()=>{
 const x=setup();await x.cmd("start");await tickOneWatch("one",x.db);await tickOneWatch("one",x.db);
 assert.equal((await x.cmd("status")).watch.checks,1);
 x.advance(17*M);const nextProcess={...x.db,revision:async()=>"revision-two"};await tickOneWatch("one",nextProcess);
 assert.deepEqual([(await x.cmd("status")).watch.checks,(await x.cmd("status")).watch.changes],[2,1]);
 assert.equal(JSON.stringify(x.rows.get("one")).includes("example.com"),false);
 x.advance(24*60*M);await tickOneWatch("one",nextProcess);assert.equal((await x.cmd("status")).watch.state,"complete");
 assert.equal(x.rows.get("one").target,undefined);assert.equal(x.rows.get("one").digest,undefined);
});
test("manual cancellation before the check settles cannot revive a stopped job",async()=>{
 const x=setup();await x.cmd("start");let done,announce;const started=new Promise(resolve=>announce=resolve);
 x.db.revision=async()=>{announce();return new Promise(resolve=>{done=resolve;});};
 const check=tickOneWatch("one",x.db);await started;
 assert.equal((await x.cmd("stop")).watch.state,"stopped");done("late");await check;
 assert.equal(x.rows.get("one").checks,0);assert.equal(x.rows.get("one").target,undefined);
 const due=x.rows.get("one").due;await x.cmd("start");assert.equal(x.rows.get("one").due,due);
});
test("failed checks are not health, three failures terminate the watch",async()=>{
 const x=setup();await x.cmd("start");x.db.revision=async()=>{throw Error("upstream");};
 for(let i=0;i<3;i++){await tickOneWatch("one",x.db);x.advance(15*M);}
 const w=(await x.cmd("status")).watch;assert.equal(w.state,"failed");assert.equal(w.checks,0);assert.equal(w.errors,3);assert.equal(x.rows.get("one").target,undefined);
});
test("standalone owner commands only; background status never claims a completed baseline",async()=>{
 assert.deepEqual(directBrowserCommand("следи постоянно за "+url,[],true),{action:"watch_long_start",url});
 assert.deepEqual(directBrowserCommand("статус постоянного мониторинга",[],true),{action:"watch_long_status"});
 assert.deepEqual(directBrowserCommand("останови постоянный мониторинг",[],true),{action:"watch_long_stop"});
 assert.equal(directBrowserCommand("не следи постоянно за "+url,[],true),undefined);assert.equal(directBrowserCommand("следи постоянно за "+url,[],false),undefined);
 assert.equal((await executeAssistantBrowser(scope,{action:"watch_long_start",url},{workspaceScope:"owner",dialogAction:"model"})).code,"browser_watch_consent");
 assert.match(browserReceiptText("watch_long_start",{ok:true,watch:{state:"running"}},true),/Первая проверка ещё не выполнена/);
});
