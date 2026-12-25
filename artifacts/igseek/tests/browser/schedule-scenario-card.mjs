// Exercise the real Assistant composer, parsed SSE artifact, renderer and exact local solver.
// Only the chat transport/user identity are fixtures; no remote provider or paid account.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
const {chromium}=createRequire(import.meta.url)("playwright");
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin;
before(async()=>{
  server=await createServer({root,configFile:root+"vite.config.ts",logLevel:"error",server:{host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
  await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async()=>{await browser?.close();await server?.close();});
const input={jobs:[{id:"Макет",duration:3,due:3,weight:2},{id:"Текст",duration:2,due:5,weight:4},{id:"Фото",duration:1,due:6,weight:1}],setup:0,precedence:[]};
const language="igseek-schedule-scenario";
const content=JSON.stringify({version:1,input});
const good={id:"tool_schedule_fixture",kind:"schedule_scenario",title:"Scenario Lab",language,content};
const frame=(event,data)=>"event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n";
async function open(t,{ru=false,mobile=false,artifacts=[good]}={}) {
  const ctx=await browser.newContext({locale:ru?"ru-RU":"en-US",isMobile:mobile,hasTouch:mobile,viewport:mobile?{width:360,height:800}:{width:1100,height:850},serviceWorkers:"block",reducedMotion:"reduce"});
  t.after(()=>ctx.close());
  await ctx.addInitScript(({ru})=>{
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_schedule_test",displayName:"Scenario",email:"scenario@example.invalid",token:"local_fixture_only"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang",ru?"ru":"en");
  },{ru});
  const page=await ctx.newPage();const chats=[],errors=[];
  page.on("pageerror",err=>errors.push(err.message));t.after(()=>assert.deepEqual(errors,[]));
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/chat"){chats.push(route.request().postDataJSON());return route.fulfill({contentType:"text/event-stream",body:artifacts.map(a=>frame("artifact",a)).join("")+frame("delta","Schedule fixture.")+frame("done",{})});}
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    return route.continue();
  });
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded",timeout:90_000});
  const box=page.getByRole("textbox",{name:ru?"Текст сообщения":"Message text",exact:true});
  await box.waitFor({timeout:90_000});await box.fill(ru?"Составь оптимальный график по трём задачам на одном станке. У Макета длительность 3, срок 3 и вес 2. У Текста длительность 2, срок 5 и вес 4. У Фото длительность 1, срок 6 и вес 1. Минимизируй взвешенную просрочку.":"Find the minimum weighted lateness schedule for three jobs on a single machine. Макет has duration 3, due 3, weight 2. Текст has duration 2, due 5, weight 4. Фото has duration 1, due 6, weight 1.");
  await page.getByRole("button",{name:ru?"Отправить":"Send",exact:true}).click();
  await page.getByText("Schedule fixture.",{exact:true}).waitFor({timeout:35_000});
  assert.equal(chats[0].workspace,"assistant");
  return {page,card:page.getByTestId("schedule-scenario-card"),chats};
}
test("mobile RU: original versus the user's deadlines, local exact recalculation and reset",async t=>{
  const {card,chats,page}=await open(t,{ru:true,mobile:true});await card.waitFor();
  const original=card.getByRole("region",{name:"Исходный план",exact:true});const origText=await original.innerText();
  assert.match(origText,/Макет → Текст → Фото/);assert.match(origText,/Штраф\s*0/);
  // First normal tap, with composer focus/size not preconditioned by another card click.
  const show=card.getByRole("button",{name:"Изменить параметры"});
  await show.tap(); await card.getByRole("button",{name:"Свернуть параметры"}).waitFor();
  await card.getByText("Исходные условия из запроса",{exact:true}).click();
  assert.match(await card.innerText(),/длительность 2, срок 5, вес 4/);
  await card.getByRole("combobox",{name:"Задача",exact:true}).selectOption({label:"Текст"});
  await card.getByLabel("Срок",{exact:true}).fill("2");
  const alternative=card.getByRole("region",{name:"Ваш вариант",exact:true});
  assert.match(await alternative.innerText(),/Текст → Макет → Фото/);
  assert.match(await alternative.innerText(),/Штраф\s*4/);
  assert.match(await alternative.innerText(),/Время завершения\s*6/);
  assert.equal(await card.getByRole("status").innerText(),"Штраф вырос на 4.");
  assert.equal(await original.innerText(),origText);
  await card.getByLabel("Срок",{exact:true}).fill("");
  assert.equal(await alternative.count(),0);assert.match(await card.getByRole("status").innerText(),/введите целое число/);
  await card.getByRole("button",{name:"Сбросить изменения"}).tap();assert.equal(await card.getByLabel("Срок",{exact:true}).inputValue(),"5");
  assert.equal(await alternative.count(),0);assert.equal(await original.innerText(),origText);
  assert.equal(chats.length,1,"editing does not make another model call");
  assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1));
  assert.equal(await page.getByTestId("schedule-scenario-card").count(),1);
});
test("desktop EN: cyclic constraints never retain stale results; original stays intact",async t=>{
  const {card,chats,page}=await open(t);
  const show=card.getByRole("button",{name:"Change parameters"});
  await show.click();await card.getByRole("button",{name:"Hide parameters"}).waitFor();
  await card.getByText("Penalty, type changes and dependencies",{exact:true}).click();
  await card.getByRole("checkbox",{name:"Текст",exact:true}).check();
  await card.getByRole("combobox",{name:"Task",exact:true}).selectOption({label:"Текст"});
  await card.getByRole("checkbox",{name:"Макет",exact:true}).check();
  assert.equal(await card.getByRole("region",{name:"Your alternative"}).count(),0);
  assert.match(await card.getByRole("status").innerText(),/dependencies form a cycle/);
  await card.getByRole("checkbox",{name:"Макет",exact:true}).uncheck();
  const alt=card.getByRole("region",{name:"Your alternative"});
  assert.match(await alt.innerText(),/Текст → Макет → Фото/);
  await card.getByRole("button",{name:"Hide parameters",exact:true}).click();
  assert.equal(await alt.isVisible(),false);await card.getByRole("button",{name:"Change parameters",exact:true}).click();
  assert.equal(await alt.isVisible(),true);assert.equal(chats.length,1);
});
test("ordinary model-created data and malformed typed frames do not create a verified card",async t=>{
  const {card}=await open(t,{artifacts:[{...good,kind:undefined},{...good,id:"bad",content:'{"version":1,"input":{"jobs":[]}}'}]});assert.equal(await card.count(),0);
});

test("desktop: pressing then dragging off the toggle never activates it; keyboard toggles once",async t=>{
  const {card,page}=await open(t);
  const show=card.getByRole("button",{name:"Change parameters"});
  await show.scrollIntoViewIfNeeded();
  const rect=await show.boundingBox(); assert.ok(rect);
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
  await page.mouse.down();
  await page.mouse.move(rect.x-25,rect.y-25,{steps:4});
  await page.mouse.up();
  assert.equal(await show.getAttribute("aria-expanded"),"false");
  await show.focus();await page.keyboard.press("Space");
  const hide=card.getByRole("button",{name:"Hide parameters"});
  assert.equal(await hide.getAttribute("aria-expanded"),"true");
  assert.ok(await hide.evaluate(el=>document.activeElement===el));
  await page.keyboard.press("Enter");
  assert.equal(await show.getAttribute("aria-expanded"),"false");
});

for(const ru of [true,false])test((ru?"mobile RU":"desktop EN")+": first normal disclosure tap/click reveals input assumptions",async t=>{
  const {card,page}=await open(t,{ru,mobile:ru});
  const summary=card.locator("summary").first(); await summary.waitFor();
  assert.equal(await summary.locator("..").getAttribute("open"),null);
  if(ru) await summary.tap(); else await summary.click();
  assert.equal(await summary.locator("..").getAttribute("open"),"");
  assert.match(await card.innerText(),ru?/ИИ интерпретировал запрос/:/The AI interpreted your request/);
  assert.ok(await summary.evaluate(el=>document.activeElement===el));
  await page.keyboard.press("Enter");
  assert.equal(await summary.locator("..").getAttribute("open"),null);
});
