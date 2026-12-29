import assert from "node:assert/strict";
import {after, before, test} from "node:test";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";
import {preview} from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
let browser, server, origin;
before(async () => {
  origin = process.env.IGSEEK_TEST_ORIGIN;
  if (!origin) {
    server = await preview({
      root, configFile:root+"vite.config.ts", logLevel:"error",
      build:{outDir:root+"dist/public"}, preview:{host:"127.0.0.1",port:0,strictPort:false},
    });
    origin = "http://127.0.0.1:"+server.httpServer.address().port;
  }
  browser = await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,
    args:["--disable-gpu","--disable-dev-shm-usage"]});
});
after(async () => { await browser?.close(); await server?.close(); });

for (const [width, height, lang, theme, reducedMotion] of [
  [360,800,"ru","dark","no-preference"], [1440,900,"en","light","no-preference"],
  [390,844,"ar","light","no-preference"], [360,800,"ru","dark","reduce"],
]) test(`new-chat motion, ${width}px ${lang}/${theme} ${reducedMotion}`, async t => {
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,
    serviceWorkers:"block",reducedMotion});
  t.after(()=>ctx.close());
  await ctx.addInitScript(({lang,theme})=>{
    const uid="local_welcome_motion";
    localStorage.setItem("igseek:local_user", JSON.stringify({uid,email:"motion@example.invalid",displayName:"Motion",token:"fixture"}));
    localStorage.setItem("igseek:new-chat-layout:" + uid, "old");
    for (const [key,value] of [["clean_slate_v6","1"],["has_logged_in","1"],["lang",lang],["theme",theme],["accent","default"]])
      localStorage.setItem("igseek:"+key,value);
    window.__welcomeEvents=[];
    addEventListener("animationstart",e=>{
      if(e.animationName.startsWith("ig-welcome-"))
        window.__welcomeEvents.push({name:e.animationName, protected:!!e.target.closest(".seek-signal,form.seek-compose")});
    },true);
  },{lang,theme});
  let modelCalls=0;
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) return route.abort();
    if(url.pathname==="/api/chat") modelCalls++;
    return url.pathname.startsWith("/api/") ? route.fulfill({json:{ok:true,items:[],messages:[],data:{}}}) : route.continue();
  });
  const page=await ctx.newPage(); page.setDefaultTimeout(10000);
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
  const deck=page.locator('.ig-welcome-deck[data-history-ready="true"]');
  await deck.waitFor();
  const pick=deck.locator(".ig-welcome-pick"), next=deck.locator(".ig-welcome-next");
  const title=pick.locator("strong");
  const hasMotion=reducedMotion==="no-preference";
  assert.equal(await title.evaluate(e=>getComputedStyle(e).animationName.includes("ig-welcome-deal")),hasMotion);
  if(hasMotion) await page.waitForFunction(()=>window.__welcomeEvents.some(e=>e.name==="ig-welcome-chip"));
  const snapshot=()=>page.evaluate(()=>{
    const rects=[".seek-signal>i",".seek-signal svg","form.seek-compose",".seek-welcome h1",".ig-welcome-next"]
      .map(s=>{const el=document.querySelector(s),r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height];});
    return {rects, overflow:document.documentElement.scrollWidth>innerWidth+1};
  });
  const settle=()=>page.evaluate(async()=>{
    await Promise.allSettled(document.getAnimations().filter(a=>a.animationName?.startsWith("ig-welcome-")).map(a=>a.finished));
  });
  await settle();
  const start=await snapshot(), original=await title.innerText();
  assert.equal(start.overflow,false);
  assert.equal(await page.locator(".seek-welcome .seek-signal path").count(),16);
  await next.focus();
  await page.evaluate(()=>{
    window.__welcomeNodes=[".ig-welcome-pick",".ig-welcome-next",".ig-welcome-copy",".ig-welcome-emoji"].map(s=>document.querySelector(s));
    window.__welcomeEvents.length=0;
  });
  await next.press("ArrowRight");
  await page.waitForFunction(val=>document.querySelector(".ig-welcome-copy strong").textContent!==val,original);
  if(hasMotion) await page.waitForFunction(()=>window.__welcomeEvents.filter(e=>e.name==="ig-welcome-deal").length===3);
  assert.ok(await next.evaluate(e=>e===document.activeElement));
  assert.deepEqual(await page.evaluate(()=>[".ig-welcome-pick",".ig-welcome-next",".ig-welcome-copy",".ig-welcome-emoji"]
    .map((s,i)=>document.querySelector(s)===window.__welcomeNodes[i])),[true,true,true,false]);
  // The keyboard, swiped card and actual pointer button all go through the same stable controls.
  await next.press("ArrowLeft");
  assert.equal(await title.innerText(),original);
  assert.deepEqual((await snapshot()).rects,start.rects,"The stationary fox, waves, composer, greeting and card button must not move on a card turn.");
  await pick.dispatchEvent("pointerdown",{pointerType:"touch",clientX:180,clientY:100});
  await pick.dispatchEvent("pointerup",{pointerType:"touch",clientX:90,clientY:101});
  assert.notEqual(await title.innerText(),original);
  await next.click(); await settle();
  const events=await page.evaluate(()=>window.__welcomeEvents);
  if (!hasMotion) assert.deepEqual(events,[]);
  assert.ok(events.every(e=>e.name==="ig-welcome-deal" && !e.protected),JSON.stringify(events));
  assert.equal((await snapshot()).overflow,false);
  await pick.click(); assert.ok((await page.locator("form.seek-compose textarea").inputValue()).length>0);
  assert.equal(modelCalls,0);
});
