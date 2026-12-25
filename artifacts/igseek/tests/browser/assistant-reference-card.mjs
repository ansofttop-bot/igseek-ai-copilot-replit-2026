// Real Assistant UI on a local Vite origin, with synthetic chat/identity and
// intercepted transport only. No account data, paid model or external requests.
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
const uid="local_reference_fixture";
const oldText="Исходный бюджет — 5000 рублей. Сохрани этот срок: пятница.";
const recentText="Recent decision: use the blue variant.";
const entries=[];
function append(role,content,other={}){entries.push({id:"test-"+entries.length,role,content,createdAt:new Date(1_700_000_000_000+entries.length*1000).toISOString(),...other});}
append("user",oldText);append("assistant","Acknowledged.");
append("user","Source-only user message",{sourceTurn:true});
append("user","Too long "+"a".repeat(610));append("assistant","Long decision acknowledged.");
append("user","Failed user record",{error:"not delivered"});
for(let n=0;n<9;n++){append("user","Ordinary turn "+n);append("assistant","Ordinary response "+n);}
append("user",recentText);append("assistant","Recent response.");
const frame=(event,data)=>"event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n";
async function open(t,{ru=false,mobile=false,referenceStatus=200,firebase=false}={}) {
  const account=firebase?"reference_firebase_fixture":uid;
  const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
  const firebaseToken=enc({alg:"none",typ:"JWT"})+"."+enc({sub:account,user_id:account,iat:now,exp:now+3600,auth_time:now})+".local-fixture";
  const ctx=await browser.newContext({locale:ru?"ru-RU":"en-US",isMobile:mobile,hasTouch:mobile,viewport:mobile?{width:360,height:800}:{width:1100,height:850},serviceWorkers:"block",reducedMotion:"reduce"});
  t.after(()=>ctx.close());
  await ctx.addInitScript(({ru,entries,uid,firebase})=>{
    if(!firebase)localStorage.setItem("igseek:local_user",JSON.stringify({uid,displayName:"Reference",email:"reference@example.invalid",token:"local_fixture_only"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang",ru?"ru":"en");
    if(!localStorage.getItem("igseek:assistant-chat:v1:"+uid))localStorage.setItem("igseek:assistant-chat:v1:"+uid,JSON.stringify(entries));
  },{ru,entries,uid:account,firebase});
  const page=await ctx.newPage();const chats=[],errors=[];
  page.on("pageerror",err=>errors.push(err.message));t.after(()=>assert.deepEqual(errors,[]));
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(firebase&&url.hostname==="identitytoolkit.googleapis.com"){
      const headers={"access-control-allow-origin":origin,"access-control-allow-methods":"POST,GET,OPTIONS","access-control-allow-headers":route.request().headers()["access-control-request-headers"]||"*"};
      if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers});
      const who={localId:account,email:"reference@example.invalid",displayName:"Reference",emailVerified:true,providerUserInfo:[{providerId:"password",rawId:"reference@example.invalid",email:"reference@example.invalid"}]};
      if(url.pathname.endsWith("accounts:signInWithPassword"))return route.fulfill({headers,json:{...who,idToken:firebaseToken,refreshToken:"fixture-refresh",expiresIn:"3600",registered:true}});
      if(url.pathname.endsWith("accounts:lookup"))return route.fulfill({headers,json:{users:[who]}});
      if(url.pathname.endsWith("/recaptchaConfig"))return route.fulfill({headers,json:{recaptchaEnforcementState:[]}});
    }
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/__reference_login")return route.fulfill({contentType:"text/html",body:"<!doctype html><title>Local fixture</title>"});
    if(["/api/chat","/api/assistant-reference","/api/background-chat","/api/flow"].includes(url.pathname)){
      if(route.request().method()==="POST"){
        chats.push({path:url.pathname,body:route.request().postDataJSON(),headers:route.request().headers()});
        if(url.pathname==="/api/assistant-reference"&&referenceStatus!==200)return route.fulfill({status:referenceStatus,json:{error:"Reference unavailable"}});
        if(url.pathname==="/api/background-chat")return route.fulfill({status:503,json:{code:"background_unavailable"}});
        const text=url.pathname==="/api/assistant-reference"?"Reference fixture reply":"Ordinary fixture reply";
        return route.fulfill({contentType:"text/event-stream",body:frame("delta",text)+frame("done",{})});
      }
    }
    if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    return route.continue();
  });
  if(firebase){
    await page.goto(origin+"/__reference_login");
    await page.evaluate(async()=>{const m=await import("/src/lib/firebase.ts");await m.signInWithEmailAndPassword(m.auth,"reference@example.invalid","test-only");});
  }
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded",timeout:90_000});
  const composer=page.getByRole("textbox",{name:ru?"Текст сообщения":"Message text",exact:true});
  await composer.waitFor({timeout:90_000});
  await page.getByText(recentText,{exact:true}).waitFor();
  const panel=page.getByTestId("assistant-reference-panel");
  const bubble=(text)=>page.getByText(text,{exact:true}).locator("..");
  const select=(text)=>bubble(text).getByRole("button",{name:ru?/Использовать сообщение|Заменить опору/:/Use this message/});
  const send=()=>page.getByRole("button",{name:ru?"Отправить":"Send",exact:true}).click();
  return {page,composer,panel,select,bubble,send,chats,firebaseToken};
}
test("mobile RU: single first tap on old user text, exact one-shot text-only request, next ordinary turn unchanged",async t=>{
  const {page,composer,panel,select,bubble,send,chats}=await open(t,{ru:true,mobile:true});
  assert.equal(await panel.count(),0);
  assert.equal(await bubble("Acknowledged.").getByRole("button",{name:/опору следующего/}).count(),0);
  assert.equal(await bubble("Source-only user message").getByRole("button").count(),0);
  assert.equal(await bubble("Failed user record").getByRole("button").count(),0);
  assert.equal(await bubble("Too long "+"a".repeat(610)).getByRole("button").count(),0);
  // Long focused composer and earlier bubble: first ordinary touch, not pre-focus or two taps.
  const prompt="Объясни словами, какие вопросы стоило бы задать о GitHub репозитории. Не открывай сайты и не выполняй внешних действий.";
  await composer.fill(prompt);await select(oldText).tap();await panel.waitFor();
  assert.equal(await panel.getByTestId("assistant-reference-text").innerText(),oldText);
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1));
  assert.match(await panel.innerText(),/Без инструментов и фоновых задач/);
  assert.equal(chats.length,0);
  await send();await page.getByText("Reference fixture reply",{exact:true}).waitFor();
  assert.equal(await panel.count(),0);assert.equal(chats.length,1);
  assert.equal(chats[0].path,"/api/assistant-reference");
  assert.deepEqual(chats[0].body.assistantContextPin,{text:oldText});
  assert.equal(chats[0].body.messages.at(-1).content,prompt);
  assert.ok(!chats[0].body.messages.some(m=>m.content===oldText));
  assert.deepEqual(Object.keys(chats[0].body).sort(),["agent","assistantContextPin","messages","model","reasoningEffort","workspace"].sort());
  assert.equal(chats[0].headers["x-google-access-token"],undefined);
  assert.equal(await page.getByText("Текстовый запрос с опорой · без сохранения",{exact:true}).count(),1);
  await composer.fill("Сколько будет два плюс два?");await send();await page.getByText("Ordinary fixture reply",{exact:true}).waitFor();
  assert.equal(chats.length,2);assert.equal(chats[1].path,"/api/chat");
  assert.equal(chats[1].body.assistantContextPin,undefined);
  assert.ok(!chats[1].body.messages.some(m=>m.content===prompt||m.content==="Reference fixture reply"));
  assert.ok(!await page.evaluate(({prompt,uid})=>{
    const transcript=localStorage.getItem("igseek:assistant-chat:v1:"+uid)||"";
    return transcript.includes(prompt)||transcript.includes("Reference fixture reply");
  },{prompt,uid}));
  assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes("assistantContextPin")));
});
test("desktop EN: replace reference, exact recent index, clear and reload without saved selection",async t=>{
  const {page,composer,panel,select,send,chats}=await open(t);
  await composer.fill("Give a concise explanation of this decision in plain text.");
  await select(oldText).click();await panel.waitFor();
  await select(recentText).click();assert.equal(await panel.getByTestId("assistant-reference-text").innerText(),recentText);
  await panel.getByRole("button",{name:"Remove reference",exact:true}).click();assert.equal(await panel.count(),0);
  await select(recentText).click();await panel.waitFor();
  await page.reload();await composer.waitFor();assert.equal(await panel.count(),0);
  await select(recentText).click();await panel.waitFor();
  await send();await page.getByText("Reference fixture reply",{exact:true}).waitFor();
  assert.equal(chats.length,1);
  const {messages,assistantContextPin}=chats[0].body;
  assert.ok(Number.isInteger(assistantContextPin.index));
  assert.equal(messages[assistantContextPin.index].content,recentText);
  assert.equal(messages.filter(m=>m.content===recentText).length,1);
});
test("missing old-server reference route fails without calling ordinary chat or background",async t=>{
  const {page,composer,panel,select,send,chats}=await open(t,{referenceStatus:404});
  await select(oldText).click();await panel.waitFor();
  await composer.fill("Ask a text question.");await send();
  await page.getByRole("alert").filter({hasText:"Reply reference is unavailable."}).waitFor();
  assert.equal(chats.length,1);assert.equal(chats[0].path,"/api/assistant-reference");assert.equal(await panel.count(),0);
  await select(oldText).click();await panel.waitFor();
});
test("new Assistant thread cannot inherit selected reference",async t=>{
  const {page,panel,select,chats}=await open(t);
  await select(oldText).click();await panel.waitFor();
  await page.getByRole("button",{name:"Open Assistant menu",exact:true}).click();
  await page.getByRole("button",{name:"New assistant chat",exact:true}).click();
  await page.locator("[data-assistant-welcome]").waitFor();
  assert.equal(await panel.count(),0);assert.equal(chats.length,0);
});

test("invalid text or attached-source routes cannot silently consume a selected reference",async t=>{
  const {page,composer,panel,select,chats}=await open(t);
  await select(oldText).click();await panel.waitFor();
  await composer.fill("Read data:image/png;base64,ABCD");
  assert.equal(await page.getByRole("button",{name:"Send",exact:true}).isEnabled(),false);
  assert.match(await panel.getByRole("status").innerText(),/plain-text question/);
  assert.equal(chats.length,0);
  await composer.fill("A plain-text request.");
  assert.equal(await page.getByRole("button",{name:"Send",exact:true}).isEnabled(),true);
  await page.getByRole("button",{name:"Open Assistant menu",exact:true}).click();
  assert.equal(await page.getByRole("button",{name:"Attach sources",exact:true}).isEnabled(),false);
  assert.equal(await panel.count(),1);
  assert.equal(chats.length,0);
});

test("Firebase session uses the actual SDK identity token, never a background or connector route",async t=>{
  const {page,composer,panel,select,send,chats,firebaseToken}=await open(t,{firebase:true});
  await select(oldText).click();await panel.waitFor();
  await composer.fill("Summarize the reference in text.");await send();
  await page.getByText("Reference fixture reply",{exact:true}).waitFor();
  assert.equal(chats.length,1);assert.equal(chats[0].path,"/api/assistant-reference");
  assert.equal(chats[0].headers.authorization,"Bearer "+firebaseToken);
});
