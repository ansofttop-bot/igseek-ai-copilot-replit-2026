// Real sandboxed Chromium via the production Assistant dispatcher. Enable on a
// non-root Debian worker: IGSEEK_BROWSER_ENABLED=1 IGSEEK_BROWSER_TEST_NATIVE=1
// IGSEEK_CHROMIUM_PATH=/usr/bin/chromium pnpm --filter @workspace/scripts exec tsx --test ../artifacts/igseek/tests/assistant-browser-live.test.mjs
// For the separate public HTTPS smoke, set IGSEEK_BROWSER_TEST_INTERNET=1 as well.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";

const native=process.env.IGSEEK_BROWSER_TEST_NATIVE==="1";
const network=process.env.IGSEEK_BROWSER_TEST_INTERNET==="1";
const origin="https://fixture.example.com";
const lesson='<!doctype html><meta charset="utf-8"><title>Reading exercise</title><p id="result"></p>'+
  '<label>Word <input aria-label="Word" id="word"></label><button id="save">Remember word</button>'+
  '<a href="/second">Next page</a><script>const text=document.querySelector("#result");'+
  'text.textContent="JS ready: "+(localStorage.getItem("sample")||"new");'+
  'document.querySelector("#save").onclick=()=>{const v=document.querySelector("#word").value;localStorage.setItem("sample",v);text.textContent="Saved "+v;};</script>';

test("real Chromium: JS, observed controls, isolation, navigation, JPEG and cancellation",{
  skip:!native && "opt in on a sandbox-capable Debian worker",timeout:120_000
},async t=>{
  assert.equal(process.env.IGSEEK_BROWSER_ENABLED,"1");
  const {executeAssistantBrowser,verifiedBrowserScope}=await import("../src/lib/assistant-browser-tool.ts");
  const {chromium}=await import("playwright-core");
  const launch=chromium.launch.bind(chromium);
  let onWaiting;
  const stalled=new Promise(resolve=>{onWaiting=resolve;});
  // Supply only this fixture's pages in memory. All runtime guards and the
  // production launch (including the OS sandbox and egress proxy) stay enabled.
  // This is a DOM/isolation test; the unmocked public network smoke is separate.
  t.mock.method(chromium,"launch",async opts=>{
    assert.equal(opts.chromiumSandbox,true);
    const browser=await launch(opts);
    const newContext=browser.newContext.bind(browser);
    t.mock.method(browser,"newContext",async options=>{
      const context=await newContext(options);
      const newPage=context.newPage.bind(context);
      t.mock.method(context,"newPage",async()=>{
        const page=await newPage();
        for(const [path,body] of [["/lesson",lesson],["/second","<!doctype html><title>Next chapter</title><p>Chapter two</p>"]]){
          await page.route(origin+path,route=>route.fulfill({contentType:"text/html; charset=utf-8",body}));
        }
        await page.route(origin+"/waiting",()=>{onWaiting();});
        await page.route(origin+"/redirect",route=>route.fulfill({status:302,headers:{location:"http://reading.invalid/lesson"}}));
        return page;
      });
      return context;
    });
    return browser;
  });
  const aUser=randomUUID(),bUser=randomUUID();
  const a=verifiedBrowserScope(aUser,"assistant_"+aUser), b=verifiedBrowserScope(bUser,"assistant_"+bUser);
  t.after(async()=>{for(const scope of [a,b])await executeAssistantBrowser(scope,{action:"close"});});
  const run=async(scope,action,params={},opts={})=>{
    const result=await executeAssistantBrowser(scope,{action,...params},opts);
    assert.equal(result.ok,true,JSON.stringify(result));return result;
  };
  const lookup=(r,label)=>{const item=r.elements.find(e=>e.label===label); assert.ok(item,label);return item.index;};
  let current=await run(a,"open",{url:origin+"/lesson"});
  await run(a,"new_tab",{url:origin+"/second"});
  const tabs=await run(a,"list_tabs");
  assert.deepEqual(tabs.tabs.map(t=>[t.id,t.active,t.title]),[[1,false,"Reading exercise"],[2,true,"Next chapter"]]);
  assert.equal((await run(a,"switch_tab",{tab_id:1})).title,"Reading exercise");
  await run(a,"close_tab",{tab_id:2},{dialogAction:"user"});
  assert.deepEqual((await run(a,"list_tabs")).tabs.map(t=>t.id),[1]);
  assert.equal((await executeAssistantBrowser(a,{action:"switch_tab",tab_id:2})).code,"browser_tab_missing");
  assert.equal((await executeAssistantBrowser(a,{action:"close_tab",tab_id:1},{dialogAction:"user"})).code,"browser_last_tab");
  assert.equal((await executeAssistantBrowser(b,{action:"list_tabs"})).code,"browser_no_session");
  assert.match(current.text,/JS ready: new/);
  current=await run(a,"fill",{element_index:lookup(current,"Word"),value:"volcano"});
  current=await run(a,"click",{element_index:lookup(current,"Remember word")});
  assert.match(current.text,/Saved volcano/);
  current=await run(a,"reload"); assert.match(current.text,/JS ready: volcano/);
  let preview;
  const receipt=await run(a,"screenshot",{}, {onPreview:e=>{preview=e;}});
  assert.equal(receipt.imageBase64,undefined); assert.equal(receipt.previewShown,true); assert.equal(preview.url,origin);
  const bytes=Buffer.from(preview.screenshot.split(",")[1],"base64");
  assert.deepEqual([...bytes.subarray(0,3)],[0xff,0xd8,0xff]);assert.ok(bytes.length>100);
  await run(a,"scroll",{direction:"down"});
  current=await run(a,"click",{link_text:"Next page"});
  assert.equal(current.title,"Next chapter");assert.match(current.text,/Chapter two/);
  assert.match((await run(a,"back")).text,/volcano/);
  assert.match((await run(a,"forward")).text,/Chapter two/);
  assert.match((await run(b,"open",{url:origin+"/lesson"})).text,/JS ready: new/);
  assert.equal((await run(a,"status")).active,true);
  const controller=new AbortController();
  const waiting=executeAssistantBrowser(a,{action:"open",url:origin+"/waiting"},{signal:controller.signal});
  await Promise.race([stalled, waiting.then(r=>{throw Error("Fixture did not stall: "+JSON.stringify(r));})]);
  controller.abort();
  const cancelled=await waiting;assert.equal(cancelled.ok,false);
  assert.equal((await run(a,"status")).active,false);
  assert.equal((await run(b,"status")).active,true,"closing/cancelling one context does not close another account");
  // The target is a reserved, non-public .invalid name and has no real service.
  const blocked=await executeAssistantBrowser(b,{action:"open",url:origin+"/redirect"});
  assert.equal(blocked.ok,false,"a redirect out of the public URL policy is not a successful browser action");
  // No response from the synthetic endpoint: Playwright navigation timeout or
  // the hard runtime deadline must settle this action instead of hanging.
  const start=Date.now();
  const timeout=await executeAssistantBrowser(b,{action:"open",url:origin+"/waiting"});
  assert.equal(timeout.ok,false);
  assert.ok(Date.now()-start<30000,"must settle no later than the runtime deadline and cleanup grace");
});

test("real, unmocked HTTPS internet navigation from the production browser", {
  skip:!(native&&network) && "opt in on an internet-enabled, sandboxed Debian worker",timeout:60_000
},async t=>{
  const {executeAssistantBrowser}=await import("../src/lib/assistant-browser-tool.ts");
  const scope=randomUUID();
  t.after(()=>executeAssistantBrowser(scope,{action:"close"}));
  const result=await executeAssistantBrowser(scope,{action:"open",url:"https://example.com/"});
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(result.engine,"chromium");
  assert.match(result.title,/Example Domain/i);
});
