// Real CreatorAccountEntry / consent / poll / Telegram UI with an explicit
// dev-only auth module substitution and intercepted HTTP. No production calls.
import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {createServer} from "vite";
import react from "@vitejs/plugin-react";
import {chromium} from "playwright-core";
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin;
before(async()=>{
  server=await createServer({root,configFile:false,logLevel:"error",plugins:[react()],
    resolve:{alias:[{find:"@/lib/firebase",replacement:resolve(root,"tests/browser/creator-cabinet-test-auth.ts")},{find:"@",replacement:resolve(root,"src")}]},
    server:{host:"127.0.0.1",port:0}});
  await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--disable-gpu","--disable-dev-shm-usage"]});
});
after(async()=>{await browser?.close();await server?.close();});
const ownerAccess={role:"cofounder",capabilities:["creator:dashboard","creator:stats","creator:ideas","creator:posts","creator:polls","creator:customization"]};
const memberAccess={role:"member",capabilities:[]};
async function setup(t,routeApi,query=""){
  const ctx=await browser.newContext({viewport:{width:320,height:640},serviceWorkers:"block",isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  t.after(()=>ctx.close());
  await ctx.addInitScript(()=>{localStorage.setItem("creatorRole","cofounder");localStorage.setItem("creatorCapabilities",JSON.stringify(["creator:dashboard"]));});
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname.startsWith("/api/")){
      assert.equal(route.request().headers().authorization,"Bearer fixture-token");
      return routeApi(route,url);
    }
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(15000);
  await page.goto(origin+"/tests/browser/creator-cabinet-fixture.html?"+query,{waitUntil:"domcontentloaded"});
  return page;
}
const json=(route,data,status=200)=>route.fulfill({json:data,status});
test("ordinary account cannot reveal creator entry or badge using local storage",async t=>{
  let roleChecked=0;
  const page=await setup(t,route=>{roleChecked++;return json(route,memberAccess);});
  await page.waitForFunction(()=>window.setCreatorTestOwner);
  await page.waitForTimeout(300);
  assert.equal(roleChecked,1);
  assert.equal(await page.locator("[data-creator-entry], [data-creator-access], [data-creator-cabinet]").count(),0);
});
test("server verified account sees actual metrics, missing values and loses access on user switch",async t=>{
  const page=await setup(t,(route,url)=>url.pathname.endsWith("/me")?json(route,ownerAccess):
    json(route,{ok:true,stats:{totalUsers:{value:null,available:false},activeUsers:{value:null,available:false},
      subscriptions:{available:true,source:"verified_pg_entitlements",pro:0,ultra:7,total:7},updatedAt:"2026-12-29T00:00:00Z"}}),"theme=dark");
  await page.locator("[data-creator-entry]").click();
  const panel=page.locator("[data-creator-cabinet]");
  await panel.locator("[data-creator-overview]").waitFor();
  assert.equal(await panel.locator(".ig-creator-unavailable").count(),2);
  assert.match(await panel.locator(".ig-creator-three").innerText(),/7[\s\S]*0[\s\S]*7/);
  const dimensions=await panel.evaluate(e=>{const r=e.getBoundingClientRect();return {background:getComputedStyle(e).backgroundColor,overflow:e.scrollWidth>e.clientWidth+1,left:r.left,right:r.right,width:innerWidth};});
  assert.equal(dimensions.background,"rgb(0, 0, 0)");assert.equal(dimensions.overflow,false);assert.ok(dimensions.left>=-1&&dimensions.right<=dimensions.width+1);
  await page.evaluate(()=>window.setCreatorTestOwner("another-user"));
  await panel.waitFor({state:"detached"});
  assert.equal(await page.locator("[data-creator-entry], [data-creator-access]").count(),0);
});
test("consent is explicit and precedes poll; failed skip is not treated as handled",async t=>{
  let consent=false,skips=0,postCount=0;
  const page=await setup(t,(route,url)=>{
    if(url.pathname==="/api/creator/me")return json(route,consent?ownerAccess:{...memberAccess,consentRequired:true,consentVersion:"creator-terms-v1"});
    if(url.pathname==="/api/creator/consent"){
      assert.deepEqual(route.request().postDataJSON(),{accepted:true,version:"creator-terms-v1"});
      postCount++;consent=true;return json(route,{ok:true});
    }
    if(route.request().method()==="GET")return json(route,{ok:true,poll:skips>=2?null:{id:"fixture",kind:"choice",title:"Question",options:["A","B"]}});
    skips++;assert.deepEqual(route.request().postDataJSON(),{id:"fixture",action:"skip"});
    return skips===1?json(route,{ok:false,code:"unavailable"},503):json(route,{ok:true,submitted:"skip",alreadyHandled:false});
  },"mode=login");
  const consentDialog=page.locator("[data-creator-consent]");await consentDialog.waitFor();
  const accept=consentDialog.getByRole("button",{name:"Accept and continue"});assert.ok(await accept.isDisabled());
  assert.equal(postCount,0);assert.equal(await page.locator("[data-creator-poll]").count(),0);
  await consentDialog.getByRole("checkbox").check();await accept.click();
  const poll=page.locator("[data-creator-poll]");await poll.waitFor();assert.equal(postCount,1);
  assert.ok(await poll.getByRole("button",{name:"Send answer"}).isDisabled());
  await poll.getByRole("button",{name:"Skip",exact:true}).click();
  await poll.getByRole("alert").waitFor();assert.equal(skips,1);
  await poll.getByRole("button",{name:"Skip",exact:true}).click();
  await poll.waitFor({state:"detached"});assert.equal(skips,2);
});
test("Telegram exact preview, confirmation and ambiguous delivery block a second send",async t=>{
  let publishes=0;const actualText="<b>Plain text</b>\n\nExact.";
  const page=await setup(t,(route,url)=>{
    if(route.request().method()==="GET"){assert.equal(url.searchParams.get("kind"),"post");return json(route,{available:true,destinationLabel:"IGseek",destinationType:"channel",verification:"channel_posting_verified"});}
    const body=route.request().postDataJSON();
    if(body.action==="preview")return json(route,{ok:true,text:actualText,destinationLabel:"IGseek",destinationType:"channel",confirmationToken:"fixture-preview",expiresAt:new Date(Date.now()+60_000).toISOString()});
    publishes++;assert.deepEqual(body,{action:"publish",kind:"post",draftId:"fixture-draft",confirmationToken:"fixture-preview",confirm:true});
    return json(route,{ok:false,code:"telegram_outcome_unconfirmed"},502);
  },"mode=telegram");
  const panel=page.locator("[data-creator-telegram]");
  const exact=panel.locator("blockquote");await exact.waitFor();assert.equal(await exact.textContent(),actualText);
  assert.equal(await exact.locator("b").count(),0);
  await panel.getByRole("button",{name:"Publish to Telegram",exact:true}).click();assert.equal(publishes,0);
  await panel.getByRole("button",{name:"Confirm publication",exact:true}).click();await panel.getByRole("alert").waitFor();
  assert.equal(publishes,1);assert.equal(await panel.getByRole("button",{name:"Confirm publication"}).count(),0);assert.equal(await panel.getByRole("button",{name:"Publish to Telegram"}).count(),0);
});

test("Idea review requests its own private recipient, not the public Post channel",async t=>{
  let sends=0;const actualText="Private reviewed idea";
  const page=await setup(t,(route,url)=>{
    if(route.request().method()==="GET"){assert.equal(url.searchParams.get("kind"),"idea");return json(route,{available:true,destinationLabel:"Private recipient",destinationType:"private",verification:"private_chat_verified"});}
    const body=route.request().postDataJSON();assert.equal(body.kind,"idea");
    if(body.action==="preview")return json(route,{ok:true,text:actualText,destinationLabel:"Private recipient",destinationType:"private",confirmationToken:"fixture-idea",expiresAt:new Date(Date.now()+60_000).toISOString()});
    assert.deepEqual(body,{action:"publish",kind:"idea",draftId:"fixture-draft",confirmationToken:"fixture-idea",confirm:true});sends++;
    return json(route,{ok:true,messageId:8,destinationLabel:"Private recipient",destinationType:"private"});
  },"mode=telegram&kind=idea");
  const panel=page.locator("[data-creator-telegram]");
  await panel.getByText("Private recipient",{exact:true}).waitFor();assert.equal(await panel.locator("blockquote").textContent(),actualText);
  await panel.getByRole("button",{name:"Send privately",exact:true}).click();assert.equal(sends,0);
  await panel.getByRole("button",{name:"Confirm private delivery",exact:true}).click();
  await panel.getByText("Sent privately",{exact:false}).waitFor();assert.equal(sends,1);
});

test("required choice survives Escape and is followed by a one-click notice",async t=>{
  const queue=[{id:"first",kind:"choice",title:"Question",options:["A","B"],delivery:"required"},
    {id:"second",kind:"text",title:"Notice",options:[],delivery:"notice"}];
  const page=await setup(t,(route,url)=>{
    if(url.pathname==="/api/creator/me")return json(route,memberAccess);
    if(route.request().method()==="GET")return json(route,{ok:true,poll:queue[0]??null});
    const body=route.request().postDataJSON();
    assert.deepEqual(body,queue.length===2?{id:"first",action:"vote",choice:0}:{id:"second",action:"ack"});
    queue.shift();return json(route,{ok:true,submitted:body.action,alreadyHandled:false});
  },"mode=login&lang=ru");
  const poll=page.locator("[data-creator-poll]");
  await poll.waitFor();await page.keyboard.press("Escape");
  assert.equal(queue.length,2);
  assert.equal(await poll.getByText("Пропустить").count(),0);
  await poll.getByRole("radio").first().check();
  await poll.locator("button[type=submit]").click();
  await poll.getByText("Notice",{exact:true}).waitFor();
  assert.equal(await poll.locator("input,textarea").count(),0);
  await poll.getByRole("button",{name:"Понятно"}).click();
  await poll.waitFor({state:"detached"});
  assert.equal(queue.length,0);
});

test("three pinned shortcuts, delivery types and public profile are scoped to this owner",async t=>{
  const profile={name:"Creator",bio:"",color:"#123456",avatar:null,emoji:null,status:null};
  let saved=null;
  const page=await setup(t,(route,url)=>{
    if(url.pathname==="/api/creator/me")return json(route,ownerAccess);
    if(url.pathname==="/api/creator/profile"){
      if(route.request().method()==="POST")saved=route.request().postDataJSON();
      return json(route,{ok:true,profile,appearance:null});
    }
    if(url.pathname==="/api/creator/chats")return json(route,{ok:true,thread:{kind:url.searchParams.get("kind"),revision:0,messages:[]}});
    if(url.pathname==="/api/creator/polls")return json(route,{ok:true,polls:[]});
    return json(route,{ok:false},404);
  },"mode=pins&lang=ru&theme=dark");
  const pins=page.locator("[data-creator-pin]");await pins.first().waitFor();
  assert.equal(await pins.count(),3);
  await page.locator('[data-creator-pin="poll"]').click();
  const panel=page.locator("[data-creator-cabinet]");
  await panel.locator("#creator-panel-poll").waitFor();
  await panel.getByRole("button",{name:"Создать или изменить вручную"}).click();
  await panel.getByRole("checkbox").check();
  await panel.locator("select").selectOption("notice");
  assert.equal(await panel.getByRole("checkbox").count(),0);
  await panel.getByRole("button",{name:"Оформление",exact:true}).click();
  const edit=panel.locator(".ig-author-edit");
  await edit.waitFor();
  await edit.getByRole("textbox").first().fill("Kitsun");
  await edit.getByRole("button",{name:"Сохранить публичный профиль"}).click();
  await edit.getByText("Профиль обновлён в Space").waitFor();
  assert.deepEqual(saved,{profile:{...profile,name:"Kitsun"}});
  assert.equal(await edit.locator("footer").count(),1);
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await page.evaluate(()=>window.setCreatorTestOwner("another-user"));
  await panel.waitFor({state:"detached"});
  assert.equal(await pins.count(),0);
});

for(const kind of ["post","idea"]){
 test("real cabinet entry: direct "+kind+" draft, verified preview, confirm and reopen receipt with no duplicate",async t=>{
  const id="c61dae93-9fa0-4b2d-936e-f138f8638ff7",text="Exact draft\nSecond line",destinationType=kind==="idea"?"private":"channel",destinationLabel=kind==="idea"?"Private recipient":"Official channel",
    verification=kind==="idea"?"private_chat_verified":"channel_posting_verified";
  let saves=0,previews=0,publishes=0;
  const page=await setup(t,(route,url)=>{
    if(url.pathname==="/api/creator/me")return json(route,ownerAccess);
    if(url.pathname==="/api/creator/stats")return json(route,{ok:false},503);
    if(url.pathname==="/api/creator/chats"){
      // A failing model/history service must not prevent entering a manual draft.
      if(route.request().method()==="GET")return json(route,{ok:false},503);
      const body=route.request().postDataJSON();assert.deepEqual(body,{action:"saveDraft",kind,text});saves++;
      return json(route,{ok:true,draft:{id,kind,text,version:1,createdAt:new Date().toISOString()}});
    }
    assert.equal(url.pathname,"/api/creator/telegram");
    if(route.request().method()==="GET"){
      const k=url.searchParams.get("kind"),other=k!==kind;
      assert.ok(k==="idea"||k==="post");
      return json(route,other?{available:false,reason:"telegram_not_configured"}:{
        available:true,destinationType,destinationLabel,verification,...(url.searchParams.get("draftId")===id&&publishes?{publication:{state:"sent",messageId:73,publishedAt:new Date().toISOString()}}:{})
      });
    }
    const body=route.request().postDataJSON();
    if(body.action==="preview"){
      previews++;assert.deepEqual(body,{action:"preview",kind,draftId:id});
      return json(route,{ok:true,text,destinationType,destinationLabel,confirmationToken:"signed-fixture-preview",expiresAt:new Date(Date.now()+60_000).toISOString()});
    }
    publishes++;assert.deepEqual(body,{action:"publish",kind,draftId:id,confirmationToken:"signed-fixture-preview",confirm:true});
    return json(route,{ok:true,messageId:73,destinationType,destinationLabel});
  });
  await page.locator("[data-creator-entry]").click();
  const cabinet=page.locator("[data-creator-cabinet]");
  await cabinet.getByRole("button",{name:"Chats",exact:true}).click();
  await cabinet.getByRole("tab",{name:kind==="idea"?"Private":"Channel",exact:true}).click();
  const lane=cabinet.locator("#creator-panel-"+kind);
  await lane.locator("[data-creator-telegram-connection]").getByText(destinationLabel,{exact:true}).waitFor();
  await lane.getByRole("button",{name:"Edit manually",exact:true}).click();
  await lane.getByRole("textbox",{name:"Draft",exact:true}).fill(text);
  await lane.getByRole("button",{name:"Save and review",exact:true}).click();
  const review=cabinet.locator("[data-creator-telegram]");
  await review.locator("blockquote").waitFor();
  assert.equal(await review.locator("blockquote").textContent(),text);
  assert.equal(saves,1);assert.equal(previews,1);assert.equal(publishes,0);
  await review.getByRole("button",{name:kind==="idea"?"Send privately":"Publish to Telegram",exact:true}).click();
  assert.equal(publishes,0);
  await review.getByRole("button",{name:kind==="idea"?"Confirm private delivery":"Confirm publication",exact:true}).click();
  await review.getByText("Message ID:",{exact:false}).waitFor();assert.equal(publishes,1);
  assert.ok(await cabinet.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await review.getByRole("button",{name:"Back",exact:true}).click();
  await lane.getByRole("button",{name:"Open review",exact:true}).click();
  await review.getByText("Message ID:",{exact:false}).waitFor();
  assert.equal(saves,1);assert.equal(previews,1);assert.equal(publishes,1);
  assert.equal(await review.getByRole("button",{name:kind==="idea"?"Send privately":"Publish to Telegram",exact:true}).count(),0);
 });
}
for(const [kind,status] of [
 ["post",{available:false,reason:"telegram_not_configured"}],
 ["idea",{available:false,reason:"telegram_permission_missing"}],
 ["post",{available:true,destinationLabel:"Wrong",destinationType:"channel",verification:"private_chat_verified"}],
 ["idea",{available:true,destinationLabel:"Wrong",destinationType:"private",verification:"channel_posting_verified"}],
]){
 test("unavailable or wrong verification never previews: "+kind+" "+JSON.stringify(status),async t=>{
  let writes=0;
  const page=await setup(t,route=>{
    if(route.request().method()==="GET")return json(route,status);
    writes++;return json(route,{ok:false},500);
  },"mode=telegram&kind="+kind);
  const review=page.locator("[data-creator-telegram]");await review.getByRole("alert").waitFor();
  assert.equal(writes,0);assert.equal(await review.locator("blockquote").count(),0);
  assert.equal(await review.getByRole("button",{name:kind==="idea"?"Send privately":"Publish to Telegram",exact:true}).count(),0);
 });
}
test("a connectivity outage at confirmation cannot pretend to publish",async t=>{
 let publications=0;
 const page=await setup(t,route=>{
  if(route.request().method()==="GET")return json(route,{available:true,destinationType:"channel",destinationLabel:"Official",verification:"channel_posting_verified"});
  const body=route.request().postDataJSON();
  if(body.action==="preview")return json(route,{ok:true,text:"Draft",destinationLabel:"Official",destinationType:"channel",confirmationToken:"fixture",expiresAt:new Date(Date.now()+60_000).toISOString()});
  publications++;return json(route,{ok:false,code:"telegram_check_unavailable"},503);
 },"mode=telegram");
 const panel=page.locator("[data-creator-telegram]");
 await panel.getByRole("button",{name:"Publish to Telegram",exact:true}).click();
 await panel.getByRole("button",{name:"Confirm publication",exact:true}).click();
 await panel.getByRole("alert").getByText("Telegram access could not be verified.",{exact:false}).waitFor();
 assert.equal(publications,1);assert.equal(await panel.getByText("Published",{exact:true}).count(),0);
 assert.equal(await panel.getByRole("button",{name:"Publish to Telegram",exact:true}).count(),0);
});
test("an expired preview cannot publish even when it was valid when opened",async t=>{
 let publications=0;
 const page=await setup(t,route=>{
  if(route.request().method()==="GET")return json(route,{available:true,destinationType:"channel",destinationLabel:"Official",verification:"channel_posting_verified"});
  if(route.request().postDataJSON().action==="preview")return json(route,{ok:true,text:"Draft",destinationLabel:"Official",destinationType:"channel",confirmationToken:"fixture",expiresAt:new Date(Date.now()+1_500).toISOString()});
  publications++;return json(route,{ok:false},500);
 },"mode=telegram");
 const panel=page.locator("[data-creator-telegram]");
 await panel.getByRole("button",{name:"Publish to Telegram",exact:true}).click();
 await panel.getByRole("alert").getByText("The preview expired.",{exact:false}).waitFor();
 assert.equal(await panel.getByRole("button",{name:"Confirm publication",exact:true}).count(),0);assert.equal(publications,0);
});

test("mobile account entry sends an explicit private command once and displays a verified receipt inline",async t=>{
 let commands=0,telegramWrites=0,thread={kind:"idea",revision:0,messages:[]};
 const page=await setup(t,(route,url)=>{
   if(url.pathname==="/api/creator/me")return json(route,ownerAccess);
   if(url.pathname==="/api/creator/stats")return json(route,{ok:false},503);
   if(url.pathname==="/api/creator/telegram"){
     if(route.request().method()==="POST"){telegramWrites++;return json(route,{ok:false},500);}
     return json(route,{available:true,destinationLabel:"Owner",destinationType:"private",verification:"private_chat_verified"});
   }
   if(url.pathname==="/api/creator/chats"){
     if(route.request().method()==="GET")return json(route,{ok:true,thread});
     const body=route.request().postDataJSON();commands++;
     assert.equal(body.action,"send");assert.equal(body.kind,"idea");assert.equal(body.revision,0);assert.equal(body.text,"Отправь привет");
     assert.match(body.requestId,/^[0-9a-f-]{36}$/);
     thread={kind:"idea",revision:2,messages:[{id:"user",role:"user",content:body.text},{id:"assistant",role:"assistant",content:"Отправлено в личку.",action:{kind:"idea",state:"sent",operationId:"operation-1",messageId:123}}]};
     return json(route,{ok:true,thread});
   }
   return json(route,{ok:false},404);
 },"lang=ru&theme=dark");
 await page.locator("[data-creator-entry]").click();
 const cabinet=page.locator("[data-creator-cabinet]");
 await cabinet.getByRole("button",{name:"Чаты",exact:true}).click();
 await cabinet.getByRole("tab",{name:"Личное",exact:true}).click();
 const lane=cabinet.locator("#creator-panel-idea");
 const input=lane.getByRole("textbox",{name:"Напишите сообщение…"});
 await lane.locator("[data-creator-command-examples]").getByText("Отправь: Привет!",{exact:true}).waitFor();
 await input.fill("Отправь привет");
 await lane.getByRole("button",{name:"Выполнить команду",exact:true}).click();
 const receipt=lane.locator('[data-creator-action="sent"]');
 await receipt.getByText("123",{exact:true}).waitFor();
 assert.equal(commands,1);assert.equal(telegramWrites,0);
 assert.ok(await receipt.isVisible());
 assert.equal(await lane.locator("[data-creator-telegram]").count(),0);
 assert.equal(await input.inputValue(),"");
 assert.ok(await cabinet.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
});
