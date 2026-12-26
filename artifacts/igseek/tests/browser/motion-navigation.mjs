// Run after the app build. Optionally point IGSEEK_MOTION_PREVIEW to a local
// running build; no model, database or external account is contacted.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer, loadConfigFromFile, preview } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = fileURLToPath(new URL("../../", import.meta.url));
let server, origin, browser, cacheDir;
before(async () => {
  if (process.env.IGSEEK_MOTION_PREVIEW) {
    origin = new URL(process.env.IGSEEK_MOTION_PREVIEW).origin;
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname));
  } else if (process.env.IGSEEK_MOTION_DEV === "1") {
    cacheDir = await mkdtemp(join(tmpdir(),"igseek-nav-vite-"));
    const c = await loadConfigFromFile({command:"serve",mode:"development"},root+"vite.config.ts");
    server = await createServer({...c.config,root,configFile:false,cacheDir,plugins:c.config.plugins.filter(p=>p?.name!=="runtime-error-plugin"),
      logLevel:"error",server:{...c.config.server,host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
    await server.listen();
    origin = "http://127.0.0.1:" + server.httpServer.address().port;
  } else {
    server = await preview({ root, configFile: root+"vite.config.ts", logLevel:"error", preview: { host: "127.0.0.1", port: 0, strictPort: false } });
    origin = "http://127.0.0.1:" + server.httpServer.address().port;
  }
  browser = await chromium.launch({ executablePath: process.env.IGSEEK_TEST_CHROMIUM, args: ["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking"] });
});
after(async () => { await browser?.close(); await server?.close(); if(cacheDir) await rm(cacheDir,{recursive:true,force:true}); });

for (const [width, height, language, motion] of [
  [360, 800, "ru", "no-preference"], [1280, 900, "en", "no-preference"], [390, 844, "ar", "reduce"]
]) {
  test(`drawer / model details / rail: ${width}px, ${language}, ${motion}`, async (t) => {
    const mobile = width < 600;
    const ctx = await browser.newContext({ viewport:{width,height}, reducedMotion:motion, hasTouch:mobile, isMobile:mobile, serviceWorkers:"block" });
    t.after(() => ctx.close());
    await ctx.addInitScript((lang) => {
      const uid = "local_motion_nav_fixture";
      localStorage.setItem("igseek:local_user", JSON.stringify({uid,email:"motion@example.invalid",displayName:"Motion",token:"fixture"}));
      localStorage.setItem("igseek:local_db:chats", JSON.stringify([{id:"motion_history",user_id:uid,title:"Navigation test",updated_at:"2026-07-12T10:00:00Z",is_saved:false,project_id:null}]));
      for (const [key,value] of Object.entries({clean_slate_v6:"1",has_logged_in:"1",lang,theme:lang==="ru"?"dark":"light",accent:"default"})) localStorage.setItem("igseek:"+key,value);
    }, language);
    let chatCalls=0;
    await ctx.route("**/*",route => {
      const u = new URL(route.request().url());
      if (u.origin !== origin) return route.abort();
      if (u.pathname === "/api/chat") chatCalls++;
      return u.pathname.startsWith("/api/") ? route.fulfill({ json:{ ok:true, items:[], messages:[], data:{} } }) : route.continue();
    });
    const page=await ctx.newPage(), errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
    await page.locator("main[data-new-chat=true] .ig-welcome-deck").waitFor();
    await page.locator("#ig-launch").waitFor({state:"detached"});
    const head=page.locator("main[data-new-chat=true] > header.seek-head");
    const drawerButton=head.locator(".seek-round"), modelButton=head.locator(".seek-model-trigger");
    const drawer=page.locator(".seek-drawer"), sheet=page.locator(".ig-model-sheet");
    const name=locator=>locator.evaluate(e=>getComputedStyle(e).animationName);
    const reversible = motion !== "reduce" && await page.evaluate(()=>CSS.supports("transition-behavior: allow-discrete"));
    const entryName = fallback => motion === "reduce" ? "none" : reversible ? "ig-nav-presence-in" : fallback;
    if (reversible) await page.evaluate(() => {
      const freezeFirstTravel = e => {
        if (e.propertyName !== "transform" || !e.target.matches(".seek-drawer[data-state=open]")) return;
        const slide = e.target.getAnimations().find(a => a.transitionProperty==="transform");
        if (!slide) return;
        slide.pause(); slide.currentTime=85;
        document.removeEventListener("transitionrun", freezeFirstTravel);
      };
      document.addEventListener("transitionrun", freezeFirstTravel);
    });
    // Focus the originating control explicitly, including on touch platforms
    // where native tap-focus is OS-dependent. Exercise the keyboard path too.
    await drawerButton.focus(); await page.keyboard.press("Enter");
    await drawer.waitFor();
    assert.equal(await name(drawer),entryName("seek-drawer-in"));
    if (reversible) {
      // Escape during entry, before the drawer reaches its final position.
      // Compare samples around the state change, not machine-dependent timing.
      await page.waitForFunction(()=>document.querySelector(".seek-drawer")?.getAnimations()
        .some(a=>a.transitionProperty==="transform" && a.playState==="paused"),{},{timeout:2000});
      const probe = await drawer.evaluate(async el => {
        const slide = el.getAnimations().find(a => a.transitionProperty==="transform");
        if (!slide) throw Error("drawer transition disappeared");
        slide.pause(); slide.currentTime=85;
        const before = el.getBoundingClientRect().left;
        el.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
        await Promise.resolve();
        const after = el.getBoundingClientRect().left;
        return { before, after, phase: el.dataset.state };
      });
      assert.equal(probe.phase,"closed");
      assert.ok(Math.abs(probe.before)>3,"drawer should start closing before reaching its rest position");
      assert.ok(Math.abs(probe.before-probe.after)<3,"drawer must not snap open on early dismissal");
      await drawer.waitFor({state:"detached"});
      await drawerButton.press("Enter"); await drawer.waitFor();
    }
    await page.keyboard.press("Tab");
    assert.ok(await drawer.evaluate(e=>e.contains(document.activeElement)));
    // A real, nested Radix popover restores focus to its own trigger without
    // dismissing the modal drawer. Escape again then returns to the header.
    const action = drawer.locator(".seek-history [aria-haspopup]").first();
    await action.focus(); await page.keyboard.press("Enter");
    const pop = page.locator(".seek-menu");
    await pop.waitFor();
    assert.equal(await name(pop),entryName("seek-float-in"));
    await page.keyboard.press("Escape"); await pop.waitFor({state:"detached"});
    await page.waitForFunction(()=>document.activeElement?.matches(".seek-history [aria-haspopup]"));
    await page.keyboard.press("Escape"); await drawer.waitFor({state:"detached"});
    await page.waitForFunction(()=>document.activeElement?.matches(".seek-head .seek-round"));
    await modelButton.focus(); await page.keyboard.press("Enter");
    await sheet.waitFor();
    assert.equal(await name(sheet), entryName("seek-float-in"));
    const style=await sheet.evaluate(e=>({top:e.offsetTop,width:e.offsetWidth}));
    assert.ok(style.width>0 && style.width<=width && style.top<=68);
    assert.equal(await sheet.evaluate(e=>getComputedStyle(e).borderTopLeftRadius),"22px");
    const resized = page.evaluate(() => new Promise(resolve => {
      const el = document.querySelector(".ig-model-sheet");
      const source = el.querySelector(".seek-choice-body").offsetHeight;
      const observer = new MutationObserver(() => {
        const body = el.querySelector(".seek-choice-body[data-level=detail]");
        if (!body) return;
        observer.disconnect();
        const keys = body.getAnimations().flatMap(a => a.effect?.getKeyframes() || []).filter(k=>k.height);
        resolve({ source, keys:keys.map(k=>parseFloat(k.height)) });
      });
      observer.observe(el,{childList:true,subtree:true});
    }));
    await sheet.locator(".seek-choice-link").last().click();
    const detail=sheet.locator(".seek-choice-body[data-level=detail]");
    await detail.waitFor();
    const span = await resized;
    if (motion === "reduce") assert.deepEqual(span.keys, []);
    else {
      assert.equal(span.keys.length,2,"model details should resize within the existing dialog");
      assert.ok(Math.abs(span.source-span.keys[0])<2);
      assert.notEqual(span.keys[0],span.keys[1]);
    }
    assert.equal(await name(detail),motion==="reduce"?"none":"seek-step-in");
    await page.keyboard.press("Escape"); await sheet.locator("[data-level=root]").waitFor();
    await page.keyboard.press("Escape"); await sheet.waitFor({state:"detached"});
    await page.waitForFunction(()=>document.activeElement?.matches(".seek-model-trigger"));
    if (!mobile) {
      const label=page.locator(".ig-chat-rail nav button:not([aria-current]) > span").first();
      await label.hover();
      await page.waitForFunction(()=>getComputedStyle(document.querySelector(".ig-chat-rail nav button:hover > span")).translate.startsWith("2px"));
      assert.ok(await label.evaluate(e=>e.parentElement.getBoundingClientRect().width>=44));
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]); assert.equal(chatCalls,0);
  });
}
