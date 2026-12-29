import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {fileURLToPath} from "node:url";
import {mkdir} from "node:fs/promises";
import path from "node:path";
import {chromium} from "playwright-core";
import {preview} from "vite";
import {selectWelcomeSuggestions} from "../../src/lib/welcome-suggestions.ts";

const root=fileURLToPath(new URL("../../",import.meta.url));
let browser,server,origin;
before(async()=>{
  origin=process.env.IGSEEK_TEST_ORIGIN;
  if(!origin){
    server=await preview({root,configFile:root+"vite.config.ts",logLevel:"error",build:{outDir:root+"dist/public"},
      preview:{host:"127.0.0.1",port:0,strictPort:false}});
    origin="http://127.0.0.1:"+server.httpServer.address().port;
  }
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--disable-gpu","--disable-dev-shm-usage"]});
});
after(async()=>{await browser?.close();await server?.close();});

// Enumerate combinations using the public deterministic selector, then enter
// the normal authenticated fixture once per chosen seed. No alternate UI.
const rows=Array.from({length:500},(_,i)=>({seed:i/500,ideas:selectWelcomeSuggestions([],"en",i/500)}));
const all=new Map(rows.flatMap(r=>r.ideas.map(i=>[i.id,i])));
assert.equal(all.size,24);
const remaining=new Set(all.keys()), seeds=[];
while(remaining.size){
  const best=rows.reduce((a,b)=>a.ideas.filter(i=>remaining.has(i.id)).length>=b.ideas.filter(i=>remaining.has(i.id)).length?a:b);
  seeds.push(best.seed);
  best.ideas.forEach(i=>remaining.delete(i.id));
}
const output=process.env.IGSEEK_VISUAL_DIR;
for(const [theme,lang,accent,width,height] of [
  ["dark","ru","default",360,800],["light","ar","purple",390,844],
]) test(`all 24 mounted illustration IDs: ${theme}/${accent}/${lang}`,async t=>{
  const ctx=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2,
    reducedMotion:"reduce",serviceWorkers:"block"});t.after(()=>ctx.close());
  let modelCalls=0;
  await ctx.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/chat")modelCalls++;
    return url.pathname.startsWith("/api/")?route.fulfill({json:{ok:true,items:[],messages:[],data:{}}}):route.continue();
  });
  const seen=new Set(), shapes=new Set(), palettes=new Map();
  let geometry;
  for(const seed of seeds){
    const page=await ctx.newPage();page.setDefaultTimeout(10000);
    await page.addInitScript(({theme,lang,accent,seed})=>{
      const uid="local_welcome_vector";
      localStorage.setItem("igseek:local_user",JSON.stringify({uid,email:"motion@example.invalid",displayName:"Vector",token:"fixture"}));
      localStorage.setItem("igseek:new-chat-layout:" + uid, "old");
      for(const [k,v] of [["clean_slate_v6","1"],["has_logged_in","1"],["lang",lang],["theme",theme],["accent",accent]])
        localStorage.setItem("igseek:"+k,v);
      sessionStorage.removeItem("igseek:welcome-last:"+uid);
      Math.random=()=>seed;
    },{theme,lang,accent,seed});
    const errors=[];page.on("pageerror",error=>errors.push(error.message));
    await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
    const deck=page.locator('.ig-welcome-deck[data-history-ready="true"]');
    await deck.waitFor();
    const icon=deck.locator(".ig-welcome-illustration"), next=deck.locator(".ig-welcome-next");
    const pick=deck.locator(".ig-welcome-pick");
    for(let i=0;i<3;i++){
      const id=await icon.getAttribute("data-idea");
      assert.ok(all.has(id),id);seen.add(id);
      assert.equal(await icon.getAttribute("data-topic"),all.get(id).topic);
      assert.equal(await icon.getAttribute("aria-hidden"),"true");
      assert.equal(await icon.getAttribute("focusable"),"false");
      assert.equal(await icon.locator("text,image,foreignObject").count(),0);
      assert.match(await pick.getAttribute("aria-label"),/./);
      const info=await icon.evaluate(e=>{
        const c=getComputedStyle(e), r=e.getBoundingClientRect();
        const stops=[...e.querySelectorAll("stop")].map(s=>getComputedStyle(s).stopColor);
        const signatures=[...e.children].filter(c=>c.tagName!=="defs").map(c=>c.outerHTML.replace(/url\(#[^)]+\)/g,"url(#gradient)")).join("");
        const b=e.getBBox();
        return {size:[r.width,r.height],em:parseFloat(c.fontSize),topic:e.dataset.topic,palette:stops,
          shapeSignature:signatures,validBounds:b.x>=0&&b.y>=0&&b.x+b.width<=40.01&&b.y+b.height<=40.01,
          links:[...e.querySelectorAll("*")].flatMap(c=>["fill","stroke"].map(a=>c.getAttribute(a))).filter(v=>v?.startsWith("url("))
            .every(v=>!!e.querySelector(`[id="${v.slice(5,-1)}"]`))};
      });
      assert.ok(info.size.every(d=>Math.abs(d-info.em)<.05));
      assert.ok(info.validBounds,id+" exceeds viewBox");assert.ok(info.links,id+" broken local gradient link");
      assert.equal(new Set(info.palette).size,4,"Material gradients must resolve");
      shapes.add(info.shapeSignature);palettes.set(info.topic,info.palette.join("/"));
      assert.ok(await deck.evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1;}));
      if(output){
        await mkdir(output,{recursive:true});
        await icon.screenshot({path:path.join(output,`${theme}-${id}.png`),animations:"disabled"});
        if(!geometry){await page.screenshot({path:path.join(output,`${theme}-whole.png`),animations:"disabled"});}
      }
      if(!geometry){
        // Check an icon swap cannot remount the pick button, and verify generic
        // controls stay at the same positions and dimensions.
        geometry=await page.evaluate(()=>[".seek-signal",".seek-head","form.seek-compose",".ig-welcome-next"]
          .map(s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.x,r.y,r.width,r.height];}));
        await next.focus();
        await next.press("ArrowRight");assert.ok(await next.evaluate(e=>e===document.activeElement));
        await next.press("ArrowLeft");
        assert.deepEqual(await page.evaluate(()=>[".seek-signal",".seek-head","form.seek-compose",".ig-welcome-next"]
          .map(s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.x,r.y,r.width,r.height];})),geometry);
        await page.evaluate(()=>document.documentElement.style.fontSize="200%");
        await page.waitForFunction(()=>{
          const e=document.querySelector(".ig-welcome-illustration");
          return !!e && e.getBoundingClientRect().width>=parseFloat(getComputedStyle(document.documentElement).fontSize)*1.7-.1;
        });
        const zoom=await icon.evaluate(e=>{const r=e.getBoundingClientRect();return {w:r.width,h:r.height,em:parseFloat(getComputedStyle(e).fontSize),root:parseFloat(getComputedStyle(document.documentElement).fontSize)};});
        assert.ok(zoom.w>=zoom.root*1.7-.1&&zoom.h>=zoom.root*1.7-.1,JSON.stringify(zoom));
        assert.ok(await deck.evaluate(e=>e.getBoundingClientRect().right<=innerWidth+1));
        await page.evaluate(()=>document.documentElement.style.fontSize="");
      }
      await next.click();
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
  assert.equal(seen.size,24);assert.equal(shapes.size,24);assert.equal(palettes.size,8);
  assert.equal(new Set(palettes.values()).size,8);
  assert.equal(modelCalls,0);
});
