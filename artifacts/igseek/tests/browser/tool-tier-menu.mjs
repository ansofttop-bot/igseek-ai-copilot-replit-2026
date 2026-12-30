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
test("Free mobile: web search stays usable; a Pro tool opens the real plan panel without clearing the draft", {timeout:100000},async t=>{
  const ctx=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,serviceWorkers:"block"});t.after(()=>ctx.close());
  await ctx.addInitScript(()=>{
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"tier_menu_fixture",email:"qa@example.invalid",displayName:"QA",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang","en");
  });
  const calls=[];
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/chat")calls.push(url.pathname);
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(20000);await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
  const composer=page.locator("form textarea").first();await composer.fill("@");
  const search=page.getByRole("button",{name:"Web search",exact:true});
  await search.click();assert.equal(await page.locator(".ig-license").count(),0);
  await composer.fill("preserve this");await page.locator("form .seek-plus").click();
  await page.getByRole("button",{name:"Plugins",exact:true}).click();
  const picker=page.getByRole("group",{name:"Plugins",exact:true});
  const canon=picker.getByRole("button",{name:"IGseek Canon Pro",exact:true});
  await canon.click();await page.locator(".ig-license").waitFor();
  assert.equal(await composer.inputValue(),"preserve this");
  assert.match(await page.locator(".ig-license").textContent(),/IGseek Action on Android: 10 active agent minutes per day/);
  assert.deepEqual(calls,[]);
});
