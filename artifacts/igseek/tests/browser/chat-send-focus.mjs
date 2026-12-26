// Exercise the real composer and scrollport with only local, controllable AI
// chunks. Mobile Chromium emulation checks focus policy, not a physical IME.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { createServer, loadConfigFromFile } from "vite";

const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,cache,origin=process.env.IGSEEK_E2E_ORIGIN;
before(async()=>{
  if (!origin) {
    cache=await mkdtemp(join(tmpdir(),"igseek-chat-focus-"));
    const c=await loadConfigFromFile({command:"serve",mode:"development"},root+"vite.config.ts");
    server=await createServer({...c.config,root,configFile:false,cacheDir:cache,
      plugins:c.config.plugins.filter(p=>p?.name!=="runtime-error-plugin"),
      logLevel:"error",server:{...c.config.server,host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
    await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  }
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking"]});
});
after(async()=>{ await browser?.close(); await server?.close(); if(cache) await rm(cache,{recursive:true,force:true}); });

for (const mobile of [true,false]) test("Chat send, focus and scroll follow: "+(mobile?"touch":"desktop"),async t=>{
  const ctx=await browser.newContext({locale:"en-US",reducedMotion:mobile?"no-preference":"reduce",viewport:{width:mobile?390:1100,height:740},hasTouch:mobile,isMobile:mobile,serviceWorkers:"block"});
  t.after(()=>ctx.close());
  await ctx.addInitScript(()=>{
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"guest",email:"guest@example.invalid",displayName:"Guest",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang","en");
    window.__online=true;Object.defineProperty(navigator,"onLine",{get:()=>window.__online});
    window.__streams=0;
    const oldFetch=window.fetch;
    window.fetch=(input,init)=>{
      if(new URL(input?.url||input,location.href).pathname!=="/api/chat")return oldFetch(input,init);
      const stream=new ReadableStream({start(controller){
        const encode=s=>new TextEncoder().encode(s);++window.__streams;
        window.__delta=text=>controller.enqueue(encode('event: delta\ndata: '+JSON.stringify(text)+'\n\n'));
        window.__done=()=>{controller.enqueue(encode('event: done\ndata: 1\n\n'));controller.close();};
      }});
      return Promise.resolve(new Response(stream,{headers:{"content-type":"text/event-stream"}}));
    };
  });
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/background-chat")return route.fulfill({status:503,json:{code:"background_unavailable"}});
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(20000);
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:90000});
  const field=page.locator("form.seek-compose textarea"), send=page.getByRole("button",{name:"Send",exact:true});
  const activate=()=>mobile?send.tap():field.press("Enter");
  const focused=()=>field.evaluate(e=>document.activeElement===e);
  await field.fill("Describe the seasons.");
  await page.evaluate(()=>window.__online=false);
  await activate();
  assert.equal(await field.inputValue(),"Describe the seasons.");assert.equal(await focused(),true);
  assert.equal(await page.evaluate(()=>window.__streams),0);
  await page.evaluate(()=>window.__online=true);
  await activate(); await page.waitForFunction(()=>window.__streams===1);
  assert.equal(await focused(),!mobile);
  // Typing the next draft is a new intent: later chunks must not steal focus.
  await field.fill("My next question");
  await page.evaluate(()=>{
    const port=document.querySelector('main[data-page="chat"] > .seek-scroll');
    window.__tops=[]; window.__sample=true;
    const frame=()=>{window.__tops.push(port.scrollTop);if(window.__sample)requestAnimationFrame(frame);};
    requestAnimationFrame(frame);
  });
  await page.evaluate(()=>window.__delta(Array.from({length:35},(_,i)=>"Paragraph "+i+" explains the topic in detail.").join("\n\n")));
  await page.locator(".seek-feed").getByText("Paragraph 34 explains the topic in detail.",{exact:true}).waitFor();
  const area=page.locator('main[data-page="chat"] > .seek-scroll');
  const metrics=e=>({top:e.scrollTop,gap:e.scrollHeight-e.clientHeight-e.scrollTop});
  await page.waitForFunction(()=>{const e=document.querySelector('main[data-page="chat"] > .seek-scroll');return e.scrollTop>100 && e.scrollHeight-e.clientHeight-e.scrollTop<4;});
  const travel=await page.evaluate(()=>{window.__sample=false;return [...new Set(window.__tops)];});
  // A small scrollback is intentional even before it exceeds the jump-button
  // threshold. The next large delta must reveal the button without stealing position.
  await area.evaluate(e=>e.scrollBy({top:-24,behavior:"instant"}));
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await page.getByRole("button",{name:"Scroll to bottom"}).count(),0);
  await page.evaluate(()=>window.__delta(Array.from({length:6},(_,i)=>"\n\nFurther reading "+i).join("")));
  await page.getByText("Further reading 5",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Scroll to bottom"}).waitFor();
  if (mobile) assert.ok(travel.filter(x=>x>0).length>=2,
    "full motion should follow a large incoming answer through intermediate frames");
  const before=await area.evaluate(metrics);
  await page.evaluate(()=>window.__delta("\n\nNew paragraph added while reading."));
  await page.getByText("New paragraph added while reading.",{exact:true}).waitFor();
  const reading=await area.evaluate(metrics);
  assert.ok(Math.abs(reading.top-before.top)<=2);assert.ok(reading.gap>120);assert.equal(await focused(),true);
  assert.equal(await field.inputValue(),"My next question");
  await page.getByRole("button",{name:"Scroll to bottom"}).click();
  await page.waitForFunction(()=>{const e=document.querySelector('main[data-page="chat"] > .seek-scroll');return e.scrollHeight-e.clientHeight-e.scrollTop<4;});
  await page.evaluate(()=>window.__done());
});
