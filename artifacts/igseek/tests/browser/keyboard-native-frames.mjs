// The real workspace and its CSS, with browser keyboard frames injected rather
// than a physical IME. No account, external model or remote response is used.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root=fileURLToPath(new URL("../../",import.meta.url));
let server, browser, cache, origin;
before(async()=>{
  cache=await mkdtemp(join(tmpdir(),"igseek-ime-"));
  server=await createServer({root,configFile:root+"vite.config.ts",cacheDir:cache,logLevel:"error",server:{host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
  await server.listen(); origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined});
});
after(async()=>{ await browser?.close(); await server?.close(); if(cache) await rm(cache,{recursive:true,force:true}); });

for (const [mode,appearance] of [["no-preference","classic"],["reduce","kitsun"]]) test("assistant follows keyboard frames: "+appearance+" / "+mode,async t=>{
  const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:mode,serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.addInitScript(appearance=>{
    const uid="local_keyboard_motion";
    for(const [k,v] of Object.entries({has_logged_in:"1",clean_slate_v6:"1",lang:"en",local_user:JSON.stringify({uid,email:"qa@example.invalid",token:"local-fixture"})}))localStorage.setItem("igseek:"+k,v);
    localStorage.setItem("igseek:assistant-appearance:v1:user:"+uid,appearance);
    localStorage.setItem("igseek:assistant-appearance:v1:guest",appearance);
    Object.defineProperty(visualViewport,"height",{get:()=>innerHeight-(window.fixtureOcclusion||0)});
  },appearance);
  await ctx.route("**/*",route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin) return route.abort();
    return u.pathname.startsWith("/api/")?route.fulfill({json:{ok:true,items:[],messages:[],data:{}}}):route.continue();
  });
  const page=await ctx.newPage(); page.setDefaultTimeout(20000);
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded"});
  const field=page.locator('.ig-assistant-view form textarea');
  await field.fill("Keep my unsent draft");
  await page.locator("#ig-launch").waitFor({state:"detached"});
  await page.locator('[data-assistant-appearance="'+appearance+'"] .ig-fox-trigger').waitFor();
  const frame=(gap)=>page.evaluate(async gap=>{
    window.fixtureOcclusion=gap; visualViewport.dispatchEvent(new Event("resize"));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const root=document.documentElement;
    const rect=s=>document.querySelector(s).getBoundingClientRect();
    const fox=rect(".ig-assistant-header-identity .ig-fox-video-orb");
    return {fox:fox.width, height:rect(".seek-root").height, formBottom:rect(".ig-assistant-view form").bottom,
      open:root.hasAttribute("data-ig-keyboard-open"), compact:parseFloat(root.style.getPropertyValue("--ig-ime-compact"))||0,
      scrimBottom:parseFloat(getComputedStyle(document.querySelector(".seek-head"),"::before").bottom), welcome:rect(".ig-a-welcome").top};
  },gap);
  const rest=await frame(0), almost=await frame(4), mid=await frame(90), open=await frame(280);
  assert.ok(Math.abs(rest.fox-almost.fox)<4,JSON.stringify({rest,almost}));
  if (appearance==="classic") assert.ok(Math.abs(rest.scrimBottom-almost.scrimBottom)<3,JSON.stringify({rest,almost}));
  assert.ok(rest.fox>mid.fox && mid.fox>open.fox,JSON.stringify({rest,mid,open}));
  assert.equal(open.fox,44); assert.equal(open.height,564); assert.ok(open.formBottom<=565);
  await field.evaluate(e=>e.blur());
  const halfClosed=await frame(90), last=await frame(4), closed=await frame(0);
  assert.ok(Math.abs(halfClosed.fox-mid.fox)<1);
  assert.ok(Math.abs(last.fox-closed.fox)<4);
  assert.equal(closed.fox,rest.fox); assert.equal(closed.open,false);
  assert.ok(Math.abs(last.formBottom-closed.formBottom)<6);
  assert.equal(closed.height,rest.height); assert.equal(await field.inputValue(),"Keep my unsent draft");
  assert.ok(Math.abs(last.welcome-closed.welcome)<10,JSON.stringify({rest,almost,mid,open,halfClosed,last,closed}));
});

// System chrome may return with a taller toolbar after keyboard dismissal,
// including on a phone that stayed in portrait throughout the interaction.
for (const rotate of [true,false]) test((rotate ? "rotated" : "portrait") + " toolbar change releases keyboard tracking after blur", async t => {
  const ctx=await browser.newContext({viewport:{width:393,height:873},hasTouch:true,isMobile:true,serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.addInitScript(()=>{
    const uid="local_keyboard_rotate";
    for (const [k,v] of Object.entries({has_logged_in:"1",clean_slate_v6:"1",lang:"en",local_user:JSON.stringify({uid,email:"qa@example.invalid",token:"fixture"})})) localStorage.setItem("igseek:"+k,v);
    window.testBrowserGap=36; window.testKeyboardGap=0;
    Object.defineProperty(visualViewport,"height",{get:()=>innerHeight-window.testBrowserGap-window.testKeyboardGap});
  });
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url()); if(url.origin!==origin) return route.abort();
    return url.pathname.startsWith("/api/")?route.fulfill({json:{ok:true,items:[],messages:[],data:{}}}):route.continue();
  });
  const page=await ctx.newPage(); await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded"});
  const input=page.locator(".ig-assistant-view textarea"); await input.waitFor(); await page.locator("#ig-launch").waitFor({state:"detached"});
  await input.fill("Keep during rotation");
  const frame=(ime,chrome)=>page.evaluate(async ([ime,chrome])=>{
    window.testKeyboardGap=ime; window.testBrowserGap=chrome;
    visualViewport.dispatchEvent(new Event("resize"));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const root=document.documentElement;
    return {tracking:root.hasAttribute("data-ig-keyboard-open"),progress:Number(root.style.getPropertyValue("--ig-ime-compact"))};
  },[ime,chrome]);
  assert.equal((await frame(240,36)).progress,1);
  if(rotate) await page.setViewportSize({width:873,height:393});
  // A width change alone did not turn the original 36px toolbar into an IME.
  assert.ok(Math.abs((await frame(90,36)).progress-.5)<.01);
  await input.evaluate(el=>el.blur());
  // A full keyboard may be held open during a native dismissal animation.
  // Never infer that a large, stable occlusion is a new browser toolbar.
  await frame(240,36);
  await page.waitForTimeout(380);
  assert.equal(await page.locator("html").getAttribute("data-ig-keyboard-open"),"");
  // The settled toolbar now uses 10px more chrome. No more viewport events
  // are required to remove stale keyboard-only styling.
  await frame(0,46);
  await page.waitForFunction(()=>!document.documentElement.hasAttribute("data-ig-keyboard-open"),null,{timeout:2000});
  assert.equal(await input.inputValue(),"Keep during rotation");
  // The next edit with the new toolbar must not reopen keyboard-only layout.
  await input.focus();
  assert.equal((await frame(0,46)).tracking,false);
  assert.ok(Math.abs((await frame(90,46)).progress-.5)<.01);
});
