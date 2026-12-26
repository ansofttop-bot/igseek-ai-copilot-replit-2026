// Device-emulated browser tests of the real Chat and Kitsun entry points.
// Local only: guest/fixture storage, deterministic SSE + synthetic visualViewport
// frames. This does not claim that Chromium displays a physical iOS/Android IME.
// Build the app, then run: node --test tests/browser/motion-round-composer.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin;
before(async()=>{
  server=await preview({root,configFile:root+"vite.config.ts",logLevel:"error",build:{outDir:process.env.IGSEEK_E2E_DIST||root+"dist/public"},preview:{host:"127.0.0.1",port:0}});
  origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--disable-dev-shm-usage"]});
});
after(async()=>{await browser?.close();if(server?.close)await server.close();else server?.httpServer.close();});

async function fixture(t, view, mobile, reducedMotion, size) {
  const ctx=await browser.newContext({locale:"en-US",reducedMotion,viewport:size,isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.route("**/*",route=>{
    const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
    if(u.pathname==="/api/background-chat")return route.fulfill({status:503,json:{code:"background_unavailable"}});
    if(u.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  await ctx.addInitScript(view=>{
    const uid=view==="chat"?"guest":"local_motion_keyboard";
    localStorage.setItem("igseek:local_user",JSON.stringify({uid,email:"motion@example.invalid",displayName:"Motion fixture",token:"fixture"}));
    for (const [k,v] of Object.entries({clean_slate_v6:"1",has_logged_in:"1",lang:"en",theme:"dark"}))localStorage.setItem("igseek:"+k,v);
    localStorage.setItem("igseek:assistant-appearance:v1:user:"+uid,"kitsun");
    localStorage.setItem("igseek:assistant-appearance:v1:guest","kitsun");
    const viewport=window.visualViewport;
    let simulated=null;
    const nativeHeight=Object.getOwnPropertyDescriptor(VisualViewport.prototype,"height").get;
    Object.defineProperty(viewport,"height",{configurable:true,get:()=>simulated??nativeHeight.call(viewport)});
    window.testViewportHeight=async height=>{
      simulated=height;viewport.dispatchEvent(new Event("resize"));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    };
    window.testTurns=0;
    const previous=window.fetch.bind(window);
    window.fetch=(input,init)=>{
      if(new URL(input instanceof Request?input.url:input,location.href).pathname!=="/api/chat")return previous(input,init);
      const stream=new ReadableStream({start(controller){
        window.testTurns++;
        const encoder=new TextEncoder();
        window.testFrame=(event,data)=>{
          controller.enqueue(encoder.encode("event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n"));
          if(event==="done")controller.close();
        };
      }});
      return Promise.resolve(new Response(stream,{headers:{"content-type":"text/event-stream"}}));
    };
  },view);
  const page=await ctx.newPage();page.setDefaultTimeout(12000);
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+"/app?tab="+view,{waitUntil:"domcontentloaded"});
  const form=page.locator(view==="chat"?"main.seek-shell form.seek-compose":"form[data-assistant-composer]");
  const field=form.locator("textarea");await field.waitFor();await page.waitForFunction(()=>!document.getElementById("ig-launch"));
  return {page,form,field,errors};
}
const focused=field=>field.evaluate(el=>document.activeElement===el);
const frames=(page,event,data)=>page.evaluate(([e,d])=>window.testFrame(e,d),[event,data]);
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

for(const view of ["chat","assistant"])for(const [mobile,mode,width,height] of [
  [true,"no-preference",393,852],[true,"reduce",360,740],[false,"reduce",1080,780],
]){
  test(view+": accepted send, draft focus and streamed reply; "+width+"px "+mode,async t=>{
    const {page,form,field,errors}=await fixture(t,view,mobile,mode,{width,height});
    await field.fill("   ");await form.evaluate(f=>f.requestSubmit());await settle(page);
    assert.equal(await focused(field),true,"rejected empty send must keep editing focus");
    assert.equal(await page.evaluate(()=>window.testTurns),0);
    await field.fill("Explain why paper folds.");
    await field.evaluate(el=>{
      el.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:"字"}));
      el.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",isComposing:true,keyCode:229,bubbles:true,cancelable:true}));
      el.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"字"}));
    });
    await settle(page);
    assert.equal(await page.evaluate(()=>window.testTurns),0,"IME confirm is not a send");
    assert.equal(await field.inputValue(),"Explain why paper folds.");
    assert.equal(await focused(field),true);

    const fullHeight=await page.evaluate(()=>Math.round(visualViewport.height));
    if(mobile){
      for(const inset of [20,100,253])await page.evaluate(h=>window.testViewportHeight(h),fullHeight-inset);
      await page.waitForFunction(()=>document.documentElement.hasAttribute("data-ig-keyboard-open"));
      await form.getByRole("button",{name:"Send",exact:true}).tap();
    }else await field.press("Enter");
    await page.waitForFunction(()=>window.testTurns===1);
    assert.equal(await focused(field),!mobile,mobile?"an accepted touch send should dismiss the editor":"desktop Enter should retain keyboard focus");
    if(mobile){
      for(const inset of [184,95,24,0]){
        await page.evaluate(h=>window.testViewportHeight(h),fullHeight-inset);
        if(inset>=95)assert.equal(await page.evaluate(()=>document.documentElement.hasAttribute("data-ig-keyboard-open")),true,"do not snap to resting height mid-close");
      }
      await page.waitForFunction(()=>!document.documentElement.hasAttribute("data-ig-keyboard-open"));
    }
    await field.fill("Draft for the next turn");
    await frames(page,"delta","First paragraph stays here.\n\n");
    const reply=page.locator(view==="chat"?'.seek-feed > [data-role="assistant"]':'[data-assistant-bubble="assistant"]').last();
    await reply.getByText("First paragraph stays here.",{exact:true}).waitFor();
    await reply.evaluate(el=>{window.testReplyNode=el;window.testFirstParagraph=el.querySelector("p");});
    await frames(page,"delta","Another visible paragraph.");
    await page.waitForFunction(()=>window.testReplyNode?.textContent.includes("Another visible paragraph."));
    assert.ok(await reply.evaluate(e=>window.testReplyNode===e&&e.contains(window.testFirstParagraph)),"a settled prefix should not unmount when another paragraph arrives");
    assert.ok(await reply.evaluate(e=>getComputedStyle(e).visibility==="visible"&&Number(getComputedStyle(e).opacity)>.5),"readable during streaming");
    assert.equal(await focused(field),true,"next draft focus must survive arriving tokens");
    assert.equal(await field.inputValue(),"Draft for the next turn");
    if(mode==="reduce"){
      assert.equal(await reply.evaluate(e=>e.getAnimations().some(a=>a.playState==="running"&&a.effect?.getTiming().duration>0)),false);
    }
    const lines=Array.from({length:50},(_,i)=>"Visible row "+i).join("\n\n");
    await frames(page,"delta","\n\n"+lines);
    await page.waitForFunction(()=>window.testReplyNode?.textContent.includes("Visible row 49"));
    const scroll=page.locator(view==="chat"?"[data-scroll-container].seek-scroll":".ig-a-feed");
    // A real upward gesture needs an established scroll range. A delta may be
    // visible a frame before ResizeObserver/rAF has followed it to the bottom.
    // Assert the actual starting state instead of accidentally scrolling 0 -> 0.
    await page.waitForFunction(selector=>{
      const el=document.querySelector(selector);
      return el && el.scrollTop>220 && el.scrollHeight-el.clientHeight-el.scrollTop<4;
    },view==="chat"?"[data-scroll-container].seek-scroll":".ig-a-feed");
    await scroll.evaluate(el=>{el.scrollTo({top:0,behavior:"instant"});el.dispatchEvent(new Event("scroll"));});
    await settle(page);
    const y=await scroll.evaluate(el=>el.scrollTop);
    assert.ok(await scroll.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop>220),"fixture actually reads earlier content");
    await frames(page,"delta","\n\nFinal line of the reply.");
    await page.waitForFunction(()=>window.testReplyNode?.textContent.includes("Final line of the reply."));
    await frames(page,"done",1);
    await form.getByRole("button",{name:"Stop",exact:true}).waitFor({state:"detached"});
    await settle(page);
    assert.ok(Math.abs((await scroll.evaluate(el=>el.scrollTop))-y)<=3,"reading position must not jump to the bottom");
    assert.equal(await field.inputValue(),"Draft for the next turn");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.deepEqual(errors,[]);
  });
}
