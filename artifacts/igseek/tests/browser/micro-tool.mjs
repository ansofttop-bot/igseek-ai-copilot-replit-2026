import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, loadConfigFromFile } from "vite";
import { chromium } from "playwright-core";
import {buildMicroToolEmbed,buildMicroToolHtml} from "../../src/lib/micro-tool.ts";
import {fixture} from "../micro-tool-fixture.mjs";

const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin,cache;
before(async()=>{
  cache=await mkdtemp(join(tmpdir(),"igseek-micro-"));
  const c=await loadConfigFromFile({command:"serve",mode:"development"},root+"vite.config.ts");
  server=await createServer({...c.config,root,configFile:false,cacheDir:cache,plugins:c.config.plugins.filter(p=>p?.name!=="runtime-error-plugin"),logLevel:"error",server:{...c.config.server,host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
  await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async()=>{await browser?.close();await server?.close();if(cache)await rm(cache,{recursive:true,force:true})});

for(const [tab,w,h] of [["chat",390,844],["assistant",360,800]]){
  test(`Actual ${tab}: natural request → artifact → calculate, apply locally, export`,async t=>{
    const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:true,hasTouch:true,locale:"ru-RU",reducedMotion:"reduce",serviceWorkers:"block",acceptDownloads:true});t.after(()=>ctx.close());
    await ctx.addInitScript(()=>{
      localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_micro_ui",email:"tool@example.invalid",displayName:"Fixture",token:"fixture-only"}));
      for(const [k,v] of Object.entries({clean_slate_v6:"1",has_logged_in:"1",lang:"ru",theme:"dark",accent:"default"}))localStorage.setItem("igseek:"+k,v);
    });
    let calls=0,paths=[];
    await ctx.route("**/*",route=>{
      const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
      if(u.pathname.startsWith("/api/"))paths.push(u.pathname);
      if(u.pathname==="/api/background-chat")return route.fulfill({status:503,json:{code:"background_unavailable"}});
      if(u.pathname==="/api/chat"){
        calls++;
        return route.fulfill({contentType:"text/event-stream",body:"event: artifact\ndata: "+JSON.stringify({id:"local-micro-1",title:fixture.title,language:"igseek_microtool",content:JSON.stringify(fixture)})+"\n\nevent: done\ndata: {}\n\n"});
      }
      return u.pathname.startsWith("/api/")?route.fulfill({json:{ok:true,data:{},items:[],messages:[],files:[],projects:[]}}):route.continue();
    });
    const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.goto(origin+"/app?tab="+tab,{waitUntil:"domcontentloaded"});
    const composer=page.locator("form.seek-compose textarea").first();await composer.waitFor();
    await page.locator("#ig-launch").waitFor({state:"detached"});
    await composer.fill("Нужен калькулятор расчёта плитки для клиентов на сайт с отправкой заявки");
    await page.locator("form.seek-compose button[type=submit]").first().click();
    const card=page.getByTestId("ig-micro-tool").first();
    try { await card.waitFor({timeout:15000}); } catch(e){console.error("Fixture failed",tab,paths,calls,(await page.locator("body").innerText()).slice(-1800),errors);throw e;}
    assert.match(await card.getByTestId("micro-result-0").innerText(),/13,2/);
    if(process.env.IGSEEK_VISUAL_DIR){
      await mkdir(process.env.IGSEEK_VISUAL_DIR,{recursive:true});
      await card.evaluate(e=>e.scrollIntoView({block:"start",behavior:"instant"}));
      await page.screenshot({path:join(process.env.IGSEEK_VISUAL_DIR,`micro-${tab}-initial.png`),animations:"disabled"});
    }
    await card.getByLabel("Длина · м").fill("5,5");
    assert.match(await card.getByTestId("micro-result-0").innerText(),/18,15/);
    await card.getByRole("button",{name:"Добавить заявку локально"}).click();
    assert.match(await card.getByRole("status").innerText(),/Проверьте поле/);
    await card.getByLabel("Имя *").fill("Test name");await card.getByLabel("Email",{exact:true}).fill("lead@example.invalid");await card.getByLabel("Согласие на сохранение *").check();
    await card.getByRole("button",{name:"Добавить заявку локально"}).click();assert.match(await card.getByRole("status").innerText(),/Не отправлена/);
    const getDownload=async(name)=>{const wait=page.waitForEvent("download");await card.getByRole("button",{name,exact:true}).click();const d=await wait;assert.equal(await d.failure(),null);const a=[];for await(const chunk of await d.createReadStream())a.push(chunk);return Buffer.concat(a).toString("utf8")};
    const json=JSON.parse(await getDownload("Записи (1)"));
    assert.equal(json.records[0].data.email,"lead@example.invalid");assert.ok(Math.abs(json.records[0].calculation.results["Площадь покупки"]-18.15)<1e-8);
    const html=await getDownload("HTML");assert.doesNotMatch(html,/lead@example.invalid|Test name/);assert.match(html,/Content-Security-Policy/);
    await card.getByText("Черновик письма (необязательно)",{exact:true}).click();
    await card.getByLabel("Email получателя").fill("owner@example.invalid");
    const link=card.getByRole("link",{name:/Открыть письмо/});
    assert.match(await link.getAttribute("href"),/^mailto:owner@example.invalid\?subject=/);
    assert.match(await link.getAttribute("href"),/lead%40example.invalid/);
    assert.doesNotMatch(await getDownload("HTML"),/owner@example.invalid/);
    await card.getByLabel("Включить адрес в виджет (будет виден посетителям сайта)").check();
    const configuredHtml=await getDownload("HTML");assert.match(configuredHtml,/owner@example.invalid/);assert.doesNotMatch(configuredHtml,/lead@example.invalid/);
    await card.getByRole("button",{name:"Код для сайта"}).click();
    const embed=await card.getByLabel("Строка для встраивания").inputValue();assert.doesNotMatch(embed,/\r|\n|lead@example.invalid/);
    assert.ok(await card.evaluate(e=>{const b=e.getBoundingClientRect();return b.x>=0&&b.right<=innerWidth+1&&e.scrollWidth<=e.clientWidth+1;}));
    await card.getByRole("button",{name:"Очистить",exact:true}).click();assert.ok(await card.getByRole("button",{name:"Записи (0)"}).isDisabled());
    await page.evaluate(()=>document.documentElement.style.fontSize="200%");
    assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    if(process.env.IGSEEK_VISUAL_DIR){await mkdir(process.env.IGSEEK_VISUAL_DIR,{recursive:true});await page.evaluate(()=>document.documentElement.style.fontSize="");await page.screenshot({path:join(process.env.IGSEEK_VISUAL_DIR,`micro-${tab}-export.png`),animations:"disabled"});}
    assert.deepEqual(errors,[]);assert.equal(calls,1);
  });
}
test("standalone one-line embed runs real isolated calculation without network or secrets",async t=>{
  const ctx=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true,serviceWorkers:"block"});
  t.after(()=>ctx.close());let requests=0;await ctx.route("**/*",r=>{requests++;return r.abort()});
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  const html=buildMicroToolHtml(fixture,true,"owner@example.invalid"),embed=buildMicroToolEmbed(fixture,true,"owner@example.invalid");
  await page.setContent(embed);
  const frame=page.frameLocator("iframe");
  await frame.getByRole("heading",{name:fixture.title}).waitFor();
  assert.match(await frame.locator(".result strong").first().innerText(),/13,2/);
  await frame.getByLabel("Длина · м").fill("5,5");assert.match(await frame.locator(".result strong").first().innerText(),/18,15/);
  await frame.getByLabel("Имя *").fill("Lead");await frame.getByLabel("Email").fill("embed@example.invalid");await frame.getByLabel("Согласие на сохранение *").check();
  await frame.getByRole("button",{name:"Добавить заявку локально"}).click();
  assert.match(await frame.getByRole("status").innerText(),/Не отправлена/);
  assert.match(await frame.getByRole("link",{name:"Открыть черновик письма"}).getAttribute("href"),/^mailto:owner@example.invalid\?subject=/);
  const wait=page.waitForEvent("download");await frame.getByRole("button",{name:"Скачать записи"}).click();
  const file=await wait,bytes=[];for await(const b of await file.createReadStream())bytes.push(b);
  assert.equal(JSON.parse(Buffer.concat(bytes).toString()).records[0].data.email,"embed@example.invalid");
  assert.ok(await frame.locator("#app").evaluate(()=>{try{void parent.document.title;return false}catch{return true}}));
  assert.equal(html.includes("embed@example.invalid"),false);assert.equal(requests,0);assert.deepEqual(errors,[]);
});
