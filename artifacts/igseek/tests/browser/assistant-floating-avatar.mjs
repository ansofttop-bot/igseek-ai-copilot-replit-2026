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
const transcript=[
 ["user","Помоги подготовить план нового проекта. Хочу сначала разобраться с задачами и приоритетами."],
 ["assistant","Давай начнём с целей. Сформулируем результат, а затем разобьём работу на понятные шаги.\n\n1. Определим аудиторию.\n2. Соберём требования.\n3. Проверим ключевые сценарии."],
 ["user","Какие сценарии стоит проверить в первую очередь?"],
 ["assistant","Сначала проверь основные действия пользователя: первый вход, создание чата, отправку сообщения и просмотр результата.\n\nДля каждого действия зафиксируй ожидаемый результат и реальные наблюдения."],
 ["user","Сделай список для проверки мобильной версии, чтобы ничего не упустить."],
 ["assistant","**Проверка мобильной версии**\n\n• Читаемость текста.\n• Удобство кнопок.\n• Работа с клавиатурой.\n• Корректная прокрутка.\n• Отсутствие наложений.\n\nПосле этого можно переходить к более сложным сценариям."],
 ["user","Хорошо, теперь давай подумаем, как сделать это ещё удобнее."],
 ["assistant","Показывай пользователю только то, что нужно в текущий момент. Подсказки должны помогать, а не отвлекать.\n\nОставь важные инструменты доступными через осмысленные действия, сохраняя спокойный интерфейс."],
];
for(const [width,height,theme,accent] of [[360,800,"dark","default"],[390,844,"light","default"],[768,1024,"dark","blue"],[1440,900,"light","emerald"]]){
 test(`${width} ${theme} floating fox on real Assistant, navigation, scroll and keyboard`,async t=>{
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<600,isMobile:width<600,reducedMotion:"no-preference",serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.addInitScript(({theme,accent,transcript})=>{
    const uid="local_avatar_fixture";
    localStorage.setItem("igseek:assistant-appearance:v1:user:"+uid,"kitsun");
    localStorage.setItem("igseek:local_user",JSON.stringify({uid,email:"avatar@example.invalid",displayName:"Демо IGseek",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:lang","ru");localStorage.setItem("igseek:theme",theme);localStorage.setItem("igseek:accent",accent);
    localStorage.setItem("igseek:assistant-chat:v1:"+uid,JSON.stringify(transcript.map(([role,content],i)=>({id:"turn"+i,role,content,createdAt:new Date(1760000000000+i*1000).toISOString()}))));
  },{theme,accent,transcript});
  let modelCalls=0,held;
  await ctx.route("**/*",route=>{
    const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
    if(u.pathname==="/api/chat"){modelCalls++;held=route;return;}
    if(u.pathname==="/api/background-chat")return route.fulfill({status:503,json:{code:"background_unavailable"}});
    if(u.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,items:[],messages:[],data:{}}});
    return route.continue();
  });
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(10000);
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded"});
  const stage=page.locator("[data-ig-fox-surface]"),fox=stage.locator(".ig-fox-trigger"),portrait=stage.locator(".ig-kitsun-portrait");
  const feed=page.locator(".ig-a-feed"),form=page.locator(".ig-assistant-view form.seek-compose");
  await feed.waitFor();await page.waitForFunction(()=>!document.getElementById("ig-launch"),null,{timeout:10000});await page.locator("[data-assistant-turn]").first().waitFor();
  await page.waitForFunction(()=>document.querySelector("[data-fox-float-host]")?.style.getPropertyValue("--ig-fox-overlap")?.endsWith("px"));
  await page.waitForFunction(()=>document.querySelector("[data-ig-fox-surface]")?.dataset.motion==="on");
  assert.ok((await fox.boundingBox()).width>=85);
  assert.equal(await page.locator(".ig-assistant-header-identity").evaluate(e=>getComputedStyle(e).top),"-19px");
  assert.equal(await stage.locator(".ig-fox-name").innerText(),"Kitsun");
  assert.equal(await page.locator(".ig-a-modes").count(),0);
  assert.equal(await stage.getAttribute("data-fox-color"),accent==="default"?(theme==="dark"?"#f7f7f8":"#181818"):(accent==="blue"?"#3b82f6":"#059669"));
  await stage.locator('[data-kitsun-renderer="webgl"] canvas').waitFor();
  assert.equal(await portrait.getAttribute("data-kitsun-state"),"idle");
  assert.equal(await stage.locator('video').count(),0);
  const geometry=await page.evaluate(()=>{
    const rect=e=>e.getBoundingClientRect();
    const h=rect(document.querySelector(".seek-head")),f=rect(document.querySelector(".ig-a-feed"));
    return {headerTop:h.top,headerBottom:h.bottom,feedTop:f.top,padding:parseFloat(getComputedStyle(document.querySelector(".ig-a-feed")).paddingTop),screen:innerHeight};
  });
  assert.ok(geometry.feedTop<geometry.headerBottom-20,JSON.stringify(geometry));
  assert.ok(geometry.feedTop+geometry.padding>=geometry.headerBottom-2,JSON.stringify(geometry));
  await feed.evaluate(e=>e.scrollTop=0);
  assert.ok(await page.locator("[data-assistant-turn]").first().evaluate(e=>e.getBoundingClientRect().top>=document.querySelector(".seek-head").getBoundingClientRect().bottom-2));
  await feed.evaluate(e=>e.scrollTop=Math.min(220,e.scrollHeight-e.clientHeight));
  const overlap=await page.evaluate(()=>{const h=document.querySelector(".seek-head").getBoundingClientRect();return [...document.querySelectorAll("[data-assistant-bubble]")].some(e=>{const r=e.getBoundingClientRect();return r.top<h.bottom&&r.bottom>h.top;});});
  assert.ok(overlap,"actual conversation scrolls behind the avatar layer");
  const scrim=await page.locator("main[data-page=assistant] > header.seek-head").evaluate(e=>{
    const c=getComputedStyle(e,"::before");return {bottom:parseFloat(c.bottom),mask:c.maskImage,background:c.backgroundImage,pointer:c.pointerEvents,blur:c.backdropFilter};
  });
  assert.ok(scrim.bottom<=-40,JSON.stringify(scrim));
  assert.equal(scrim.pointer,"none");
  assert.match(scrim.blur,/blur\(7px\)/);
  assert.match(scrim.mask,/0\.91/);assert.match(scrim.mask,/0\.63/);assert.match(scrim.mask,/0\.27/);assert.match(scrim.mask,/0\.07/);
  assert.match(scrim.mask,/rgba\(0, 0, 0, 0\) 100%/);

  const out=process.env.IGSEEK_VISUAL_DIR;
  if(out){await mkdir(out,{recursive:true});await page.screenshot({path:path.join(out,`assistant-floating-${width}-${theme}.png`)});}
  // Open the avatar menu, then close; the menu remains a real control.
  const menu=page.locator(".ig-fox-menu");
  const modeButtons=menu.locator(".ig-fox-menu-modes button");
  await form.locator("textarea").fill("Сохранённый черновик");
  await fox.click();await menu.waitFor();
  assert.equal(await modeButtons.count(),2);
  assert.equal(await modeButtons.first().getAttribute("aria-pressed"),"true");
  if(out&&width===360){await page.waitForTimeout(300);await page.screenshot({path:path.join(out,"assistant-modes-menu.png")});}
  await modeButtons.nth(1).click();await page.locator('[data-assistant-mode="plans"]:not([hidden])').waitFor();
  await menu.waitFor({state:"hidden"});
  await fox.click();await menu.waitFor();
  assert.equal(await modeButtons.nth(1).getAttribute("aria-pressed"),"true");
  await modeButtons.first().click();await feed.waitFor();await menu.waitFor({state:"hidden"});
  assert.equal(await form.locator("textarea").inputValue(),"Сохранённый черновик");
  assert.equal(await page.locator("[data-assistant-turn]").count(),transcript.length);
  await form.locator("textarea").fill("");
  if(width===360){
    await page.evaluate(()=>{
      document.documentElement.dataset.accent="custom";
      document.documentElement.style.setProperty("--brand","#00b3e8");
      window.dispatchEvent(new CustomEvent("igseek:accent-change",{detail:"custom"}));
    });
    await page.waitForFunction(()=>document.querySelector("[data-ig-fox-surface]")?.dataset.foxColor==="#00b3e8");
    if(out)await page.screenshot({path:path.join(out,"assistant-custom-blue.png")});
    // A very dark custom value is contrast-adjusted instead of disappearing.
    await page.evaluate(()=>document.documentElement.style.setProperty("--brand","#171717"));
    await page.waitForFunction(()=>{const c=document.querySelector("[data-ig-fox-surface]")?.dataset.foxColor;return c!=="#171717"&&c!=="#00b3e8";});
    await page.evaluate(()=>{document.documentElement.dataset.accent="default";});
    await page.waitForFunction(()=>document.querySelector("[data-ig-fox-surface]")?.dataset.foxColor==="#f7f7f8");
  }
  await page.locator("header [data-workspace-menu]").first().click();await page.locator(".seek-drawer").waitFor();
  const assistant=page.locator(".seek-drawer .ig-assistant-nav-icon");assert.equal(await assistant.count(),1);
  assert.ok(await assistant.evaluate(e=>getComputedStyle(e).maskImage!=="none"));
  if(out&&width===360){await page.waitForTimeout(450);await page.screenshot({path:path.join(out,"assistant-brand-sidebar.png")});}
  await page.keyboard.press("Escape");await page.locator(".seek-drawer").waitFor({state:"hidden"});
  // Verify a real UI send through a held local fixture produces the waiting pose.
  if(width===360){
    await form.locator("textarea").fill("Дай короткое резюме.");
    await form.locator("button[type=submit]").click();
    await page.waitForFunction(()=>document.querySelector("[data-ig-fox-surface]")?.dataset.foxState==="thinking");
    assert.equal(await portrait.getAttribute("data-kitsun-state"),"thinking");
    if(out)await page.screenshot({path:path.join(out,"assistant-waiting-360-dark.png")});
    await page.waitForFunction(()=>document.querySelector("[data-ig-fox-surface]")?.dataset.foxState==="thinking");
    for(let i=0;i<30&&!held;i++)await new Promise(r=>setTimeout(r,50));
    assert.ok(held);
    await held.fulfill({contentType:"text/event-stream",body:'event: delta\ndata: "Готово: сначала проверь главный сценарий."\n\nevent: done\ndata: {}\n\n'});
    await page.waitForFunction(()=>document.querySelector("[data-ig-fox-surface]")?.dataset.foxState==="success");
    assert.equal(modelCalls,1);
  }
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.waitForFunction(()=>document.querySelector("[data-ig-fox-surface]")?.dataset.motion==="off");
  await page.waitForTimeout(500);
  assert.deepEqual(await stage.evaluate(e=>e.getAnimations({subtree:true}).map(a=>({type:a.constructor.name,name:a.animationName,property:a.transitionProperty,target:a.effect?.target?.className}))),[]);
  await page.evaluate(()=>{document.documentElement.dataset.igKeyboardOpen="";});
  await page.setViewportSize({width,height:440});
  await page.waitForFunction(()=>document.querySelector(".ig-a-feed")?.getBoundingClientRect().top>=document.querySelector(".seek-head")?.getBoundingClientRect().bottom-3);
  assert.ok((await fox.boundingBox()).width>=44);
  assert.equal(await page.locator(".ig-assistant-header-identity").evaluate(e=>getComputedStyle(e).top),"0px");
  assert.ok(await form.evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight+1));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);
 });
}

test("ordinary chat keeps the IGseek brand and never requests the Kitsun portrait or its renderer",async t=>{
  const ctx=await browser.newContext({viewport:{width:360,height:800},serviceWorkers:"block"});t.after(()=>ctx.close());
  await ctx.addInitScript(()=>{
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_chat_fixture",email:"chat@example.invalid",displayName:"Демо",token:"fixture"}));
    // Opted-in Assistant appearance must never change ordinary Chat branding.
    localStorage.setItem("igseek:assistant-appearance:v1:user:local_chat_fixture","kitsun");
    localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:lang","ru");
  });
  const requests=[];
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    requests.push(url.pathname);
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,items:[],messages:[],data:{}}});
    return route.continue();
  });
  const page=await ctx.newPage();
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
  await page.locator('.seek-shell:not([data-page="assistant"]) form textarea').waitFor();
  await page.waitForFunction(()=>!document.getElementById("ig-launch"));
  assert.equal(await page.locator("[data-kitsun-avatar],.ig-kitsun-portrait").count(),0);
  assert.equal(await page.locator('form textarea').first().getAttribute("placeholder"),"Спросить IGseek");
  assert.deepEqual(requests.filter(p=>/^\/(?:kitsun\/|assets\/KitsunReferenceAvatar-)/.test(p)),[]);
});
