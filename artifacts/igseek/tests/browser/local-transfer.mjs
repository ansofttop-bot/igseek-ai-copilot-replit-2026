// Real app entry point with two disposable authenticated browser/WebView
// contexts. No external service, actual passwords or provider calls.
import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { fileURLToPath } from "node:url";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { createServer, loadConfigFromFile } from "vite";
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin,cache;
const uid="transfer-fixture-account",pass="fixture separate secret password 42";
const draftKey="igseek:assistant-chat:v1:"+uid+":draft",appearanceKey="igseek:assistant-appearance:v1:user:"+uid,nameKey="igseek:assistant-name:v1:user:"+uid;
const sourceDraft="Мой локальный черновик переноса.";
const chatId="transfer-chat",msgId="transfer-msg",artifactId="transfer-rewind",chatTitle="Тест переноса развилки";
const rootStep={version:1,goal:"Подготовить ярмарку",decisions:[],draft:"Первый черновик",question:"Где провести?",options:[{label:"В зале",impact:"Без дождя"},{label:"Во дворе",impact:"Больше места"}],final:false};
const childStep={version:1,goal:rootStep.goal,decisions:[{question:rootStep.question,answer:"В зале"}],draft:"Сохранённая ветка из старой версии",question:"Сколько мест?",options:[{label:"20",impact:"Компактно"},{label:"50",impact:"Просторно"}],final:false};
const guidedKey="igseek:rewind:v1:"+JSON.stringify(["account",uid,"chat",chatId,msgId,artifactId]);
const time="2026-12-01T10:00:00.000Z";
const chatRow={id:chatId,user_id:uid,userId:uid,title:chatTitle,created_at:time,updated_at:time,chat_type:"chat"};
const messageRow={id:msgId,user_id:uid,userId:uid,chat_id:chatId,chatId,role:"assistant",position:1,created_at:time,content:"Исходный ответ с развилкой",artifacts:[{id:artifactId,kind:"guided_choices",language:"igseek_guided_choices",title:"Развилка",content:JSON.stringify(rootStep)}]};

before(async()=>{
 cache=await mkdtemp(join(tmpdir(),"igseek-transfer-"));
 const c=await loadConfigFromFile({command:"serve",mode:"development"},root+"vite.config.ts");
 server=await createServer({...c.config,root,configFile:false,cacheDir:cache,plugins:c.config.plugins.filter(p=>p?.name!=="runtime-error-plugin"),logLevel:"error",server:{...c.config.server,host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
 await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async()=>{await browser?.close();await server?.close();if(cache)await rm(cache,{recursive:true,force:true});});
async function fixture(t,{old=false,other=false,width=390,theme="dark",apk=true}={}){
 const owner=other?"transfer-unrelated-account":uid;
 const ctx=await browser.newContext({locale:"ru-RU",viewport:{width,height:844},isMobile:width<600,hasTouch:width<600,deviceScaleFactor:1,reducedMotion:"reduce",serviceWorkers:"block"});
 t.after(()=>ctx.close());
 await ctx.addInitScript(({theme,old,apk})=>{
   if(apk)window.IGseekNativeBridge={getRuntime:()=>"apk",pageReady:()=>{}};
   for(const [k,v]of Object.entries({clean_slate_v6:"1",has_logged_in:"1",lang:"ru",theme,accent:"default"}))if(!localStorage.getItem("igseek:"+k))localStorage.setItem("igseek:"+k,v);
   if(old){Object.defineProperty(navigator,"clipboard",{value:undefined,configurable:true});Object.defineProperty(navigator,"share",{value:undefined,configurable:true});}
 },{theme,old,apk});
 const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
 const token=enc({alg:"none",typ:"JWT"})+"."+enc({sub:owner,user_id:owner,iat:now,exp:now+3600,auth_time:now})+".local-fixture";
 const email=owner+"@example.invalid",who={localId:owner,email,displayName:"Fixture",emailVerified:true,providerUserInfo:[{providerId:"password",rawId:email,email}]};
 let calls=0;const errors=[];
 await ctx.route("**/*",async r=>{
  const u=new URL(r.request().url()),method=r.request().method();
  if(u.hostname==="identitytoolkit.googleapis.com"){
    const headers={"access-control-allow-origin":origin,"access-control-allow-methods":"POST,GET,OPTIONS","access-control-allow-headers":r.request().headers()["access-control-request-headers"]||"*"};
    if(method==="OPTIONS")return r.fulfill({status:204,headers});
    if(u.pathname.endsWith("accounts:signInWithPassword"))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:"fixture-refresh",expiresIn:"3600",registered:true}});
    if(u.pathname.endsWith("accounts:lookup"))return r.fulfill({headers,json:{users:[who]}});
    if(u.pathname.endsWith("/recaptchaConfig"))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
  }
  if(u.origin!==origin)return r.abort();
  if(u.pathname==="/__transfer_fixture_sign_in")return r.fulfill({contentType:"text/html",body:"<!doctype html><title>Fixture</title>"});
  if(u.pathname==="/api/chat"||u.pathname==="/api/background-chat"){if(method==="POST")calls++;return r.fulfill({status:503,json:{error:"not used"}});}
  if(u.pathname==="/api/sync"){
   const collection=u.searchParams.get("collection"),id=u.searchParams.get("docId"),chat=u.searchParams.get("chatId");
   const rows=other?[]:collection==="chats"?[chatRow]:collection==="chat_messages"?[messageRow]:[];
   return r.fulfill({json:{ok:true,durable:true,docs:rows.filter(x=>(!id||x.id===id)&&(!chat||x.chat_id===chat))}});
  }
  if(u.pathname.startsWith("/api/"))return r.fulfill({json:{ok:true,durable:true,docs:[],data:{},items:[],messages:[],projects:[],files:[]}});
  return r.continue();
 });
 const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on("pageerror",e=>errors.push(e.message));
 const label=old?"old-webview":other?"other-account":"new-client";
 try {
 await page.goto(origin+"/__transfer_fixture_sign_in");
 await page.evaluate(async({email})=>{const f=await import("/src/lib/firebase.ts");await f.signInWithEmailAndPassword(f.auth,email,"local-fixture-only");},{email});
 await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
 await page.locator(".seek-welcome .seek-signal").waitFor({timeout:30000});
 await page.locator("#ig-launch").waitFor({state:"detached"});
 await page.waitForFunction(async owner=>{const f=await import("/src/lib/firebase.ts");return f.auth.currentUser?.uid===owner;},owner);
 if(!other)await page.evaluate(async({chatRow,messageRow})=>{
   const f=await import("/src/lib/firebase-service.ts");
   f.writeLocalCollection("chats",{...f.readLocalCollection("chats"),[chatRow.id]:chatRow});
   f.writeLocalCollection("chat_messages",{...f.readLocalCollection("chat_messages"),[messageRow.id]:messageRow});
 },{chatRow,messageRow});
 if(old)await page.evaluate(async({draftKey,appearanceKey,nameKey,sourceDraft,guidedKey,rootStep,childStep})=>{
   const g=await import("/src/lib/guided-tree.ts");
   const tree=g.attachGuidedChild(g.rootTree(rootStep),"n0","В зале",childStep,true);
   if(!tree)throw Error("bad fixture");
   localStorage.setItem(guidedKey,JSON.stringify(tree));
   localStorage.setItem(draftKey,sourceDraft);localStorage.setItem(appearanceKey,"kitsun");localStorage.setItem(nameKey,"Моя лиса");
   localStorage.setItem("igseek:assistant-chat:v1:transfer-unrelated-account:draft","NEVER_INCLUDE");
 },{draftKey,appearanceKey,nameKey,sourceDraft,guidedKey,rootStep,childStep});
 await page.locator("[data-workspace-menu]").first().click();
 await page.locator(".seek-drawer").waitFor();
 await page.locator(".seek-drawer").getByRole("button",{name:"Настройки",exact:true}).click();
 // The drawer opens SettingsView, a list of sections, for BOTH runtimes.
 // Transfer lives in ProfileModal; the user must enter the Account section.
 const settings=page.locator(".seek-settings");
 await settings.waitFor();
 await settings.getByText("Аккаунт",{exact:true}).click();
 if(apk)await page.locator(".apk-settings-screen").waitFor();
 const panel=page.getByTestId("local-transfer");
 await panel.waitFor();
 await panel.getByRole("button",{name:/Перенос между версиями/}).click();
 return{page,panel,calls:()=>calls,errors,label,owner};
 }catch(err){await diagnose(page,label,owner,"open-settings");throw err;}
}
async function shot(page,name){
 if(!process.env.IGSEEK_VISUAL_DIR)return;
 await mkdir(process.env.IGSEEK_VISUAL_DIR,{recursive:true});await page.screenshot({path:join(process.env.IGSEEK_VISUAL_DIR,name+".png"),animations:"disabled"});
}
// Only synthetic fixture pages are inspected. Record structural UI state and
// auth matches as booleans; never log auth storage, tokens, input or archive text.
async function diagnose(page,label,owner,stage){
 try{
  const result=await page.evaluate(async({owner})=>{
   const f=await import("/src/lib/firebase.ts");
   const safeText=el=>(el.getAttribute("aria-label")||el.innerText||"").replace(/IGSEEK1\.[A-Za-z0-9._-]+/g,"[encrypted package]").replace(/\s+/g," ").trim().slice(0,120);
   const roots=[...document.querySelectorAll(".seek-drawer,.seek-settings,.apk-settings-screen,[data-testid=local-transfer],main[data-page]")].map(el=>{
    const rect=el.getBoundingClientRect();
    return {tag:el.tagName,className:typeof el.className==="string"?el.className.slice(0,120):"",visible:rect.width>0&&rect.height>0,page:el.getAttribute("data-page"),state:el.getAttribute("data-state"),
     headings:[...el.querySelectorAll("h1,h2,[role=heading]")].slice(0,6).map(safeText),
     buttons:[...el.querySelectorAll("button")].slice(0,20).map(b=>({label:safeText(b),disabled:b.disabled}))};
   });
   return {path:location.pathname,tab:new URLSearchParams(location.search).get("tab"),runtime:document.documentElement.dataset.runtime,
    authMatchesOwner:f.auth.currentUser?.uid===owner,authPresent:!!f.auth.currentUser,ready:document.readyState,
    clipboard:typeof navigator.clipboard?.writeText,share:typeof navigator.share,
    transferStatus:[...document.querySelectorAll("[data-testid=local-transfer-status]")].map(safeText),roots};
  },{owner});
  console.error("TRANSFER_DIAGNOSTIC",JSON.stringify({label,stage,...result}));
  // Optional CI artifact: all user data on this page is a disposable local fixture.
  await shot(page,label+"-"+stage+"-failure");
 }catch(err){console.error("TRANSFER_DIAGNOSTIC unavailable",label,stage,err instanceof Error?err.message:"");}
}
test("old WebView export; separate new client reads copies and restores matching Rewind", {timeout:180000},async t=>{
 const clients=[];
 try{
 const old=await fixture(t,{old:true,width:320}),oldPanel=old.panel;clients.push(old);
 await oldPanel.getByText("Доступных записей: 4",{exact:true}).waitFor();
 const boxes=oldPanel.getByRole("checkbox");
 assert.equal(await boxes.count(),4);
 for(const summary of await oldPanel.locator("summary").all())await summary.click();
 for(const box of await boxes.all())await box.check();
 await oldPanel.getByTestId("local-transfer-password").fill(pass);
 await oldPanel.getByTestId("local-transfer-action").click();
 const output=oldPanel.getByTestId("local-transfer-output");await output.waitFor();
 const packageText=await output.inputValue();
 assert.match(packageText,/^IGSEEK1\./);assert.ok(!packageText.includes(sourceDraft)&&!packageText.includes("NEVER_INCLUDE"));
 // Verify the OLD-WebView fixture actually lacks both APIs. The fallback must
 // select the complete encrypted package, not just announce that copying worked.
 const support=await old.page.evaluate(()=>({clipboard:typeof navigator.clipboard?.writeText,share:typeof navigator.share}));
 assert.deepEqual(support,{clipboard:"undefined",share:"undefined"});
 await oldPanel.getByRole("button",{name:"Копировать",exact:true}).click();
 await oldPanel.getByTestId("local-transfer-status").filter({hasText:"Зашифрованный пакет выделен"}).waitFor();
 const selection=await output.evaluate(el=>({start:el.selectionStart,end:el.selectionEnd,length:el.value.length,readOnly:el.readOnly,focused:document.activeElement===el}));
 assert.deepEqual(selection,{start:0,end:packageText.length,length:packageText.length,readOnly:true,focused:true});
 assert.equal(await output.inputValue(),packageText,"manual selection must preserve complete ciphertext");
 await oldPanel.getByRole("button",{name:"Сохранить файл",exact:true}).click();
 await oldPanel.getByTestId("local-transfer-status").filter({hasText:"Сохранение не подтверждено"}).waitFor();
 assert.equal(await old.page.evaluate(k=>localStorage.getItem(k),draftKey),sourceDraft);
 assert.equal(await old.page.evaluate(()=>localStorage.getItem("igseek:assistant-chat:v1:transfer-unrelated-account:draft")),"NEVER_INCLUDE");
 const target=await fixture(t,{theme:"light",width:390});clients.push(target);
 await target.panel.getByRole("button",{name:"Принять пакет",exact:true}).click();
 await target.panel.getByTestId("local-transfer-input").fill(packageText);
 await target.panel.getByTestId("local-transfer-password").fill(pass);
 await target.panel.getByTestId("local-transfer-action").click();
 await target.panel.getByTestId("local-transfer-commit").waitFor();
 assert.equal(await target.page.evaluate(k=>localStorage.getItem(k),draftKey),null,"preview must not write");
 assert.equal(await target.panel.getByText("Развилку можно восстановить",{exact:true}).count(),1);
 assert.equal(await target.panel.getByText("Копия только для чтения",{exact:true}).count(),3);
 for(const summary of await target.panel.locator("summary").all())await summary.click();
 const readable=await target.panel.getByRole("textbox",{name:"Полное содержимое записи"}).evaluateAll(els=>els.map(e=>e.value));
 assert.ok(readable.includes(sourceDraft));assert.ok(readable.includes("Моя лиса"));assert.ok(readable.some(x=>x.includes(childStep.draft)));
 assert.equal(await target.page.evaluate(k=>localStorage.getItem(k),guidedKey),null,"preview must not create active Rewind state");
 await shot(target.page,"import-preview");
 for(const box of await target.panel.getByRole("checkbox").all())await box.check();
 await target.panel.getByTestId("local-transfer-commit").click();
 await target.panel.getByTestId("local-transfer-status").filter({hasText:"Развилок добавлено и прочитано обратно: 1"}).waitFor();
 assert.equal(await target.page.evaluate(k=>localStorage.getItem(k),draftKey),null);
 assert.equal(await target.page.evaluate(k=>localStorage.getItem(k),appearanceKey),null);
 assert.equal(await target.page.evaluate(k=>localStorage.getItem(k),nameKey),null);
 assert.match(await target.page.evaluate(k=>localStorage.getItem(k),guidedKey),/Сохранённая ветка/);
 await shot(target.page,"import-complete");
 await target.page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
 await target.page.locator(".seek-welcome .seek-signal").waitFor();
 await target.page.locator("[data-workspace-menu]").first().click();
 await target.page.getByRole("button",{name:chatTitle,exact:true}).click();
 await target.page.locator("[data-guided-draft]").filter({hasText:childStep.draft}).waitFor();
 await shot(target.page,"rewind-visible-restored");
 assert.equal(old.calls()+target.calls(),0);assert.deepEqual(old.errors,[]);assert.deepEqual(target.errors,[]);
 const other=await fixture(t,{other:true,width:390});clients.push(other);
 await other.panel.getByRole("button",{name:"Принять пакет",exact:true}).click();
 await other.panel.getByTestId("local-transfer-input").fill(packageText);
 await other.panel.getByTestId("local-transfer-password").fill(pass);
 await other.panel.getByTestId("local-transfer-action").click();
 await other.panel.getByTestId("local-transfer-status").filter({hasText:"тот же подтверждённый аккаунт"}).waitFor();
 assert.equal(await other.panel.getByTestId("local-transfer-commit").count(),0);
 assert.equal(await other.page.evaluate(k=>localStorage.getItem(k),draftKey),null);
 assert.equal(other.calls(),0);
 }catch(err){
   await Promise.all(clients.map(client=>diagnose(client.page,client.label,client.owner,"transfer-flow")));
   throw err;
 }
});
