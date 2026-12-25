// Actual Assistant entry, no real provider or account data. Responsive reply
// actions must wrap rather than clip at increased OS/browser text sizing.
import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer,loadConfigFromFile} from 'vite';
import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('../../',import.meta.url));let server,browser,origin;
before(async()=>{
 const loaded=await loadConfigFromFile({command:'serve',mode:'development'},root+'vite.config.ts');
 server=await createServer({...loaded.config,root,configFile:false,plugins:loaded.config.plugins.filter(p=>p?.name!=='runtime-error-plugin'),logLevel:'error',cacheDir:'node_modules/.vite-c27-reply-layout',server:{...loaded.config.server,host:'127.0.0.1',port:0,strictPort:false,hmr:false}});
 await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
});
after(async()=>{await browser?.close();await server?.close();});
async function fixture(t,{width,height,zoom,ru,skipReply=false}){
 const ctx=await browser.newContext({locale:ru?'ru-RU':'en-US',viewport:{width,height},hasTouch:width<600,isMobile:width<600,serviceWorkers:'block',reducedMotion:'reduce',colorScheme:ru?'light':'dark'});t.after(()=>ctx.close());
 await ctx.grantPermissions(['clipboard-read','clipboard-write'],{origin});
 await ctx.addInitScript(({ru})=>{localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');localStorage.setItem('igseek:lang',ru?'ru':'en');},{ru});
 const uid='reply_layout_fixture',sec=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),token=enc({alg:'none',typ:'JWT'})+'.'+enc({sub:uid,user_id:uid,iat:sec,exp:sec+3600,auth_time:sec})+'.fixture';
 const calls=[];
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url());if(u.hostname==='identitytoolkit.googleapis.com'){
 const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'*'};
 if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
 const who={localId:uid,email:'reply@example.invalid',displayName:'Fixture',emailVerified:true,providerUserInfo:[{providerId:'password',rawId:'reply@example.invalid',email:'reply@example.invalid'}]};
 if(u.pathname.endsWith('accounts:signInWithPassword'))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:'fixture-refresh',expiresIn:'3600',registered:true}});
 if(u.pathname.endsWith('accounts:lookup'))return r.fulfill({headers,json:{users:[who]}});
 if(u.pathname.endsWith('/recaptchaConfig'))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
 }
 if(u.origin!==origin)return r.abort();
 if(u.pathname==='/__reply_signin')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
 if(u.pathname==='/api/background-chat')return r.request().method()==='POST'?r.fulfill({status:503,json:{code:'background_unavailable'}}):r.fulfill({status:404,json:{}});
 if(u.pathname==='/api/chat'){
 calls.push(r.request().postData());const content=(ru?'# Итог':'# Result')+'\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n'+(ru?'Проверка ответа':'Reply fixture')+' '+calls.length;
 return r.fulfill({contentType:'text/event-stream',body:'event: delta\ndata: '+JSON.stringify(content)+'\n\nevent: done\ndata: 1\n\n'});
 }
 if(u.pathname.startsWith('/api/'))return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
 return r.continue();});
 const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
 await page.goto(origin+'/__reply_signin');await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.signInWithEmailAndPassword(f.auth,'reply@example.invalid','fixture-only');});
 await page.goto(origin+'/app?tab=assistant',{waitUntil:'domcontentloaded'});
 const view=page.locator('.ig-assistant-view'),form=view.locator('form.seek-compose');await form.waitFor({timeout:60_000});
 if(zoom!==100) await page.addStyleTag({content:`html{font-size:${zoom}%!important}`});
 if(skipReply)return {page,view,form,calls};
 await form.locator('textarea').fill(ru?'Объясни пример таблицы.':'Explain the sample table.');await form.locator('button[type=submit]').click();
 const copy=view.getByRole('button',{name:ru?'Копировать':'Copy',exact:true});
 const retry=view.getByRole('button',{name:ru?'Повторить':'Retry',exact:true});
 const engine=view.getByRole('button',{name:ru?'В Engine':'Engine',exact:true});
 await retry.waitFor({timeout:30_000});return {page,view,copy,retry,engine,calls};
}
for(const cfg of [{width:360,height:740,zoom:200,ru:true},{width:320,height:480,zoom:200,ru:true},{width:1200,height:840,zoom:100,ru:false}])test(`${cfg.width}×${cfg.height} ${cfg.ru?'RU':'EN'} text ${cfg.zoom}% keeps all reply actions visible, tappable and functional`,async t=>{
 const f=await fixture(t,cfg);const row=f.retry.locator('..');
 const report=await row.evaluate(el=>{const r=el.getBoundingClientRect(),feed=el.closest('[role=region]').getBoundingClientRect();return {row:{x:r.x,right:r.right,width:r.width},feed:{x:feed.x,right:feed.right},buttons:[...el.querySelectorAll('button')].map(b=>{const q=b.getBoundingClientRect();return {label:b.textContent?.trim(),x:q.x,right:q.right,width:q.width,height:q.height};}),overflow:el.scrollWidth-el.clientWidth};});
 console.log(JSON.stringify({cfg,report}));
 assert.equal(report.buttons.length,3);assert.ok(report.row.right<=report.feed.right+1&&report.row.x>=report.feed.x-1,`Action row overflows feed: ${JSON.stringify(report)}`);
 for(const b of report.buttons){assert.ok(b.x>=report.feed.x-1&&b.right<=report.feed.right+1,`Clipped action: ${JSON.stringify(b)}`);assert.ok(b.height>=44&&b.width>=44,`Small target: ${JSON.stringify(b)}`);}
 assert.ok(report.overflow<=1);
 // Hit-test after normal in-feed scroll, never invoke handlers directly.
 for(const button of [f.copy,f.retry,f.engine]){await button.scrollIntoViewIfNeeded();assert.equal(await button.evaluate(b=>{const r=b.getBoundingClientRect(),e=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return e===b||b.contains(e);}),true);}
 await f.copy.click();const copied=f.view.getByRole('button',{name:cfg.ru?'Скопировано':'Copied',exact:true});await copied.waitFor();
 const copiedBox=await copied.boundingBox();assert.ok(copiedBox.x+copiedBox.width<=cfg.width+1);
 assert.match(await f.page.evaluate(()=>navigator.clipboard.readText()),/\| A \| B \|/);
 await f.retry.click();await f.view.getByText(cfg.ru?'Проверка ответа 2':'Reply fixture 2',{exact:true}).waitFor();assert.equal(f.calls.length,2);
 await f.engine.click();await f.page.locator('.seek-shell[data-page="engine"]').waitFor();assert.equal(f.calls.length,2);
});

// Simulate the app's existing keyboard-viewport CSS contract, not the physical
// Android/iOS keyboard. The underlying draft remains editable and is never sent.
for(const cfg of [{width:360,height:720,zoom:200,keyboard:280,ru:true},{width:360,height:720,zoom:100,keyboard:240,ru:true}])test(`keyboard visible ${cfg.keyboard}px, ${cfg.zoom}% text: Assistant Tools stay within viewport and reachable`,async t=>{
 const f=await fixture(t,{...cfg,skipReply:true});const text=Array.from({length:12},(_,i)=>'Тестовое сообщение '+i).join('\n');
 const draft=f.form.locator('textarea'),plus=f.form.locator('.seek-plus'),picker=f.form.locator('.seek-picker');
 await draft.fill(text);await f.page.evaluate(k=>{document.documentElement.style.setProperty('--ig-keyboard-height',k+'px');document.documentElement.setAttribute('data-ig-keyboard-open','');},cfg.keyboard);
 await plus.click();await picker.waitFor();
 const geometry=await picker.evaluate(p=>{const r=p.getBoundingClientRect(),root=document.querySelector('.seek-root').getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,visibleTop:root.top,visibleBottom:root.bottom,visibleLeft:root.left,visibleRight:root.right,scroll:p.scrollHeight-p.clientHeight};});
 console.log(JSON.stringify({cfg,geometry}));assert.ok(geometry.top>=geometry.visibleTop-1&&geometry.bottom<=geometry.visibleBottom+1&&geometry.left>=geometry.visibleLeft-1&&geometry.right<=geometry.visibleRight+1,'Tools picker is clipped by visible keyboard viewport');assert.ok(geometry.scroll>0);
 const first=picker.locator('button:not(:disabled)').first(),last=picker.locator('button:not(:disabled)').last();
 async function hit(button){await button.scrollIntoViewIfNeeded();assert.equal(await button.evaluate(b=>{const r=b.getBoundingClientRect(),e=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return e===b||b.contains(e);}),true);}
 await hit(first);assert.equal(await first.evaluate(e=>document.activeElement===e),true);
 await f.page.keyboard.press('End');assert.equal(await last.evaluate(e=>document.activeElement===e),true);await hit(last);
 await f.page.keyboard.press('Home');assert.equal(await first.evaluate(e=>document.activeElement===e),true);await hit(first);
 await f.page.keyboard.press('Escape');await picker.waitFor({state:'detached'});assert.equal(await plus.evaluate(e=>document.activeElement===e),true);assert.equal(await draft.inputValue(),text);
 await plus.click();await picker.waitFor();await picker.getByRole('button',{name:'Открыть Живой вывод',exact:true}).click({timeout:8000});
 // The native keyboard normally closes when focus leaves the editor for the
 // selected tool. Release our synthetic CSS viewport before using that tool.
 await picker.waitFor({state:'detached',timeout:8000});
 await f.view.locator('[data-assistant-inline-tool="living"]').waitFor({state:'attached',timeout:8000});
 await f.page.evaluate(()=>{document.documentElement.style.removeProperty('--ig-keyboard-height');document.documentElement.removeAttribute('data-ig-keyboard-open');});
 await f.view.locator('.ig-inline-tool-close').click({timeout:8000});assert.equal(await draft.inputValue(),text);assert.equal(f.calls.length,0);
});
