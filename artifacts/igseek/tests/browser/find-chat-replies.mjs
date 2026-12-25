// Uses the real Chat menu, visible message renderer, keyboard, history, and local-only fixtures.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { preview, build } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

let browser, server, ownedBuild, origin;
before(async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  let outDir = process.env.IGSEEK_TEST_DIST;
  const config = {root,configFile:root+"vite.config.ts",logLevel:"error"};
  if (!outDir) { outDir = ownedBuild = await mkdtemp(join(tmpdir(),"igseek-find-")); await build({...config,build:{outDir}}); }
  server = await preview({...config,build:{outDir},preview:{host:"127.0.0.1",port:0,strictPort:false}});
  origin = "http://127.0.0.1:"+server.httpServer.address().port;
  browser = await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined});
});
after(async () => { await browser?.close(); await server?.close(); if (ownedBuild) await rm(ownedBuild,{recursive:true,force:true}); });

test("360 px: find local reply text, wrap, focus restoration, privacy and thread reset", async t => {
  const ctx=await browser.newContext({viewport:{width:360,height:720},isMobile:true,hasTouch:true,serviceWorkers:"block",reducedMotion:"reduce"});
  t.after(()=>ctx.close());
  await ctx.addInitScript(()=>{
    const uid="local_find_fixture";
    localStorage.setItem("igseek:local_user",JSON.stringify({uid,email:"account-private@example.invalid",displayName:"HiddenAccountLabel",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:lang","ru");
    const chats=["One fixture","Two fixture"].map((title,i)=>({id:"find"+i,user_id:uid,title,updated_at:"2026-01-01T10:00:00Z",is_saved:false,project_id:null}));
    const data=[
      {role:"user",content:"Первый ЯКОРЬ [.*\n<!--IGFILE:"+encodeURIComponent(JSON.stringify({name:"attachment-secret.zip"}))+"-->attachment-url-secret<!--/IGFILE-->"},
      {role:"assistant",content:"Промежуток.\n\n"+Array.from({length:24},(_,i)=>"Абзац "+i+".").join("\n\n"),reasoning:"hidden-reasoning"},
      {role:"user",content:"Это надо посмотреть."},
      {role:"assistant",content:"Последний **якоРь** и якорь; [метка](https://example.invalid/hidden-route)",
        variants:[{content:"hidden-alternative"},{content:"Последний якорь"}],active_variant_index:1},
    ];
    const messages=[...data.map((m,i)=>({...m,id:"m"+i,user_id:uid,chat_id:"find0",position:i,created_at:"2026-01-01T10:00:00Z"})),
      {id:"other",role:"assistant",content:"СоседняяВетка",position:0,chat_id:"find1",user_id:uid}];
    localStorage.setItem("igseek:local_db:chats",JSON.stringify(chats));
    localStorage.setItem("igseek:local_db:chat_messages",JSON.stringify(messages));
  });
  const calls=[];
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());
    if (url.origin!==origin) return route.abort();
    if(url.pathname.startsWith("/api/")) {calls.push(url.pathname);return route.fulfill({json:{ok:true,items:[],messages:[],data:{}}});}
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(7500);
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
  const draw=page.locator("header [data-workspace-menu]");
  const menu=page.locator("header .seek-actions [aria-haspopup]");
  const title="Найти в этом чате", selected=page.locator("[data-chat-find-selected]");
  const chooseChat=async name=>{await draw.tap();await page.getByTitle(name,{exact:true}).tap().catch(async e=>{throw Error("History not selectable: "+(await page.locator(".seek-drawer").innerText()).slice(-900),{cause:e});});};
  const open=async()=>{await menu.tap();await page.getByRole("button",{name:title,exact:true}).tap();};
  await chooseChat("One fixture");
  await page.getByText("Это надо посмотреть.",{exact:true}).waitFor();
  const composer=page.locator("form textarea").first();await composer.fill("неприкосновенный черновик");
  await open();const region=page.getByRole("search",{name:title});const field=region.getByRole("textbox",{name:title});
  await page.waitForFunction(()=>document.activeElement?.closest('[role=search]')).catch(async e=>{throw Error('Focus: '+await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,350))+'; search bars: '+await region.count(),{cause:e});});
  const status=region.getByRole("status");
  const check=async(q,want)=>{await field.fill(q);await page.waitForFunction(s=>document.querySelector('[role=search] [role=status]')?.textContent===s,want);};
  await check("ЯКоРь","1/2");
  assert.match(await selected.innerText(),/Первый ЯКОРЬ/);
  const scope=page.locator("[data-scroll-container]");const top=await scope.evaluate(el=>el.scrollTop);
  await region.getByRole("button",{name:"Следующее совпадение"}).tap();
  assert.equal(await status.innerText(),"2/2");assert.match(await selected.innerText(),/Последний якорь/i);
  assert.ok(await scope.evaluate(el=>el.scrollTop)>top,"navigates to the matching message");
  await field.press("Enter");assert.equal(await status.innerText(),"1/2");
  await field.press("Shift+Enter");assert.equal(await status.innerText(),"2/2");
  await region.getByRole("button",{name:"Предыдущее совпадение"}).tap();assert.equal(await status.innerText(),"1/2");
  await check("[.*","1/1");
  assert.equal(await region.getByRole("button",{name:"Следующее совпадение"}).isDisabled(),true);
  for (const q of ["hidden-reasoning","hidden-alternative","hidden-route","attachment-url-secret","attachment-secret","hiddenaccountlabel","СоседняяВетка"]) {
    await check(q,"Совпадений нет");assert.equal(await selected.count(),0);
  }
  assert.ok(await region.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.equal(calls.filter(s=>s==="/api/chat").length,0,"find never calls a model");
  await field.press("Escape");assert.equal(await region.count(),0);
  assert.ok(await menu.evaluate(el=>el===document.activeElement));
  assert.equal(await composer.inputValue(),"неприкосновенный черновик");
  await open();await check("якорь","1/2");
  await chooseChat("Two fixture");await page.getByText("СоседняяВетка",{exact:true}).waitFor();
  assert.equal(await region.count(),0);assert.equal(await selected.count(),0);
  await open();assert.equal(await field.inputValue(),"");
  await check("якорь","Совпадений нет");
  await region.getByRole("button",{name:"Закрыть поиск"}).tap();assert.equal(await region.count(),0);
  assert.ok(await menu.evaluate(el=>el===document.activeElement));
});
