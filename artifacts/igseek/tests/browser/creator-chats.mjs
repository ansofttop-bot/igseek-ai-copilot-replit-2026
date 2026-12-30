// Real CreatorChats component with dev-only auth substitution and local HTTP
// fixtures. No actual provider, account, database, Telegram or poll submission.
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
 cacheDir=await mkdtemp(resolve(tmpdir(),"igseek-creator-chats-"));
 server=await createServer({root,configFile:false,cacheDir,logLevel:"error",plugins:[react()],resolve:{alias:[{find:"@/lib/firebase",replacement:resolve(root,"tests/browser/fixtures/creator-chats-auth.ts")},{find:"@",replacement:resolve(root,"src")}]},server:{host:"127.0.0.1",port:0}});
 await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--no-sandbox","--disable-gpu","--disable-dev-shm-usage"]});
});
after(async()=>{await browser?.close();await server?.close();if(cacheDir)await rm(cacheDir,{recursive:true,force:true});});
const base=kind=>({kind,revision:0,messages:[]});
async function fixture(t,mobile,member=false){
 const ctx=await browser.newContext({viewport:mobile?{width:360,height:720}:{width:1280,height:800},serviceWorkers:"block"});t.after(()=>ctx.close());
 const calls=[],threads=new Map(["idea","post","poll"].map(kind=>[kind,base(kind)]));let polls=[];
 await ctx.addInitScript(()=>{localStorage.setItem("igseek:lang","en");});
 await ctx.route("**/*",route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==origin)return route.abort();
  if(!url.pathname.startsWith("/api/creator/"))return route.continue();
  assert.equal(req.headers().authorization,"Bearer fixture-token");
  const body=req.method()==="POST"?req.postDataJSON():undefined;calls.push({path:url.pathname,body});
  const reply=(value,status=200)=>route.fulfill({status,json:value});
  if(url.pathname==="/api/creator/chats"){
   let thread=threads.get(body?.kind||url.searchParams.get("kind"));
   if(!body)return reply({ok:true,thread});
   if(body.action==="saveDraft")return reply({ok:true,draft:{id:"11111111-2222-4333-8444-555555555555",kind:body.kind,text:body.text,version:1,createdAt:"fixture"}});
   assert.equal(body.action,"send");assert.equal(body.revision,thread.revision);
   let message={id:"reply-"+thread.revision,role:"assistant",content:"Refined "+body.text};
   if(body.text==="Send hello"){
     message={...message,content:"Telegram confirmed.",action:{kind:thread.kind,state:"sent",operationId:"operation-1",messageId:42}};
   }else if(body.text==="Write a post about testing and publish it"){
     message={...message,content:"Telegram confirmed.",action:{kind:thread.kind,state:"sent",operationId:"operation-2",messageId:43}};
   }else if(body.text==="Publish poll: choose a color; red; blue"){
     message={...message,content:"Poll published.",action:{kind:"poll",state:"published",operationId:"operation-3",pollId:"real-fake-poll"}};
     polls=[{id:"real-fake-poll",kind:"choice",title:"Choose a color",options:["red","blue"],status:"published",result:null,delivery:"optional"}];
   }else if(body.text==="Malformed receipt"){
     message={...message,content:"Published (unverified prose).",action:{kind:thread.kind,state:"sent",operationId:"operation-bad"}};
   }else if(body.text==="Does it work?"){
     message={...message,content:"Verified Telegram private chat."};
   }else if(body.text==="Network ambiguity"){
     return reply({ok:false},503);
   }else if(body.text==="Lost response after delivery"){
     message={...message,content:"Telegram confirmed.",action:{kind:thread.kind,state:"sent",operationId:"operation-lost",messageId:59}};
     thread={...thread,revision:thread.revision+2,messages:[...thread.messages,{id:"user-"+thread.revision,role:"user",content:body.text},message]};
     threads.set(thread.kind,thread);return reply({ok:false},503);
   }else if(body.text==="Prepare a theme poll"){
     message={...message,content:"A draft for your review.",proposal:{type:"poll",delivery:"optional",kind:"choice",title:"Choose a theme",options:["Light","Dark"]}};
   }else if(thread.kind!=="poll"){
     message={...message,proposal:{type:"telegram",kind:thread.kind,text:"Refined "+body.text}};
   }
   thread={...thread,revision:thread.revision+1,messages:[...thread.messages,{id:"user-"+thread.revision,role:"user",content:body.text},message]};threads.set(thread.kind,thread);return reply({ok:true,thread});
  }
  if(url.pathname==="/api/creator/telegram"){
   assert.equal(req.method(),"GET");const idea=url.searchParams.get("kind")==="idea";
   return reply({available:true,destinationLabel:idea?"Owner":"Channel",destinationType:idea?"private":"channel",verification:idea?"private_chat_verified":"channel_posting_verified"});
  }
  if(url.pathname==="/api/creator/polls"){
   if(!body)return reply({ok:true,polls});
   if(body.action==="draft"){polls=[{id:"fixture-poll",kind:body.kind,title:body.title,options:body.options,status:"draft",result:null,delivery:body.delivery}];return reply({ok:true,poll:polls[0]});}
   if(body.action==="publish"){assert.equal(body.confirmed,true);assert.deepEqual(body.expected,{delivery:"optional",kind:"choice",title:"Choose a theme",options:["Light","Dark"]});polls=[{...polls[0],status:"published"}];return reply({ok:true,poll:polls[0]});}
   if(body.action==="close"){assert.equal(body.confirmed,true);polls=[{...polls[0],status:"closed",result:{voted:10,skipped:2,choices:[{label:"Light",count:6,percent:60},{label:"Dark",count:4,percent:40}],summary:null,suppressed:false}}];return reply({ok:true,poll:polls[0]});}
  }
  throw Error("Unexpected request");
 });
 const page=await ctx.newPage();await page.goto(origin+"/tests/browser/fixtures/creator-chats.html"+(member?"?member":""));
 return {page,calls,threads};
}
test("ordinary account does not mount creator lanes or call creator conversation endpoints",async t=>{
 const {page,calls}=await fixture(t,true,true);
 await page.getByText("Cabinet access is not verified.").waitFor();assert.equal(await page.getByRole("tab").count(),0);assert.deepEqual(calls,[]);
});
for(const mobile of [true,false])test("real CreatorChats "+(mobile?"mobile":"desktop")+": three private lanes, explicit draft review, exact poll consent",async t=>{
 const {page,calls,threads}=await fixture(t,mobile);await page.getByRole("tab").first().waitFor();assert.equal(await page.getByRole("tab").count(),3);
 await page.getByRole("textbox",{name:"Write a message…"}).fill("New project idea");
 await page.getByRole("button",{name:"Run command",exact:true}).click();
 await page.getByRole("region",{name:"Latest result"}).getByText("Refined New project idea",{exact:true}).waitFor();assert.equal(threads.get("post").messages.length,0);
 const draft=page.getByRole("textbox",{name:"Draft",exact:true});assert.equal(await draft.inputValue(),"Refined New project idea");assert.equal(calls.filter(x=>x.body?.action==="saveDraft").length,0);
 await draft.fill("Reviewed idea text");await page.getByRole("button",{name:"Save and review"}).click();await page.waitForFunction(()=>document.querySelector("#fixture-review")?.textContent?.includes("11111111"));
 assert.equal(calls.filter(x=>x.body?.action==="saveDraft").length,1);assert.equal(calls.find(x=>x.body?.action==="saveDraft").body.text,"Reviewed idea text");
 await page.getByRole("tab",{name:"Channel",exact:true}).click();await page.getByRole("textbox",{name:"Write a message…"}).waitFor();assert.equal(await page.locator("#creator-panel-idea").isVisible(),false);
 await page.getByRole("tab",{name:"Polls",exact:true}).click();await page.getByRole("button",{name:"Create or edit manually"}).click();await page.getByRole("textbox",{name:"Question",exact:true}).fill("Choose a theme");await page.getByRole("textbox",{name:"Option 1",exact:true}).fill("Light");await page.getByRole("textbox",{name:"Option 2",exact:true}).fill("Dark");
 await page.getByRole("button",{name:"Save draft",exact:true}).click();
 const check=page.getByRole("alertdialog");await check.waitFor();assert.match(await check.innerText(),/Choose a theme/);assert.equal(calls.filter(x=>x.body?.action==="publish").length,0);await check.getByRole("button",{name:"Confirm",exact:true}).click();await page.getByRole("button",{name:"Close",exact:true}).click();
 assert.equal(calls.filter(x=>x.body?.action==="close").length,0);await page.getByRole("alertdialog").getByRole("button",{name:"Confirm",exact:true}).click();await page.getByText("60%",{exact:true}).waitFor();
 await page.evaluate(()=>window.switchCreatorChatFixtureOwner("different-owner"));await page.getByText("Cabinet access is not verified.").waitFor();assert.equal(await page.getByRole("tab").count(),0);
});

test("explicit literal and generated commands display only server receipts, without client-side publication calls",async t=>{
 const {page,calls}=await fixture(t,true);
 const issue=async text=>{
   await page.getByRole("textbox",{name:"Write a message…"}).fill(text);
   await page.getByRole("button",{name:"Run command",exact:true}).click();
 };
 await issue("Send hello");
 const privateLane=page.locator("#creator-panel-idea");
 await privateLane.locator('[data-creator-action="sent"]').getByText("42",{exact:true}).waitFor();
 assert.equal(calls.filter(x=>x.body?.action==="send").length,1);
 assert.equal(calls.filter(x=>x.body?.action==="publish"||x.body?.action==="saveDraft").length,0);
 assert.equal(await privateLane.getByRole("textbox",{name:"Write a message…"}).inputValue(),"");
 await issue("Do not send this message");
 await privateLane.locator("[data-creator-draft]").waitFor();
 assert.equal(await privateLane.locator('[data-creator-action="sent"]').count(),0);
 await issue('Quote: "Send hello"');
 await privateLane.getByRole("textbox",{name:"Draft",exact:true}).waitFor();
 assert.equal(calls.filter(x=>x.body?.action==="publish"||x.body?.action==="saveDraft").length,0);
 await privateLane.getByRole("button",{name:"Check status",exact:true}).click();
 await privateLane.getByText("Verified Telegram private chat.",{exact:true}).waitFor();
 assert.equal(calls.filter(x=>x.body?.action==="send").at(-1).body.text,"Does it work?");
 await page.getByRole("tab",{name:"Channel",exact:true}).click();
 await issue("Write a post about testing and publish it");
 await page.locator("#creator-panel-post").locator('[data-creator-action="sent"]').getByText("43",{exact:true}).waitFor();
 await page.getByRole("tab",{name:"Polls",exact:true}).click();
 await issue("Publish poll: choose a color; red; blue");
 await page.locator("#creator-panel-poll").locator('[data-creator-action="published"]').getByText("real-fake-poll",{exact:true}).waitFor();
 assert.equal(calls.filter(x=>x.body?.action==="publish"||x.body?.action==="saveDraft"||x.body?.action==="draft").length,0);
});
test("malformed receipt fails closed; failed command requires readback and cannot auto-resubmit",async t=>{
 const {page,calls}=await fixture(t,true);
 const lane=page.locator("#creator-panel-idea");
 const textbox=lane.getByRole("textbox",{name:"Write a message…"}),send=lane.getByRole("button",{name:"Run command",exact:true});
 await textbox.fill("Malformed receipt");await send.click();
 await lane.locator('[data-creator-action="unconfirmed"]').waitFor();
 assert.equal(await lane.getByText("Published (unverified prose).",{exact:true}).count(),0);
 await textbox.fill("Network ambiguity");await send.click();
 await lane.getByText("The command outcome is unknown.",{exact:false}).waitFor();
 assert.ok(await send.isDisabled());
 assert.equal(calls.filter(x=>x.body?.text==="Network ambiguity").length,1);
 const first=calls.find(x=>x.body?.text==="Network ambiguity").body;assert.match(first.requestId,/^[0-9a-f-]{36}$/);
 await lane.getByRole("button",{name:"Refresh",exact:true}).first().click();
 await send.click();
 await lane.getByText("The command outcome is unknown.",{exact:false}).waitFor();
 const attempts=calls.filter(x=>x.body?.text==="Network ambiguity").map(x=>x.body);
 assert.equal(attempts.length,2);assert.equal(attempts[1].requestId,first.requestId);assert.equal(attempts[1].revision,first.revision);
 assert.equal(calls.filter(x=>x.body?.action==="publish").length,0);
});

test("structured poll proposal opens an editable draft without publishing, then uses manual consent",async t=>{
 const {page,calls}=await fixture(t,true);
 await page.getByRole("tab",{name:"Polls",exact:true}).click();
 const lane=page.locator("#creator-panel-poll");
 await lane.getByRole("textbox",{name:"Write a message…"}).fill("Prepare a theme poll");
 await lane.getByRole("button",{name:"Run command",exact:true}).click();
 const draft=lane.locator("[data-creator-poll-draft]");await draft.waitFor();
 assert.equal(await draft.getByRole("textbox",{name:"Question",exact:true}).inputValue(),"Choose a theme");
 assert.equal(await draft.getByRole("textbox",{name:"Option 1",exact:true}).inputValue(),"Light");
 assert.equal(calls.filter(x=>x.body?.action==="draft"||x.body?.action==="publish").length,0);
 await draft.getByRole("button",{name:"Save draft",exact:true}).click();
 const confirmation=lane.getByRole("alertdialog");await confirmation.waitFor();
 assert.equal(calls.filter(x=>x.body?.action==="publish").length,0);
 await confirmation.getByRole("button",{name:"Confirm",exact:true}).click();
 await lane.getByText("Published",{exact:false}).first().waitFor();
 assert.equal(calls.filter(x=>x.body?.action==="publish").length,1);
});
test("lost response after durable delivery restores the receipt instead of repeating the command",async t=>{
 const {page,calls}=await fixture(t,true);
 const lane=page.locator("#creator-panel-idea"),input=lane.getByRole("textbox",{name:"Write a message…"});
 await input.fill("Lost response after delivery");
 await lane.getByRole("button",{name:"Run command",exact:true}).click();
 await lane.locator('[data-creator-action="sent"]').getByText("59",{exact:true}).waitFor();
 assert.equal(await input.inputValue(),"");
 assert.equal(calls.filter(x=>x.body?.text==="Lost response after delivery").length,1);
 assert.equal(calls.filter(x=>x.body?.action==="publish").length,0);
});
