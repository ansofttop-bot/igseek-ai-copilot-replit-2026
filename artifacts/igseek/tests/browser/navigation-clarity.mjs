// Built app + isolated local fixture, no real accounts, external APIs, or production writes.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { mkdir } from "node:fs/promises";
import path from "node:path";
const app=fileURLToPath(new URL("../../",import.meta.url));
let server,browser,origin;
before(async()=>{
  server=await preview({root:app,configFile:path.join(app,"vite.config.ts"),preview:{host:"127.0.0.1",port:0,strictPort:false},logLevel:"error"});
  origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking"]});
});
after(async()=>{ await browser?.close(); await server?.close(); });
const colors=(el)=>{
  const rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number);
  const lum=x=>x.map(n=>{const s=n/255; return s<=.04045?s/12.92:((s+.055)/1.055)**2.4}).reduce((a,b,i)=>a+b*[.2126,.7152,.0722][i],0);
  let ancestor=el, bg;
  while(ancestor){ bg=getComputedStyle(ancestor).backgroundColor; if(bg!=="rgba(0, 0, 0, 0)"&&bg!=="transparent")break; ancestor=ancestor.parentElement; }
  const fg=lum(rgb(getComputedStyle(el).color)),back=lum(rgb(bg));
  return (Math.max(fg,back)+.05)/(Math.min(fg,back)+.05);
};
async function fits(el){const b=await el.boundingBox(); assert.ok(b&&b.height>=44, "target height "+b?.height);assert.ok(await el.evaluate(e=>e.scrollWidth<=e.clientWidth+1), "target overflows");}
for(const [width,height,theme] of [[320,660,"light"],[360,800,"dark"],[390,844,"light"],[1280,900,"dark"]]){
 test(`RU sidebar, assistant sheet: ${width}×${height} / ${theme}`,async t=>{
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion:"reduce",serviceWorkers:"block"}); t.after(()=>ctx.close());
  await ctx.addInitScript(theme=>{
    const uid="local_nav_clarity_fixture";
    localStorage.setItem("igseek:local_user",JSON.stringify({uid,email:"nav@example.invalid",displayName:"Пользователь",token:"fixture"}));
    localStorage.setItem("igseek:local_db:chats",JSON.stringify(Array.from({length:10},(_,i)=>({id:"test_nav_"+i,user_id:uid,title:"Тестовый диалог "+i,updated_at:new Date(1760000000000-i*3600000).toISOString(),is_saved:false,project_id:null}))));
    for(const [k,v] of Object.entries({clean_slate_v6:"1",lang:"ru",theme,has_logged_in:"1"}))localStorage.setItem("igseek:"+k,v);
  },theme);
  await ctx.route("**/*",route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();if(u.pathname.startsWith("/api/"))return route.fulfill({json:{ok:true,items:[],data:{},files:[],messages:[]}});return route.continue();});
  const p=await ctx.newPage();p.setDefaultTimeout(9000);
  const errors=[];p.on("pageerror",e=>errors.push(e.message));
  async function go(tab){await p.goto(origin+"/app?tab="+tab,{waitUntil:"domcontentloaded"});await p.locator("main.seek-shell").first().waitFor();await p.locator("#ig-launch").waitFor({state:"detached"});}
  const capture=async(tag)=>{if(!process.env.IGSEEK_VISUAL_DIR)return;await mkdir(process.env.IGSEEK_VISUAL_DIR,{recursive:true});await p.screenshot({path:path.join(process.env.IGSEEK_VISUAL_DIR,`nav-${width}-${theme}-${tag}.png`)});};
  await go("chat");const head=p.locator("main.seek-shell > header.seek-head");const rail=p.locator(".ig-chat-rail");
  const opener=width>=1080?rail.locator(".ig-chat-rail-history button"):head.locator(".seek-round").first();
  if(width>=1080){await fits(rail.locator("nav button").first());await capture("rail");}
  await opener.focus();await p.keyboard.press("Enter");
  const drawer=p.locator(".seek-drawer"), reveal=drawer.locator(".seek-history-reveal");
  await drawer.waitFor();await reveal.waitFor();assert.equal(await drawer.locator(".seek-history").count(),6);
  await fits(drawer.locator("nav button").first()); await reveal.click(); assert.equal(await drawer.locator(".seek-history").count(),10);
  await reveal.click();assert.equal(await drawer.locator(".seek-history").count(),6);
  assert.ok(await drawer.locator(".seek-history-head h2").evaluate(colors)>=4.5);
  await drawer.locator(".seek-history-search").click();assert.equal(await drawer.locator(".seek-history").count(),10);
  await drawer.locator("input").fill("Тестовый диалог 9");assert.equal(await drawer.locator(".seek-history").count(),1);
  await p.keyboard.press("Escape");await p.keyboard.press("Escape");await drawer.locator(".seek-history-search").waitFor();await capture("drawer");
  await p.keyboard.press("Escape");await drawer.waitFor({state:"hidden"});
  await go("assistant"); const fox=p.locator(".ig-fox-trigger");await fox.focus();await p.keyboard.press("Enter");
  const menu=p.getByTestId("fox-tasks-dialog");await menu.waitFor();
  assert.ok(await menu.getByRole("heading",{name:"Инструменты",exact:true}).evaluate(colors)>=4.5);
  for(const node of await menu.locator(".ig-fox-menu-modes button,.ig-fox-menu-tools > button,.ig-fox-menu-tools > div > button").all())if(await node.isVisible())await fits(node);
  await menu.locator(".ig-fox-menu-modes button").first().focus();
  assert.ok(await menu.locator(".ig-fox-menu-modes button").first().evaluate(e=>e.matches(":focus-visible")&&parseFloat(getComputedStyle(e).outlineWidth)>=2));
  assert.ok(await menu.evaluate(e=>e.clientWidth>=e.scrollWidth-1&&e.getBoundingClientRect().right<=innerWidth+1));
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await capture("fox");await p.keyboard.press("Escape");await menu.waitFor({state:"hidden"});
  // Radix restores focus in the unmount callback, after the portal disappears.
  await fox.and(p.locator(":focus")).waitFor({timeout:1500});
  await go("more");
  const tiles=p.locator(".seek-directory .seek-grid button"); await tiles.first().waitFor();
  const wordBreaks=nodes=>{
    const bad=[];
    for(const node of nodes) {
      const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);let text;
      while((text=walker.nextNode())) for(const hit of text.textContent.matchAll(/[\p{L}\p{M}]{2,}/gu)) {
        const r=document.createRange();r.setStart(text,hit.index);r.setEnd(text,hit.index+hit[0].length);
        if(new Set([...r.getClientRects()].filter(b=>b.height>1).map(b=>Math.round(b.top))).size>1)bad.push(hit[0]);
      }
    }
    return bad;
  };
  assert.deepEqual(await tiles.evaluateAll(wordBreaks),[]);
  if(width===320){
    await p.evaluate(()=>document.documentElement.style.fontSize="200%");
    assert.deepEqual(await tiles.evaluateAll(wordBreaks),[]);
    assert.ok(await p.locator(".seek-directory").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  }
  assert.deepEqual(errors,[]);
 });
}
