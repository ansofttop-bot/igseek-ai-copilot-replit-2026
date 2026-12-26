// Real C26/updated Chat snapshots. Set IGSEEK_OLD_DIST and IGSEEK_E2E_DIST
// to their production builds, optionally IGSEEK_DIALOGUE_CAPTURE to save evidence.
import assert from "node:assert/strict";
import {test,after,before} from "node:test";
import {fileURLToPath} from "node:url";
import {mkdir,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {chromium} from "playwright-core";
import {preview} from "vite";
const root=fileURLToPath(new URL("../../",import.meta.url));
const oldRoot=fileURLToPath(new URL("../../../../../old/artifacts/igseek/",import.meta.url));
const oldDist=process.env.IGSEEK_OLD_DIST;
const newDist=process.env.IGSEEK_E2E_DIST||root+"dist/public";
const capture=process.env.IGSEEK_DIALOGUE_CAPTURE;
let browser,servers,origins;
before(async()=>{
  servers=await Promise.all([oldDist,newDist].map((outDir,i)=>preview({root:i?root:oldRoot,configFile:(i?root:oldRoot)+"vite.config.ts",logLevel:"error",build:{outDir},preview:{host:"127.0.0.1",port:0}})));
  origins=servers.map(s=>"http://127.0.0.1:"+s.httpServer.address().port);
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--disable-gpu","--disable-dev-shm-usage"]});
  if(capture)await mkdir(capture,{recursive:true});
});
after(async()=>{await browser?.close();await Promise.all(servers?.map(s=>s.close())||[]);});
const seed=[
  {id:"m1",role:"user",content:"Объясни, пожалуйста, как разобрать эту тему по шагам."},
  {id:"m2",role:"assistant",content:"## Основной принцип\n\nНачнём с **самого важного**. Это обычный абзац с [примером](https://example.invalid).\n\n1. Определим, что нужно сделать.\n2. Выполним первое действие.\n3. Проверим результат.\n\n### Следующий шаг\nПопробуем ещё один небольшой пример."},
  {id:"m3",role:"user",content:"А как сделать следующий пример?"},
  {id:"m4",role:"assistant",content:"Сначала выбери числа и запиши условие.\n\n**Решение:** 25 + 18 = 43.\n\nПроверь сложение и запиши ответ."}
];
const selectors={
  shell:".seek-shell[data-page=chat]",
  scroll:".seek-shell[data-page=chat] > .seek-scroll",
  chat:".seek-shell[data-page=chat] .seek-chat",
  feed:".seek-feed",
  user:".seek-feed [data-role=user] .seek-bubble",
  answer:".seek-feed [data-role=assistant] .seek-answer",
  prose:".seek-feed [data-role=assistant] .seek-answer .prose",
  paragraph:".seek-feed [data-role=assistant] .seek-answer .prose p",
  strong:".seek-feed [data-role=assistant] .seek-answer .prose strong",
  heading:".seek-feed [data-role=assistant] .seek-answer .prose h2",
  list:".seek-feed [data-role=assistant] .seek-answer .prose li",
  link:".seek-feed [data-role=assistant] .seek-answer .prose a",
  actions:".seek-feed [data-role=assistant] .seek-buttons",
  button:".seek-feed [data-role=assistant] .seek-buttons button",
  icon:".seek-feed [data-role=assistant] .seek-buttons button svg",
  footer:".seek-feed [data-role=assistant] .seek-reply-options",
};
const props=["backgroundColor","color","fontSize","lineHeight","letterSpacing","fontFamily","fontWeight","borderRadius","borderTopWidth","paddingTop","paddingRight","paddingBottom","paddingLeft","marginTop","marginLeft","marginBottom","gap","width","maxWidth","height","minWidth","minHeight","textDecorationStyle","textDecorationLine","textUnderlineOffset"];
async function open(t,origin,width,theme){
  const mobile=width<=400;
  const ctx=await browser.newContext({locale:"ru-RU",viewport:{width,height:mobile?800:900},hasTouch:mobile,isMobile:mobile,serviceWorkers:"block",reducedMotion:"reduce"});t.after(()=>ctx.close());
  await ctx.addInitScript(({theme,seed})=>{
    if(!localStorage.getItem("legacy-dialogue-seeded")){
      const date="2026-01-01T10:00:00Z";
      localStorage.setItem("legacy-dialogue-seeded","1");
      localStorage.setItem("igseek:local_user",JSON.stringify({uid:"guest",email:"guest@example.invalid",displayName:"Guest",token:"fixture"}));
      localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");
      localStorage.setItem("igseek:theme",theme);localStorage.setItem("igseek:lang","ru");
      localStorage.setItem("igseek:guest-store",JSON.stringify({chats:[{id:"old",title:"История примера",updated_at:date,is_saved:false,project_id:null}],messages:{old:seed.map((m,i)=>({...m,position:i,created_at:date}))}}));
    }
  },{theme,seed});
  const bank={title:"Сложение",questions:[1,2,3].map(d=>{
    const a=3*d,b=d+1,sum=a+b;
    return {topic:"Сложение",difficulty:d,question:`${a} + ${b} = ?`,options:[String(sum-1),String(sum),String(sum+2)],correctIndex:1,explanation:`${a} + ${b} = ${sum}`,followUp:{question:`${a+1} + ${b} = ?`,options:[String(sum+1),String(sum+2),String(sum-1)],correctIndex:0,explanation:`${a+1} + ${b} = ${sum+1}`}};
  })};
  const calls=[];
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/chat"){
      const body=route.request().postDataJSON();calls.push(body);
      const quiz=body.messages.at(-1)?.content?.includes("тест");
      const artifact={id:"parity_quiz",language:"igseek_quiz",title:bank.title,content:JSON.stringify(bank)};
      return route.fulfill({contentType:"text/event-stream",body:(quiz?"event: artifact\ndata: "+JSON.stringify(artifact)+"\n\n":"")+'event: delta\ndata: "Проверочный ответ"\n\nevent: done\ndata: 1\n\n'});
    }
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(15000);
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:90000});
  if(!await page.getByRole("button",{name:"История примера",exact:true}).isVisible())await page.locator("header [data-workspace-menu]").first().click();
  await page.getByRole("button",{name:"История примера",exact:true}).first().click();
  await page.getByText("Попробуем ещё один небольшой пример.",{exact:true}).waitFor();await page.waitForTimeout(300);
  await page.locator("[data-scroll-container]").evaluate(e=>e.scrollTop=0);
  return {page,calls,errors};
}
for(const width of [360,390,1440])for(const theme of ["dark","light"])test(`C26 dialogue parity ${width} ${theme}`,async t=>{
  const [a,b]=await Promise.all(origins.map(origin=>open(t,origin,width,theme)));
  const style=page=>page.evaluate(({selectors,props})=>Object.fromEntries(Object.entries(selectors).map(([k,s])=>{
    const el=document.querySelector(s);if(!el)return [k,null];const style=getComputedStyle(el);
    return [k,Object.fromEntries(props.map(p=>[p,style[p]]))];
  })),{selectors,props});
  const old=await style(a.page),updated=await style(b.page);
  if(capture){
    await writeFile(join(capture,`styles-${width}-${theme}.json`),JSON.stringify({old,updated},null,2));
    await a.page.screenshot({path:join(capture,`old-${width}-${theme}.png`)});
    await b.page.screenshot({path:join(capture,`new-${width}-${theme}.png`)});
  }
  assert.ok(old.user&&updated.user);assert.ok(old.prose&&updated.prose);
  if(!process.env.IGSEEK_DIALOGUE_INSPECT && !process.env.IGSEEK_DIALOGUE_ARTIFACT_ONLY){
    for(const [key,properties] of Object.entries({
      feed:["gap","paddingTop","paddingBottom","width","fontFamily","color"],user:["backgroundColor","color","fontSize","lineHeight","letterSpacing","borderRadius","borderTopWidth","paddingLeft","paddingRight","paddingTop","paddingBottom"],
      prose:["fontSize","lineHeight","letterSpacing","fontFamily","color"],paragraph:["fontSize","lineHeight","letterSpacing","fontWeight"],heading:["fontSize","lineHeight","letterSpacing","fontWeight","color"],
      link:["textDecorationStyle","textDecorationLine","textUnderlineOffset"],footer:["marginTop","marginLeft"],button:["width","height","borderRadius"],icon:["width","height"],
    }))for(const prop of properties)assert.equal(updated[key][prop],old[key][prop],key+" "+prop);
    assert.ok(await b.page.locator("[data-scroll-container]").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  }
  if(!process.env.IGSEEK_DIALOGUE_INSPECT && width===390 && theme==="dark"){
    const input=b.page.locator("form.seek-compose textarea");
    await input.fill("Создай тест по сложению");await b.page.locator("form.seek-compose button[type=submit]").click();
    const card=b.page.locator("[data-learning-quiz]");
    await card.waitFor();await b.page.getByText("Проверочный ответ",{exact:true}).waitFor();
    await b.page.locator("form.seek-compose button[type=button].seek-send").waitFor({state:"detached"});
    await b.page.waitForTimeout(500);
    assert.equal(b.calls.length,1);assert.equal(await b.page.locator('.seek-feed > [data-role="user"]').count(),3);
    const start=card.getByRole("button",{name:"Начать тренировку"});
    await start.scrollIntoViewIfNeeded();await b.page.waitForTimeout(300);
    // The pre-restoration build already retargets the first touch click after
    // scrolling a long transcript. Exercise the keyboard action and a real
    // subsequent touch answer without conflating that existing issue with CSS.
    await start.focus();await start.press("Enter");
    await card.locator('[data-quiz-choice="1"]').tap();
    await card.getByText("Верно!",{exact:false}).first().waitFor();
    assert.equal(b.calls.length,1);
    assert.ok(await b.page.locator("[data-scroll-container]").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await b.page.reload({waitUntil:"domcontentloaded"});
    await b.page.locator("header [data-workspace-menu]").first().click();
    await b.page.getByRole("button",{name:"История примера",exact:true}).first().click();
    await b.page.getByText("А как сделать следующий пример?",{exact:true}).waitFor();
    assert.equal(await b.page.locator(".seek-feed > [data-chat-arrival]").count(),0);
  }
  assert.deepEqual(b.errors,[]);
});

test("ordinary dialogue CSS excludes untouched fresh Chat and Assistant",async t=>{
  const ctx=await browser.newContext({locale:"ru-RU",viewport:{width:360,height:800},hasTouch:true,isMobile:true,serviceWorkers:"block"});t.after(()=>ctx.close());
  await ctx.addInitScript(()=>{
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"guest",email:"guest@example.invalid",displayName:"Guest",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:lang","ru");localStorage.setItem("igseek:theme","dark");
  });
  const origin=origins[1];
  await ctx.route("**/*",route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,messages:[],items:[],data:{}}});return route.continue()});
  const page=await ctx.newPage();
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});await page.locator(".seek-shell[data-new-chat=true]").waitFor();
  assert.equal(await page.locator(".seek-shell").evaluate(e=>getComputedStyle(e).getPropertyValue("--ig-dialogue-canvas").trim()),"");
  assert.equal(await page.locator(".seek-feed").count(),0);
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded"});await page.locator(".seek-shell[data-page=assistant]").waitFor();
  assert.equal(await page.locator(".seek-shell").evaluate(e=>getComputedStyle(e).getPropertyValue("--ig-dialogue-canvas").trim()),"");
});
