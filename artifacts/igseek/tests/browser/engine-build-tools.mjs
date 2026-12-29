import assert from "node:assert/strict";
import {test,before,after} from "node:test";
import {readFile} from "node:fs/promises";
import {chromium} from "playwright-core";
import {createServer} from "vite";
import {fileURLToPath} from "node:url";
let origin=process.env.IGSEEK_E2E_ORIGIN,server,browser;
before(async()=>{if(!origin){const root=fileURLToPath(new URL("../../",import.meta.url));server=await createServer({root,configFile:root+"vite.config.ts",logLevel:"error",server:{host:"127.0.0.1",port:0,hmr:false}});await server.listen();origin="http://127.0.0.1:"+server.httpServer.address().port;}browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"]});});
after(async()=>{await browser?.close();await server?.close();});
const sse=(text,github=false)=>({headers:{"content-type":"text/event-stream",...(github?{"x-igseek-github":"1"}:{})},body:"event: delta\ndata: "+JSON.stringify(text)+"\n\nevent: done\ndata: 1\n\n"});
async function fixture(t,mobile,handler){
 const ctx=await browser.newContext({viewport:mobile?{width:393,height:852}:{width:1280,height:800},serviceWorkers:"block"});t.after(()=>ctx.close());
 await ctx.addInitScript(()=>{localStorage.setItem("igseek:local_user",JSON.stringify({uid:"engine_fixture",email:"qa@example.invalid",displayName:"QA",token:"fixture"}));localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:has_logged_in","1");localStorage.setItem("igseek:lang","en");});
 await ctx.route("**/*",route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();if(url.pathname==="/api/chat")return handler(route);if(url.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});return route.continue();});
 const page=await ctx.newPage();page.setDefaultTimeout(20000);await page.goto(origin+"/app?tab=engine",{waitUntil:"domcontentloaded",timeout:60000});return page;
}
const file=(path,content)=>"Generated project fixture:\n```file:"+path+"\n"+content+"\n```";
for(const mobile of [false,true]) test("Engine "+(mobile?"mobile":"desktop")+": local tools, downloads, docs read-only",{timeout:60000},async t=>{
 const calls=[];const page=await fixture(t,mobile,route=>{calls.push(route.request().postDataJSON());return route.fulfill(sse(file("docs-must-not-be-written.ts","export type Demo = boolean;"),true));});
 const tools=page.getByRole("button",{name:"Tools · Engine",exact:true});await tools.click();let dialog=page.getByRole("dialog");
 await dialog.getByLabel("JSON sample → TypeScript").fill('[{"ok":true,"key":"sample-local-only"},{"ok":null}]');await dialog.getByText("Infer type",{exact:true}).click();assert.match(await dialog.locator("pre").innerText(),/"key"\?: string/);
 const event=page.waitForEvent("download");await dialog.getByRole("button",{name:"Download .d.ts"}).click();const d=await event;assert.equal(d.suggestedFilename(),"sample-payload.d.ts");assert.doesNotMatch(await readFile(await d.path(),"utf8"),/sample-local-only/);
 await dialog.getByRole("button",{name:"Interface",exact:true}).click();await dialog.getByLabel("Text",{exact:true}).fill("#fff");await dialog.getByLabel("Background").fill("#000");await dialog.getByRole("button",{name:"Check",exact:true}).click();assert.match(await dialog.getByRole("status").innerText(),/21.000:1/);
 await dialog.getByRole("button",{name:"Convert",exact:true}).click();assert.match(await dialog.locator("output").innerText(),/0.18 s/);assert.equal(calls.length,0);
 await dialog.getByRole("button",{name:"Code",exact:true}).click();await dialog.getByRole("textbox",{name:"Documentation search"}).fill("GitHub Actions");await dialog.getByRole("button",{name:"Prepare search"}).click();
 const draft=page.locator(".ig-engine-start form textarea");assert.equal(await draft.inputValue(),"Search the web for documentation: GitHub Actions");assert.equal(calls.length,0);await draft.press("Enter");
 const editor=page.locator(".ig-engine-editor");await editor.waitFor();await page.getByText("Generated project fixture:",{exact:false}).first().waitFor();await editor.getByRole("button",{name:/^Files \(\d+\)$/}).click();assert.equal(await page.getByRole("button",{name:"docs-must-not-be-written.ts",exact:true}).count(),0);
 assert.equal(calls.length,1);assert.equal(calls[0].workspace,"engine");assert.deepEqual(calls[0].libraryFiles,[]);assert.doesNotMatch(JSON.stringify(calls),/sample-local-only/);
});
for(const docs of [true,false])test("Engine "+(docs?"docs lookup":"generation")+" keeps project A and B files separate",{timeout:60000},async t=>{
 const heldPrompt=docs?"Search the web for documentation: React useId":"Add one more component to project A";let release,entered;
 const gate=new Promise(resolve=>{release=resolve;}),held=new Promise(resolve=>{entered=resolve;});t.after(()=>release());
 const page=await fixture(t,false,async route=>{
 const userPrompt=route.request().postDataJSON().messages.filter(m=>m.role==="user").at(-1)?.content;
 if(userPrompt==="Build fixture project A")return route.fulfill(sse(file("only-a.ts","export const a = 'PROJECT_A_ONLY';")));
 if(userPrompt==="Build fixture project B")return route.fulfill(sse(file("only-b.ts","export const b = 'PROJECT_B_ONLY';")));
 if(userPrompt===heldPrompt){entered();await gate;return route.fulfill(sse(file("late-a.ts","export const late = 'A_RESULT';")));}throw Error("Unexpected Engine request");
 });
 const submit=async(selector,value)=>{const composer=page.locator(selector);await composer.fill(value);await composer.press("Enter");};
 const editor=page.locator(".ig-engine-editor");
 const snapshots=()=>page.evaluate(()=>Object.fromEntries(Object.keys(localStorage).filter(key=>key.startsWith("igseek:engine_proj_")).map(key=>[key,JSON.parse(localStorage.getItem(key))])));
 const waitFor=marker=>page.waitForFunction(marker=>Object.keys(localStorage).filter(key=>key.startsWith("igseek:engine_proj_")).some(key=>localStorage.getItem(key).includes(marker)),marker);
 await submit(".ig-engine-start form textarea","Build fixture project A");await waitFor("PROJECT_A_ONLY");await editor.waitFor();
 const projectA=Object.entries(await snapshots()).find(([,v])=>v.files?.["only-a.ts"])?.[0];assert.ok(projectA);
 await submit(".ig-engine-editor textarea",heldPrompt);await held;await editor.getByRole("button",{name:"New chat",exact:true}).click();
 await submit(".ig-engine-start form textarea","Build fixture project B");await waitFor("PROJECT_B_ONLY");
 const projectB=Object.entries(await snapshots()).find(([key,v])=>key!==projectA&&v.files?.["only-b.ts"])?.[0];assert.ok(projectB);
 const before=await snapshots();assert.equal(before[projectB].files["only-a.ts"],undefined);
 release();await page.waitForFunction(({key,prompt})=>JSON.parse(localStorage.getItem(key))?.chatMessages?.some((m,i,items)=>m.role==="assistant"&&items[i-1]?.content===prompt),{key:projectA,prompt:heldPrompt});
 const after=await snapshots();assert.equal(after[projectA].files["only-a.ts"],before[projectA].files["only-a.ts"]);assert.equal(after[projectA].files["only-b.ts"],undefined);assert.equal(Boolean(after[projectA].files["late-a.ts"]),!docs);assert.deepEqual(after[projectB].files,before[projectB].files);
 await editor.getByRole("button",{name:/^Files \(\d+\)$/}).click();assert.equal(await page.getByRole("button",{name:"only-b.ts",exact:true}).count(),1);assert.equal(await page.getByRole("button",{name:"only-a.ts",exact:true}).count(),0);
});
