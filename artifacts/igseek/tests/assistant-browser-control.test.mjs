import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {parseBrowserControl,handleAssistantBrowserControl} from "../src/lib/assistant-browser-control.ts";
import {verifiedBrowserScope,executeAssistantBrowser} from "../src/lib/assistant-browser-tool.ts";
import {runChromiumBrowser} from "../src/lib/chromium-workspace-browser.ts";

const user=randomUUID(), other=randomUUID(), thread="assistant_"+user, controlId=randomUUID(), frameId=randomUUID();
const fake=(body,token="test")=>new Request("https://igseek.test/api/browser-control",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(body)});
test("human action parsing cannot create sessions, inject host options or send arbitrary keys",()=>{
  assert.equal(parseBrowserControl({threadId:thread,action:"open",url:"https://example.com"}),undefined);
  assert.equal(parseBrowserControl({threadId:thread,action:"manual_click",controlId,frameId,x:2,y:0}),undefined);
  assert.equal(parseBrowserControl({threadId:thread,action:"manual_key",controlId,frameId,key:"Control+L"}),undefined);
  assert.equal(parseBrowserControl({threadId:thread,action:"manual_open",controlId,frameId,url:"http://127.0.0.1"}),undefined);
  assert.equal(parseBrowserControl({threadId:thread,action:"manual_scroll",controlId,frameId,x:.5,y:.5,deltaX:0,deltaY:99999}),undefined);
  const p=parseBrowserControl({threadId:thread,action:"manual_click",controlId,frameId,x:.2,y:.8,scope:"forged",preview:false,signal:"junk"});
  assert.deepEqual(p.input,{action:"manual_click",controlId,frameId,x:.2,y:.8});
});
test("manual endpoint enforces verified identities and thread ownership, sends image not page text",async()=>{
  let calls=0;
  const deps={authorize:async()=>({denied:null,plan:"pro"}),verify:async token=>token==="test"?{id:user,isJwt:true}:null,run:async p=>{calls++;assert.equal(p.scope,verifiedBrowserScope(user,thread));return {ok:true,engine:"chromium",url:"https://example.com",title:"Example",imageBase64:"/9j/AAAA",mimeType:"image/jpeg",controlId,frameId,text:"do not transmit",fields:{password:"secret"}};}};
  let r=await handleAssistantBrowserControl(fake({threadId:thread,action:"manual_takeover"},"bad"),deps);assert.equal(r.status,401);
  r=await handleAssistantBrowserControl(fake({threadId:"assistant_"+other,action:"manual_takeover"}),deps);assert.equal(r.status,403);
  r=await handleAssistantBrowserControl(fake({threadId:thread,action:"manual_takeover"}),deps);
  assert.equal(r.status,200);assert.equal(calls,1);const data=await r.json();assert.equal(data.controlId,controlId);assert.equal(data.frameId,frameId);assert.equal(data.preview.screenshot,"data:image/jpeg;base64,/9j/AAAA");assert.equal(data.preview.text,undefined);assert.equal(data.text,undefined);
});
test("native Chromium manual control, wheel, pointer, input, release and isolation",{skip:process.env.IGSEEK_BROWSER_TEST_NATIVE!=="1",timeout:120_000},async t=>{
  const {chromium}=await import("playwright-core");
  const launch=chromium.launch.bind(chromium);
  t.mock.method(chromium,"launch",async opts=>{
    assert.equal(opts.chromiumSandbox,true);
    const browser=await launch(opts);
    const newContext=browser.newContext.bind(browser);
    t.mock.method(browser,"newContext",async options=>{
      const context=await newContext(options);const np=context.newPage.bind(context);
      t.mock.method(context,"newPage",async()=>{
        const page=await np();await page.route("https://fixture.example.com/",route=>route.fulfill({contentType:"text/html",body:`<!doctype html><title>Manual fixture</title><style>body{margin:0;height:2500px}input{position:fixed;top:15px;left:15px;width:200px;height:40px}button{position:fixed;top:70px;left:15px;width:200px;height:40px}</style><input aria-label="Word" id="word"><button onclick="document.querySelector('p').textContent=document.querySelector('input').value">Set word</button><p>Unchanged</p>` }));return page;
      });
      return context;
    });
    return browser;
  });
  const scope=verifiedBrowserScope(user,thread);
  const workspace=async()=>{throw Error("no workspace needed")};
  const manual=async(action,values={})=>runChromiumBrowser({scope,action,preview:true,...values},workspace);
  t.after(()=>executeAssistantBrowser(scope,{action:"close"}));
  let r=await executeAssistantBrowser(scope,{action:"open",url:"https://fixture.example.com/"});assert.equal(r.ok,true,JSON.stringify(r));
  r=await executeAssistantBrowser(scope,{action:"scroll",direction:"down",pixels:700});assert.equal(r.ok,true,JSON.stringify(r));assert.ok(r.scroll.y>100,JSON.stringify(r.scroll));
  let m=await manual("manual_takeover");assert.equal(m.ok,true);assert.ok(m.controlId);assert.ok(m.imageBase64);
  assert.equal((await executeAssistantBrowser(scope,{action:"scroll",direction:"down"})).code,"browser_manual_control");
  assert.equal((await executeAssistantBrowser(scope,{action:"close"})).code,"browser_manual_control");
  const c=m.controlId; const first=m.frameId;
  assert.equal((await manual("manual_click",{controlId:randomUUID(),frameId:first,x:.1,y:.04})).code,"browser_manual_expired");
  m=await manual("manual_click",{controlId:c,frameId:first,x:.1,y:.05});assert.equal(m.ok,true);assert.notEqual(m.frameId,first);
  assert.equal((await manual("manual_click",{controlId:c,frameId:first,x:.1,y:.05})).code,"browser_stale_frame");
  m=await manual("manual_type",{controlId:c,frameId:m.frameId,value:"volcano"});assert.equal(m.ok,true);
  m=await manual("manual_click",{controlId:c,frameId:m.frameId,x:.1,y:.14});assert.equal(m.ok,true);
  m=await manual("manual_scroll",{controlId:c,frameId:m.frameId,x:.5,y:.6,deltaX:0,deltaY:400});assert.equal(m.ok,true);
  m=await manual("manual_release",{controlId:c});assert.equal(m.ok,true);
  r=await executeAssistantBrowser(scope,{action:"extract"});assert.equal(r.ok,true,JSON.stringify(r));assert.match(r.text,/volcano/);
});
