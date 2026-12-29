// The motion release must not re-open the keyboard or replay arrivals for
// restored history. Verify from a real dock/sheet and an intentionally local
// guest fixture (no live account, model provider, or cloud persistence writes).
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

for (const [width,mode] of [[393,"no-preference"],[1080,"reduce"]]) test("model chooser -> open history -> reload: "+width+" "+mode,async t=>{
  const ctx=await browser.newContext({locale:"en-US",reducedMotion:mode,viewport:{width,height:800},isMobile:width<600,hasTouch:width<600,serviceWorkers:"block"}); t.after(()=>ctx.close());
  let calls=0;
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/chat")calls++;
    return url.pathname.startsWith("/api/")?route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}}):route.continue();
  });
  await ctx.addInitScript(()=>{
    if(localStorage.getItem("igseek:local_user"))return;
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"guest",email:"guest@example.invalid",displayName:"Guest",token:"fixture"}));
    localStorage.setItem("igseek:new-chat-layout:guest", "old");
    for(const [k,v] of Object.entries({clean_slate_v6:"1",has_logged_in:"1",lang:"en",theme:"dark"}))localStorage.setItem("igseek:"+k,v);
    const date="2026-01-01T10:00:00Z";
    localStorage.setItem("igseek:guest-store",JSON.stringify({chats:[{id:"fixture",title:"Restored conversation",updated_at:date,is_saved:false,project_id:null}],messages:{fixture:[
      {id:"old-user",role:"user",content:"Earlier question",position:0,created_at:date},{id:"old-reply",role:"assistant",content:"Saved reply survives the refresh.",position:1,created_at:date},
    ]}}));
  });
  const page=await ctx.newPage();page.setDefaultTimeout(12000);
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
  const deck=page.locator('.ig-welcome-deck[data-history-ready="true"]');
  await deck.waitFor();await page.locator("#ig-launch").waitFor({state:"detached"});
  await deck.locator(".ig-welcome-pick").click();
  const field=page.locator("form.seek-compose textarea"), draft=await field.inputValue();
  assert.ok(draft.trim());
  const model=page.locator('header.seek-head .seek-model-trigger');
  await model.click();const picker=page.locator(".seek-choice");
  await picker.waitFor();await page.keyboard.press("Escape");await picker.waitFor({state:"detached"});
  assert.equal(await field.inputValue(),draft);
  assert.equal(await calls,0);
  await page.getByRole("button",{name:"Menu",exact:true}).click();
  await page.getByRole("button",{name:"Restored conversation",exact:true}).click();
  await page.getByText("Saved reply survives the refresh.",{exact:true}).waitFor();
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByText("Saved reply survives the refresh.",{exact:true}).waitFor();
  assert.equal(await page.locator(".seek-feed [data-chat-arrival]").count(),0);
  assert.equal(await field.evaluate(e=>document.activeElement===e),false);
  assert.equal(await page.evaluate(()=>document.documentElement.hasAttribute("data-ig-keyboard-open")),false);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(calls,0);assert.deepEqual(errors,[]);
});
