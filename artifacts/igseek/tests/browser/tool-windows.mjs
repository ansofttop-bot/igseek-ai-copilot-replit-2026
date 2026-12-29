// The real production app, native keyboard/focus and local transport fixtures only.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";

let browser, server, origin;
const shotDir = process.env.IGSEEK_TOOL_WINDOW_SHOTS;
before(async () => {
  server = await preview({
    root: fileURLToPath(new URL("../../", import.meta.url)), configFile: false, logLevel: "error",
    build: {outDir: process.env.IGSEEK_TEST_DIST || "dist/public"}, preview: {host: "127.0.0.1", port: 0},
  });
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args: ["--disable-gpu", "--disable-dev-shm-usage"]});
  if (shotDir) await mkdir(shotDir, {recursive:true});
});
after(async () => { await browser?.close(); await server?.close(); });

for (const [width, height, theme, reduced, layout = "new"] of [
  [390, 844, "dark", false, "old"],
  [393, 852, "dark", false], [1280, 800, "light", false], [320, 562, "light", true],
]) test(`tool surfaces ${width}×${height}, ${theme}, motion ${reduced ? "off" : "on"}`, async t => {
  const ctx = await browser.newContext({viewport:{width,height}, hasTouch:width<600, isMobile:width<600,
    locale:"ru-RU", colorScheme:theme, reducedMotion:reduced?"reduce":"no-preference", serviceWorkers:"block"});
  t.after(() => ctx.close());
  await ctx.addInitScript(({theme,layout}) => {
    localStorage.setItem("igseek:new-chat-layout:tool_windows_fixture",layout);
    localStorage.setItem("igseek:local_db:profiles",JSON.stringify({tool_windows_fixture:{id:"tool_windows_fixture",theme,lang:"ru",defaults_v2_migrated:true,new_chat_layout:layout}}));
    localStorage.setItem("igseek:theme",theme);
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"tool_windows_fixture",email:"test@example.invalid",displayName:"QA",token:"fixture"}));
    localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:clean_slate_v6","1");
    localStorage.setItem("igseek:lang","ru");
    window.toolWindowAnimations=[];
    document.addEventListener("animationstart",e=>{if(e.target.matches(".ig-summary-sheet,.ig-summary-overlay,.seek-picker"))window.toolWindowAnimations.push(e.animationName);});
  },{theme,layout});
  let requests=0;
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) return route.abort();
    if(url.pathname==="/api/background-chat") return route.fulfill({status:503,json:{code:"background_unavailable"}});
    if(url.pathname==="/api/chat"){
      requests++;
      const event=(name,data)=>"event: "+name+"\ndata: "+JSON.stringify(data)+"\n\n";
      const stream=Array.from({length:14},(_,i)=>["running",i===1?"failed":"complete"].map(state=>
        event("tool_activity",{id:i+1,tool:i%2?"debian_browser":"web_search",state,
          detail:i===2?"local-record-"+("example_".repeat(90)):"Проверка выбранного источника "+(i+1)})).join("")).join("");
      return route.fulfill({contentType:"text/event-stream",body:stream+event("delta","Данные тестового запроса получены.")+event("done",1)});
    }
    if(url.pathname==="/api/subscription") return route.fulfill({json:{plan:"free",status:"free",expiresAt:null}});
    if(url.pathname.startsWith("/api/")) return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(15000);
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded"});
  const form=page.locator("form.seek-compose[data-assistant-composer]").last();
  const plus=form.locator(".seek-plus");
  await plus.focus(); await page.keyboard.press("Enter");
  const picker=form.locator(".seek-picker");
  await picker.waitFor();
  assert.equal(await picker.evaluate(el=>getComputedStyle(el).animationName),reduced?"none":"ig-tool-picker-in");
  await picker.getByRole("button").first().focus(); await page.keyboard.press("End");
  assert.ok(await picker.evaluate(el=>el.contains(document.activeElement)));
  const last=picker.locator("button:enabled").last();
  assert.ok(await last.evaluate(el=>el===document.activeElement));
  assert.ok((await last.boundingBox()).height>=44);
  await page.keyboard.press("Home");
  if(shotDir){await page.waitForTimeout(300);await page.screenshot({path:join(shotDir,`menu-${width}.png`)});}
  if(!reduced){
    // Reopen during its exit on the same event tick. The old exit must not
    // remove the new menu, expose two action trees or consume a click.
    const transition=await plus.evaluate(async node=>{
      node.click(); await new Promise(requestAnimationFrame);
      const closing=document.querySelector(".seek-picker[data-exiting]");
      const inert=closing?.inert===true&&closing.getAttribute("aria-hidden")==="true";
      node.click();
      return inert;
    });
    assert.equal(transition,true);
    await page.waitForTimeout(260);
    assert.equal(await picker.count(),1);
    assert.equal(await picker.getAttribute("inert"),null);
    await picker.getByRole("button").first().focus();
  }
  await page.keyboard.press("Escape"); await picker.waitFor({state:"detached"});
  await page.waitForFunction(()=>document.activeElement?.matches(".seek-plus"));
  if(!reduced)assert.ok(await page.evaluate(()=>window.toolWindowAnimations.includes("ig-tool-picker-out")));
  assert.equal(requests,0);

  await form.locator("textarea").fill("Тестовая проверка выбранных источников");
  await form.locator('button[type="submit"]').click();
  const trigger=page.locator(".ig-exec-trigger.is-done").last();
  await trigger.waitFor(); await trigger.focus(); await page.keyboard.press("Enter");
  const dialog=page.getByRole("dialog",{name:"Действия инструментов"});
  await dialog.waitFor();
  const activity=dialog.locator(".ig-summary-item"), body=dialog.locator(".ig-summary-body");
  assert.equal(await activity.count(),14);
  assert.equal(await activity.nth(1).locator(".ig-summary-item-status").innerText(),"Ошибка");
  assert.equal(await dialog.evaluate(el=>getComputedStyle(el).animationName),reduced?"none":"ig-tool-window-in");
  const close=dialog.getByRole("button",{name:"Закрыть"});
  await dialog.evaluate(el=>Promise.all(el.getAnimations().map(anim=>anim.finished.catch(()=>{}))));
  const closeRect=await close.boundingBox();
  assert.ok(closeRect.height>=43.99 && closeRect.width>=43.99,JSON.stringify(closeRect));

  const dimensions=await dialog.evaluate(el=>{
    const r=el.getBoundingClientRect();
    const sheet=el.querySelector(".ig-summary-body");
    return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,scrollable:sheet.scrollHeight>sheet.clientHeight,
      fits:sheet.scrollWidth<=sheet.clientWidth+1&&el.scrollWidth<=el.clientWidth+1,bg:getComputedStyle(el).backgroundColor};
  });
  assert.ok(dimensions.x>=-1 && dimensions.y>=-1 && dimensions.right<=width+1 && dimensions.bottom<=height+1);
  assert.ok(dimensions.scrollable && dimensions.fits);
  assert.equal(dimensions.bg,theme==="light"?"rgb(255, 255, 255)":layout==="old"?"rgb(17, 17, 17)":"rgb(0, 0, 0)");
  if(shotDir)await page.screenshot({path:join(shotDir,`receipt-${width}.png`)});
  await body.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  assert.ok(await body.evaluate(el=>el.scrollTop>0));
  await close.focus(); await page.keyboard.press("Tab");
  assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)));
  await page.keyboard.press("Escape"); await dialog.waitFor({state:"detached"});
  await page.waitForFunction(()=>document.activeElement?.matches(".ig-exec-trigger"));
  if(!reduced)assert.ok(await page.evaluate(()=>window.toolWindowAnimations.includes("ig-tool-window-out")));
  else assert.deepEqual(await page.evaluate(()=>window.toolWindowAnimations),[]);
  assert.equal(requests,1,"opening, scrolling and closing receipts must not run tools");
});
