import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import {chromium} from "playwright-core";
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin;
before(async()=>{
  server=await createServer({root,configFile:root+"vite.config.ts",logLevel:"error",server:{host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
  await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async()=>{await browser?.close();await server?.close();});
const uid="switch_fixture",stamp="2026-12-26T10:00:00Z";
const row=(id,chat,content,owner=uid)=>({id,user_id:owner,chat_id:chat,role:"user",position:0,content,created_at:stamp,updated_at:stamp});
const headers=["a","b","c"].map(id=>({id,user_id:uid,title:"Story "+id,updated_at:stamp,is_saved:false}));
const cached={a1:row("a1","a","A cached"),b1:row("b1","b","B cached"),intruder:row("intruder","a","Foreign owner", "stranger"),wrong:{...row("wrong","a","Conflicted scope"),chatId:"b"}};
for(const apk of [false,true])test(`authenticated ${apk?"APK shell":"browser"} touch: A→B→A; delayed stale A read cannot write cache, selected empty does not show Welcome`,async t=>{
  const ctx=await browser.newContext({locale:"en-US",viewport:{width:393,height:852},hasTouch:true,isMobile:true,serviceWorkers:"block",reducedMotion:"reduce",...(apk?{userAgent:"Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36 IGseekAndroidApp"}:{})});t.after(()=>ctx.close());
  await ctx.addInitScript(({uid,cached,headers})=>{
    if(localStorage.getItem("switch-seed"))return;localStorage.setItem("switch-seed","1");
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang","en");
    localStorage.setItem("igseek:local_db:chat_messages",JSON.stringify(cached));
    localStorage.setItem("igseek:local_db:chats",JSON.stringify(Object.fromEntries(headers.map(r=>[r.id,r]))));
    localStorage.setItem("igseek:cloud_migrated_v1:"+uid,"1");
  },{uid,cached,headers});
  const now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url"),token=enc({alg:"none",typ:"JWT"})+"."+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+".fixture";
  let oldA,aCount=0;const requests=[];
  await ctx.route("**/*",async r=>{
    const u=new URL(r.request().url()),method=r.request().method();
    if(u.hostname==="identitytoolkit.googleapis.com"){
      const headers={"access-control-allow-origin":origin,"access-control-allow-methods":"POST,GET,OPTIONS","access-control-allow-headers":r.request().headers()["access-control-request-headers"]||"*"};
      if(method==="OPTIONS")return r.fulfill({status:204,headers});
      const who={localId:uid,email:"switch@example.invalid",displayName:"Fixture",emailVerified:true,providerUserInfo:[{providerId:"password",rawId:"switch@example.invalid",email:"switch@example.invalid"}]};
      if(u.pathname.endsWith("accounts:signInWithPassword"))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:"fixture-refresh",expiresIn:"3600",registered:true}});
      if(u.pathname.endsWith("accounts:lookup"))return r.fulfill({headers,json:{users:[who]}});
      if(u.pathname.endsWith("/recaptchaConfig"))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
    }
    if(u.origin!==origin)return r.abort();
    if(u.pathname==="/__switch_sign_in")return r.fulfill({contentType:"text/html",body:"<!doctype html><title>Fixture</title>"});
    if(u.pathname==="/api/sync"){
      if(method==="POST")return r.fulfill({status:503,json:{error:"write temporarily unavailable"}});
      const collection=u.searchParams.get("collection"),chat=u.searchParams.get("chatId");
      if(collection==="chats")return r.fulfill({json:{durable:true,docs:headers}});
      if(collection==="chat_messages"&&chat){
        requests.push(chat);
        if(chat==="a"&&++aCount===1){oldA=r;return;}
        const docs=chat==="a"?[row("a1","a","A latest"),row("intruder","a","Foreign owner","stranger")]:chat==="b"?[cached.b1]:[];
        return r.fulfill({json:{durable:true,docs}});
      }
      return r.fulfill({json:{durable:true,docs:[]}});
    }
    if(u.pathname.startsWith("/api/"))return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    return r.continue();
  });
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+"/__switch_sign_in");await page.evaluate(async()=>{const f=await import("/src/lib/firebase.ts");await f.signInWithEmailAndPassword(f.auth,"switch@example.invalid","fixture-only");});
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:90000});
  async function pick(id){
    await page.getByRole("button",{name:"Menu",exact:true}).tap();
    await page.getByRole("button",{name:"Story "+id,exact:true}).tap({timeout:20000});
    await page.getByRole("dialog",{name:"Workspace navigation"}).waitFor({state:"detached"});
  }
  await pick("a");await page.getByText("A cached",{exact:true}).waitFor();// cached before pending GET
  for(let i=0;i<60&&!oldA;i++)await page.waitForTimeout(100);
  assert.ok(oldA,"First scoped A read dispatched");
  await pick("b");await page.getByText("B cached",{exact:true}).waitFor();
  assert.equal(await page.getByText("A cached",{exact:true}).count(),0);
  await pick("a");await page.getByText("A latest",{exact:true}).waitFor({timeout:20000});
  await oldA.fulfill({json:{durable:true,docs:[row("a1","a","Stale first A")]}}).catch(()=>{});
  await page.waitForTimeout(350);
  assert.equal(await page.getByText("A latest",{exact:true}).count(),1);
  assert.equal(await page.getByText("Stale first A",{exact:true}).count(),0);
  assert.equal(await page.getByText("Foreign owner",{exact:true}).count(),0);
  assert.equal(await page.getByText("Conflicted scope",{exact:true}).count(),0);
  const local=await page.evaluate(()=>JSON.parse(localStorage.getItem("igseek:local_db:chat_messages")));
  assert.equal(local.a1.content,"A latest");
  await pick("c");await page.getByText("No messages in this chat yet.",{exact:true}).waitFor({timeout:15000});
  assert.equal(await page.locator("main[data-new-chat=true]").count(),0);
  assert.equal(await page.getByText("A latest",{exact:true}).count(),0);
  await pick("b");await page.getByText("B cached",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Menu",exact:true}).tap();
  await page.getByRole("dialog",{name:"Workspace navigation"}).getByRole("button",{name:"New chat",exact:true}).tap();
  await page.locator("main[data-new-chat=true]").waitFor();
  assert.equal(await page.getByText("B cached",{exact:true}).count(),0);
  assert.equal(await page.locator("html").getAttribute("data-runtime"),apk?"apk":"browser");
  assert.ok(requests.filter(x=>x==="a").length>=2);assert.deepEqual(errors,[]);
});
