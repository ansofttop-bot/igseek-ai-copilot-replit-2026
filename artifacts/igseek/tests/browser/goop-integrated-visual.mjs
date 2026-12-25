// Local fixture only, no provider calls, no credentials. Capture actual integrated UI.
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createServer,loadConfigFromFile} from 'vite';
import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('../../',import.meta.url));
const output=process.env.IGSEEK_VISUAL_DIR || path.resolve(root,'../../..','qa/integrated');
await mkdir(output,{recursive:true});
const c=await loadConfigFromFile({command:'serve',mode:'development'},root+'vite.config.ts');
const server=await createServer({...c.config,root,configFile:false,plugins:c.config.plugins.filter(p=>p?.name!=='runtime-error-plugin'),logLevel:'error',server:{...c.config.server,host:'127.0.0.1',port:0,strictPort:false,hmr:false}});
await server.listen();const origin='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
const result=[];
try {
 for(const [w,h,lang,theme] of [[360,800,'ru','dark'],[390,844,'ru','light'],[768,1024,'en','dark'],[1440,900,'en','light']]){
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
   for(const [tab,ready] of [['chat','.seek-shell[data-page="chat"] form.seek-compose'],['assistant','.ig-assistant-view form.seek-compose'],['engine','.seek-shell[data-page="engine"]']]){
    await page.goto(origin+'/app?tab='+tab,{waitUntil:'domcontentloaded'});await page.locator(ready).first().waitFor({timeout:20000});
    await page.waitForFunction(()=>!document.getElementById('ig-launch'),null,{timeout:10000}).catch(()=>{});
    await page.screenshot({path:path.join(output,`${tab}-${w}-${theme}.png`),animations:'disabled'});
    const info=await page.evaluate(()=>({w:innerWidth,scroll:document.documentElement.scrollWidth,bodyScroll:document.body.scrollWidth,theme:document.documentElement.classList.contains('dark')?'dark':'light',body:getComputedStyle(document.body).backgroundColor}));
    assert.ok(info.scroll<=w+1 && info.bodyScroll<=w+1,JSON.stringify({tab,info}));assert.equal(info.theme,theme);
    result.push({tab,w,h,lang,theme,info});
   }
   assert.deepEqual(errors,[]);await ctx.close();
 }
}finally{await browser.close();await server.close();await writeFile(path.join(output,'visual-checks.json'),JSON.stringify(result,null,2));}
console.log('Integrated visual matrix',result.length,'passes');
