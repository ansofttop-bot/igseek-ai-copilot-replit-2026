// Local fixture only, no provider calls, no credentials. Capture actual integrated UI.
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createServer,loadConfigFromFile} from 'vite';
import {chromium} from 'playwright-core';
const root=process.cwd()+'/';
const output=process.env.IGSEEK_VISUAL_DIR || path.resolve(root,'../../..','qa/integrated');
await mkdir(output,{recursive:true});
const c=await loadConfigFromFile({command:'serve',mode:'development'},root+'vite.config.ts');
const server=await createServer({...c.config,root,configFile:false,plugins:c.config.plugins.filter(p=>p?.name!=='runtime-error-plugin'),logLevel:'error',server:{...c.config.server,host:'127.0.0.1',port:0,strictPort:false,hmr:false}});
await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
const result=[];
try {
 for(const [w,h,lang,theme] of [[360,800,'ru','dark'],[360,800,'ar','light'],[390,844,'ru','light'],[390,844,'ar','dark'],[768,1024,'ru','dark'],[768,1024,'ar','light']]){
  const ctx=await browser.newContext({locale:lang==='ru'?'ru-RU':'en-US',viewport:{width:w,height:h},isMobile:w<600,hasTouch:w<600,reducedMotion:'reduce',serviceWorkers:'block'});
  const uid='visual_fixture_'+w,now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),token=enc({alg:'none',typ:'JWT'})+'.'+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+'.local-fixture';
  const who={localId:uid,email:'visual@example.invalid',displayName:'Fixture',emailVerified:true,providerUserInfo:[{providerId:'password',rawId:'visual@example.invalid',email:'visual@example.invalid'}]};
  const errors=[];const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
  await ctx.addInitScript(({theme,lang})=>{localStorage.setItem('igseek:theme',theme);localStorage.setItem('igseek:accent','default');localStorage.setItem('igseek:lang',lang);localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');},{theme,lang});
  await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.hostname==='identitytoolkit.googleapis.com'){
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'*'};
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
    if(u.pathname.endsWith('accounts:signInWithPassword'))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:'fixture-refresh',expiresIn:'3600',registered:true}});
    if(u.pathname.endsWith('accounts:lookup'))return r.fulfill({headers,json:{users:[who]}});
    if(u.pathname.endsWith('/recaptchaConfig'))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
   }
   if(u.origin!==origin)return r.abort();
   if(u.pathname==='/__visual_sign_in')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
   if(u.pathname.startsWith('/api/')){
    if(u.pathname==='/api/background-chat')return r.fulfill({status:503,json:{code:'background_unavailable'}});
    if(u.pathname==='/api/chat')return r.fulfill({contentType:'text/event-stream',body:'event: delta\ndata: "Fixture answer: structured text with a practical example."\n\nevent: done\ndata: {}\n\n'});
    return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
   }return r.continue();});
   await page.goto(origin+'/__visual_sign_in');await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.signInWithEmailAndPassword(f.auth,'visual@example.invalid','fixture-only');});
await page.goto(origin+'/app?tab=chat',{waitUntil:'domcontentloaded'});await page.locator('.ig-intent-orbit').waitFor({timeout:30000});await page.waitForFunction(()=>!document.getElementById('ig-launch'),null,{timeout:10000}).catch(()=>{});
const menu=page.locator('[data-workspace-menu]').first(), nodes=page.locator('.ig-intent-nodes button'), drawer=page.locator('.seek-drawer'), settings=page.locator('.seek-settings');
const dims=async ss=>page.evaluate(sel=>Array.from(document.querySelectorAll(sel)).filter(x=>x.offsetWidth>0).map(x=>{const r=x.getBoundingClientRect(),t=getComputedStyle(x),clip=innerWidth;return [x.getAttribute('aria-label')||x.textContent.trim().slice(0,40)||x.className,Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),t.fontSize,r.x>=-.5&&r.right<=clip+.5&&r.y>=-.5&&r.bottom<=innerHeight+.5]}),ss);
for (const scale of [100,200]) {
await page.evaluate(z=>document.documentElement.style.fontSize=z+'%',scale);
await page.screenshot({path:output+'/chat-'+w+'-'+theme+'-'+scale+'.png'});
const chat=await dims('.ig-intent-nodes button,.seek-welcome h1,.seek-suggestion strong,.seek-chips button,.seek-compose textarea,.seek-compose button,.seek-head [data-workspace-menu]');
await nodes.first().click();await nodes.first().press('ArrowRight');await page.waitForTimeout(100);
const orbit=await page.evaluate(()=>({dir:document.documentElement.dir,selected:document.querySelector('.ig-intent-nodes button[aria-pressed=true]')?.getAttribute('aria-label'),focused:document.activeElement?.getAttribute('aria-label'),active:document.querySelector('.seek-suggestion[data-intent-active=true] strong')?.textContent,stationary:document.querySelector('.ig-intent-orbit>i')?.getAnimations().length,cardLeft:Math.round(document.querySelector('.seek-suggestion[data-intent-active=true]').getBoundingClientRect().x),railLeft:Math.round(document.querySelector('.seek-suggestions').getBoundingClientRect().x)}));
await menu.click();await drawer.waitFor();const drawerdims=await dims('.seek-drawer,.seek-drawer-head button,.seek-drawer nav button,.seek-drawer-foot button');await page.screenshot({path:output+'/drawer-'+w+'-'+theme+'-'+scale+'.png'});
await page.locator('.seek-drawer-foot .seek-history-search').click();await page.locator('.seek-drawer .seek-search input').fill('Testing');await page.keyboard.press('Escape');await page.keyboard.press('Escape');await page.locator('.seek-drawer-foot .seek-history-search').waitFor();
await page.locator('.seek-drawer-foot > button').last().click();await settings.waitFor({timeout:4000});const setdims=await dims('.seek-settings,.seek-settings h1,.seek-settings h2,.seek-settings .seek-head button,.seek-settings .seek-search,.seek-settings .seek-search input,.seek-settings .seek-scroll button');await page.screenshot({path:output+'/settings-'+w+'-'+theme+'-'+scale+'.png'});
await page.keyboard.press('Escape');await settings.waitFor({state:'hidden',timeout:4000});await page.waitForTimeout(150);
const ret=await page.evaluate(()=>({class:document.activeElement?.className,opener:document.activeElement?.hasAttribute('data-workspace-menu')}));
const s={w,h,theme,lang,scale,chat,orbit,drawerdims,setdims,ret};result.push(s);console.log(JSON.stringify({w,theme,lang,scale,orbit,ret}));
}
await page.locator('form.seek-compose textarea').fill('Draft');await page.setViewportSize({width:w,height:440});await page.waitForTimeout(200);const kb=await dims('.seek-compose,.seek-compose textarea,.seek-compose button,.seek-head');console.log('keyboard',JSON.stringify({w,theme,kb}));result.push({w,theme,kb});await ctx.close();
}
}finally{await writeFile(output+'/data.json',JSON.stringify(result,null,2));await browser.close();await server.close();}
