// Real Assistant composer -> SSE receipt -> existing ArtifactCard -> editor -> real downloaded DOCX.
// Auth/provider/API are local isolated fixtures only. No external traffic or account.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import JSZip from "jszip";
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin;
before(async()=>{
  server=await createServer({root,configFile:root+"vite.config.ts",logLevel:"error",cacheDir:await mkdtemp("/tmp/igseek-editor-vite-"),server:{host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
  await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async()=>{await browser?.close();await server?.close();});
const source="Пчёлы важны. Пчёлы важны. Иванов А. Книга. 2020.";
const content={title:"Пчёлы & растения",source,findings:[{kind:"clarity",quote:"Пчёлы важны. Пчёлы важны.",comment:"Повтор.",rephrase:"Пчёлы важны."}],sections:[{heading:"Введение",paragraphs:["Пчёлы важны."]}],references:[{citation:"Иванов А. Книга. 2020.",quote:"Иванов А. Книга. 2020."}],missing:["Указать источник утверждения."]};
const artifact={id:"test_document_editor",language:"igseek_document",title:content.title,content:JSON.stringify(content)};
const frame=(event,data)=>"event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n";
async function open(t,{width=360,ru=true,artifacts=[artifact]}={}){
  const ctx=await browser.newContext({locale:ru?"ru-RU":"en-US",isMobile:width===360,hasTouch:width===360,viewport:{width,height:800},serviceWorkers:"block",reducedMotion:"reduce",acceptDownloads:true});
  t.after(()=>ctx.close());
  await ctx.addInitScript(({ru})=>{
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_document_test",displayName:"Editor",email:"document@example.invalid",token:"local_fixture_only"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang",ru?"ru":"en");
  },{ru});
  const page=await ctx.newPage(),chats=[],errors=[];
  page.on("pageerror",err=>errors.push(err.message));t.after(()=>assert.deepEqual(errors,[]));
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/chat"){chats.push(route.request().postDataJSON());return route.fulfill({contentType:"text/event-stream",body:artifacts.map(a=>frame("artifact",a)).join("")+frame("delta","Editor fixture.")+frame("done",{})});}
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    return route.continue();
  });
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded",timeout:90_000});
  const box=page.getByRole("textbox",{name:ru?"Текст сообщения":"Message text",exact:true});
  await box.waitFor({timeout:90_000});
  await box.fill((ru?"Проверь и отредактируй реферат по ГОСТу: ":"Review and format this draft: ")+source);
  await page.getByRole("button",{name:ru?"Отправить":"Send",exact:true}).click();
  await page.getByText("Editor fixture.",{exact:true}).waitFor({timeout:35_000});
  assert.equal(chats[0].workspace,"assistant");
  return {page,card:page.getByTestId("document-editor-card"),chats};
}
test("mobile RU: native details, editable draft, explicit custom formatting, user-controlled actual DOCX download",async t=>{
  const {page,card,chats}=await open(t);await card.waitFor();
  assert.match(await card.innerText(),/Повтор\./);
  assert.match(await card.innerText(),/не проверены независимо/);
  const prep=card.getByRole("button",{name:"Подготовить DOCX"});
  assert.ok(await prep.isDisabled());
  await card.getByRole("button",{name:"Редактировать текст"}).click();
  await card.getByLabel("Текст раздела; пустая строка разделяет абзацы 1").fill("Пчёлы важны & полезны.");
  await card.getByLabel("Требования к оформлению").selectOption("custom");
  await card.getByLabel("Название и редакция стандарта / методички").fill("Методичка школы № 1");
  await card.getByLabel("Шрифт",{exact:true}).selectOption("Arial");
  await card.getByLabel("Размер шрифта, пт").fill("12");
  await card.getByLabel("Левое поле, мм").fill("25");
  await card.getByLabel("Учебное заведение").fill("Школа");
  await card.getByLabel("Автор",{exact:true}).fill("Иван");
  await card.getByRole("checkbox").check();
  await prep.click();
  const down=card.getByRole("button",{name:"Скачать DOCX"});
  await down.waitFor();
  const download=page.waitForEvent("download");
  await down.click();
  const result=await download;
  assert.match(result.suggestedFilename(),/\.docx$/i);
  const zip=await JSZip.loadAsync(await readFile(await result.path()));
  const doc=await zip.file("word/document.xml").async("text"),styles=await zip.file("word/styles.xml").async("text");
  assert.match(doc,/Пчёлы важны &amp; полезны\./);assert.match(doc,/Иван/);assert.match(doc,/Школа/);assert.match(doc,/w:left="1417"/);
  assert.match(styles,/Arial/);assert.match(styles,/w:sz w:val="24"/);
  await card.getByLabel("Автор",{exact:true}).fill("Петя");
  assert.equal(await down.count(),0);assert.ok(await prep.isDisabled());
  assert.equal(chats.length,1);assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
});
test("desktop EN: starter profile visibly distinguishes draft from standard compliance; invalid source never renders card",async t=>{
  const {card}=await open(t,{width:1200,ru:false});await card.waitFor();
  await card.getByLabel("Formatting requirements",{exact:true}).selectOption("starter");
  assert.ok(await card.getByLabel("Font",{exact:true}).isDisabled());
  assert.match(await card.innerText(),/does not apply or certify/);
  assert.ok(await card.getByRole("button",{name:"Prepare DOCX"}).isDisabled());
  assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
});
test("malformed evidence: artifact with invented reference and mismatched quote cannot show editor",async t=>{
  const {card}=await open(t,{artifacts:[{...artifact,content:JSON.stringify({...content,references:[{citation:"Fake",quote:"Fake"}]})}]});
  assert.equal(await card.count(),0);
});
