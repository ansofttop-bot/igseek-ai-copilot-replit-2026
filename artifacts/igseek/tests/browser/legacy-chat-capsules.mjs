import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {fileURLToPath} from "node:url";
import {mkdir} from "node:fs/promises";
import path from "node:path";
import {chromium} from "playwright-core";
import {preview} from "vite";

const root=fileURLToPath(new URL("../../",import.meta.url));
let browser,server,origin;
before(async()=>{
  origin=process.env.IGSEEK_TEST_ORIGIN;
  if(!origin){
    server=await preview({root,configFile:root+"vite.config.ts",logLevel:"error",build:{outDir:root+"dist/public"},
      preview:{host:"127.0.0.1",port:0,strictPort:false}});
    origin="http://127.0.0.1:"+server.httpServer.address().port;
  }
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--disable-gpu","--disable-dev-shm-usage"]});
});
after(async()=>{await browser?.close();await server?.close();});

for(const [width,height,lang,theme,reduce] of [
  [360,800,"ru","dark",false],[390,844,"ar","light",false],
  [1440,900,"en","dark",false],[360,800,"en","light",true],
]) test(`old quick-tool capsules at ${width}px, ${lang}/${theme}`,async t=>{
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,
    reducedMotion:reduce?"reduce":"no-preference",serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.addInitScript(({lang,theme})=>{
    const uid="local_capsules_fixture";
    localStorage.setItem("igseek:local_user",JSON.stringify({uid,email:"capsules@example.invalid",displayName:"Capsules",token:"fixture"}));
    localStorage.setItem("igseek:new-chat-layout:" + uid, "old");
    for (const [k,v] of [["clean_slate_v6","1"],["has_logged_in","1"],["lang",lang],["theme",theme],["accent","default"]])
      localStorage.setItem("igseek:"+k,v);
    window.__chipEntries=0;
    addEventListener("animationstart",event=>{if(event.animationName==="ig-welcome-chip")window.__chipEntries++;},true);
  },{lang,theme});
  let modelCalls=0;
  await ctx.route("**/*",route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(u.pathname==="/api/chat")modelCalls++;
    return u.pathname.startsWith("/api/")?route.fulfill({json:{ok:true,items:[],messages:[],data:{}}}):route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(10000);
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
  const rail=page.locator('main[data-new-chat="true"] .seek-chips'), chips=rail.locator(":scope > button");
  await rail.waitFor();
  assert.equal(await chips.count(),8,"All original tools must be available directly in the rail");
  assert.equal(await rail.locator(".ig-chat-more-tools").count(),0);
  const styles=await rail.evaluate(el=>({
    gap:getComputedStyle(el).gap,
    scrollable:el.scrollWidth>el.clientWidth,
    buttons:[...el.children].map(b=>{
      const style=getComputedStyle(b),rect=b.getBoundingClientRect();
      return {radius:parseFloat(style.borderRadius),height:rect.height,bg:style.backgroundColor,whiteSpace:style.whiteSpace,title:b.title};
    }),
  }));
  assert.equal(styles.gap,"8px");
  assert.ok(styles.buttons.every(b=>b.radius===99 && b.height>=44 && b.whiteSpace==="nowrap"),JSON.stringify(styles.buttons));
  const expected=theme==="dark"?"rgb(17, 17, 17)":"rgb(245, 245, 246)";
  assert.ok(styles.buttons.every(b=>b.bg===expected));
  if(theme==="dark"){
    for(const selector of [".ig-welcome-card","form.seek-compose"]){
      assert.equal(await page.locator(selector).evaluate(el=>getComputedStyle(el).backgroundColor),expected,selector);
    }
  }
  if(width<600) assert.equal(styles.scrollable,true);
  assert.ok(styles.buttons.every(b=>b.title));
  if(!reduce) await page.waitForFunction(()=>window.__chipEntries>0);
  else assert.equal(await page.evaluate(()=>window.__chipEntries),0);
  assert.equal(await page.locator(".seek-welcome .seek-signal path").count(),16);
  assert.equal(await page.locator(".ig-welcome-deck").count(),1);
  assert.equal(await page.locator(".seek-welcome .seek-signal>i").evaluate(e=>e.getAnimations().length),0);
  assert.equal(await page.locator("form.seek-compose").evaluate(e=>parseFloat(getComputedStyle(e).borderRadius)),999);
  if(process.env.IGSEEK_VISUAL_DIR){
    await mkdir(process.env.IGSEEK_VISUAL_DIR,{recursive:true});
    await page.screenshot({path:path.join(process.env.IGSEEK_VISUAL_DIR,`new-chat-capsules-${width}-${theme}.png`),animations:"disabled"});
  }
  const search=chips.nth(4);
  await search.scrollIntoViewIfNeeded();
  await search.click();assert.equal(await search.getAttribute("aria-pressed"),"true");
  await search.evaluate(async e=>{await Promise.allSettled(e.getAnimations().map(a=>a.finished));});
  assert.notEqual(await search.evaluate(e=>getComputedStyle(e).backgroundColor),styles.buttons[4].bg);
  await search.click();assert.equal(await search.getAttribute("aria-pressed"),"false");
  // Every full label is still keyboard-reachable at 200%; horizontal overflow
  // remains local to the rail, not the application viewport.
  await page.evaluate(()=>{document.documentElement.style.fontSize="200%"});
  await chips.last().focus();assert.ok(await chips.last().evaluate(e=>e===document.activeElement));
  assert.ok(await chips.last().evaluate(e=>{
    const b=e.getBoundingClientRect(),r=e.parentElement.getBoundingClientRect();
    return b.right>r.left && b.left<r.right;
  }));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.evaluate(()=>{document.documentElement.style.fontSize=""});
  await chips.nth(3).click();
  assert.ok((await page.locator("form.seek-compose textarea").inputValue()).length>0);
  assert.equal(await rail.count(),0);
  assert.equal(modelCalls,0);
});
