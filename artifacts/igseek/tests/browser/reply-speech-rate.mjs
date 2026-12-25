// Real Chat and selectors against a local build. Billing API and OS speech engine are fixtures.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";
let server, browser, origin;
before(async () => {
  server = await preview({ root: fileURLToPath(new URL("../../", import.meta.url)), configFile:false, logLevel:"error",
    build:{outDir:process.env.IGSEEK_TEST_DIST || "dist/public"},preview:{host:"127.0.0.1",port:0} });
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,args:["--disable-gpu","--disable-dev-shm-usage"]});
});
after(async()=>{ await browser?.close(); await server?.close(); });
for(const lang of ["ru","en"]) for(const pro of [true,false]) test(`${lang}: ${pro ? "Pro Chat: rate, next play, Stop and persistence" : "Free Chat: no rate control and no audio"}`, async t => {
  const ctx=await browser.newContext({viewport:{width:360,height:800},hasTouch:true,isMobile:true,reducedMotion:"reduce",serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.addInitScript((lang)=>{
    localStorage.setItem("igseek:local_user", JSON.stringify({uid:"voice_test_user",email:"voice@example.invalid",displayName:"Voice",token:"fixture"}));
    localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:lang",lang);
    window.voiceFixture={calls:[],stops:0};
    Object.defineProperty(window,"speechSynthesis",{configurable:true,value:{getVoices:()=>[],cancel:()=>window.voiceFixture.stops++,speak:u=>window.voiceFixture.calls.push({rate:u.rate,text:u.text})}});
    Object.defineProperty(window,"SpeechSynthesisUtterance",{configurable:true,value:class {constructor(text){this.text=text;}}});
  },lang);
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/subscription") return route.fulfill({json:{plan:pro?"pro":"free",status:pro?"active":"free",expiresAt:pro?new Date(Date.now()+86400000).toISOString():null}});
    if(url.pathname==="/api/chat")return route.fulfill({contentType:"text/event-stream",body:'event: delta\ndata: "Тест озвучки."\n\nevent: done\ndata: 1\n\n'});
    if(url.pathname==="/api/background-chat"&&route.request().method()==="POST")return route.fulfill({status:503,json:{code:"background_unavailable"}});
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(10000);
  const send=async()=>{
    const input=page.locator("form textarea").last();await input.fill("Тест");
    await input.locator("xpath=ancestor::form").locator('button[type="submit"]').click();
    await page.locator('[data-role="assistant"]').last().getByText("Тест озвучки.",{exact:true}).waitFor();
  };
  await page.goto(origin+"/app?tab=chat");await send();
  const reply=page.locator('[data-role="assistant"]').last();
  const rate=reply.getByRole("combobox",{name:lang==="ru"?/Скорость озвучки/:/Read-aloud speed/});
  const playLabel=lang==="ru"?"Озвучить ответ (Pro)":"Read aloud (Pro)";
  const stopLabel=lang==="ru"?"Остановить озвучку":"Stop reading aloud";
  const play=reply.getByTitle(playLabel,{exact:true}), stop=reply.getByTitle(stopLabel,{exact:true});
  await reply.getByRole("button",{name:playLabel,exact:true}).waitFor();
  if(!pro){assert.equal(await rate.count(),0);await play.click();
    await page.getByText(lang==="ru"?"Озвучка ответов ИИ доступна в IGseek Pro":"Reading AI replies aloud is available in IGseek Pro",{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.voiceFixture.calls),[]);return;}
  await rate.waitFor();assert.equal(await rate.inputValue(),"1");
  assert.deepEqual(await rate.locator("option").evaluateAll(opts=>opts.map(o=>o.value)),["0.75","1","1.25","1.5","2"]);
  const rect=await rate.boundingBox();assert.ok(rect.width>=44&&rect.height>=44&&rect.x>=0&&rect.x+rect.width<=361);
  await play.click();await rate.selectOption("1.5");
  await reply.getByRole("button",{name:stopLabel,exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.voiceFixture.calls),[{rate:1,text:"Тест озвучки."}]);
  const before=await page.evaluate(()=>window.voiceFixture.stops);await stop.click();
  assert.ok(await page.evaluate(()=>window.voiceFixture.stops)>before);
  await reply.getByRole("button",{name:playLabel,exact:true}).waitFor();
  await play.click();assert.equal(await page.evaluate(()=>window.voiceFixture.calls.at(-1).rate),1.5);
  await page.goto(origin+"/app?tab=chat");await send();assert.equal(await rate.inputValue(),"1.5");
  await rate.selectOption("0.75");await play.click();assert.equal(await page.evaluate(()=>window.voiceFixture.calls.at(-1).rate),0.75);
});
