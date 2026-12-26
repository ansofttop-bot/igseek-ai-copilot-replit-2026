// Real React Chat, mocked local SSE only. Verify settled history, one entrance per
// newly submitted pair, multiple live token paints, retry, and reduced motion.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer, preview } from "vite";

const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin=process.env.IGSEEK_E2E_ORIGIN;
before(async()=>{
  if (!origin) {
    const config={root, configFile:root+"vite.config.ts", logLevel:"error"};
    if (process.env.IGSEEK_E2E_DIST) server=await preview({...config,build:{outDir:process.env.IGSEEK_E2E_DIST},preview:{host:"127.0.0.1",port:0}});
    else { server=await createServer({...config,server:{host:"127.0.0.1",port:0,hmr:false}}); await server.listen(); }
    origin="http://127.0.0.1:"+server.httpServer.address().port;
  }
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined});
});
after(async()=>{ await browser?.close(); if (server?.close) await server.close(); else server?.httpServer.close(); });

for (const mode of ["no-preference","reduce"]) test("ordinary mobile Chat motion: "+mode,async t=>{
  const ctx=await browser.newContext({locale:"en-US",reducedMotion:mode,viewport:{width:393,height:852},hasTouch:true,isMobile:true,serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.addInitScript(()=>{
    if (!localStorage.getItem("igseek:guest-store")) {
      localStorage.setItem("igseek:local_user",JSON.stringify({uid:"guest",email:"guest@example.invalid",displayName:"Guest",token:"fixture"}));
      localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang","en");
      const date="2026-01-01T10:00:00Z";
      localStorage.setItem("igseek:guest-store",JSON.stringify({chats:[{id:"old",title:"Motion fixture",updated_at:date,is_saved:false,project_id:null}],messages:{old:[
        {id:"m0",role:"user",content:"Earlier question",position:0,created_at:date},
        {id:"m1",role:"assistant",content:"Earlier answer",position:1,created_at:date},
      ]}}));
    }
    window.__entrances=[];window.__streams=0;
    document.addEventListener("animationstart",e=>{if(e.animationName==="ig-chat-line-arrive")window.__entrances.push(e.target.getAttribute("data-role"));});
    const oldFetch=window.fetch;
    window.fetch=(input,init)=>{
      if(new URL(input?.url || input,location.href).pathname!=="/api/chat")return oldFetch(input,init);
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
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(15000);
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  const history=async()=>{await page.getByRole("button",{name:"Menu",exact:true}).click();await page.getByRole("button",{name:"Motion fixture",exact:true}).click();await page.getByText("Earlier answer",{exact:true}).waitFor();};
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:90000});await history();
  const rows=page.locator(".seek-feed > [data-role]");
  assert.deepEqual(await rows.evaluateAll(es=>es.map(e=>getComputedStyle(e).animationName)),["none","none"]);
  const plus=page.locator("form.seek-compose > .seek-plus");
  await plus.click();const picker=page.locator("form.seek-compose .seek-picker");
  assert.equal(await picker.evaluate(e=>getComputedStyle(e).animationName),mode==="reduce"?"none":"ig-chat-picker-open");
  await plus.click();
  const field=page.locator("form.seek-compose textarea");
  await field.fill("Fresh question");assert.ok(await field.evaluate(e=>document.activeElement===e));
  await page.locator('main.seek-shell > input[type="file"]').setInputFiles({name:"motion-fixture.txt",mimeType:"text/plain",buffer:Buffer.from("Tiny local attachment.")});
  const attachment=page.locator('form.seek-compose [title="motion-fixture.txt"]');
  await attachment.waitFor();
  assert.equal(await attachment.evaluate(e=>getComputedStyle(e).animationName),mode==="reduce"?"none":"ig-chat-detail-in");
  await attachment.getByRole("button").click();await attachment.waitFor({state:"detached"});
  assert.equal(await field.inputValue(),"Fresh question");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await page.waitForFunction(()=>window.__streams===1);
  const reply=rows.last(),arrivals=page.locator('.seek-feed > [data-chat-arrival="true"]');
  assert.equal(await arrivals.count(),2);
  assert.equal(await reply.evaluate(e=>getComputedStyle(e).animationName),mode==="reduce"?"none":"ig-chat-line-arrive");
  assert.equal(await reply.evaluate(e=>getComputedStyle(e).opacity),"1");
  const stop=page.locator("form.seek-compose .seek-send[type=button]");
  assert.equal(await stop.isVisible(),true);assert.equal(await stop.isEnabled(),true);
  assert.equal(await stop.locator("svg").evaluate(e=>getComputedStyle(e).animationName),mode==="reduce"?"none":"ig-chat-icon-in");
  await reply.evaluate(e=>window.__liveReply=e);
  for (const [part,whole] of [["First","First"],[" second","First second"],[" third","First second third"]]) {
    await page.evaluate(s=>window.__delta(s),part);await reply.getByText(whole,{exact:true}).waitFor();
    assert.equal(await reply.evaluate(e=>window.__liveReply===e),true);
  }
  await page.evaluate(()=>window.__done());await stop.waitFor({state:"detached"});
  const retry=reply.getByRole("button",{name:"Retry",exact:true});
  await retry.click();await page.waitForFunction(()=>window.__streams===2);
  await page.evaluate(()=>{window.__delta("Regenerated answer");window.__done();});await page.getByText("Regenerated answer",{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__entrances),mode==="reduce"?[]:["user","assistant"]);
  await page.reload({waitUntil:"domcontentloaded"});await history();
  assert.equal(await page.locator(".seek-feed [data-chat-arrival]").count(),0);
  assert.ok(await rows.evaluateAll(es=>es.every(e=>getComputedStyle(e).animationName==="none")));
  assert.deepEqual(await page.evaluate(()=>window.__entrances),[]);
  assert.equal(await page.locator("main").evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
  assert.deepEqual(errors,[]);
});
