// Local-only signed Firebase fixture driven through the actual workspace UI.
// No real login, provider, payment, reset, or external support requests.
import {fileURLToPath} from "node:url";
import {mkdir} from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import {createServer,loadConfigFromFile} from "vite";
import {chromium} from "playwright-core";
const root=fileURLToPath(new URL("../../",import.meta.url));
const out=process.env.IGSEEK_VISUAL_DIR || "/tmp/igseek-account-qa";
await mkdir(out,{recursive:true});
const cfg=await loadConfigFromFile({command:"serve",mode:"development"},root+"vite.config.ts");
const server=await createServer({...cfg.config,root,configFile:false,plugins:cfg.config.plugins.filter(p=>p?.name!=="runtime-error-plugin"),
 logLevel:"error",server:{...cfg.config.server,host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
await server.listen();
const origin="http://127.0.0.1:"+server.httpServer.address().port;
const browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,
 args:["--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
try {
 for(const [width,height,theme,accent] of [[1536,960,"light","default"],[390,844,"dark","default"],[320,700,"light","blue"]]){
  const context=await browser.newContext({locale:"ru-RU",viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:"reduce",serviceWorkers:"block"});
  try {
   const uid="account_review_"+width,now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
   const token=enc({alg:"none",typ:"JWT"})+"."+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+".local-fixture";
   const who={localId:uid,email:"review@example.invalid",displayName:"Review",emailVerified:true,providerUserInfo:[{providerId:"password",rawId:"review@example.invalid",email:"review@example.invalid"}]};
   const errors=[];const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));
   await context.addInitScript(({theme,accent})=>{
    localStorage.setItem("igseek:theme",theme);localStorage.setItem("igseek:accent",accent);localStorage.setItem("igseek:lang","ru");
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");
   },{theme,accent});
   await context.route("**/*",async r=>{
    const url=new URL(r.request().url());
    if(url.hostname==="identitytoolkit.googleapis.com"){
     const headers={"access-control-allow-origin":origin,"access-control-allow-methods":"POST,GET,OPTIONS","access-control-allow-headers":r.request().headers()["access-control-request-headers"]||"*"};
     if(r.request().method()==="OPTIONS")return r.fulfill({status:204,headers});
     if(url.pathname.endsWith("accounts:signInWithPassword"))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:"fixture-refresh",expiresIn:"3600",registered:true}});
     if(url.pathname.endsWith("accounts:lookup"))return r.fulfill({headers,json:{users:[who]}});
     if(url.pathname.endsWith("/recaptchaConfig"))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
    }
    if(url.origin!==origin)return r.abort();
    if(url.pathname==="/__account_fixture")return r.fulfill({contentType:"text/html",body:"<!doctype html><title>Fixture</title>"});
    if(url.pathname==="/api/chat"||url.pathname==="/api/background-chat")return r.fulfill({status:503,json:{code:"fixture_forbidden"}});
    if(url.pathname.startsWith("/api/"))return r.fulfill({json:{ok:true,durable:true,data:{},items:[],docs:[],messages:[],projects:[],files:[]}});
    return r.continue();
   });
   await page.goto(origin+"/__account_fixture");await page.evaluate(async()=>{
    const f=await import("/src/lib/firebase.ts");await f.signInWithEmailAndPassword(f.auth,"review@example.invalid","fixture-only");
   });
   await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:90000});
   await page.locator(".seek-shell[data-page=chat] form.seek-compose").first().waitFor({timeout:60000});
   await page.waitForFunction(()=>!document.getElementById("ig-launch"),null,{timeout:10000}).catch(()=>{});
   if(width>=1080) await page.locator(".ig-chat-rail-settings").click();
   else {await page.locator("[data-workspace-menu]").first().click();await page.locator(".seek-drawer .seek-config").click();}
   await page.locator(".seek-settings button").filter({hasText:"Аккаунт"}).first().click();
   const screen=page.locator("[data-testid=account-redesign]");await screen.waitFor();
   await page.evaluate(()=>document.fonts.ready);
   assert.ok(await screen.locator(".ig-account-ref-name").textContent()==="Review");
   assert.equal(await screen.locator(".ig-account-ref-identity p").textContent(),"review@example.invalid");
   assert.equal(await screen.locator(".ig-account-ref-plan,select").count(),0);
   assert.equal(await screen.getByText("Интерфейс",{exact:true}).count(),0);
   assert.equal(await screen.locator(".ig-account-ref-quota,.ig-account-ref-meter,.ig-account-ref-quota-status").count(),0);
   assert.equal(await screen.getByText("Лимит генераций изображений",{exact:true}).count(),0);
   assert.ok(await page.locator(".ig-account-ref").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   if(theme==="dark") assert.equal(await page.locator(".ig-account-ref").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(0, 0, 0)");
   assert.ok(await screen.locator(".ig-account-ref-header").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.ok(await screen.locator(".ig-account-ref-grid").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await page.screenshot({path:path.join(out,`account-${width}-${theme}-${accent}.png`),animations:"disabled"});
   await screen.getByRole("button",{name:"Изменить имя",exact:true}).click();
   await screen.getByLabel("Имя",{exact:true}).fill("Renamed fixture");
   await screen.getByRole("button",{name:"Отменить",exact:true}).click();
   assert.equal(await screen.locator(".ig-account-ref-name").textContent(),"Review");
   await screen.getByRole("button",{name:"Облачная синхронизация",exact:true}).click();
   await screen.locator(".ig-account-ref-sync-stats").waitFor();
   await screen.getByRole("button",{name:"Облачная синхронизация",exact:true}).click();
   assert.equal(await screen.locator(".ig-account-ref-sync-stats").count(),0);
   await screen.getByRole("button",{name:"Возможности аккаунта",exact:true}).click();
   assert.equal(await screen.locator(".ig-account-ref-disclosure li").count(),4);
   await screen.getByRole("button",{name:"Возможности аккаунта",exact:true}).click();
   assert.equal(await screen.locator(".ig-account-ref-disclosure li").count(),0);
   if(width===1536){
    await screen.getByRole("button",{name:"Сбросить данные",exact:true}).click();
    const confirm=page.getByRole("alertdialog");await confirm.waitFor();
    await confirm.getByRole("button",{name:"Отменить",exact:true}).click();
    await confirm.waitFor({state:"hidden"});
   }
   await screen.locator(".ig-account-ref-brand").click();
   const index=page.locator(".seek-settings");
   await index.getByText("IGseek Free",{exact:true}).click();
   await page.locator(".ig-plan-panel").waitFor();
   const panel=page.locator(".ig-plan-panel");
   const planSummaries=panel.locator("details.ig-tier > summary");
   for(let i=0;i<await planSummaries.count();i++)if(!await planSummaries.nth(i).evaluate(el=>el.parentElement.open))await planSummaries.nth(i).click();
   await panel.getByText("5 генераций и правок фото за 2 часа",{exact:true}).waitFor();
   await panel.getByText(/5 генераций и правок на продвинутой модели за 2 часа.*Pollinations/).waitFor();
   await panel.getByText(/Продвинутая генерация и правки фото без лимита IGseek/).waitFor();
   await page.keyboard.press("Escape");
   await index.getByText("Уведомления",{exact:true}).click();
   await page.locator('[data-settings-page="notifications"] [data-push-settings]').waitFor();
   assert.equal(await page.locator('[data-settings-page] textarea').count(),0);
   await page.evaluate(()=>window.dispatchEvent(new Event("igseek:settings-back",{cancelable:true})));
   await index.getByText("Аккаунт",{exact:true}).click();
   await screen.waitFor();
   await page.keyboard.press("Escape");
   await screen.waitFor({state:"hidden"});
   assert.deepEqual(errors,[]);
   console.log("Account fixture passed:",width,theme,accent);
  } finally {await context.close();}
 }
} finally {await browser.close();await server.close();}
