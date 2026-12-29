// Real editor, hook and CSS in Chromium. Replace only the Firebase identity transport and
// /api/creator/me. No production service receives data. Device-local scope is exercised.
import {before,after,test} from "node:test";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import {chromium,devices} from "playwright-core";
const root=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,base;
const fakeAuth=String.raw`
const listeners=new Set();
export const auth={currentUser:null};
const user=uid=>uid?{uid,isAnonymous:false,getIdToken:async()=>uid}:null;
export function onAuthStateChanged(_,listener){listeners.add(listener);queueMicrotask(()=>listener(auth.currentUser));return()=>listeners.delete(listener);}
window.fixtureUser=uid=>{auth.currentUser=user(uid);listeners.forEach(f=>f(auth.currentUser));};
`;
const entry=String.raw`
import React,{useEffect,useState} from "react";import {createRoot} from "react-dom/client";
import {CreatorCustomization,CreatorPersonalizationContext,useVerifiedCreatorPersonalization} from "/src/components/creator/CreatorCustomization";
function Fixture(){
 const [ownerId,setOwner]=useState(null);
 useEffect(()=>{window.changeOwner=uid=>{window.fixtureUser(uid);setOwner(uid);};},[]);
 const personal=useVerifiedCreatorPersonalization(ownerId);
 return React.createElement(CreatorPersonalizationContext.Provider,{value:personal},
   React.createElement("main",{className:"seek-root",style:{fontFamily:"var(--ig-ui-font,system-ui)",background:"var(--ig-ui-bg,#fff)",minHeight:"100vh"}},
    React.createElement(CreatorCustomization,{ownerId:ownerId||"",capabilities:["creator:customization"]})));
}
createRoot(document.getElementById("root")).render(React.createElement(Fixture));
`;
before(async()=>{
 const plugin={name:"creator-test-only",enforce:"pre",resolveId(id){if(id==="@/lib/firebase"||id.endsWith("/src/lib/firebase")||id.endsWith("/src/lib/firebase.ts"))return "\0fixture-auth";if(id==="/fixture-entry.tsx")return "\0fixture-entry.tsx";},load(id){if(id==="\0fixture-auth")return fakeAuth;if(id==="\0fixture-entry.tsx")return entry;},configureServer(server){server.middlewares.use((req,res,next)=>{if(req.url==="/fixture"){res.setHeader("Content-Type","text/html");res.end('<!doctype html><html class="light"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font:16px sans-serif}main{max-width:640px;margin:auto;padding:12px;box-sizing:border-box}section{overflow-wrap:anywhere}button,input,select{max-width:100%;}</style></head><body><div id="root"></div><script type="module" src="/fixture-entry.tsx"></script></body></html>');}else next();});}};
 server=await createServer({root,configFile:root+"vite.config.ts",plugins:[plugin],logLevel:"error",server:{host:"127.0.0.1",port:0,hmr:false}});
 await server.listen();base="http://127.0.0.1:"+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:["--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--disable-background-networking","--renderer-process-limit=2"]});
});
after(async()=>{await browser?.close();await server?.close();});
for(const mobile of [false,true])test(mobile?"mobile Russian, verified local permissions":"desktop English, verified local permissions",{timeout:90000},async t=>{
 const context=await browser.newContext({...(mobile?{...devices["Pixel 7"],deviceScaleFactor:1}:{viewport:{width:1250,height:800}}),serviceWorkers:"block"}); t.after(()=>context.close());
 await context.addInitScript(lang=>localStorage.setItem("igseek:lang",lang),mobile?"ru":"en");
 let requests=0,revoked=false;
 await context.route("**/*",route=>{
   const url=new URL(route.request().url());if(url.origin!==base)return route.abort();
   if(url.pathname==="/api/creator/me"){requests++;const role=route.request().headers().authorization==="Bearer cofounder-test"&&!revoked?"cofounder":"member";return route.fulfill({json:{role,capabilities:role==="cofounder"?["creator:customization"]:[]}});}
   if(url.pathname.startsWith("/api/"))throw Error("Unexpected API call: "+url.pathname);
   return route.continue();
 });
 const page=await context.newPage();await page.goto(base+"/fixture");await page.waitForFunction(()=>typeof window.changeOwner==="function");
 const editor=page.getByTestId("creator-personalization");
 await page.evaluate(()=>window.changeOwner("member-test"));await page.waitForTimeout(300);assert.equal(await editor.count(),0);
 await page.evaluate(()=>window.changeOwner("cofounder-test"));await editor.waitFor();
 const accent=page.locator("#creator-accent");await accent.evaluate(e=>{e.value="#1263ab";e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));});
 const select=editor.locator("select");await select.selectOption("serif");
 const checkbox=editor.getByRole("checkbox").first();await checkbox.check();
 await editor.getByRole("button",{name:new RegExp(mobile?"Выше:":"Move up:")}).nth(1).click();
 const png=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=12;c.height=12;const x=c.getContext("2d");x.fillStyle="#aabbcc";x.fillRect(0,0,12,12);return c.toDataURL("image/png").split(",")[1];});
 for(const kind of ["wallpaper","avatar"]){await editor.locator("#creator-"+kind).setInputFiles({name:"image.png",mimeType:"image/png",buffer:Buffer.from(png,"base64")});await editor.locator('img[src^="data:image/jpeg"]').first().waitFor();}
 await editor.getByRole("button",{name:mobile?"Применить на устройстве":"Apply locally"}).click();
 const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem("igseek:creator-appearance:v1:cofounder-test")));
 assert.equal(stored.font,"serif");assert.deepEqual(stored.shortcuts,["engine"]);assert.equal(stored.order[0],"assistant");assert.match(stored.avatar,/^data:image\/jpeg;base64,/);assert.match(stored.wallpaper,/^data:image\/jpeg;base64,/);
 assert.equal(await page.locator("html").getAttribute("data-creator-font"),"");assert.equal(await page.locator("html").getAttribute("data-creator-wallpaper"),"");
 const box=await editor.boundingBox();assert.ok(box.width>100&&box.x>=0&&box.x+box.width<=page.viewportSize().width+1);
 await page.evaluate(()=>window.changeOwner("member-test"));await editor.waitFor({state:"detached"});
 assert.equal(await page.locator("html").getAttribute("data-creator-font"),null);assert.equal(await page.locator("html").getAttribute("data-creator-wallpaper"),null);
 assert.equal(await page.evaluate(()=>localStorage.getItem("igseek:creator-appearance:v1:member-test")),null);
 await page.evaluate(()=>window.changeOwner("cofounder-test"));await editor.waitFor();assert.equal(await editor.locator("select").inputValue(),"serif");
 // Reset is a local draft and becomes effective only when explicitly applied.
 await editor.getByRole("button",{name:mobile?"Сбросить черновик":"Reset draft"}).click();await editor.getByRole("button",{name:mobile?"Применить на устройстве":"Apply locally"}).click();
 assert.equal(await page.locator("html").getAttribute("data-creator-font"),null);
 assert.equal(await page.locator("html").getAttribute("data-creator-wallpaper"),null);
 revoked=true;await page.evaluate(()=>window.dispatchEvent(new Event("focus")));await editor.waitFor({state:"detached"});
 assert.ok(requests>=5);
});
