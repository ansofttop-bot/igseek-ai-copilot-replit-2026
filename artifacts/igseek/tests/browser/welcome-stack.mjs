import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {chromium} from "playwright-core";
import {preview} from "vite";
import {fileURLToPath} from "node:url";
import {mkdir} from "node:fs/promises";
import path from "node:path";
import {selectWelcomeSuggestions,welcomeTopicScores} from "../../src/lib/welcome-suggestions.ts";
import {welcomeGreeting} from "../../src/lib/welcome-greeting.ts";

let browser,server,origin;
const root=fileURLToPath(new URL("../../",import.meta.url));
const outDir=path.join(root,"dist/public");
before(async()=>{
  server=await preview({root,configFile:root+"vite.config.ts",logLevel:"error",build:{outDir},preview:{host:"127.0.0.1",port:0,strictPort:false}});
  origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--disable-gpu","--disable-dev-shm-usage"]});
});
after(async()=>{await browser?.close();await server?.close();});
test("local topic classification, randomization, localization, no raw title replay",()=>{
  const titles=["Python: PRIVATE_TEST_123", "JavaScript: secret title", "React frontend"];
  assert.ok(welcomeTopicScores(titles).code>0);
  for(const lng of ["ru","en","es","fr","ar"]){
    const firstIds=new Set();
    for(let i=0;i<100;i++){
      const rows=selectWelcomeSuggestions(titles,lng,i/101);
      assert.equal(rows.length,3); assert.equal(new Set(rows.map(r=>r.id)).size,3);
      assert.equal(rows[0].topic,"code");
      assert.ok(rows.every(r=>r.title && r.detail && r.prompt && !JSON.stringify(r).includes("PRIVATE_TEST")));
      assert.notEqual(selectWelcomeSuggestions(titles,lng,i/101,rows[0].id)[0].id,rows[0].id);
      firstIds.add(rows[0].id);
    }
    assert.equal(firstIds.size,3);
  }
  assert.equal(selectWelcomeSuggestions([], "ru", .19).length,3);
});

test("friendly greetings match local weekday/time, do not immediately repeat, support all languages",()=>{
  const friday=new Date(2026,11,25,16);
  assert.equal(welcomeGreeting("ru",friday,0),"Хорошей пятницы!");
  assert.equal(welcomeGreeting("ru",new Date(2026,11,26,10),0),"Хорошей субботы!");
  for(const lang of ["ru","en","es","fr","ar"]){
    const choices=new Set();
    for(let i=0;i<100;i++){
      const greeting=welcomeGreeting(lang,friday,i/100);
      assert.notEqual(welcomeGreeting(lang,friday,i/100,greeting),greeting);
      choices.add(greeting);
    }
    assert.ok(choices.size>=7);
  }
  assert.equal(welcomeGreeting("ru",new Date(2026,11,25,8),.3),"Доброе утро!");
});

for (const [width,height,lang,theme] of [[360,800,"ru","dark"],[390,844,"ru","light"],[768,1024,"ar","dark"],[1440,900,"en","light"]]) {
 test(`${width} px ${lang} ${theme}: original elements, personalized cards, no model auto-send`,async t=>{
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:"reduce",serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.addInitScript(({lang,theme})=>{
    const uid="local_welcome_fixture";
    localStorage.setItem("igseek:local_user",JSON.stringify({uid,email:"test@example.invalid",displayName:"Демо IGseek",token:"fixture"}));
    localStorage.setItem("igseek:new-chat-layout:" + uid, "old");
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:lang",lang);localStorage.setItem("igseek:theme",theme);localStorage.setItem("igseek:accent","default");
    const rows=["Python: исправление ошибки","JavaScript: ошибка формы","React: новый компонент"].map((title,i)=>({id:"welcome"+i,user_id:uid,title,updated_at:"2026-01-01T10:00:00Z",is_saved:false,project_id:null}));
    rows.push({id:"foreign",user_id:"local_other",title:"математика школа урок",updated_at:"2026-01-02T10:00:00Z",is_saved:false,project_id:null});
    localStorage.setItem("igseek:local_db:chats",JSON.stringify(rows));
    localStorage.setItem("igseek:local_db:chat_messages",JSON.stringify([{id:"m1",role:"user",content:"Fixture",chat_id:"welcome0",user_id:uid,position:0}]));
  },{lang,theme});
  let modelCalls=0;
  await ctx.route("**/*",route=>{
    const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
    if(u.pathname==="/api/chat")modelCalls++;
    if(u.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,items:[],messages:[],data:{}}});
    return route.continue();
  });
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));page.setDefaultTimeout(10000);
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
  const deck=page.locator(".ig-welcome-deck"),pick=deck.locator(".ig-welcome-pick"),next=deck.locator(".ig-welcome-next");
  await deck.waitFor();
  await page.locator(".ig-welcome-deck[data-history-ready=true]").waitFor();
  // Wait for local chat history to hydrate and choose a coding suggestion.
  const allowed=lang==="ru"?["Найти причину ошибки","Придумать новую функцию","Проверить решение"]:lang==="ar"?["اعثر على الخطأ","صمّم ميزة جديدة","راجع حلاً"]:["Find the bug","Design a new feature","Review a solution"];
  await page.waitForFunction(a=>a.includes(document.querySelector(".ig-welcome-pick strong")?.textContent),allowed);
  const title=await pick.locator("strong").innerText();
  assert.ok(allowed.includes(title));
  assert.equal(await page.locator(".seek-welcome .seek-signal path").count(),16);
  assert.equal(await page.locator(".ig-intent-orbit").count(),0);
  assert.ok(await page.locator(".seek-welcome .seek-signal>i").evaluate(e=>e.getAnimations().length===0&&getComputedStyle(e).maskImage!=="none"));
  const heading=page.locator(".seek-welcome h1");
  const greeting=await heading.innerText();
  assert.ok(greeting.length>2 && greeting!=="Чем могу помочь сегодня?");
  const header=page.locator("main[data-new-chat=true] > header.seek-head");
  const menu=header.locator(".seek-round"),model=header.locator(".seek-model-trigger"),wave=header.locator(".seek-wave");
  const stats=await header.evaluate(el=>({edge:getComputedStyle(el).borderBottomWidth,buttons:[el.querySelector(".seek-round"),el.querySelector(".seek-model-trigger"),el.querySelector(".seek-wave")].map(b=>{const r=b.getBoundingClientRect(),c=getComputedStyle(b);return {left:r.left,right:r.right,height:r.height,radius:parseFloat(c.borderRadius),background:c.backgroundColor,border:c.borderTopWidth};})}));
  assert.equal(stats.edge,"0px");
  assert.ok(stats.buttons.every(b=>b.height>=44&&b.radius>=100&&b.border==="1px"),JSON.stringify(stats));
  const order=[...stats.buttons].sort((a,b)=>a.left-b.left);
  assert.ok(order[0].right<order[1].left&&order[1].right<order[2].left);
  const form=page.locator("main[data-new-chat=true] form.seek-compose");
  assert.equal(await form.evaluate(e=>parseFloat(getComputedStyle(e).borderRadius)),999);
  const checkGeometry=()=>deck.evaluate(e=>{const box=e.getBoundingClientRect();const copy=e.querySelector(".ig-welcome-copy");return box.x>=0&&box.right<=innerWidth+1&&copy.scrollWidth<=copy.clientWidth+1;});
  assert.ok(await checkGeometry());
  const output=process.env.IGSEEK_VISUAL_DIR;
  if(output){await mkdir(output,{recursive:true});await page.screenshot({path:path.join(output,`new-chat-${width}-${theme}.png`),animations:"disabled"});}
  await model.click();await page.locator(".ig-model-sheet").waitFor();
  await page.keyboard.press("Escape");await page.locator(".ig-model-sheet").waitFor({state:"hidden"});
  await menu.click();await page.locator(".seek-drawer").waitFor();
  if(output){await page.screenshot({path:path.join(output,`sidebar-${width}-${theme}.png`),animations:"disabled"});}
  await page.keyboard.press("Escape");await page.locator(".seek-drawer").waitFor({state:"hidden"});
  assert.equal(await heading.innerText(),greeting);
  const seen=new Set([title]);
  for(let i=0;i<2;i++){await next.click();seen.add(await pick.locator("strong").innerText());}
  assert.equal(seen.size,3);
  await next.click();assert.equal(await pick.locator("strong").innerText(),title);
  await next.press("ArrowRight");assert.notEqual(await pick.locator("strong").innerText(),title);
  const beforeSwipe=await pick.locator("strong").innerText();
  await pick.dispatchEvent("pointerdown",{pointerType:"touch",clientX:180,clientY:100});
  await pick.dispatchEvent("pointerup",{pointerType:"touch",clientX:90,clientY:101});
  assert.notEqual(await pick.locator("strong").innerText(),beforeSwipe);
  await page.evaluate(()=>document.documentElement.style.fontSize="200%");
  assert.ok(await checkGeometry());await page.evaluate(()=>document.documentElement.style.fontSize="");
  await pick.click();const text=page.locator("form.seek-compose textarea");
  assert.ok((await text.inputValue()).length>12);
  assert.equal(modelCalls,0);
  const expandedRadius = await form.evaluate(e => getComputedStyle(e).borderRadius);
  assert.equal(expandedRadius, "28px");
  assert.equal(await deck.getByText("исправление ошибки").count(),0);
  // New chat clicked with a draft and with an existing chat.
  if(width<1080){
    await page.locator("header [data-workspace-menu]").first().click();
    await page.locator(".seek-drawer").getByTitle("Python: исправление ошибки",{exact:true}).click();
    await page.waitForFunction(()=>!!document.querySelector(".seek-feed"));
    // Opening history with a draft keeps the same expanded composer as the welcome page.
    const activeForm = page.locator("main[data-page=chat] form.seek-compose");
    assert.equal(await activeForm.getAttribute("data-expanded"), "true");
    assert.equal(await activeForm.evaluate(e => getComputedStyle(e).borderRadius), expandedRadius);
    await page.locator("header [data-workspace-menu]").first().click();
    await page.locator(".seek-drawer").getByRole("button",{name:lang==="ru"?"Новый чат":lang==="ar"?"محادثة جديدة":"New chat",exact:true}).click();
  } else {
    await page.locator(".ig-chat-rail .ig-chat-rail-new").click();
  }
  await deck.waitFor();
  await page.locator(".ig-welcome-deck[data-history-ready=true]").waitFor();
  await page.waitForFunction(a=>a.includes(document.querySelector(".ig-welcome-pick strong")?.textContent),allowed);
  assert.notEqual(await pick.locator("strong").innerText(),title);
  assert.equal(await text.inputValue(),"");
  assert.notEqual(await heading.innerText(),greeting);
  await wave.click();await page.locator('main[data-page="wave"]').waitFor();
  assert.equal(modelCalls,0);assert.deepEqual(errors,[]);
 });
}
