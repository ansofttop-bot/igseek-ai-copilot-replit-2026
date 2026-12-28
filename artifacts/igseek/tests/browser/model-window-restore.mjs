// Isolated local fixtures, both versions use the real model picker entry point.
// Usage: IGSEEK_OLD_ROOT=/path/to/old/artifacts/igseek IGSEEK_TEST_CHROMIUM=/path/to/chromium node tests/browser/model-window-restore.mjs
import assert from "node:assert/strict";
import { createServer, loadConfigFromFile } from "vite";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = fileURLToPath(new URL("../../", import.meta.url));
const old = process.env.IGSEEK_OLD_ROOT;
assert.ok(old, "IGSEEK_OLD_ROOT required for comparison");
const oldRoot=old.endsWith("/")?old:old+"/";
const output=process.env.IGSEEK_VISUAL_DIR;
if(output)await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking"]});
async function capture(r, label) {
  const cache=await mkdtemp(join(tmpdir(),"igseek-model-"));
  const c=await loadConfigFromFile({command:"serve",mode:"development"},r+"vite.config.ts");
  const server=await createServer({...c.config,root:r,configFile:false,cacheDir:cache,plugins:c.config.plugins.filter(p=>p?.name!=="runtime-error-plugin"),
    logLevel:"error",server:{...c.config.server,host:"127.0.0.1",port:0,strictPort:false,hmr:false}});
  const report={};
  try {
    await server.listen();
    const origin="http://127.0.0.1:"+server.httpServer.address().port;
    for(const [w,h,lang,theme,accent] of [[360,800,"ru","dark","default"],[390,844,"ru","light","default"],[768,1024,"ar","dark","blue"],[1440,900,"en","dark","default"]]){
      const key=`${w}-${theme}-${lang}`;
      const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:w<600,hasTouch:w<600,reducedMotion:"reduce",serviceWorkers:"block"});
      await ctx.addInitScript(({lang,theme,accent})=>{
        const uid="local_model_restore_fixture";
        localStorage.setItem("igseek:local_user",JSON.stringify({uid,email:"model@example.invalid",displayName:"Fixture",token:"fixture"}));
        for(const [k,v] of Object.entries({clean_slate_v6:"1",has_logged_in:"1",lang,theme,accent}))localStorage.setItem("igseek:"+k,v);
      },{lang,theme,accent});
      let modelCalls=0;
      await ctx.route("**/*",route=>{
        const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
        if(u.pathname==="/api/chat")modelCalls++;
        return u.pathname.startsWith("/api/")?route.fulfill({json:{ok:true,items:[],messages:[],data:{}}}):route.continue();
      });
      const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
      await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded"});
      await page.locator("main[data-page=chat] header.seek-head .seek-model-trigger").waitFor();
      await page.locator("#ig-launch").waitFor({state:"detached"});
      const trigger=page.locator("main[data-page=chat] header.seek-head .seek-model-trigger");
      await trigger.focus();await page.keyboard.press("Enter");
      const sheet=page.locator(".seek-choice");
      await sheet.waitFor();
      report[key]={};
      async function sample(name){
        // Move the desktop pointer away to remove transient hover, and let
        // :has() style invalidation settle for the newly mounted Back button.
        await page.mouse.move(1,1);
        await page.evaluate(async()=>{ await document.fonts.ready; await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))); });
        // A newly mounted detail row can inherit hover from the previous page
        // for an extra frame. Compare both versions in their resting state.
        await page.waitForFunction(() => !document.querySelector(".seek-choice button:hover"));
        report[key][name]=await page.locator(".seek-choice").evaluate(e=>{
          const rect=n=>{const b=n.getBoundingClientRect();return [b.x,b.y,b.width,b.height]};
          const nodes=[document.querySelector(".seek-choice-shade"),e,...e.querySelectorAll("header,h2,button,small,.seek-choice-body,.seek-choice-links,span,svg,img")];
          const properties="backgroundColor borderTopWidth borderBottomWidth borderTopColor borderBottomColor borderTopLeftRadius borderTopRightRadius borderBottomLeftRadius borderBottomRightRadius backdropFilter boxShadow fontFamily fontSize fontWeight lineHeight color letterSpacing textAlign flexShrink paddingTop paddingRight paddingBottom paddingLeft gap minHeight maxHeight width maxWidth height marginTop marginLeft marginRight transform overflowWrap whiteSpace".split(" ");
          return nodes.map(n=>({tag:n.tagName,text:(n.tagName==="BUTTON"||n.tagName==="SMALL"||n.tagName==="H2")?n.textContent:"",rect:rect(n),...Object.fromEntries(properties.map(p=>[p,getComputedStyle(n)[p]]))}));
        });
        if(output)await page.screenshot({path:join(output,`${label}-${key}-${name}.png`),animations:"disabled"});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      }
      await sample("main");
      const links=sheet.locator(".seek-choice-link");
      const num=await links.count();
      for(let i=0;i<num;i++){
        await links.nth(i).click();
        await sheet.locator("[data-level=detail]").waitFor();
        await sample("detail"+i);
        await page.keyboard.press("Escape");await sheet.locator("[data-level=root]").waitFor();
      }
      await sheet.locator(".seek-choice-body > button").nth(1).click();
      assert.equal(await sheet.locator(".seek-choice-body > button").nth(1).getAttribute("aria-pressed"),"true");
      await page.keyboard.press("Escape");await sheet.waitFor({state:"detached"});
      await page.waitForFunction(()=>document.activeElement?.matches(".seek-model-trigger"));
      assert.deepEqual(errors,[]);assert.equal(modelCalls,0);
      await ctx.close();
    }
  }finally{await server.close();await rm(cache,{recursive:true,force:true});}
  return report;
}
try{
  const a=await capture(oldRoot,"old");
  const b=await capture(root,"restored");
  const diffs=[];
  for(const key of Object.keys(a))for(const name of Object.keys(a[key])){
    const x=a[key][name],y=b[key][name];
    assert.equal(x.length,y.length,`${key} ${name} DOM changed`);
    for(let i=0;i<x.length;i++){
      for(const k of Object.keys(x[i])){
        // A textless backdrop has no painted font/color, and a zero-width
        // border cannot reveal its inherited color. The rewritten page behind
        // the glass should stay new; compare only the picker itself.
        if(i===0&&["fontFamily","color"].includes(k))continue;
        if(k==="borderTopColor"&&x[i].borderTopWidth==="0px"&&y[i].borderTopWidth==="0px")continue;
        if(k==="borderBottomColor"&&x[i].borderBottomWidth==="0px"&&y[i].borderBottomWidth==="0px")continue;
        if(JSON.stringify(x[i][k])!==JSON.stringify(y[i][k])){
          diffs.push({key,name,node:i,tag:x[i].tag,text:x[i].text,property:k,old:x[i][k],new:y[i][k]});
        }
      }
    }
  }
  if(output)await writeFile(join(output,"model-window-diffs.json"),JSON.stringify(diffs,null,2));
  console.log("Model picker comparison",Object.keys(a).length,"fixtures;",diffs.length,"computed differences");
  if(diffs.length)console.log(JSON.stringify(diffs.slice(0,20),null,2));
  assert.deepEqual(diffs,[]);
}finally{await browser.close();}
