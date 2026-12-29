import test from "node:test";
import assert from "node:assert/strict";
import {setTimeout as delay} from "node:timers/promises";
import {DialogUrlWatch,readPublicRevision} from "../src/lib/dialog-browser-monitor.ts";
import {DialogTabs} from "../src/lib/dialog-browser-tabs.ts";
import {directBrowserCommand,browserReceiptText} from "../src/lib/browser-intent.ts";
import {executeAssistantBrowser,DEBIAN_BROWSER_TOOL} from "../src/lib/assistant-browser-tool.ts";
const url=new URL("https://example.com/doc"),scope="test-owner-browser";
test("strict Assistant-only commands; model can't close tabs or start/stop a watch",async()=>{
  for(const [text,cmd] of [["начни мониторинг "+url.href,{action:"watch_start",url:url.href}],["статус мониторинга",{action:"watch_status"}],["останови мониторинг",{action:"watch_stop"}],["открой в новой вкладке "+url.href,{action:"new_tab",url:url.href}],["show open tabs",{action:"list_tabs"}],["переключись на вкладку 2",{action:"switch_tab",tab_id:2}],["закрой вкладку 2",{action:"close_tab",tab_id:2}]]){
    assert.deepEqual(directBrowserCommand(text,[],true),cmd);assert.equal(directBrowserCommand(text,[],false),undefined);
  }
  for(const text of ["не следи за "+url.href,"пример: monitor "+url.href,"мониторь http://127.0.0.1","закрой вкладку 0","switch to tab 10001"])assert.equal(directBrowserCommand(text,[],true),undefined);
  for(const action of ["watch_start","watch_stop","close_tab"]){
    assert.ok(!DEBIAN_BROWSER_TOOL.function.parameters.properties.action.enum.includes(action));
    for(const opts of [{dialogAction:"model"},{}])assert.equal((await executeAssistantBrowser(scope,{action,url:url.href},opts,()=>{assert.fail("no worker call")})).ok,false);
  }
  let dispatched=false;const r=await executeAssistantBrowser(scope,{action:"switch_tab",tab_id:2},{},async p=>{dispatched=true;assert.equal(p.tabId,2);return {ok:true,engine:"chromium",action:p.action};});
  assert.equal(r.ok,true);assert.ok(dispatched);
});
test("stable non-recycled tab IDs, capacity, popup removal and isolated registries",()=>{
  const make=()=>({closed:false,isClosed(){return this.closed}}); const a=new DialogTabs(2),b=new DialogTabs(2),p=make(),q=make(),r=make();
  assert.equal(a.attach(p),1);assert.equal(a.attach(p),1);assert.equal(a.attach(q),2);assert.equal(a.attach(r),undefined);assert.equal(b.find(1),undefined);
  q.closed=true;assert.equal(a.find(2),undefined);assert.equal(a.attach(r),3);assert.equal(a.find(1),p);assert.equal(a.find(3),r);
});
test("monitor counts real completed reads, ignores unchanged revisions and finishes at cap",async()=>{
  const samples=["first","first","second"];const w=new DialogUrlWatch(url,async()=>samples.shift(),Date.now,5,5000,3);
  assert.equal((await w.start()).checks,1);const deadline=Date.now()+1500;
  while(w.summary().state==="running"&&Date.now()<deadline)await delay(5);
  assert.deepEqual([w.summary().state,w.summary().checks,w.summary().changes],["complete",3,1]);
  assert.equal(JSON.stringify(w.summary()).includes("/doc"),false);
});
test("cancel aborts in-flight reader, failed baseline never starts, restrictions reject before fetching",async()=>{
  let started,r;const second=new Promise(ok=>started=ok);
  let reads=0;const w=new DialogUrlWatch(url,async(u,s)=>{if(++reads===1)return "a";started();return new Promise(ok=>{r=ok;s.addEventListener("abort",()=>ok("late"));});},Date.now,5,5000,5);
  await w.start();const hold=delay(50);await second;w.stop();await hold;assert.equal(w.summary().state,"stopped");assert.equal(w.summary().checks,1);assert.equal(reads,2);
  const bad=new DialogUrlWatch(url,async()=>{throw Error()});assert.equal((await bad.start()).state,"failed");
  for(const target of ["https://example.com/?key=xx","http://example.com/","https://example.com/#fragment"])await assert.rejects(readPublicRevision(new URL(target),new AbortController().signal));
});
test("browser chat exposes readable results without leaking URL/token strings",()=>{
  const text=browserReceiptText("list_tabs",{ok:true,tabs:[{id:2,active:true,title:"Example\n#title",origin:"https://example.com"}]},true);
  assert.match(text,/2\. Example +title \(активна\)/);assert.equal(text.includes("#"),false);
  assert.match(browserReceiptText("watch_status",{ok:true,watch:{state:"running",checks:4,changes:1,errors:0}},true),/Проверок: 4, изменений документа: 1/);
});
test("managed invalid watch target is rejected before sandbox resolution",async()=>{
  const {runVercelSandboxBrowser}=await import("../src/lib/vercel-sandbox-browser.ts");
  const old=process.env.VERCEL,backend=process.env.IGSEEK_BROWSER_BACKEND;
  try {
    process.env.VERCEL="1";process.env.IGSEEK_BROWSER_BACKEND="vercel-sandbox";
    for(const url of ["https://example.com/doc?token=redacted","http://example.com/doc","http://127.0.0.1/"]){
      const r=await runVercelSandboxBrowser({action:"watch_start",scope:"f".repeat(64),url},()=>{}, {get(){throw Error("must not allocate")}});
      assert.equal(r.code,"browser_watch_target");
    }
  }finally{if(old===undefined)delete process.env.VERCEL;else process.env.VERCEL=old;if(backend===undefined)delete process.env.IGSEEK_BROWSER_BACKEND;else process.env.IGSEEK_BROWSER_BACKEND=backend;}
});
