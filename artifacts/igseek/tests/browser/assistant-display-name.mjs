import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {chromium} from "playwright-core";
import {preview} from "vite";
import {fileURLToPath} from "node:url";
import {mkdir} from "node:fs/promises";
import path from "node:path";
const root=fileURLToPath(new URL("../../",import.meta.url));
let browser,server,origin;
before(async()=>{
  server=await preview({root,configFile:root+"vite.config.ts",logLevel:"error",build:{outDir:process.env.IGSEEK_TEST_OUT_DIR || path.join(root,"dist/public")},preview:{host:"127.0.0.1",port:0}});
  origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"]});
});
after(async()=>{await browser?.close();await server?.close();});
for(const [width,height,theme,appearance] of [[360,800,"dark","classic"],[390,844,"light","kitsun"],[1440,900,"dark","classic"]]){
 const defaultName=appearance==="kitsun"?"Kitsun":"IGseek";
 test(`${width} ${theme} rename via name pill, save, cancel, account isolation and reset`,async t=>{
  const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:width<600?2:1,hasTouch:width<600,isMobile:width<600,reducedMotion:"reduce",serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.addInitScript(({theme,appearance})=>{
    if(!localStorage.getItem("igseek:local_user"))localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_name_one",email:"name@example.invalid",displayName:"Демо IGseek",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:lang","ru");localStorage.setItem("igseek:theme",theme);localStorage.setItem("igseek:accent","default");
    if(appearance==="kitsun")localStorage.setItem("igseek:assistant-appearance:v1:user:local_name_one","kitsun");
  },{theme,appearance});
  let calls=0;
  await ctx.route("**/*",route=>{
    const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
    if(u.pathname==="/api/chat"){calls++;return route.abort();}
    if(u.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,items:[],messages:[],data:{}}});
    return route.continue();
  });
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(10000);
  const open=async()=>{await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded"});await page.locator(".ig-fox-name-edit").waitFor();await page.waitForFunction(()=>!document.getElementById("ig-launch"),null,{timeout:10000});};
  await open();
  const pill=page.locator(".ig-fox-name-edit"),dialog=page.getByTestId("assistant-name-dialog");
  const compose=page.locator("[data-assistant-composer] textarea");
  const field=dialog.getByRole("textbox",{name:"Имя",exact:true});
  assert.equal(await pill.innerText(),defaultName);
  assert.equal(await compose.getAttribute("placeholder"),"Спросить "+defaultName);
  const welcomeName=page.locator("[data-assistant-welcome] .ig-a-kicker-label bdi");
  assert.equal(await welcomeName.innerText(),appearance==="kitsun"?"Kitsun":"Ассистент");
  const out=process.env.IGSEEK_VISUAL_DIR;
  if(out&&width<600){
    await mkdir(out,{recursive:true});
    if(appearance==="kitsun")await page.locator('[data-kitsun-renderer="webgl"] canvas').waitFor();
    await page.screenshot({path:path.join(out,`${appearance}-assistant-${width}-${theme}.png`)});
  }
  await pill.click();await dialog.waitFor();
  assert.ok(await field.evaluate(e=>document.activeElement===e));
  assert.equal(await field.inputValue(),defaultName);
  await field.fill("   ");assert.equal(await dialog.getByRole("button",{name:"Сохранить"}).isEnabled(),false);
  await field.fill("Арчи");
  if(out&&width===360){await mkdir(out,{recursive:true});await page.waitForTimeout(300);await page.screenshot({path:path.join(out,"assistant-name-edit.png")});}
  await dialog.getByRole("button",{name:"Сохранить"}).click();await dialog.waitFor({state:"hidden"});
  assert.equal(await pill.innerText(),"Арчи");
  assert.equal(await compose.getAttribute("placeholder"),"Спросить Арчи");
  assert.equal(await welcomeName.innerText(),"Арчи");
  assert.ok(await pill.evaluate(e=>document.activeElement===e));
  if(out&&width===360){await page.waitForTimeout(250);await page.screenshot({path:path.join(out,"assistant-named-page.png")});}
  await open();assert.equal(await pill.innerText(),"Арчи");
  await pill.click();await field.fill("Не сохранять");await dialog.getByRole("button",{name:"Отмена"}).click();await dialog.waitFor({state:"hidden"});assert.equal(await pill.innerText(),"Арчи");
  await pill.click();await field.fill("🦊 "+"Д".repeat(25));await field.press("Enter");await dialog.waitFor({state:"hidden"});
  assert.ok(await pill.innerText().then(x=>x.startsWith("🦊")));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.evaluate(()=>localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_name_two",email:"other@example.invalid",displayName:"Другой аккаунт",token:"fixture2"})));
  await open();assert.equal(await pill.innerText(),"IGseek");
  await page.evaluate(()=>localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_name_one",email:"name@example.invalid",displayName:"Демо IGseek",token:"fixture"})));
  await open();assert.ok((await pill.innerText()).startsWith("🦊"));
  await pill.click();await dialog.getByRole("button",{name:"Вернуть "+defaultName}).click();await dialog.getByRole("button",{name:"Сохранить"}).click();await dialog.waitFor({state:"hidden"});assert.equal(await pill.innerText(),defaultName);
  await open();assert.equal(await pill.innerText(),defaultName);assert.equal(calls,0);assert.deepEqual(errors,[]);
 });
}
