// The real mobile Chat editor, history, persistence and composer; no credentials or provider requests.
import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {fileURLToPath} from "node:url";
import {createServer,preview} from "vite";
import {chromium} from "playwright-core";
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin=process.env.IGSEEK_E2E_ORIGIN;
before(async()=>{
  if (!origin && process.env.IGSEEK_E2E_DIST) {
    server=await preview({root,configFile:root+"vite.config.ts",build:{outDir:process.env.IGSEEK_E2E_DIST},preview:{host:"127.0.0.1",port:0,strictPort:false}});
    origin="http://127.0.0.1:"+server.httpServer.address().port;
  } else if (!origin) {
    server=await createServer({root,configFile:root+"vite.config.ts",logLevel:"error",server:{host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
    await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  }
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async()=>{await browser?.close();if(server?.close)await server.close();else server?.httpServer.close();});
const now="2026-12-01T10:00:00Z";
const originals=["A first","A answer","B second","B answer","C third","C answer"].map((content,i)=>({id:"m"+i,role:i%2?"assistant":"user",content,position:i,created_at:now}));
async function history(page,title){
  await page.getByRole("button",{name:"Menu",exact:true}).click();
  await page.getByRole("button",{name:title,exact:true}).click({timeout:20000});
}
const read=page=>page.evaluate(()=>JSON.parse(localStorage.getItem("igseek:guest-store")));
test("mobile chat: cancel → refused write → independent branch and normal send → reload original",async t=>{
  const ctx=await browser.newContext({locale:"en-US",reducedMotion:"reduce",viewport:{width:393,height:852},hasTouch:true,isMobile:true,serviceWorkers:"block"});t.after(()=>ctx.close());
  await ctx.addInitScript(({originals,now})=>{
    if(!localStorage.getItem("branch-fixture-initialized")){
      localStorage.setItem("branch-fixture-initialized","1");
      localStorage.setItem("igseek:local_user",JSON.stringify({uid:"guest",email:"guest@example.invalid",displayName:"Guest",token:"fixture"}));
      localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang","en");
      localStorage.setItem("igseek:guest-store",JSON.stringify({chats:[{id:"old",title:"Original story",updated_at:now,is_saved:false,project_id:null}],messages:{old:originals}}));
    }
  },{originals,now});
  let attempts=0,body=null;
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/chat"){attempts++;body=route.request().postDataJSON();return route.fulfill({contentType:"text/event-stream",body:'event: delta\ndata: "Branch answer"\n\nevent: done\ndata: 1\n\n'});}
    if(url.pathname.startsWith("/api/")) return route.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:90000});await history(page,"Original story");
  await page.getByText("C third",{exact:true}).waitFor();const before=await read(page);
  async function edit() {
    const bubble=page.getByText("B second",{exact:true});await bubble.scrollIntoViewIfNeeded();
    const box=await bubble.boundingBox();const cdp=await ctx.newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
      await page.waitForTimeout(650);
      await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    } finally {await cdp.detach();}
    await page.getByRole("button",{name:"Edit",exact:true}).click({timeout:5000});
    const editor=page.locator(".seek-feed textarea");await editor.fill("B revised");
    await page.getByRole("button",{name:"Save & regenerate",exact:true}).click();
    await page.getByRole("alertdialog").waitFor({timeout:5000}).catch(async e=>{console.error("Chat UI on missing choice:",(await page.locator("body").innerText()).slice(-1800),"errors:",errors);throw e;});
  }
  await edit();await page.getByRole("alertdialog").getByRole("button",{name:"Cancel"}).click();
  assert.deepEqual(await read(page),before);
  await edit();await page.evaluate(()=>{
    const next=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){if(key==="igseek:guest-store") throw Error("QuotaExceeded");return next.call(this,key,value);};
    window.__restoreBranchStorage=()=>Storage.prototype.setItem=next;
  });
  await page.getByRole("button",{name:"Continue in a new chat"}).click();await page.getByRole("alertdialog").getByRole("alert").waitFor();
  assert.equal(attempts,0);assert.deepEqual(await read(page),before);
  await page.evaluate(()=>window.__restoreBranchStorage());await page.getByRole("button",{name:"Continue in a new chat"}).click();
  await page.getByRole("alertdialog").waitFor({state:"detached"});
  const input=page.getByRole("textbox",{name:"Message text",exact:true});
  assert.equal(await input.inputValue(),"B revised");assert.equal(attempts,0);
  assert.equal(await page.getByText("C third",{exact:true}).count(),0);
  const saved=await read(page), fork=saved.chats.find(c=>c.id!=="old");assert.ok(fork);
  assert.deepEqual(saved.messages.old,originals);assert.deepEqual(saved.messages[fork.id].map(m=>m.content),["A first","A answer"]);
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await page.getByText("Branch answer",{exact:true}).waitFor();
  assert.equal(attempts,1);assert.match(JSON.stringify(body),/B revised/);assert.doesNotMatch(JSON.stringify(body),/B second|B answer|C third|C answer/);
  await page.reload({waitUntil:"domcontentloaded"});await history(page,"Original story");
  await page.getByText("C third",{exact:true}).waitFor();assert.deepEqual((await read(page)).messages.old,originals);
  await history(page,fork.title);await page.getByText("B revised",{exact:true}).waitFor();
  assert.equal(await page.getByText("B second",{exact:true}).count(),0);
  await page.getByRole("button",{name:"Menu",exact:true}).click();
  await page.getByRole("button",{name:"More · "+fork.title,exact:true}).click();
  await page.getByRole("button",{name:"Delete",exact:true}).last().click();
  const confirm=page.getByRole("button",{name:"Delete",exact:true});await confirm.last().click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem("igseek:guest-store")).chats.length===1);
  assert.deepEqual((await read(page)).messages.old,originals);assert.deepEqual(errors,[]);
});
