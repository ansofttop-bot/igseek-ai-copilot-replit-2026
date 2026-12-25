// Actual ordinary Chat (not Assistant), with synthetic sign-in and no network.
// Simulate the app's visual-viewport CSS contract, not an actual phone keyboard.
import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer,loadConfigFromFile} from 'vite';
import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('../../',import.meta.url));let server,browser,origin;
before(async()=>{
 const loaded=await loadConfigFromFile({command:'serve',mode:'development'},root+'vite.config.ts');
 server=await createServer({...loaded.config,root,configFile:false,plugins:loaded.config.plugins.filter(p=>p?.name!=='runtime-error-plugin'),cacheDir:'node_modules/.vite-c27-chat-picker',logLevel:'error',server:{...loaded.config.server,host:'127.0.0.1',port:0,strictPort:false,hmr:false}});
 await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
});
after(async()=>{await browser?.close();await server?.close();});
async function fixture(t,cfg){
 const ctx=await browser.newContext({locale:cfg.ru?'ru-RU':'en-US',viewport:{width:360,height:720},hasTouch:true,isMobile:true,serviceWorkers:'block',reducedMotion:'reduce'});t.after(()=>ctx.close());
 await ctx.addInitScript(({ru})=>{localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');localStorage.setItem('igseek:lang',ru?'ru':'en');},{ru:cfg.ru});
 const uid='chat_picker_fixture',sec=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),token=enc({alg:'none',typ:'JWT'})+'.'+enc({sub:uid,user_id:uid,iat:sec,exp:sec+3600,auth_time:sec})+'.fixture';
 const calls=[];
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.hostname==='identitytoolkit.googleapis.com'){
 const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'*'};
 if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
 const who={localId:uid,email:'chatpicker@example.invalid',displayName:'Fixture',emailVerified:true,providerUserInfo:[{providerId:'password',rawId:'chatpicker@example.invalid',email:'chatpicker@example.invalid'}]};
 if(u.pathname.endsWith('accounts:signInWithPassword'))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:'fixture-refresh',expiresIn:'3600',registered:true}});
 if(u.pathname.endsWith('accounts:lookup'))return r.fulfill({headers,json:{users:[who]}});
 if(u.pathname.endsWith('/recaptchaConfig'))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
 }
 if(u.origin!==origin)return r.abort();
 if(u.pathname==='/__chat_picker_signin')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
 if(u.pathname==='/api/chat')calls.push(r.request().postData());
 if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
 return r.continue();});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
 await page.goto(origin+'/__chat_picker_signin');await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.signInWithEmailAndPassword(f.auth,'chatpicker@example.invalid','fixture-only');});
 await page.goto(origin+'/app?tab=chat',{waitUntil:'domcontentloaded'});
 const form=page.locator('.seek-shell[data-page="chat"] form.seek-compose').first();await form.waitFor({timeout:60_000});
 if(cfg.zoom!==100) await page.addStyleTag({content:`html{font-size:${cfg.zoom}%!important}`});
 return {page,form,calls};
}
for(const cfg of [{zoom:200,keyboard:280,ru:true},{zoom:100,keyboard:240,ru:true},{zoom:100,keyboard:0,ru:false}])test(`Chat ${cfg.keyboard||720}px visible, ${cfg.zoom}% text: attachment and Plugins remain reachable with long unsent draft`,async t=>{
 const f=await fixture(t,cfg),draft=f.form.locator('textarea'),plus=f.form.locator('.seek-plus');
 const text=Array.from({length:12},(_,i)=>(cfg.ru?'Тестовый черновик ':'Unsent draft ')+i).join('\n');await draft.fill(text);
 if(cfg.keyboard)await f.page.evaluate(k=>{document.documentElement.style.setProperty('--ig-keyboard-height',k+'px');document.documentElement.setAttribute('data-ig-keyboard-open','');},cfg.keyboard);
 const rootHit=await plus.evaluate(b=>{const r=b.getBoundingClientRect(),root=document.querySelector('.seek-root').getBoundingClientRect(),e=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {hit:e===b||b.contains(e),bottom:r.bottom,visibleBottom:root.bottom};});
 await plus.click({timeout:8000});const attach=f.form.locator('.seek-picker.seek-attach');await attach.waitFor();
 const plugins=attach.getByRole('button',{name:cfg.ru?'Плагины':'Plugins',exact:true});await plugins.click({timeout:8000});
 const picker=f.form.locator('.seek-picker.seek-plugins');await picker.waitFor();
 const geometry=await picker.evaluate(p=>{const r=p.getBoundingClientRect(),root=document.querySelector('.seek-root').getBoundingClientRect(),input=p.parentElement.querySelector('textarea');return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,visibleTop:root.top,visibleBottom:root.bottom,visibleLeft:root.left,visibleRight:root.right,scroll:p.scrollHeight-p.clientHeight,draftScroll:input.scrollHeight-input.clientHeight,draftOverflow:getComputedStyle(input).overflowY};});
 console.log(JSON.stringify({cfg,rootHit,geometry}));assert.ok(geometry.top>=geometry.visibleTop-1&&geometry.bottom<=geometry.visibleBottom+1&&geometry.left>=geometry.visibleLeft-1&&geometry.right<=geometry.visibleRight+1,'Plugins picker outside visible workspace');
 assert.ok(rootHit.hit&&rootHit.bottom<=rootHit.visibleBottom+1,'+ unavailable when keyboard opens');assert.ok(geometry.scroll>0);assert.ok(geometry.draftScroll>0);assert.equal(geometry.draftOverflow,'auto');
 const first=picker.locator('button:not(:disabled)').first(),last=picker.locator('button:not(:disabled)').last();
 async function hit(button){await button.scrollIntoViewIfNeeded({timeout:8000});assert.equal(await button.evaluate(b=>{const r=b.getBoundingClientRect(),e=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return e===b||b.contains(e);}),true);}
 await hit(first);await hit(last);await hit(first);await f.page.keyboard.press('Escape');await picker.waitFor({state:'detached',timeout:8000});
 assert.equal(await draft.inputValue(),text);assert.equal(f.calls.length,0);
 if(cfg.keyboard){await f.page.evaluate(()=>{document.documentElement.style.removeProperty('--ig-keyboard-height');document.documentElement.removeAttribute('data-ig-keyboard-open');});assert.equal(await draft.inputValue(),text);}
});
