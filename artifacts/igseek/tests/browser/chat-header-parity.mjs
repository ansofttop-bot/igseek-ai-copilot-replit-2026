// Compare independent controls in new and active Chat through the real entry point.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { createServer, loadConfigFromFile } from "vite";
const root=fileURLToPath(new URL("../../",import.meta.url));
let browser,server,origin,cache;
before(async()=>{
  cache=await mkdtemp(join(tmpdir(),"igseek-chat-parity-"));
  const c=await loadConfigFromFile({command:"serve",mode:"development"},root+"vite.config.ts");
  server=await createServer({...c.config,root,configFile:false,cacheDir:cache,plugins:c.config.plugins.filter(p=>p?.name!=="runtime-error-plugin"),
    logLevel:"error",server:{...c.config.server,host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
  await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async()=>{await browser?.close();await server?.close();if(cache)await rm(cache,{recursive:true,force:true})});

for(const [width,height,lang,theme] of [[320,740,"ru","dark"],[360,800,"ru","dark"],[390,844,"en","light"],[768,1024,"ar","dark"],[1440,900,"en","light"]]){
  test(`New ↔ active header: ${width}px ${theme} ${lang}`,async t=>{
    const touch=width<600,ctx=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,reducedMotion:"reduce",serviceWorkers:"block"});
    t.after(()=>ctx.close());
    await ctx.addInitScript(({lang,theme})=>{
      localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_composer_parity",email:"composer@example.invalid",displayName:"Fixture",token:"fixture-only"}));
      localStorage.setItem("igseek:new-chat-layout:local_composer_parity", "old");
      for(const [k,v] of Object.entries({clean_slate_v6:"1",has_logged_in:"1",lang,theme,accent:"default"}))localStorage.setItem("igseek:"+k,v);
      // Exercise the real speech hook with a deterministic local recognizer
      // callback, never the microphone or a remote transcription provider.
      window.SpeechRecognition=class {
        start(){this.onstart?.();}
        stop(){const r={0:{transcript:"Fixture dictation"},length:1,isFinal:true};this.onresult?.({results:[r]});this.onend?.();}
        abort(){this.onend?.();}
      };
      // Emulate the OS visual viewport when the keyboard occupies screen space.
      const viewport=window.visualViewport;
      if(viewport){
        const getter=Object.getOwnPropertyDescriptor(VisualViewport.prototype,"height")?.get;
        if(getter)Object.defineProperty(viewport,"height",{configurable:true,get(){return window.__fixtureKeyboardHeight??getter.call(viewport);}});
      }
      window.__streams=0;
      const original=window.fetch.bind(window);
      window.fetch=(input,init)=>{
        if(new URL(input instanceof Request?input.url:input,location.href).pathname!=="/api/chat")return original(input,init);
        const stream=new ReadableStream({start(controller){
          ++window.__streams;
          const enc=s=>new TextEncoder().encode(s);let closed=false;
          const end=()=>{if(!closed){closed=true;controller.close()}};
          init?.signal?.addEventListener("abort",end,{once:true});
          window.__fixtureAnswer=()=>{if(!closed){controller.enqueue(enc("event: delta\ndata: "+JSON.stringify("Fixture reply from local test")+"\n\nevent: done\ndata: {}\n\n"));end();}};
        }});
        return Promise.resolve(new Response(stream,{headers:{"content-type":"text/event-stream"}}));
      };
    },{lang,theme});
    await ctx.route("**/*",route=>{
      const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
      if(u.pathname==="/api/background-chat")return route.fulfill({status:503,json:{code:"background_unavailable"}});
      return u.pathname.startsWith("/api/")?route.fulfill({json:{ok:true,data:{},items:[],messages:[],files:[],projects:[]}}):route.continue();
    });
    const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
    await page.locator("main[data-new-chat=true] .seek-welcome").waitFor();
    await page.locator("#ig-launch").waitFor({state:"detached"});

    const header=page.locator("main[data-page=chat] > header.seek-head");
    const more=header.locator(".seek-actions > button").last();
    const model=header.locator(".seek-model-trigger"), menu=header.locator(".seek-round"), wave=header.locator(".seek-wave");
    const sample=async()=>{
      await page.mouse.move(1,1);
      return header.evaluate(h=>{
        const wrapper=h.querySelector(".seek-actions");
        const selectors=[".seek-round",".seek-model-trigger",".seek-wave",".seek-actions > button:nth-child(2)"];
        const nodes=selectors.map(s=>h.querySelector(s)).filter(Boolean);
        const props=["backgroundColor","borderTopColor","borderTopWidth","borderRadius","height","width","boxShadow","backdropFilter","color"];
        return {
          border:getComputedStyle(h).borderBottomWidth,bg:getComputedStyle(h).backgroundColor,
          rail:getComputedStyle(wrapper).backgroundColor,railShadow:getComputedStyle(wrapper).boxShadow,
          full:[h.getBoundingClientRect().left,h.getBoundingClientRect().right],
          buttons:nodes.map(n=>{const r=n.getBoundingClientRect(),c=getComputedStyle(n);return {rect:[r.left,r.right,r.top,r.bottom],paint:Object.fromEntries(props.map(k=>[k,c[k]]))}}),
        };
      });
    };
    const check=s=>{
      assert.equal(s.border,"0px");assert.equal(s.bg,"rgba(0, 0, 0, 0)");
      assert.equal(s.rail,"rgba(0, 0, 0, 0)");assert.equal(s.railShadow,"none");
      for(const b of s.buttons){
        assert.equal(b.paint.borderRadius,"999px");assert.equal(b.paint.borderTopWidth,"1px");
        assert.ok(b.rect[3]-b.rect[2]>=44 && b.rect[1]-b.rect[0]>=44,JSON.stringify(b));
        assert.ok(b.rect[0]>=s.full[0]&&b.rect[1]<=s.full[1]+1,JSON.stringify(s));
      }
      const ordered=[...s.buttons].sort((a,b)=>a.rect[0]-b.rect[0]);
      for(let i=1;i<ordered.length;i++)assert.ok(ordered[i-1].rect[1]+2<ordered[i].rect[0],JSON.stringify(s));
    };
    const snap=async label=>{if(process.env.IGSEEK_VISUAL_DIR){await mkdir(process.env.IGSEEK_VISUAL_DIR,{recursive:true});await page.screenshot({path:join(process.env.IGSEEK_VISUAL_DIR,`header-${label}-${width}-${theme}.png`),animations:"disabled"})}};
    const first=await sample();check(first);assert.equal(first.buttons.length,3);await snap("new");
    const form=page.locator("main[data-page=chat] form.seek-compose");
    await form.locator("textarea").fill(lang==="ru"?"Объясни, почему меняются фазы Луны":"Explain the phases of the Moon");
    await form.locator(".seek-send[type=submit]").click();
    await page.waitForFunction(()=>window.__streams===1);
    await page.evaluate(()=>window.__fixtureAnswer());
    await page.getByText("Fixture reply from local test",{exact:true}).waitFor();
    await page.locator("main[data-page=chat]:not([data-new-chat=true])").waitFor();
    const active=await sample();check(active);assert.equal(active.buttons.length,4);
    assert.deepEqual(active.buttons.slice(0,3).map(b=>b.paint),first.buttons.map(b=>b.paint));
    assert.deepEqual(active.buttons[3].paint,active.buttons[2].paint);
    await snap("active");
    await model.click();await page.locator(".ig-model-sheet").waitFor();await page.keyboard.press("Escape");await page.locator(".ig-model-sheet").waitFor({state:"detached"});
    await menu.click();await page.locator(".seek-drawer").waitFor();await page.keyboard.press("Escape");await page.locator(".seek-drawer").waitFor({state:"hidden"});
    await more.click();await page.locator(".seek-menu").waitFor();await page.keyboard.press("Escape");await page.locator(".seek-menu").waitFor({state:"hidden"});
    await wave.click();await page.locator('main[data-page="wave"]').waitFor();assert.equal(await page.evaluate(()=>window.__streams),1);
    assert.deepEqual(errors,[]);
  });
}
