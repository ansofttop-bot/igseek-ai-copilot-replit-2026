// Download through ordinary Chat's actual message cards. Only the SSE source is a fixture.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {after,before,test} from "node:test";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
const {chromium}=createRequire(import.meta.url)("playwright");
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin;
before(async()=>{
  server=await createServer({root,configFile:root+"vite.config.ts",logLevel:"error",server:{host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
  await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async()=>{await browser?.close();await server?.close();});
test("mobile ordinary Chat: inline document and JPEG keep correct filename and bytes",async t=>{
  const ctx=await browser.newContext({locale:"en-US",reducedMotion:"reduce",viewport:{width:393,height:852},hasTouch:true,isMobile:true,serviceWorkers:"block"});
  t.after(()=>ctx.close());
  await ctx.addInitScript(()=>{localStorage.setItem("igseek:local_user",JSON.stringify({uid:"local_cards",email:"cards@example.invalid",displayName:"Cards",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang","en");});
  const page=await ctx.newPage(), errors=[];
  page.on("pageerror",err=>errors.push(err.message));
  const image=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=2;c.height=2;return c.toDataURL("image/jpeg");});
  const text="Привет, 你好!\n";
  const frame=(name,body)=>"event: "+name+"\ndata: "+JSON.stringify(body)+"\n\n";
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/chat") return route.fulfill({contentType:"text/event-stream",body:
      frame("artifact",{id:"a1",title:"Отчёт.txt",language:"text",content:text})+
      frame("image",{id:"i1",title:"Лиса",prompt:"fixture",dataUrl:image})+frame("delta","Attached.")+frame("done",1)});
    if(url.pathname.startsWith("/api/")) return route.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    return route.continue();
  });
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:90_000});
  const input=page.getByRole("textbox",{name:"Message text",exact:true});
  await input.waitFor({timeout:90_000});await input.fill("Send the fixtures");await page.getByRole("button",{name:"Send",exact:true}).click();
  const buttons=page.getByRole("button",{name:"Download",exact:true});await buttons.nth(1).waitFor({timeout:35_000});
  await page.getByRole("button",{name:"Retry",exact:true}).waitFor({timeout:15_000});
  const expected=new Map([["Отчёт.txt",Buffer.from(text)],["Лиса.jpg",Buffer.from(image.split(",")[1],"base64")]]);
  for(let i=0;i<2;i++){
    const started=page.waitForEvent("download",{timeout:5000}).catch(()=>null);await buttons.nth(i).scrollIntoViewIfNeeded();await buttons.nth(i).tap();const dl=await started;
    assert.ok(dl,"Tapping card "+i+" must initiate a download");
    const chunks=[];for await(const chunk of await dl.createReadStream())chunks.push(chunk);
    assert.deepEqual(Buffer.concat(chunks),expected.get(dl.suggestedFilename()));expected.delete(dl.suggestedFilename());
  }
  assert.equal(expected.size,0);assert.deepEqual(errors,[]);
});
