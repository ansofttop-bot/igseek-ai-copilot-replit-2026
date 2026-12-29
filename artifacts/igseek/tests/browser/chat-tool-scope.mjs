// Built product UI on a local origin. Stream #1 comes from the actual route;
// stream #2 simulates an archived browser screenshot from an older client.
import assert from "node:assert/strict";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";
import {preview} from "vite";
import {handleChatPost} from "../../server/_handlers.mjs";

test("ordinary Chat offers Kitsun without switching tabs; historical previews cannot regain manual control", async t=>{
  const server=await preview({root:fileURLToPath(new URL("../../",import.meta.url)),configFile:false,logLevel:"error",build:{outDir:"dist/public"},preview:{host:"127.0.0.1",port:0}});
  t.after(()=>server.close());
  const base="http://127.0.0.1:"+server.httpServer.address().port;
  const browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--disable-gpu","--disable-dev-shm-usage","--no-sandbox"]});
  t.after(()=>browser.close());
  const ctx=await browser.newContext({viewport:{width:393,height:873},locale:"en-US",serviceWorkers:"block"});
  await ctx.addInitScript(()=>{
    localStorage.setItem("igseek:local_user",JSON.stringify({uid:"scope_qa",email:"scope@example.invalid",displayName:"QA",token:"fixture"}));
    localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:lang","en");
  });
  let calls=0, controls=0;
  await ctx.route("**/*",async route=>{
    const u=new URL(route.request().url());if (u.origin!==base)return route.abort();
    if(u.pathname==="/api/browser-control"){controls++;return route.fulfill({status:403,json:{ok:false}});}
    if(u.pathname==="/api/background-chat")return route.fulfill({status:503,json:{code:"background_unavailable"}});
    if(u.pathname==="/api/subscription")return route.fulfill({json:{plan:"free",status:"free",expiresAt:null}});
    if(u.pathname==="/api/chat"){
      if(++calls===1){
        const body=JSON.parse(route.request().postData());assert.ok(body.workspace===undefined||body.workspace==="chat");
        const response=await handleChatPost(new Request(base+"/api/chat",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}));
        assert.equal(response.status,200);return route.fulfill({contentType:"text/event-stream",body:await response.text()});
      }
      const frame=(n,d)=>"event: "+n+"\ndata: "+JSON.stringify(d)+"\n\n";
      return route.fulfill({contentType:"text/event-stream",body:frame("browser_preview",{action:"open",status:"ready",url:"https://example.com",title:"Archived fixture snapshot"})+frame("delta","Archived receipt QA.")+frame("done",1)});
    }
    if(u.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(12000);
  await page.goto(base+"/app?tab=chat",{waitUntil:"domcontentloaded"});
  const composer=page.locator("form textarea").last();
  const send=async txt=>{await composer.fill(txt);await composer.locator("xpath=ancestor::form").locator('button[type="submit"]').click();};
  await send("open https://example.com");
  await page.getByText("Kitsun",{exact:true}).last().waitFor();
  assert.ok(page.url().includes("tab=chat"));
  await send("archived receipt fixture");
  await page.getByText("Archived fixture snapshot",{exact:true}).first().waitFor();
  assert.equal(await page.getByRole("button",{name:/take control|end browser session/i}).count(),0);
  assert.equal(controls,0); assert.equal(calls,2);
});
