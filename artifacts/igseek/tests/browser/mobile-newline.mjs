// Real chat and assistant entry points, local fixture data and no model network.
// Desktop Chromium's device emulation exercises key handling, not a physical IME.
import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {fileURLToPath} from "node:url";
import {preview} from "vite";
import {chromium,devices} from "playwright-core";
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin;
before(async()=>{
  server=await preview({root,configFile:root+"vite.config.ts",build:{outDir:process.env.IGSEEK_E2E_DIST||root+"dist/public"},preview:{host:"127.0.0.1",port:0}});
  origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--disable-dev-shm-usage"]});
});
after(async()=>{await browser?.close();await server?.close();});
async function fixture(t, view, kind){
  const android=devices["Pixel 5"].userAgent;
  const opts=kind==="touch"?{viewport:{width:393,height:852},hasTouch:true,isMobile:true,userAgent:android}:kind==="android-webview"?{viewport:{width:393,height:852},hasTouch:false,isMobile:false,userAgent:android+" IGseekAndroidApp"}:{viewport:{width:1080,height:780},hasTouch:false,isMobile:false};
  const ctx=await browser.newContext({...opts,locale:"en-US",reducedMotion:"reduce",serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.addInitScript(view=>{
    const uid=view==="assistant"?"local_newline_fixture":"guest";
    localStorage.setItem("igseek:local_user",JSON.stringify({uid,email:"fixture@example.invalid",displayName:"Fixture",token:"fixture"}));
    for(const [k,v] of Object.entries({clean_slate_v6:"1",has_logged_in:"1",lang:"en",theme:"dark"}))localStorage.setItem("igseek:"+k,v);
    localStorage.setItem("igseek:assistant-appearance:v1:user:"+uid,"kitsun");
    const previous=window.fetch.bind(window); window.captureTurns=[];
    window.fetch=(input,init)=>{
      if(new URL(input instanceof Request?input.url:input,location.href).pathname!=="/api/chat")return previous(input,init);
      window.captureTurns.push(JSON.parse(init.body));
      return Promise.resolve(new Response('event: delta\ndata: "Fixture answer"\n\nevent: done\ndata: 1\n\n',{headers:{"content-type":"text/event-stream"}}));
    };
  },view);
  await ctx.route("**/*",r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();
    if(u.pathname==="/api/background-chat")return r.fulfill({status:503,json:{code:"background_unavailable"}});
    if(u.pathname.startsWith("/api/"))return r.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return r.continue();});
  const p=await ctx.newPage();p.setDefaultTimeout(15000);const errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.goto(origin+"/app?tab="+view,{waitUntil:"domcontentloaded"});
  const form=p.locator(view==="chat"?"main.seek-shell form.seek-compose":"form[data-assistant-composer]");
  const field=form.locator("textarea");await field.waitFor();await p.waitForFunction(()=>!document.getElementById("ig-launch"));
  return {p,form,field,errors};
}
const count=p=>p.evaluate(()=>window.captureTurns.length);
const turnText=(p,i=0)=>p.evaluate(i=>window.captureTurns[i].messages.filter(m=>m.role==="user").at(-1).content,i);
const multiline=async field=>{
  await field.fill("First line");await field.press("End");await field.press("Enter");await field.press("Enter");await field.pressSequentially("Second paragraph");
};
async function assertImeNotSend(p,field,expected){
  const result=await field.evaluate(el=>{
    el.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:"字"}));
    const event=new KeyboardEvent("keydown",{key:"Enter",code:"Enter",isComposing:true,keyCode:229,bubbles:true,cancelable:true});
    const prevented=!el.dispatchEvent(event);el.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"字"}));return prevented;
  });
  assert.equal(result,false);assert.equal(await field.inputValue(),expected);assert.equal(await count(p),0);
}
for(const [view,kind] of [["chat","touch"],["chat","android-webview"],["assistant","touch"]])test(`${view} ${kind}: plain Enter forms two lines, explicit Send sends one exact message`,async t=>{
  const {p,form,field,errors}=await fixture(t,view,kind);await multiline(field);
  assert.equal(await count(p),0,"mobile paragraph key must not call AI");assert.equal(await field.inputValue(),"First line\n\nSecond paragraph");
  assert.equal(await field.getAttribute("enterkeyhint"),"enter");await assertImeNotSend(p,field,"First line\n\nSecond paragraph");
  await form.getByRole("button",{name:"Send",exact:true}).click();await p.waitForFunction(()=>window.captureTurns.length===1);
  assert.equal(await turnText(p),"First line\n\nSecond paragraph");
  assert.equal(await field.evaluate(e=>document.activeElement===e),false,"accepted touch send dismisses editor");
  assert.deepEqual(errors,[]);
});

test("desktop: Shift+Enter stays multiline and plain Enter submits",async t=>{
 const {p,form,field,errors}=await fixture(t,"chat","desktop");
 await field.fill("First line");await field.press("End");await field.press("Shift+Enter");await field.press("Shift+Enter");await field.pressSequentially("Second paragraph");
 await assertImeNotSend(p,field,"First line\n\nSecond paragraph");await field.press("Enter");await p.waitForFunction(()=>window.captureTurns.length===1);
 assert.equal(await turnText(p),"First line\n\nSecond paragraph");assert.equal(await field.evaluate(e=>document.activeElement===e),true);assert.deepEqual(errors,[]);
});

test("hardware Ctrl/Meta+Enter remains an explicit send shortcut on a touch device",async t=>{
  const {p,form,field,errors}=await fixture(t,"chat","touch");
  await field.fill("Control shortcut");await field.press("Control+Enter");await p.waitForFunction(()=>window.captureTurns.length===1);
  assert.equal(await turnText(p),"Control shortcut");await p.getByText("Fixture answer",{exact:true}).first().waitFor();
  await form.getByRole("button",{name:"Stop",exact:true}).waitFor({state:"detached"});
  await field.fill("Meta shortcut");await field.press("Meta+Enter");await p.waitForFunction(()=>window.captureTurns.length===2);
  assert.equal(await turnText(p,1),"Meta shortcut");assert.deepEqual(errors,[]);
});

test("mobile inline edit: Enter edits paragraph; explicit save opens branch options, original remains",async t=>{
  const {p,form,field,errors}=await fixture(t,"chat","touch");
  await field.fill("Original fixture");await form.getByRole("button",{name:"Send",exact:true}).tap();await p.getByText("Fixture answer",{exact:true}).waitFor();
  const bubble=p.getByText("Original fixture",{exact:true});await bubble.scrollIntoViewIfNeeded();
  const cdp=await p.context().newCDPSession(p);const box=await bubble.boundingBox();
  try{await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});await p.waitForTimeout(600);await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});}finally{await cdp.detach();}
  await p.getByRole("button",{name:"Edit",exact:true}).click();const edit=p.locator(".seek-feed textarea");await edit.waitFor();
  await edit.fill("Edited first");await edit.press("End");await edit.press("Enter");await edit.pressSequentially("Edited second");
  assert.equal(await edit.inputValue(),"Edited first\nEdited second");assert.equal(await p.getByRole("alertdialog").count(),0,"Enter is not Save on mobile");
  const imePrevented=await edit.evaluate(el=>{
    el.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:"字"}));
    const event=new KeyboardEvent("keydown",{key:"Enter",code:"Enter",isComposing:true,keyCode:229,bubbles:true,cancelable:true});
    const prevented=!el.dispatchEvent(event);el.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"字"}));return prevented;
  });
  assert.equal(imePrevented,false);assert.equal(await p.getByRole("alertdialog").count(),0);
  assert.equal(await edit.getAttribute("enterkeyhint"),"enter");await p.getByRole("button",{name:"Save & regenerate",exact:true}).click();
  await p.getByRole("alertdialog").waitFor();assert.equal(await count(p),1);
  await p.getByRole("alertdialog").getByRole("button",{name:"Cancel"}).click();assert.equal(await p.getByText("Original fixture",{exact:true}).count(),1);assert.deepEqual(errors,[]);
});
