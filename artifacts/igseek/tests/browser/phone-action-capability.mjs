import assert from "node:assert/strict";
import {test,before,after} from "node:test";
import {chromium} from "playwright-core";
import {createServer} from "vite";
import {fileURLToPath} from "node:url";
let server,browser,origin;
before(async()=>{
  const root=fileURLToPath(new URL("../../",import.meta.url));
  server=await createServer({root,configFile:root+"vite.config.ts",logLevel:"error",server:{host:"127.0.0.1",port:0,hmr:false}});
  await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"]});
});
after(async()=>{await browser?.close();await server?.close();});
for(const android of [false,true])test("mobile Assistant correctly explains IGseek Action: "+(android?"Android bridge":"web/PWA"),{timeout:100000},async t=>{
  const ctx=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,serviceWorkers:"block"});t.after(()=>ctx.close());
  await ctx.addInitScript(android=>{
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"action_capability_fixture",email:"qa@example.invalid",displayName:"QA",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang","ru");
    window.actionTestCalls=[];
    if(android){const port=new EventTarget();port.postMessage=raw=>{
      const req=JSON.parse(raw);window.actionTestCalls.push(req.action);
      queueMicrotask(()=>port.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({id:req.id,status:"unsupported"})})));
    };window.IGseekDevice=port;}
  },android);
  const calls=[];
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/chat"){calls.push(url.pathname);return route.abort();}
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(25000);
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded"});
  const composer=page.locator("[data-assistant-composer] textarea");
  await composer.waitFor();await page.waitForFunction(()=>!document.getElementById("ig-launch"));
  await composer.fill("Ты можешь управлять приложениями телефона?");
  await page.locator("[data-assistant-composer] button[type=submit]").click();
  await page.getByText("Да. IGseek Action умеет открывать установленные Android-приложения",{exact:false}).last().waitFor();
  if(android){
    await page.getByText(/Попробуйте «Открой Telegram»/).waitFor();
    assert.equal(await page.getByText("Эта опция доступна только в Android-приложении IGseek AI.",{exact:true}).count(),0);
  } else {
    await page.getByText("Эта опция доступна только в Android-приложении IGseek AI.",{exact:true}).waitFor();
    await composer.fill("Можешь ли ты открыть Telegram?");
    await page.locator("[data-assistant-composer] button[type=submit]").click();
    await page.getByText("Эта опция доступна только в Android-приложении IGseek AI.",{exact:true}).last().waitFor();
  }
  assert.deepEqual(calls,[]);
  assert.equal(await page.evaluate(()=>window.actionTestCalls.includes("phoneStart")),false);
});
