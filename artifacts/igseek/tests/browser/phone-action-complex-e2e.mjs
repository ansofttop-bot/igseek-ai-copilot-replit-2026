// Device, identity and model output are synthetic. Composer routing, bridge client,
// request serialization, authentication, metering and planner are production code.
// Build first: (cd artifacts/api-server && node build.mjs --vercel-only).
// Run from artifacts/igseek: node --test tests/browser/phone-action-complex-e2e.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { generateKeyPairSync, sign, createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const uid = "fixture_action_composer", project = "fixture-action-composer";
const base = "http://127.0.0.1:1/local-model", secret = "local-disposable-fixture-no-production-account";
Object.assign(process.env, { FIREBASE_PROJECT_ID:project, SUBSCRIPTION_SIGNING_SECRET:secret,
  AIKEYS_API_KEY:"local-test-only", AIKEYS_BASE_URL:base });
const { POST } = await import("../../api/index.mjs");
const pack = x => Buffer.from(JSON.stringify(x)).toString("base64url");
const { privateKey, publicKey } = generateKeyPairSync("rsa", {modulusLength:2048});
const now = Math.floor(Date.now()/1000);
const claims = pack({alg:"RS256",kid:"local"})+"."+pack({iss:"https://securetoken.google.com/"+project,
  aud:project,sub:uid,user_id:uid,iat:now,auth_time:now,exp:now+3600,firebase:{sign_in_provider:"password"}});
const jwt = claims+"."+sign("RSA-SHA256", Buffer.from(claims),privateKey).toString("base64url");
const entitlement = pack({v:1,uid,plan:"ultra",startedAt:now*1000-1000,expiresAt:(now+3600)*1000,
  durationDays:1,txnId:"action-e2e-fixture"});
const proof = entitlement+"."+createHmac("sha256",secret).update(entitlement).digest("base64url");
const ask = "Открой приложение дипсик и заведи с ним диалог в 5 фраз лично ты";
const ordinaryAnswer = "Это ответ обычного чата.";
let browser, server, origin;

before(async () => {
  const root = fileURLToPath(new URL("../../",import.meta.url));
  server = await createServer({root,configFile:root+"vite.config.ts",logLevel:"error",
    server:{host:"127.0.0.1",port:0,hmr:false}});
  await server.listen();
  origin = "http://127.0.0.1:"+server.httpServer.address().port;
  browser = await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"]});
});
after(async () => { await browser?.close(); await server?.close(); });

function installDevice({ uid,proof,expiresAt }) {
  localStorage.setItem("igseek:clean_slate_v6","1");
  localStorage.setItem("igseek:has_logged_in","1");
  localStorage.setItem("igseek:lang","ru");
  localStorage.setItem("igseek:assistant-appearance:v1:user:"+uid,"kitsun");
  localStorage.setItem("igseek:sub_cache_v1:"+uid,JSON.stringify({subscription:{plan:"ultra",isPro:true,
    isUltra:true,status:"active",expiresAt,proof}}));
  const port = new EventTarget();
  const fixture = window.actionFixture = {mode:"dialogue",goals:[],events:[],errors:[],finished:[]};
  let started,frameId,progress,phase,steps,last,draft,rows,loop,echoConfirmations;
  const reply=(id,status,text="")=>port.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({id,status,text})}));
  const row=(id,label,role,actions=[])=>({id,label,role,actions});
  function frame() {
    frameId=crypto.randomUUID();
    rows=[];
    if(fixture.mode==="visual"){
      const x=phase==="RETRY"?300:540;
      const color=({START:"blue",BLOCK:"red",RETRY:"blue",HOLD:"yellow",DUAL:"cyan",VICTORY:"green"})[phase];
      rows=[{...row(0,phase,"VisualText",["gesture"]),box:[330,230,670,320]},
        {...row(1,color+" rectangle","VisualShape",["gesture"]),box:[x-60,500,x+60,640]},
        {...row(2,"Canvas","VisualCanvas",["gesture"]),box:[0,0,1000,1000]}];
      return reply(started.id,"partial",JSON.stringify({frame:frameId,app:"Prism",steps,last,rows,
        progress:{...progress,awaiting:"idle",canCompose:false},visual:{v:1,width:1080,height:1920,scanMs:80}}));
    }
    if (phase==="readonly") rows.push(row(0,"Новый чат","TextView"));
    else if (phase==="placeholder") {
      rows.push(row(0,"Новый чат","TextView"),row(1,"Напишите или удерживайте, чтобы говорить","View",["tap"]));
    } else {
      rows.push(row(0,"Новый чат","TextView"));
      if(progress.replies)rows.push(row(rows.length,"Ответ приложения номер "+progress.replies,"TextView"));
      rows.push(row(rows.length,phase==="draft"?draft:"Сообщение","EditText",["tap","type"]));
      if(phase==="draft")rows.push(row(rows.length,"Отправить","Button",["tap"]));
    }
    const awaiting=({draft:"draft",echo:"echo",generating:"reply"})[phase]||"idle";
    reply(started.id,"partial",JSON.stringify({frame:frameId,app:"DeepSeek",steps,last,rows,
      progress:{...progress,awaiting,canCompose:true,
        ...(phase==="ready"?{composerId:rows.find(r=>r.actions.includes("type")).id}:{}),
        ...(progress.replies?{replyRow:rows.find(r=>r.label.startsWith("Ответ приложения")).id}:{}),
        ...(phase==="draft"?{sendId:rows.find(r=>r.label==="Отправить").id}:{})}}));
  }
  function record(p) {
    fixture.events.push({op:p.op,phase,turn:progress.replies,id:p.id,text:p.text});
    steps++;
    progress.trail.push({op:p.op,id:p.id??-1,outcome:"accepted"});
    progress.trail=progress.trail.slice(-4);
  }
  port.postMessage = raw => {
    const m=JSON.parse(raw);
    queueMicrotask(() => {
      if(m.action==="phoneResolve") {reply(m.id,/дипсик|deepseek/i.test(m.goal)?"matched":"unmatched");return;}
      if(m.action==="phoneStop"){reply(m.id,"ok");if(started)reply(started.id,"cancelled");started=null;return;}
      if(m.action==="phoneStart"){
        fixture.goals.push(m.goal);started=m;steps=0;last="";phase="placeholder";loop=0;echoConfirmations=0;
        if(fixture.mode==="noField")phase="readonly";
        draft="";progress={v:1,typed:0,sent:0,replies:0,waits:0,trail:[]};
        if(fixture.mode==="visual"){
          if(m.visual!==1||!m.goal.includes("Prism"))fixture.errors.push("Missing capability or target");
          phase="START";frame();return;
        }
        if(!/дипсик|deepseek/i.test(m.goal))fixture.errors.push("Wrong app in start goal: "+m.goal);
        if(fixture.mode==="protected"){reply(m.id,"protected");started=null;return;}
        frame();return;
      }
      if(m.action!=="phoneStep"){reply(m.id,"unsupported");return;}
      const p=m.proposal;
      function reject(reason) {fixture.errors.push(reason+" "+JSON.stringify(p));reply(m.id,"invalid");}
      if(!started||m.session!==started.session||m.frame!==frameId){reject("wrong session/frame");return;}
      if(++loop>40){reject("never completed");return;}
      if(fixture.mode==="visual"){
        if(p.op==="answer"&&phase==="VICTORY"){
          record(p);reply(m.id,"ok");fixture.finished.push(p.text);
          setTimeout(()=>reply(started.id,"answer",p.text),5);return;
        }
        if(p.op==="wait"&&phase==="BLOCK"){progress.waits++;fixture.events.push({op:p.op,phase});}
        else {
          const expected=phase==="RETRY"?300:540;
          const path=p.paths?.[0];
          if(p.op!=="gesture"||p.id!==1||path?.[0]!==expected||path[1]!==570||"plan" in p||
            (phase==="BLOCK"&&path[2]<760)||(phase==="HOLD"&&p.ms<450)||(phase==="DUAL"&&p.paths.length!==2)){
            reject("Unsafe gesture or stale coordinates");return;
          }
          record(p);progress.waits=0;
          phase=phase==="BLOCK"?(++echoConfirmations===2?"RETRY":"BLOCK"):
            ({START:"BLOCK",RETRY:"HOLD",HOLD:"DUAL",DUAL:"VICTORY"})[phase];
        }
        reply(m.id,"ok");setTimeout(frame,5);return;
      }
      if(p.op==="incomplete"){
        if(!["noField","noReply"].includes(fixture.mode)){reject("unwarranted incomplete");return;}
        record(p);reply(m.id,"ok");setTimeout(()=>reply(started.id,"incomplete",p.text),5);return;
      }
      if(p.op==="answer"){
        if(progress.sent!==5||progress.replies!==5||phase!=="ready"){reject("premature answer");return;}
        record(p);reply(m.id,"ok");fixture.finished.push(p.text);
        setTimeout(()=>reply(started.id,"answer",p.text),5);return;
      }
      if(phase==="placeholder"&&p.op==="tap"&&rows[p.id]?.actions.includes("tap")){
        record(p);phase="ready";last="Нажать «Напишите или удерживайте, чтобы говорить»";
      } else if(phase==="ready"&&p.op==="compose"&&rows[p.id]?.actions.includes("type")&&p.text?.trim()){
        record(p);last="Ввод текста";draft=p.text;progress.typed++;phase="draft";
      } else if(phase==="draft"&&p.op==="tap"&&rows[p.id]?.label==="Отправить"){
        record(p);last="Нажать «Отправить»";phase="echo";
      } else if(p.op==="wait"&&phase==="readonly"){
        record(p);last="Ожидание ввода";progress.waits++;
      } else if(p.op==="wait"&&phase==="echo"){
        record(p);last="Ожидание";progress.sent++;progress.waits++;phase="generating";
      } else if(p.op==="wait"&&phase==="generating"){
        record(p);last="Ожидание";progress.waits++;
        if(++echoConfirmations>=2&&fixture.mode!=="noReply"){progress.replies++;phase="ready";echoConfirmations=0;progress.waits=0;}
      } else {reject("unexpected action in "+phase);return;}
      reply(m.id,"ok");
      if((fixture.mode==="appSwitch" || fixture.mode==="interrupted")&&phase==="draft"){
        // Native detects foreground identity changed after typing. Never send text
        // to an unexpected recipient, nor treat the typed draft as a receipt.
        setTimeout(()=>reply(started.id,fixture.mode==="interrupted"?"interrupted":"protected"),5);return;
      }
      setTimeout(frame,5);
    });
  };
  window.IGseekDevice=port;
}

async function openAssistant(t) {
  const ctx=await browser.newContext({locale:"ru-RU",viewport:{width:393,height:852},isMobile:true,
    hasTouch:true,serviceWorkers:"block",reducedMotion:"reduce"});
  t.after(()=>ctx.close());
  await ctx.addInitScript(installDevice,{uid,proof,expiresAt:new Date((now+3600)*1000).toISOString()});
  const ordinary=[],plans=[],model=[],errors=[];
  t.mock.method(globalThis,"fetch",async(target,opts)=>{
    const u=String(target);
    if(u.startsWith("https://www.googleapis.com/service_accounts/"))
      return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"local",alg:"RS256",use:"sig"}]});
    if(u.startsWith("https://firestore.googleapis.com/"))return new Response(null,{status:404});
    if(u.startsWith("https://identitytoolkit.googleapis.com/"))return Response.json({users:[]});
    if(u!==base+"/chat/completions"){errors.push("Unmocked backend egress");throw Error("Unmocked egress");}
    const request=JSON.parse(opts.body);
    const input=JSON.parse(request.messages[1].content);model.push(input);
    let proposal;
    if(input.visual){
      const phase=input.rows[0].label;
      const plan=[
        {target:"red rectangle",action:"swipe-right",after:[],expect:"RETRY"},
        {target:"blue rectangle",action:"tap",after:[0],expect:"HOLD"},
        {target:"yellow rectangle",action:"hold",after:[1],expect:"DUAL"},
        {target:"cyan rectangle",action:"dual",after:[2],expect:"VICTORY"},
      ];
      if(phase==="START")proposal={op:"gesture",id:1,ms:90,paths:[[540,570,540,570]],
        plan:[{target:"blue rectangle",action:"tap",after:[],expect:"HOLD"}]};
      else if(phase==="BLOCK")proposal={op:"gesture",id:1,ms:210,paths:[[540,570,830,570]],plan};
      else if(phase==="DUAL")proposal={op:"gesture",id:1,ms:90,paths:[[540,570,540,570],[750,570,750,570]]};
      else throw Error("Unexpected provider call on "+phase);
    }else if(input.phase==="compose" || (Number.isInteger(input.turn)&&Number.isInteger(input.id))){
      proposal={op:"compose",id:input.id,text:input.turn===1?"Привет! О чём поговорим сегодня?":
        "Ты сказал: "+input.lastReply+". Как это объяснить на примере?"};
    }else{
      const placeholder=input.rows?.find(row=>row.label==="Напишите или удерживайте, чтобы говорить"&&row.actions.includes("tap"));
      if(placeholder)proposal={op:"tap",id:placeholder.id};
      else {errors.push("Unexpected provider call in state: "+JSON.stringify(input));throw Error("Unexpected model call");}
    }
    return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(proposal)}}]});
  });
  const sse=(...frames)=>frames.map(([event,data])=>"event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n").join("");
  await ctx.route("**/*",async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.hostname==="identitytoolkit.googleapis.com"){
      const headers={"access-control-allow-origin":origin,"access-control-allow-methods":"POST,GET,OPTIONS",
        "access-control-allow-headers":req.headers()["access-control-request-headers"]||"*"};
      if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
      const who={localId:uid,email:"action@example.invalid",displayName:"Fixture",emailVerified:true,
        providerUserInfo:[{providerId:"password",rawId:"action@example.invalid",email:"action@example.invalid"}]};
      if(u.pathname.endsWith("accounts:signInWithPassword"))return route.fulfill({headers,json:{...who,idToken:jwt,refreshToken:"fixture-refresh",expiresIn:"3600",registered:true}});
      if(u.pathname.endsWith("accounts:lookup"))return route.fulfill({headers,json:{users:[who]}});
      if(u.pathname.endsWith("/recaptchaConfig"))return route.fulfill({headers,json:{recaptchaEnforcementState:[]}});
    }
    if(u.origin!==origin)return route.abort();
    if(u.pathname==="/__action_sign_in")return route.fulfill({contentType:"text/html",body:"<!doctype html><title>Fixture</title>"});
    if(u.pathname==="/api/background-chat")return route.fulfill({status:req.method()==="POST"?503:404,json:{code:"background_unavailable"}});
    if(u.pathname==="/api/chat"&&u.searchParams.get("purpose")==="origin-lab"&&req.postDataJSON()?.action==="status")
      return route.fulfill({json:{ok:false}});
    if(u.pathname==="/api/chat"&&u.searchParams.get("purpose")==="phone-apps"){
      const body=req.postDataJSON(),h=req.headers(),response=await POST(new Request(origin+"/api/index?__path=chat&purpose=phone-apps",
        {method:req.method(),headers:h,body:req.postData()}));
      const text=await response.text();
      plans.push({mode:response.headers.get("x-igseek-action-planner"),goal:body.goal,progress:body.screen?.progress,authenticated:h.authorization==="Bearer "+jwt,
        tier:response.headers.get("x-igseek-action-tier"),status:response.status,step:text});
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:text});
    }
    if(u.pathname==="/api/chat"){
      ordinary.push(req.postData()||"");
      return route.fulfill({contentType:"text/event-stream",body:sse(["delta",ordinaryAnswer],["done",{}])});
    }
    if(u.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(18000);
  await page.goto(origin+"/__action_sign_in");
  await page.evaluate(async()=>{const f=await import("/src/lib/firebase.ts");
    await f.signInWithEmailAndPassword(f.auth,"action@example.invalid","fixture-only");});
  await page.goto(origin+"/app?tab=assistant",{waitUntil:"domcontentloaded"});
  const composer=page.locator("[data-assistant-composer] textarea");
  await composer.waitFor();await page.waitForFunction(()=>!document.getElementById("ig-launch"));
  async function submit(prompt){
    await composer.fill(prompt);await page.locator("[data-assistant-composer] button[type=submit]").click();
  }
  async function until(fn,arg) {
    try{await page.waitForFunction(fn,arg,{timeout:10000});}
    catch(cause){throw new Error(JSON.stringify({native:await page.evaluate(()=>window.actionFixture),
      plans:plans.slice(-2),ordinary:ordinary.length,errors,model:model.slice(-1),text:(await page.locator("body").innerText()).slice(-800)}),{cause});}
  }
  return {page,submit,until,plans,model,ordinary,errors};
}

function assertDialogue(events) {
  const count=op=>events.filter(e=>e.op===op).length;
  assert.equal(count("compose"),5);assert.equal(count("answer"),1);
  assert.equal(events.at(-1).op,"answer");
  for(let turn=0;turn<5;turn++){
    const steps=events.filter(x=>x.turn===turn&&x.phase!=="placeholder");
    assert.deepEqual(steps.map(x=>[x.phase,x.op]),[
      ["ready","compose"],["draft","tap"],["echo","wait"],["generating","wait"],["generating","wait"],
    ],"Every send requires a post-action echo and distinct reply before the next turn");
  }
  const texts=events.filter(e=>e.op==="compose").map(e=>e.text);
  for(let n=1;n<5;n++)assert.match(texts[n],new RegExp("Ответ приложения номер "+n),"Next turn must respond to its most recent observed reply");
  assert.equal(new Set(texts).size,5);
  assert.ok(texts.every(text=>!ask.includes(text)),"Generated turns must not be copied from goal");
}

for (const follow of [null,"Заведи с ним сам","напиши сообщение"]) {
  test("Composer → authenticated Action → five verified turns: "+(follow??"direct request"),{timeout:100000},async t=>{
    const {page,submit,until,plans,model,ordinary,errors}=await openAssistant(t);
    if(follow){
      await page.evaluate(m=>{window.actionFixture.mode=m;},follow==="Заведи с ним сам"?"interrupted":"appSwitch");
      await submit(ask);
      await until(()=>/недоступны для автоматического анализа|Приложение сменилось/.test(document.body.innerText));
      const events=await page.evaluate(()=>window.actionFixture.events);
      assert.equal(events.at(-1)?.op,"compose","Foreground changed after typing, before send");
      assert.ok(!events.some(e=>e.phase==="draft"||e.op==="answer"),"No send/success after app switch");
      await page.evaluate(()=>{window.actionFixture.mode="dialogue";window.actionFixture.events=[];});
    }
    await submit(follow??ask);
    await until(()=>window.actionFixture.finished.length===1&&document.body.innerText.includes(window.actionFixture.finished[0]));
    const out=await page.evaluate(()=>window.actionFixture);
    assert.deepEqual(out.errors,[]);assert.deepEqual(errors,[]);
    assert.equal(out.goals.length,follow?2:1);assert.equal(ordinary.length,0);
    assert.match(out.goals.at(-1),/дипсик|deepseek/iu);assert.match(out.goals.at(-1),/5/u);
    assertDialogue(out.events);
    assert.deepEqual(model.at(-1).earlierQuestions,out.events.filter(e=>e.op==="compose").slice(0,4).map(e=>e.text));
    assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(k=>String(localStorage.getItem(k)).includes("Ответ приложения номер"))),false);
    assert.ok(plans.length>=27);
    assert.ok(plans.every(p=>p.authenticated&&p.tier==="ultra"&&p.status===200),"Planner API, identity and quota must actually be reached");
    assert.equal(plans.at(-1).progress.sent,5);assert.equal(plans.at(-1).progress.replies,5);
    // Even an explicit resumption must not replay all five confirmed sends.
    await submit("Заведи с ним сам");
    await page.getByText("Все запрошенные реплики уже отправлены",{exact:false}).last().waitFor();
    assert.equal(await page.evaluate(()=>window.actionFixture.goals.length),out.goals.length);
    // Warm thread. A generic message must not revive the finished Android task.
    await submit("Объясни что такое медиана");
    await page.getByText(ordinaryAnswer,{exact:true}).waitFor();
    await submit("Напиши сообщение");
    await page.getByText(ordinaryAnswer,{exact:true}).nth(1).waitFor();
    assert.equal(await page.evaluate(()=>window.actionFixture.goals.length),out.goals.length);
    assert.equal(ordinary.length,2);
  });
}

for(const [mode,sent] of [["noField",0],["noReply",1]]) {
  test("Composer reports verified partial outcome instead of success: "+mode,{timeout:100000},async t=>{
    const {page,submit,until,plans,ordinary,errors}=await openAssistant(t);
    await page.evaluate(m=>{window.actionFixture.mode=m;},mode);
    await submit(ask);
    await until(()=>document.body.innerText.includes("Задача выполнена не полностью."));
    const state=await page.evaluate(()=>window.actionFixture);
    assert.deepEqual(state.errors,[]);assert.deepEqual(errors,[]);assert.equal(ordinary.length,0);
    assert.deepEqual(state.finished,[]);assert.equal(state.events.at(-1)?.op,"incomplete");
    assert.ok(state.events.some(x=>x.op==="wait"));
    assert.equal(state.events.filter(x=>x.phase==="draft"&&x.op==="tap").length,sent);
    assert.equal(plans.at(-1).progress.sent,sent);assert.equal(plans.at(-1).progress.replies,0);
    assert.match(await page.locator("body").innerText(),new RegExp("отправленных сообщений: "+sent+", ответов: 0","iu"));
    if(sent){
      await submit("Заведи с ним сам");
      await until(()=>document.body.innerText.includes("Проверь последнее сообщение"));
      assert.equal(await page.evaluate(()=>window.actionFixture.goals.length),1,"Do not replay an unacknowledged message");
    }
  });
}

test("Assistant adapts to an unexpected visual obstacle and stops on fresh evidence",{timeout:60000},async t=>{
  const {page,submit,until,plans,model,ordinary,errors}=await openAssistant(t);
  await page.evaluate(()=>{window.actionFixture.mode="visual";});
  const start=Date.now();
  await submit("Пожалуйста, открой приложение Prism и пройди уровень до надписи «VICTORY». Если путь перекроют, убери препятствие и продолжи с текущего места.");
  await until(()=>window.actionFixture.finished.length===1&&document.body.innerText.includes(window.actionFixture.finished[0]));
  const fixture=await page.evaluate(()=>window.actionFixture);
  assert.deepEqual(fixture.errors,[]);assert.deepEqual(errors,[]);assert.equal(ordinary.length,0);
  assert.deepEqual(fixture.events.map(e=>[e.phase,e.op]),[
    ["START","gesture"],["BLOCK","gesture"],["BLOCK","wait"],["BLOCK","gesture"],
    ["RETRY","gesture"],["HOLD","gesture"],["DUAL","gesture"],["VICTORY","answer"]]);
  assert.deepEqual(plans.map(p=>p.mode),["model","model","verified","model","queue","queue","model","verified"]);
  assert.ok(plans.every(p=>p.authenticated&&p.tier==="ultra"&&p.status===200));
  assert.equal(model[1].agenda.misses,1);
  assert.deepEqual(model.at(-1).agenda.done,[0,1,2]);
  console.log("Assistant visual fixture: steps="+plans.length+" localModelCalls="+model.length+" elapsedMs="+(Date.now()-start));
});
