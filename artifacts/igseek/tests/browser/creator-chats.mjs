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
   thread={...thread,revision:thread.revision+1,messages:[...thread.messages,{id:"user-"+thread.revision,role:"user",content:body.text},{id:"reply-"+thread.revision,role:"assistant",content:"Refined "+body.text}]};threads.set(thread.kind,thread);return reply({ok:true,thread});
  }
  if(url.pathname==="/api/creator/polls"){
   if(!body)return reply({ok:true,polls});
   if(body.action==="draft"){polls=[{id:"fixture-poll",kind:body.kind,title:body.title,options:body.options,status:"draft",result:null}];return reply({ok:true,poll:polls[0]});}
   if(body.action==="publish"){assert.equal(body.confirmed,true);assert.deepEqual(body.expected,{kind:"choice",title:"Choose a theme",options:["Light","Dark"]});polls=[{...polls[0],status:"published"}];return reply({ok:true,poll:polls[0]});}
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
 const {page,calls,threads}=await fixture(t,mobile);assert.equal(await page.getByRole("tab").count(),3);
 await page.getByRole("textbox",{name:"Write a message…"}).fill("New project idea");
 await page.getByRole("button",{name:"Send",exact:true}).click();
 await page.getByText("Refined New project idea",{exact:true}).waitFor();assert.equal(threads.get("post").messages.length,0);
 await page.getByRole("button",{name:"Use reply"}).click();
 const draft=page.getByRole("textbox",{name:"Draft",exact:true});assert.equal(await draft.inputValue(),"Refined New project idea");assert.equal(calls.filter(x=>x.body?.action==="saveDraft").length,0);
 await draft.fill("Reviewed idea text");await page.getByRole("button",{name:"Save and review"}).click();await page.waitForFunction(()=>document.querySelector("#fixture-review")?.textContent?.includes("11111111"));
 assert.equal(calls.filter(x=>x.body?.action==="saveDraft").length,1);assert.equal(calls.find(x=>x.body?.action==="saveDraft").body.text,"Reviewed idea text");
 await page.getByRole("tab",{name:"Post",exact:true}).click();await page.getByRole("textbox",{name:"Write a message…"}).waitFor();assert.equal(await page.getByText("Refined New project idea",{exact:true}).count(),0);
 await page.getByRole("tab",{name:"Voting",exact:true}).click();await page.getByRole("textbox",{name:"Question",exact:true}).fill("Choose a theme");await page.getByRole("textbox",{name:"Option 1",exact:true}).fill("Light");await page.getByRole("textbox",{name:"Option 2",exact:true}).fill("Dark");
 await page.getByRole("button",{name:"Save draft",exact:true}).click();await page.getByRole("button",{name:"Publish",exact:true}).click();
 const check=page.getByRole("alertdialog");await check.waitFor();assert.match(await check.innerText(),/Choose a theme/);assert.equal(calls.filter(x=>x.body?.action==="publish").length,0);await check.getByRole("button",{name:"Confirm",exact:true}).click();await page.getByRole("button",{name:"Close",exact:true}).click();
 assert.equal(calls.filter(x=>x.body?.action==="close").length,0);await page.getByRole("alertdialog").getByRole("button",{name:"Confirm",exact:true}).click();await page.getByText("60%",{exact:true}).waitFor();
 await page.evaluate(()=>window.switchCreatorChatFixtureOwner("different-owner"));await page.getByText("Cabinet access is not verified.").waitFor();assert.equal(await page.getByRole("tab").count(),0);
});
