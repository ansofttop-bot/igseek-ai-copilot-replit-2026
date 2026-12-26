// Exercise the shared composer through ordinary Chat, before and after the
// first message, with real Chromium and a local deterministic SSE fixture.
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

for(const [width,height,lang,theme] of [[360,800,"ru","dark"],[390,844,"en","light"],[768,1024,"ar","dark"],[1440,900,"en","light"]]){
  test(`New ↔ active composer: ${width}px ${theme} ${lang}`,async t=>{
    const touch=width<600,ctx=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,reducedMotion:"reduce",serviceWorkers:"block"});
    t.after(()=>ctx.close());
    await ctx.addInitScript(({lang,theme})=>{
      localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_composer_parity",email:"composer@example.invalid",displayName:"Fixture",token:"fixture-only"}));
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
    const form=page.locator("main[data-page=chat] form.seek-compose"),field=form.locator("textarea"),plus=form.locator(".seek-plus"),mic=form.locator(".seek-mic");
    const hasSend=form.locator(".seek-send[type=submit]");
    const sample=async()=>{
      await page.mouse.move(1,1);
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      return form.evaluate(f=>{
        const round=n=>Math.round(n*100)/100;
        const b=f.getBoundingClientRect();
        const props=["backgroundColor","backgroundImage","color","borderRadius","borderTopColor","borderTopWidth","boxShadow","backdropFilter","fontSize","lineHeight","paddingTop","paddingRight","paddingBottom","paddingLeft","minHeight","height","width","gap","marginInlineStart","marginInlineEnd","opacity","textAlign"];
        const node=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return {rect:[round(r.x-b.x),round(r.y-b.y),round(r.width),round(r.height)],...Object.fromEntries(props.map(k=>[k,c[k]]))};};
        const controls=[...f.querySelectorAll(":scope > textarea,:scope > button,:scope > .seek-picker")].map(node);
        return {expanded:f.dataset.expanded,frame:[round(b.left),round(b.width),round(b.height),round(innerHeight-b.bottom)],surface:node(f),controls};
      });
    };
    const reset=async()=>{await field.fill("");await field.evaluate(e=>e.blur());await page.waitForFunction(()=>document.querySelector("main[data-page=chat] form.seek-compose")?.dataset.expanded==="false");};
    async function states(label){
      const samples={};
      await reset();samples.compact=await sample(); assert.equal(samples.compact.surface.borderRadius,"999px");
      if(process.env.IGSEEK_VISUAL_DIR){await mkdir(process.env.IGSEEK_VISUAL_DIR,{recursive:true});await page.screenshot({path:join(process.env.IGSEEK_VISUAL_DIR,`${label}-${width}-${theme}-compact.png`),animations:"disabled"})}
      await field.focus();samples.focused=await sample();assert.equal(samples.focused.surface.borderRadius,"28px");
      await field.fill("A short editable draft");samples.draft=await sample();assert.equal(await hasSend.isEnabled(),true);
      await form.locator(".seek-model").click();await page.locator(".ig-model-sheet").waitFor();await page.keyboard.press("Escape");await page.locator(".ig-model-sheet").waitFor({state:"detached"});
      assert.equal(await field.inputValue(),"A short editable draft");
      await field.fill("This multiline draft remains editable.\n"+("A second longer paragraph to exercise text auto resize.\n").repeat(3));samples.multiline=await sample();
      assert.ok(samples.multiline.controls[0].rect[3]>samples.draft.controls[0].rect[3]);
      await field.fill("A short editable draft");await plus.click();const picker=form.locator(".seek-picker");await picker.waitFor();samples.picker=await sample();assert.equal(await plus.getAttribute("aria-expanded"),"true");await plus.click();await picker.waitFor({state:"detached"});
      await page.locator('main.seek-shell > input[type="file"]').setInputFiles({name:"composer-fixture.txt",mimeType:"text/plain",buffer:Buffer.from("Tiny local file content.")});
      const attached=form.locator('[title="composer-fixture.txt"]');await attached.waitFor();samples.attachment=await sample();
      await attached.getByRole("button").click();await attached.waitFor({state:"detached"});assert.equal(await field.inputValue(),"A short editable draft");
      await field.fill("");await field.evaluate(e=>e.blur());await mic.click();await mic.and(form.locator('[aria-pressed="true"]')).waitFor();samples.recording=await sample();
      await mic.click();await page.waitForFunction(()=>document.querySelector("form.seek-compose .seek-mic")?.getAttribute("aria-pressed")==="false");assert.match(await field.inputValue(),/Fixture dictation/);
      if(touch){
        await field.fill("Keyboard fixture draft");await field.focus();
        await page.evaluate(()=>{window.__fixtureKeyboardHeight=innerHeight-280;visualViewport.dispatchEvent(new Event("resize"))});
        await page.waitForFunction(()=>document.documentElement.hasAttribute("data-ig-keyboard-open"));
        samples.keyboard=await sample();
        assert.ok(await form.evaluate(e=>e.getBoundingClientRect().bottom<=visualViewport.height+1));
        await page.evaluate(()=>{window.__fixtureKeyboardHeight=null;visualViewport.dispatchEvent(new Event("resize"))});
        await page.waitForFunction(()=>!document.documentElement.hasAttribute("data-ig-keyboard-open"));
      }
      await reset();
      assert.ok(await form.evaluate(e=>{const b=e.getBoundingClientRect();return b.x>=0&&b.right<=innerWidth+1&&e.scrollWidth<=e.clientWidth+1;}));
      return samples;
    }
    const before=await states("new");
    await field.fill("First local request");await hasSend.click();
    await page.waitForFunction(()=>window.__streams===1);const stop=form.locator(".seek-send[type=button]");await stop.waitFor();
    const sending=await sample();assert.equal(await stop.isEnabled(),true);assert.equal(await stop.locator("svg").count(),1);
    await page.evaluate(()=>window.__fixtureAnswer());
    await page.getByText("Fixture reply from local test",{exact:true}).waitFor();await stop.waitFor({state:"detached"});await page.locator("main[data-page=chat]:not([data-new-chat=true])").waitFor();
    const after=await states("active");
    // All recorded surfaces, fields and controls have the exact same geometry
    // and painted properties at matching interaction states.
    if(process.env.IGSEEK_VISUAL_DIR)await writeFile(join(process.env.IGSEEK_VISUAL_DIR,`metrics-${width}.json`),JSON.stringify({before,after,sending},null,2));
    assert.deepEqual(after,before);
    await field.fill("Second local request");await hasSend.click();await page.waitForFunction(()=>window.__streams===2);await stop.waitFor();assert.deepEqual(await sample(),sending);
    await stop.click();await stop.waitFor({state:"detached"});
    assert.equal(await page.evaluate(()=>window.__streams),2);assert.deepEqual(errors,[]);
  })
}
