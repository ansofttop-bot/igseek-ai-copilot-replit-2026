// Exercises actual AccountSettingsScreen, owner console and public Space through
// local Firebase and HTTP fixtures only. No account, Telegram, Vercel or DB mutation.
import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {createServer} from "vite";
import react from "@vitejs/plugin-react";
import {chromium} from "playwright-core";
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin,cacheDir;
before(async()=>{
 cacheDir=await mkdtemp(resolve(tmpdir(),"igseek-owner-console-"));
 server=await createServer({root,configFile:false,cacheDir,logLevel:"error",plugins:[react()],resolve:{alias:[{find:"@/lib/firebase",replacement:resolve(root,"tests/browser/creator-cabinet-test-auth.ts")},{find:"@",replacement:resolve(root,"src")}]},server:{host:"127.0.0.1",port:0}});
 await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--disable-gpu","--disable-dev-shm-usage"]});
});
after(async()=>{await browser?.close();await server?.close();if(cacheDir)await rm(cacheDir,{recursive:true,force:true});});
const owner={ok:true,role:"owner",ownerId:"fixture-user"},coowner={role:"cofounder",capabilities:["creator:dashboard"]};
const expires=()=>new Date(Date.now()+60_000).toISOString();
const profile={displayName:"Verified Founder",bio:"Founder profile",theme:"system",color:"#a74c50",font:"system",avatar:null,background:null,emoji:"🦊",status:"Working",signature:"IGseek",title:"Founder & Owner of IGseek",badge:"Origin"};
const fixtureAvatar="data:image/jpeg;base64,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";
const timeline=[{id:"fixture-release",title:"Real release fixture",summary:"Published update fixture",publishedAt:"2026-12-29T00:00:00Z",signature:"IGseek Origin"}];
const account={uid:"exact-target",role:"member",capabilities:[],consentRequired:false,subscription:{plan:"free",status:"free",source:"none",expiresAt:null,durationDays:null,managed:false},revision:"a1",canManage:true};
const locked={...account,uid:"fixture-user",role:"owner",canManage:false,revision:"owner1"};
const settings={maintenance:false,paused:false,disabledModels:[],disabledFeatures:[]};
const operations={ok:true,available:true,revision:"rev1",settings,previousSettings:null,supportedModels:["model-a"],supportedFeatures:["chat"],
 health:{runtime:{state:"serving",checkedAt:"2026-12-30T00:00:00Z",uptimeSeconds:25},provider:{state:"configured"},deployment:{state:"reported",id:"deployment-fixture",commit:"abc",branch:"main"},storage:{state:"available"}},
 controls:{providerSwitch:{available:false},deploymentRollback:{available:false}},recentEvents:[]};
const community={ok:true,metrics:{registered:5,active:null,free:2,pro:1,ultra:1,modelUsage:null,errorRate:null,apiSpend:null,subscriptionSource:"verified",updatedAt:"2026-12-30T00:00:00Z"},
 broadcasts:[],decisions:[{id:"decision-1",text:"A verified delivered idea",submittedAt:"2026-12-30T00:00:00Z",state:"pending",assignee:null,revision:0}],polls:[],availability:{broadcasts:true,decisions:true,polls:true}};
async function setup(t,{role=owner,creator=coowner,query="",viewport={width:320,height:640},reducedMotion="reduce",publicOrigin=true,privateOriginPublished=true,mainProfile=false}={}){
 const ctx=await browser.newContext({viewport,serviceWorkers:"block",reducedMotion});t.after(()=>ctx.close());
 await ctx.addInitScript(()=>{localStorage.setItem("ownerRole","owner");localStorage.setItem("igseek:role","owner");localStorage.setItem("creatorRole","owner");});
 const calls=[];
 let actualAccount={...account},ops=structuredClone(operations),com=structuredClone(community),originProfile=structuredClone(mainProfile?{...profile,displayName:"Ansofter",avatar:fixtureAvatar,emoji:null,bio:"",status:null,signature:""}:profile),releases=structuredClone(timeline),revision="origin1",pending;
 const reply=(route,data,status=200)=>route.fulfill({status,json:data});
 await ctx.route("**/*",route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==origin)return route.abort();
  if(!u.pathname.startsWith("/api/"))return route.continue();
  const body=req.method()==="POST"?req.postDataJSON():undefined,section=u.searchParams.get("section");calls.push({path:u.pathname,section,body,query:u.search});
  if(u.pathname==="/api/creator/me")return reply(route,creator);
  if(u.pathname==="/api/creator/public")return reply(route,{profile:null});
  if(u.pathname==="/api/space")return reply(route,{ok:true,items:[
   {id:"post-owner",kind:"chat",title:"Verified author post",description:"",authorName:"Founder",createdAt:"2026-12-29T00:00:00Z",excerpt:"",mine:false,status:"public",origin:true},
   {id:"post-spoof",kind:"chat",title:"Unverified author post",description:"",authorName:"Founder & Owner of IGseek",createdAt:"2026-12-29T00:00:00Z",excerpt:"",mine:false,status:"public",origin:"true"}],nextCursor:null,canModerate:false});
  assert.equal(u.pathname,"/api/owner");
  if(section==="public-origin"){
   assert.equal(req.headers().authorization,undefined);
   return reply(route,{ok:true,profile:publicOrigin?originProfile:null,timeline:publicOrigin?releases:[],ownerId:"do-not-render"});
  }
  assert.equal(req.headers().authorization,"Bearer fixture-token");
  if(section==="me")return reply(route,role);
  assert.equal(role.ownerId,"fixture-user","Only verified owner may access private fixture sections");
  if(body)assert.equal(body.section,section==="access"?"access":undefined);
  if(section==="command"){
   if(!body)return reply(route,{ok:true,operations:[{id:"status",label:"Status",description:"Read current service data"},{id:"telegram:post: <text>",label:"Telegram",description:"Preview channel publication"}]});
   if(body.action==="run"&&body.command==="status")return reply(route,{ok:true,kind:"read",section:"operations",operation:"status",result:ops});
   if(body.action==="run"&&body.command==="telegram:post: Fixture news"){
    pending={text:"Fixture news"};return reply(route,{ok:true,kind:"preview",section:"telegram",operation:"telegram:post",result:{ok:true,preview:{text:pending.text,destinationLabel:"IGseek Developer Channel",destinationType:"channel",expectedRevision:"t1"}},confirmation:{actionId:"preview-telegram",expectedRevision:"t1",expiresAt:expires()}});
   }
   assert.deepEqual(body,{action:"confirm",command:"telegram:post: Fixture news",confirm:true,actionId:"preview-telegram",expectedRevision:"t1"});
   return reply(route,{ok:true,kind:"result",section:"telegram",operation:"telegram:post",result:{ok:true,state:"succeeded",destinationLabel:"IGseek Developer Channel",messageId:21,publishedAt:"2026-12-30T00:00:00Z"}});
  }
  if(section==="access"){
   if(!body)return u.searchParams.has("uid")?reply(route,{ok:true,account:u.searchParams.get("uid")===locked.uid?locked:actualAccount}):reply(route,{ok:true,accounts:[actualAccount,locked],nextCursor:null,source:"igseek_profile_registry",complete:false});
   if(body.action==="preview"){
    assert.equal(body.uid,account.uid);assert.deepEqual(body.change,{type:"subscription",plan:"ultra",durationDays:36500});pending=body.change;
    return reply(route,{ok:true,actionId:"a-preview",confirmationToken:"access-fixture-token",expiresAt:expires(),account:actualAccount,change:pending});
   }
   assert.deepEqual(body,{action:"confirm",confirmationToken:"access-fixture-token",section:"access"});
   actualAccount={...actualAccount,revision:"a2",subscription:{plan:"ultra",status:"active",source:"owner",managed:true,durationDays:36500,expiresAt:"2126-01-01T00:00:00Z"}};
   return reply(route,{ok:true,account:actualAccount,actionId:"a-confirm"});
  }
  if(section==="operations"){
   if(!body)return reply(route,ops);
   if(body.action==="preview"){assert.equal(body.operation,"configure");assert.equal(body.expectedRevision,"rev1");pending=body.settings;
    return reply(route,{ok:true,actionId:"op-preview",expiresAt:expires(),state:"pending",preview:{operation:"configure",expectedRevision:"rev1",settings:pending}});
   }
   assert.deepEqual(body,{action:"configure",expectedRevision:"rev1",settings:pending,actionId:"op-preview",confirm:true});ops={...ops,revision:"rev2",settings:pending};return reply(route,{ok:true,state:"succeeded",data:ops});
  }
  if(section==="audit")return reply(route,{ok:true,items:[{id:"audit1",action:"fixture_access",outcome:"succeeded",actionId:"a-confirm",createdAt:"2026-12-30T00:00:00Z"}]});
  if(section==="community"){
   if(!body)return reply(route,com);
   if(body.action==="previewBroadcast"){assert.equal(body.audience,"ultra");assert.equal(body.text,"Test notification");return reply(route,{ok:true,preview:{actionId:"broadcast-id",expiresAt:expires(),revision:"b1",audience:body.audience,text:body.text,count:1,countNote:"Count is current and may change"}});}
   if(body.action==="confirmBroadcast"){assert.deepEqual(body,{action:"confirmBroadcast",actionId:"broadcast-id",revision:"b1",audience:"ultra",text:"Test notification",count:1,confirm:true});com.broadcasts=[{id:"broadcast-id",text:body.text,audience:"ultra",count:1,publishedAt:"2026-12-30T00:00:00Z",acknowledged:null}];return reply(route,{ok:true,state:"succeeded",broadcastId:"broadcast-id"});}
   assert.deepEqual(body,{action:"reviewDecision",id:"decision-1",revision:0,state:"assigned",assignee:"owner",confirm:true});com.decisions=[{...com.decisions[0],state:"assigned",assignee:"owner",revision:1}];return reply(route,{ok:true,decision:com.decisions[0]});
  }
  if(section==="origin"){
   if(!body)return reply(route,{ok:true,profile:originProfile,published:privateOriginPublished,revision,timeline:releases});
   if(body.action==="prepare"){assert.equal(body.expectedRevision,revision);pending=body.profile;assert.equal(pending.displayName,"Founder edited");assert.equal(pending.title,undefined);return reply(route,{ok:true,actionId:"origin-preview",expiresAt:expires(),state:"pending",preview:{expectedRevision:revision,profile:pending}});}
   if(body.action==="confirm"){assert.deepEqual(body,{action:"confirm",expectedRevision:revision,profile:pending,actionId:"origin-preview",confirm:true});originProfile={...pending,title:profile.title,badge:profile.badge};revision="origin2";return reply(route,{ok:true,state:"succeeded",profile:originProfile,published:true,revision,timeline:releases});}
   if(body.action==="prepareTimeline"){pending=body.entry;return reply(route,{ok:true,actionId:"release-preview",expiresAt:expires(),state:"pending",preview:{expectedRevision:revision,entry:pending}});}
   assert.deepEqual(body,{action:"confirmTimeline",expectedRevision:revision,entry:pending,actionId:"release-preview",confirm:true});releases=[...releases,{...pending,id:"second-release",signature:"IGseek Origin"}];return reply(route,{ok:true,state:"succeeded",profile:originProfile,published:true,revision:"origin3",timeline:releases});
  }
  throw Error("Unexpected route "+section);
 });
 const page=await ctx.newPage();page.setDefaultTimeout(15000);await page.goto(origin+"/tests/browser/owner-console-fixture.html?"+query,{waitUntil:"domcontentloaded"});
 return {page,calls};
}
const choose=(console,name)=>console.getByRole("tab",{name,exact:true}).click();
async function open(page){
 await page.locator("[data-testid=account-redesign]").waitFor();await page.locator("[data-owner-entry]").click();const console=page.locator("[data-owner-console]");await console.waitFor();return console;
}
test("coowner and local owner role never expose owner controls in real account settings",async t=>{
 const {page,calls}=await setup(t,{role:{ok:true,role:"member"}});
 await page.locator("[data-creator-entry]").waitFor();
 assert.equal(await page.locator("[data-owner-entry],[data-owner-console],[data-owner-main-profile]").count(),0);
 assert.equal(calls.filter(x=>x.section&&x.section!=="me").length,0);
});
test("wrong UID in owner response fails closed",async t=>{
 const {page}=await setup(t,{role:{ok:true,role:"owner",ownerId:"different"}});
 await page.locator("[data-creator-entry]").waitFor();assert.equal(await page.locator("[data-owner-entry],[data-owner-main-profile]").count(),0);
});
for(const mobile of [true,false])test("real account settings: owner dashboard all sections and explicit confirmations "+(mobile?"mobile":"desktop"),async t=>{
 const {page,calls}=await setup(t,{query:mobile?"theme=dark":"",viewport:mobile?{width:320,height:640}:{width:1280,height:800}});
 const console=await open(page);
 assert.equal(await page.locator(".ig-account-ref-quota,.ig-account-ref-meter,.ig-account-ref-quota-status").count(),0);
 assert.equal(await page.locator(".ig-account-ref-right>.ig-account-ref-plan").count(),1);
 assert.equal(await console.getByRole("tab").count(),10);assert.equal(await page.locator("[data-creator-entry]").count(),0);
 assert.ok(await console.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 const input=console.getByRole("textbox",{name:"Enter a supported command"});
 await input.fill("status");await console.getByRole("button",{name:"Send command",exact:true}).click();
 await console.locator("[data-owner-command-result]").getByText("serving",{exact:true}).waitFor();
 await input.fill("telegram:post: Fixture news");await console.getByRole("button",{name:"Send command",exact:true}).click();
 let review=console.locator("[data-owner-review]");await review.getByText("IGseek Developer Channel",{exact:true}).waitFor();assert.equal(calls.filter(x=>x.section==="command"&&x.body?.action==="confirm").length,0);
 await review.getByRole("button",{name:"Confirm",exact:true}).click();await console.locator("[data-owner-command-result]").getByText("21",{exact:true}).waitFor();
 await choose(console,"Access management");let current=console.locator('[data-owner-section="access"]');
 await current.getByRole("textbox",{name:"Account UID"}).fill("exact-target");await current.getByRole("button",{name:"Find exact UID"}).click();
 const a=current.locator("[data-owner-account]");await a.waitFor();await a.getByLabel("Action",{exact:true}).selectOption("subscription");
 await a.getByRole("button",{name:"Review changes",exact:true}).click();review=current.locator("[data-owner-review]");await review.getByText("exact-target",{exact:true}).waitFor();
 assert.equal(calls.filter(x=>x.section==="access"&&x.body?.action==="confirm").length,0);await review.getByRole("button",{name:"Confirm",exact:true}).click();await a.getByText("ultra",{exact:true}).waitFor();
 await current.getByRole("textbox",{name:"Account UID"}).fill("fixture-user");await current.getByRole("button",{name:"Find exact UID"}).click();await current.getByText("The owner account cannot be changed here.").waitFor();
 await choose(console,"Live monitoring");await console.locator('[data-owner-section="monitor"]').getByText("serving",{exact:true}).waitFor();
 await choose(console,"Emergency controls");current=console.locator('[data-owner-section="emergency"]');await current.getByLabel("Maintenance (server writes)").check();await current.getByRole("button",{name:"Apply controls",exact:true}).click();
 review=current.locator("[data-owner-review]");await review.waitFor();assert.equal(calls.filter(x=>x.section==="operations"&&x.body?.action==="configure").length,0);await review.getByRole("button",{name:"Confirm",exact:true}).click();await current.getByText("Confirmed by server",{exact:true}).waitFor();
 await choose(console,"Analytics");current=console.locator('[data-owner-section="analytics"]');await current.getByText("5",{exact:true}).waitFor();assert.ok(await current.locator('[data-unavailable="true"]').count()>0);
 await choose(console,"Segmented notifications");current=console.locator('[data-owner-section="notifications"]');await current.getByLabel("Audience",{exact:true}).selectOption("ultra");await current.getByLabel("Message",{exact:true}).fill("Test notification");await current.getByRole("button",{name:"Review notification"}).click();review=current.locator("[data-owner-review]");await review.getByText("Test notification",{exact:true}).waitFor();assert.equal(calls.filter(x=>x.body?.action==="confirmBroadcast").length,0);await review.getByRole("button",{name:"Confirm",exact:true}).click();await current.getByText("broadcast-id",{exact:true}).first().waitFor();
 await choose(console,"Decision center");current=console.locator('[data-owner-section="decisions"]');await current.getByLabel("Action",{exact:true}).selectOption("assigned");await current.getByRole("button",{name:"Review changes"}).click();review=current.locator("[data-owner-review]");await review.getByText("decision-1",{exact:true}).waitFor();assert.equal(calls.filter(x=>x.body?.action==="reviewDecision").length,0);await review.getByRole("button",{name:"Confirm",exact:true}).click();await current.locator(".ig-owner-kv dd").filter({hasText:"Assigned"}).first().waitFor();
 await choose(console,"Audit log");await console.getByText("fixture_access",{exact:true}).waitFor();
 await choose(console,"Origin profile");current=console.locator('[data-owner-section="profile"]');await current.getByLabel("Display name",{exact:true}).fill("Founder edited");await current.getByRole("button",{name:"Review and publish profile"}).click();review=current.locator("[data-owner-review]");await review.getByText("Founder edited",{exact:false}).first().waitFor();assert.equal(calls.filter(x=>x.section==="origin"&&x.body?.action==="confirm").length,0);await review.getByRole("button",{name:"Confirm",exact:true}).click();await current.getByText("Confirmed by server",{exact:true}).waitFor();
 await choose(console,"Releases");current=console.locator('[data-owner-section="releases"]');await current.getByText("Real release fixture",{exact:true}).waitFor();await current.getByLabel("Release title",{exact:true}).fill("Another verified fixture release");await current.getByLabel("Public release summary",{exact:true}).fill("Fixture summary");await current.getByLabel("Publication date",{exact:true}).fill("2026-12-30T00:00");await current.getByRole("button",{name:"Review changes"}).click();review=current.locator("[data-owner-review]");await review.getByText("Another verified fixture release",{exact:true}).waitFor();assert.equal(calls.filter(x=>x.body?.action==="confirmTimeline").length,0);await review.getByRole("button",{name:"Confirm",exact:true}).click();await current.getByText("Another verified fixture release",{exact:true}).waitFor();
 assert.ok(await console.evaluate(e=>e.scrollWidth<=e.clientWidth+1));await page.evaluate(()=>window.setCreatorTestOwner("different-user"));await console.waitFor({state:"detached"});
 assert.equal(await page.locator("[data-owner-entry]").count(),0);
});
for(const reducedMotion of ["reduce","no-preference"])test("public Space displays only server verified Origin, actual releases and animated graphite identity ("+reducedMotion+")",async t=>{
 const {page}=await setup(t,{query:"mode=space&theme=light",reducedMotion});
 const card=page.locator("[data-public-origin] [data-origin-card=public]");await card.waitFor();
 assert.match(await card.innerText(),/Founder & Owner of IGseek/);assert.match(await card.innerText(),/Real release fixture/);assert.equal(await card.getByText("do-not-render").count(),0);
 assert.equal(await card.evaluate(e=>getComputedStyle(e).backgroundColor),"rgb(36, 38, 43)");
 const animation=await card.locator(".ig-origin-orbit path").first().evaluate(e=>getComputedStyle(e).animationName);
 assert.equal(animation,reducedMotion==="reduce"?"none":"ig-origin-trace");await page.locator("[data-space-feed]").waitFor();
 assert.equal(await page.locator("[data-origin-badge]").count(),1);assert.equal(await page.locator("[data-origin-badge] [data-origin-mark=verified-check]").count(),1);
 assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
});
test("unpublished Origin does not produce a public card",async t=>{
 const {page}=await setup(t,{query:"mode=space",publicOrigin:false});
 await page.locator("[data-space-feed]").waitFor();assert.equal(await page.locator("[data-public-origin]").count(),0);
});

for(const [width,height,reducedMotion] of [[320,640,"reduce"],[360,780,"no-preference"],[1440,900,"no-preference"]]){
 test("actual main account screen uses authenticated Owner Origin identity at "+width+"px",async t=>{
  const {page,calls}=await setup(t,{mainProfile:true,query:"lang=ru&theme=light",viewport:{width,height},reducedMotion});
  const screen=page.locator("[data-testid=account-redesign]"),hero=screen.locator("[data-owner-main-profile]"),dialog=page.locator(".ig-account-ref");
  await hero.waitFor();assert.equal(await screen.locator(".ig-account-ref-quota,.ig-account-ref-meter,.ig-account-ref-quota-status").count(),0);await hero.getByText("Ansofter",{exact:true}).waitFor();await hero.getByText("Founder & Owner of IGseek",{exact:true}).waitFor();
  assert.equal(await dialog.getAttribute("data-owner-profile"),"true");
  assert.equal(await screen.locator(".ig-account-ref-identity,.ig-account-ref-avatar").count(),0);
  const avatar=hero.locator(".ig-account-owner-avatar img");await avatar.waitFor();
  assert.equal(await avatar.getAttribute("src"),fixtureAvatar);
  await page.waitForFunction(()=>document.querySelector(".ig-account-owner-avatar img")?.naturalWidth>0);
  assert.equal(await hero.locator(".ig-account-owner-check [data-origin-mark=verified-check]").count(),1);
  assert.equal(await hero.locator("[data-owner-entry]").count(),1);
  assert.equal(await dialog.evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(26, 27, 30)");
  const motion=await hero.locator(".ig-account-owner-orbit path").first().evaluate(el=>getComputedStyle(el).animationName);
  assert.equal(motion,reducedMotion==="reduce"?"none":"ig-account-owner-trace");
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.ok(await hero.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.ok(await screen.locator(".ig-account-ref-grid").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.ok(calls.findIndex(x=>x.section==="origin")>calls.findIndex(x=>x.section==="me"));
  assert.equal(calls.filter(x=>x.section==="public-origin").length,0);
  if(width===360||width===320||width===1440)await page.screenshot({path:"/tmp/igseek-owner-main-"+width+".png",animations:"disabled"});
  if(width<720){await dialog.evaluate(el=>el.scrollTop=el.scrollHeight);assert.ok(await dialog.evaluate(el=>el.scrollTop>0));assert.ok(await screen.locator(".ig-account-ref-footer").isVisible());await dialog.evaluate(el=>el.scrollTop=0);}
  await hero.locator("[data-owner-entry]").click();const console=page.locator("[data-owner-console]");await console.waitFor();
  assert.equal(await console.locator(".ig-owner-header [data-origin-mark=verified-check]").count(),1);
  await page.evaluate(()=>window.setCreatorTestOwner("different-user"));await console.waitFor({state:"detached"});
  await hero.waitFor({state:"detached"});assert.equal(await dialog.getAttribute("data-owner-profile"),null);
 });
}
test("ordinary member never requests private Origin or applies the owner style",async t=>{
 const {page,calls}=await setup(t,{role:{ok:true,role:"member"},creator:{role:"member",capabilities:[]},mainProfile:true});
 await page.locator(".ig-account-ref-identity").waitFor();
 await page.waitForFunction(()=>document.querySelector("[data-testid=account-redesign]"));
 await page.waitForTimeout(200);
 assert.equal(await page.locator("[data-owner-main-profile],[data-owner-entry]").count(),0);
 assert.equal(calls.filter(x=>x.section==="origin").length,0);
 assert.equal(await page.locator(".ig-account-ref").getAttribute("data-owner-profile"),null);
 assert.equal(await page.locator(".ig-account-ref-name").textContent(),"Fixture");
});
test("owner with an unpublished Origin can open console but cannot paint a claimed main identity",async t=>{
 const {page}=await setup(t,{mainProfile:true,privateOriginPublished:false});
 await page.locator("[data-owner-entry]").waitFor();
 assert.equal(await page.locator("[data-owner-main-profile]").count(),0);
 assert.equal(await page.locator(".ig-account-ref").getAttribute("data-owner-profile"),null);
});

for(const [width,height] of [[320,640],[1440,900]])for(const isCoowner of [false,true])test("account settings has no quota card for "+(isCoowner?"coowner":"member")+" at "+width+"px",async t=>{
 const {page}=await setup(t,{role:{ok:true,role:"member"},creator:isCoowner?coowner:{role:"member",capabilities:[]},viewport:{width,height},query:"lang=ru"});
 const screen=page.locator("[data-testid=account-redesign]"),dialog=page.locator(".ig-account-ref");
 await screen.waitFor();
 if(isCoowner)await screen.locator("[data-creator-entry]").waitFor();
 assert.equal(await screen.locator(".ig-account-ref-quota,.ig-account-ref-meter,.ig-account-ref-quota-status").count(),0);
 assert.equal(await screen.getByText("Лимит генераций изображений",{exact:true}).count(),0);
 assert.equal(await screen.locator(".ig-account-ref-right>.ig-account-ref-plan").count(),1);
 assert.equal(await screen.locator(".ig-account-ref-right>section").count(),0);
 assert.ok(await screen.locator(".ig-account-ref-plan").isVisible());
 assert.ok(await screen.locator(".ig-account-ref-identity").isVisible());
 assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 if(width<720){await dialog.evaluate(el=>el.scrollTop=el.scrollHeight);assert.ok(await screen.locator(".ig-account-ref-footer").isVisible());}
});
