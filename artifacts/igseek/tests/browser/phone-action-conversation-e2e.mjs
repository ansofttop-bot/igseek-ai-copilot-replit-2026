// Actual signed-in Assistant composer, real browser/Action controller and pure
// production planner. Firebase, provider responses and the Android app surface
// are disposable local fixtures. No real phone account or external action.
import assert from "node:assert/strict";
import {test,before,after} from "node:test";
import {chromium} from "playwright-core";
import {createServer} from "vite";
import {fileURLToPath} from "node:url";
import {planPhoneStep} from "../../src/lib/phone-planner.ts";
let server,browser,origin;
before(async()=>{
 const root=fileURLToPath(new URL("../../",import.meta.url));
 server=await createServer({root,configFile:root+"vite.config.ts",logLevel:"error",server:{host:"127.0.0.1",port:0,hmr:false}});
 await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"]});
});
after(async()=>{await browser?.close();await server?.close();});
const sse=(...frames)=>frames.map(([event,data])=>"event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n").join("");
test("Natural-language composer launches Action and reaches requested Android fixture screen",{timeout:120000},async t=>{
 const uid="phone_route_fixture",now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
 const token=enc({alg:"none",typ:"JWT"})+"."+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+".local-fixture";
 const ctx=await browser.newContext({locale:"ru-RU",viewport:{width:393,height:852},isMobile:true,hasTouch:true,serviceWorkers:"block",reducedMotion:"reduce"});t.after(()=>ctx.close());
 await ctx.addInitScript(uid=>{
  localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang","ru");
  localStorage.setItem("igseek:assistant-appearance:v1:user:"+uid,"kitsun");
  const port=new EventTarget();
  window.phoneFixture={calls:[],goals:[],screen:"Не запущено",scenario:"chat",errors:[]};
  let session,reqId,steps=0,frameId,app,labels;
  const send=(id,status,text="")=>port.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({id,status,text})}));
  const display=()=>{
    window.phoneFixture.screen=labels[steps];
    let el=document.querySelector('[data-testid="fixture-phone-screen"]');
    if(!el){el=document.createElement("div");el.dataset.testid="fixture-phone-screen";el.style.cssText="position:fixed;top:3px;right:3px;padding:4px;background:white;color:black;z-index:10000;font:12px sans-serif;pointer-events:none";document.body.appendChild(el);}
    el.textContent=app+" · "+labels[steps];
  };
  const emitScreen=()=>{
    frameId=crypto.randomUUID();display();
    const last=steps?"Нажать «"+labels[steps-1]+"»":"";
    send(reqId,"partial",JSON.stringify({frame:frameId,app,steps,last,rows:[{id:0,label:labels[steps],role:"View",actions:steps<labels.length-1?["tap"]:[]}]}));
  };
  port.postMessage=raw=>{
    const msg=JSON.parse(raw);
    queueMicrotask(()=>{
      window.phoneFixture.calls.push(msg.action);
      if(msg.action==="phoneResolve"){send(msg.id,/Obsidian/i.test(msg.goal)?"matched":"unmatched");return;}
      if(msg.action==="phoneStart"){
        window.phoneFixture.goals.push(msg.goal);reqId=msg.id;session=msg.session;steps=0;
        const mode=window.phoneFixture.scenario;
        app=mode==="obsidian"?"Obsidian":"Telegram";
        labels=mode==="obsidian"?["Search","Search results"]:mode==="chat"?["Назад","Открыть меню навигации","Мой профиль","Мой профиль"]:["Открыть меню навигации","Мой профиль","Мой профиль"];
        if((mode==="obsidian"&&!/Obsidian/i.test(msg.goal))||(mode!=="obsidian"&&!/telegram|тг/i.test(msg.goal)))window.phoneFixture.errors.push("Wrong chosen app");
        emitScreen();return;
      }
      if(msg.action==="phoneStep"){
        if(msg.session!==session||msg.frame!==frameId){window.phoneFixture.errors.push("Wrong session or frame");send(msg.id,"stale");return;}
        if(msg.proposal.op==="tap"&&msg.proposal.id===0&&steps<labels.length-1){
          steps++;send(msg.id,"ok");setTimeout(emitScreen,25);return;
        }
        if(msg.proposal.op==="answer"&&steps===labels.length-1){
          send(msg.id,"ok");setTimeout(()=>send(reqId,"answer",msg.proposal.text),25);return;
        }
        window.phoneFixture.errors.push("Premature or wrong proposal");send(msg.id,"invalid");send(reqId,"cancelled");return;
      }
      if(msg.action==="phoneStop"){send(msg.id,"ok");if(reqId)send(reqId,"cancelled");return;}
      send(msg.id,"unsupported");
    });
  };
  window.IGseekDevice=port;
 },uid);
 const planCalls=[],ordinary=[];
 await ctx.route("**/*",async r=>{
   const u=new URL(r.request().url()),body=r.request().postData()||"";
   if(u.hostname==="identitytoolkit.googleapis.com"){
     const headers={"access-control-allow-origin":origin,"access-control-allow-methods":"POST,GET,OPTIONS","access-control-allow-headers":r.request().headers()["access-control-request-headers"]||"*"};
     if(r.request().method()==="OPTIONS")return r.fulfill({status:204,headers});
     const who={localId:uid,email:"action@example.invalid",displayName:"Fixture",emailVerified:true,providerUserInfo:[{providerId:"password",rawId:"action@example.invalid",email:"action@example.invalid"}]};
     if(u.pathname.endsWith("accounts:signInWithPassword"))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:"fixture-refresh",expiresIn:"3600",registered:true}});
     if(u.pathname.endsWith("accounts:lookup"))return r.fulfill({headers,json:{users:[who]}});
     if(u.pathname.endsWith("/recaptchaConfig"))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
   }
   if(u.origin!==origin)return r.abort();
   if(u.pathname==="/__action_sign_in")return r.fulfill({contentType:"text/html",body:"<!doctype html><title>Fixture</title>"});
   if(u.pathname==="/api/background-chat")return r.request().method()==="POST"?r.fulfill({status:503,json:{code:"background_unavailable"}}):r.fulfill({status:404,json:{}});
   if(u.pathname==="/api/chat"&&u.searchParams.get("purpose")==="origin-lab"&&r.request().postDataJSON()?.action==="status")
      return r.fulfill({json:{ok:false}});
    if(u.pathname==="/api/chat"&&u.searchParams.get("purpose")==="phone-apps"){
     const b=JSON.parse(body);
     assert.equal(r.request().headers().authorization,"Bearer "+token);
     planCalls.push({goal:b.goal,step:b.screen.steps,app:b.screen.app});
     const response=await planPhoneStep(b.screen,b.goal,new AbortController().signal,async(messages)=>{
       const payload=JSON.parse(messages[1].content);const row=payload.rows[0];
       const obj=row.actions.includes("tap")?{op:"tap",id:0}:{op:"answer",text:"Готово: "+payload.app+" · "+row.label};
       return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(obj)}}]});
     });
     return r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
   }
   if(u.pathname==="/api/chat"){
     ordinary.push(body);
     return r.fulfill({contentType:"text/event-stream",body:sse(["delta","Обычный ответ без Android."],["done",{}])});
   }
   if(u.pathname.startsWith("/api/"))return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
   return r.continue();
 });
 const page=await ctx.newPage();page.setDefaultTimeout(25000);
 await page.goto(origin+"/__action_sign_in");await page.evaluate(async()=>{const f=await import("/src/lib/firebase.ts");await f.signInWithEmailAndPassword(f.auth,"action@example.invalid","fixture-only");});
 await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded"});
 const composer=page.locator("[data-assistant-composer] textarea");await composer.waitFor();await page.waitForFunction(()=>!document.getElementById("ig-launch"));
 for(const [scenario,prompt,target,expectedSteps] of [
   ["chat","Привет! Открой приложение telegram и страницу открой моего профиля.","Telegram · Мой профиль",4],
   ["home","Слушай, не мог бы ты зайти в ТГ и открыть страницу моего профиля?","Telegram · Мой профиль",3],
   ["obsidian","Привет! Мне нужно, чтобы ты в Obsidian открыл поиск.","Obsidian · Search results",2],
 ]){
   await page.evaluate(s=>{window.phoneFixture.scenario=s;},scenario);
   const before=await page.evaluate(()=>window.phoneFixture.calls.filter(x=>x==="phoneStart").length);
   const plansBefore=planCalls.length;
   const answer=page.getByText("Готово: "+target,{exact:true});
   const priorAnswers=await answer.count();
   await composer.fill(prompt);const start=performance.now();await page.locator("[data-assistant-composer] button[type=submit]").click();
   await answer.nth(priorAnswers).waitFor();
   assert.equal(await page.getByTestId("fixture-phone-screen").innerText(),target);
   assert.equal(await page.evaluate(()=>window.phoneFixture.calls.filter(x=>x==="phoneStart").length),before+1);
   assert.equal(planCalls.length-plansBefore,expectedSteps);
   assert.deepEqual(await page.evaluate(()=>window.phoneFixture.errors),[]);
   console.log("Fixture submit-to-target:",scenario,Math.round(performance.now()-start),"ms");
 }
 const startedBefore=await page.evaluate(()=>window.phoneFixture.calls.filter(x=>x==="phoneStart").length);
 for(const q of ["Как открыть Telegram?","Открой Telegram в браузере"]){
   const answer=page.getByText("Обычный ответ без Android.",{exact:true});const previous=await answer.count();
   await composer.fill(q);await page.locator("[data-assistant-composer] button[type=submit]").click();
   await answer.nth(previous).waitFor();
   await composer.waitFor();
 }
 assert.equal(await page.evaluate(()=>window.phoneFixture.calls.filter(x=>x==="phoneStart").length),startedBefore);
 assert.equal(ordinary.length,2);
});
