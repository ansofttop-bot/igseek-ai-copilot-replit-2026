// Real ordinary Chat at Vite origin. Synthetic local account/history; isolated network.
import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('../../',import.meta.url));let server,browser,origin;
before(async()=>{server=await createServer({root,configFile:root+'vite.config.ts',logLevel:'error',server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false}});await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});});
after(async()=>{await browser?.close();await server?.close();});
const q='Составь короткий анонс.',a='Встречаемся в четверг после занятий.';
async function open(t,{ru=false,mobile=false}={}){
 const ctx=await browser.newContext({locale:ru?'ru-RU':'en-US',viewport:mobile?{width:360,height:720}:{width:1250,height:850},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block',reducedMotion:'reduce'});t.after(()=>ctx.close());
 await ctx.addInitScript(({ru,q,a})=>{if(localStorage.getItem('rev-fixture'))return;localStorage.setItem('rev-fixture','1');const uid='guest',date='2026-01-02T10:00:00Z';
 const messages=[['user','Attached <!--IGFILE:sample--> private bytes <!--/IGFILE-->'],['assistant','Attachment answer'],['user','Earlier topic'],['assistant','Body, [label](https://invisible-target.invalid/path).'],['user',q],['assistant',a]].map(([role,content],position)=>({id:'m'+position,role,content,created_at:date,position,...(position===5?{reasoning:'hidden reasoning is not an output',variants:[{content:'private alternate answer'},{content:a}],active_variant_index:1}:{})}));
 localStorage.setItem('igseek:local_user',JSON.stringify({uid,email:'fixture@example.invalid',displayName:'Guest',token:'fixture'}));localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');localStorage.setItem('igseek:lang',ru?'ru':'en');localStorage.setItem('igseek:guest-store',JSON.stringify({chats:[{id:'sample',title:'Launch note',updated_at:date,is_saved:false,project_id:null}],messages:{sample:messages}}));},{ru,q,a});
 const requests=[],page=await ctx.newPage(),errors=[];t.after(()=>assert.deepEqual(errors,[]));page.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();if(u.pathname.startsWith('/api/')){requests.push({path:u.pathname,body:r.request().postData()});return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});}return r.continue();});
 await page.goto(origin+'/app?tab=chat',{waitUntil:'domcontentloaded',timeout:90_000});await page.locator('header [data-workspace-menu]').click();await page.getByTitle('Launch note',{exact:true}).click();await page.getByText(a,{exact:true}).waitFor();
 const trigger=page.getByRole('button',{name:ru?'Проверить правку':'Check a revision',exact:true});assert.equal(await trigger.count(),1);
 return{page,trigger,requests,dialog:page.getByRole('dialog',{name:ru?'Проверка правки':'Revision check',exact:true})};
}
test('mobile RU: first tap opens scoped reply; same preselected criterion proves a meaningful manual correction without contacting a model',async t=>{
 const {page,trigger,requests,dialog}=await open(t,{ru:true,mobile:true});const composer=page.getByRole('textbox',{name:'Текст сообщения',exact:true});await composer.fill('черновик сохранён');await trigger.tap();await dialog.waitFor();
 assert.ok(await dialog.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1));assert.equal(await dialog.getByTestId('revision-original').innerText(),a);assert.doesNotMatch(await dialog.innerText(),/private alternate answer|hidden reasoning|invisible-target|Attached/);assert.equal(await dialog.getByTestId('revision-generate').count(),0);
 const start=dialog.getByTestId('revision-manual');assert.equal(await start.isDisabled(),true);await dialog.getByTestId('revision-literal').fill('24 декабря');assert.match(await dialog.getByTestId('revision-before').innerText(),/Условие не выполнено/);await start.tap();const area=dialog.getByTestId('revision-candidate');assert.equal(await area.inputValue(),a);
 await area.fill('Встречаемся 24 декабря.');assert.match(await dialog.getByTestId('revision-after').innerText(),/Условие выполнено.*Слов: 3/s);await area.fill(' ');assert.equal(await dialog.getByTestId('revision-after').count(),0);
 await dialog.getByRole('button',{name:'Закрыть проверку правки'}).tap();await dialog.waitFor({state:'detached'});assert.equal(await composer.inputValue(),'черновик сохранён');assert.equal(await page.getByText(a,{exact:true}).count(),1);
 assert.equal(requests.filter(x=>['/api/chat','/api/air-revision','/api/background-chat'].includes(x.path)).length,0);assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('24 декабря')));
});
test('desktop: max words and case-sensitive exclusion, close/escape resets and returns focus, neither candidate nor criterion persists',async t=>{
 const {page,trigger,requests,dialog}=await open(t);await trigger.click();await dialog.waitFor();await dialog.getByTestId('revision-kind').selectOption('maxWords');const max=dialog.getByTestId('revision-word-limit');await max.fill('0');assert.ok(await dialog.getByTestId('revision-manual').isDisabled());await max.fill('2');
 await dialog.getByTestId('revision-manual').click();await dialog.getByTestId('revision-candidate').fill('Two\nwords');assert.match(await dialog.getByTestId('revision-after').innerText(),/Meets the condition.*Words: 2/s);assert.match(await dialog.getByTestId('revision-before').innerText(),/Does not meet/);
 await dialog.getByRole('button',{name:'Start a new check'}).click();await dialog.getByTestId('revision-kind').selectOption('excludes');await dialog.getByTestId('revision-literal').fill('SECRET');await dialog.getByTestId('revision-manual').click();await dialog.getByTestId('revision-candidate').fill('secret');assert.match(await dialog.getByTestId('revision-after').innerText(),/Meets/);await dialog.getByTestId('revision-candidate').fill('SECRET');assert.match(await dialog.getByTestId('revision-after').innerText(),/Does not meet/);
 await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});assert.ok(await trigger.evaluate(el=>el===document.activeElement));await trigger.click();assert.equal(await dialog.getByTestId('revision-literal').inputValue(),'');assert.equal(await dialog.getByTestId('revision-candidate').count(),0);
 await page.reload({waitUntil:'domcontentloaded'});assert.equal(await dialog.count(),0);assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('SECRET')));assert.equal(requests.filter(x=>x.path==='/api/air-revision').length,0);
});
// Exercise actual Firebase SDK sign-in & ordinary Chat send; provider/Firestore
// never leave this browser fixture; token is a synthetic local-only test value.
async function openSigned(t,{protectedHost=false}={}){
 const uid='revision_signed_fixture',now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),token=enc({alg:'none',typ:'JWT'})+'.'+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+'.local-fixture';
 const ctx=await browser.newContext({locale:'en-US',viewport:{width:1180,height:800},serviceWorkers:'block',reducedMotion:'reduce'});t.after(()=>ctx.close());await ctx.addInitScript(()=>{localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');localStorage.setItem('igseek:lang','en');});
 if(protectedHost) await ctx.addCookies([{name:'fixture_host_session',value:'approved',url:origin,httpOnly:true,sameSite:'Lax'}]);
 const requests=[],page=await ctx.newPage(),errors=[];t.after(()=>assert.deepEqual(errors,[]));page.on('pageerror',e=>errors.push(e.message));const mode={value:'success'};let held;
 const frame=(type,v)=>'event: '+type+'\ndata: '+JSON.stringify(v)+'\n\n';
 await ctx.route('**/*',async r=>{const u=new URL(r.request().url()),body=r.request().postData()||'';
   if(u.hostname==='identitytoolkit.googleapis.com'){
     const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'*'};
     if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});const who={localId:uid,email:'review@example.invalid',displayName:'Fixture',emailVerified:true,providerUserInfo:[{providerId:'password',rawId:'review@example.invalid',email:'review@example.invalid'}]};
     if(u.pathname.endsWith('accounts:signInWithPassword'))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:'fixture-refresh',expiresIn:'3600',registered:true}});if(u.pathname.endsWith('accounts:lookup'))return r.fulfill({headers,json:{users:[who]}});if(u.pathname.endsWith('/recaptchaConfig'))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
   }
   if(u.origin!==origin){requests.push({path:u.hostname,body});return r.abort();}
   if(u.pathname==='/__revision_sign_in')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
   if(u.pathname.startsWith('/api/')){requests.push({path:u.pathname,body,headers:await r.request().allHeaders()});if(u.pathname==='/api/background-chat')return r.fulfill({status:503,json:{code:'background_unavailable'}});
    if(u.pathname==='/api/chat')return r.fulfill({contentType:'text/event-stream',body:frame('delta',a)+frame('done',{})});
    if(u.pathname==='/api/air-revision'){if(protectedHost && !(await r.request().allHeaders()).cookie?.includes('fixture_host_session=approved'))return r.fulfill({status:401,contentType:'text/html',body:'Hosting authentication required'});if(protectedHost && r.request().headers().authorization!=='Bearer '+token)return r.fulfill({status:401,json:{error:'Sign in required.'}});if(mode.value==='limit')return r.fulfill({status:429,json:{error:'limit'}});if(mode.value==='hold'){held=r;return;}return r.fulfill({json:{revision:'Встречаемся 24 декабря.'}});}
    return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
   }return r.continue();
 });
 await page.goto(origin+'/__revision_sign_in');await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.signInWithEmailAndPassword(f.auth,'review@example.invalid','fixture-only');});
 await page.goto(origin+'/app?tab=chat',{waitUntil:'domcontentloaded'});const box=page.getByRole('textbox',{name:'Message text',exact:true});await box.fill(q);await page.getByRole('button',{name:'Send',exact:true}).click();await page.getByText(a,{exact:true}).waitFor({timeout:25_000}).catch(async e=>{throw Error('Missing ordinary reply: '+(await page.locator('body').innerText()).slice(-800)+' requests '+requests.map(x=>x.path).join(',').slice(-700),{cause:e})});
 const trigger=page.getByRole('button',{name:'Check a revision',exact:true}),dialog=page.getByRole('dialog',{name:'Revision check',exact:true});await trigger.click();await dialog.waitFor();
 return{page,dialog,trigger,requests,mode,token,release:async()=>{if(held)await held.fulfill({json:{revision:'Ignored late reply'}}).catch(()=>{});}};
}
test('authenticated ordinary Chat: one explicit model request; cancellation, limits, and privacy without fallback, mutation or hidden extra calls',async t=>{
 const {page,dialog,trigger,requests,mode,token,release}=await openSigned(t);const initialChatCount=requests.filter(r=>r.path==='/api/chat').length;
 const prep=async()=>{await dialog.getByTestId('revision-literal').fill('24 декабря');await dialog.getByTestId('revision-correction').fill('Укажи реальную дату встречи.');};await prep();const generate=dialog.getByTestId('revision-generate');assert.equal(requests.filter(r=>r.path==='/api/air-revision').length,0);
 await generate.click();await dialog.getByTestId('revision-after').waitFor();assert.match(await dialog.getByTestId('revision-after').innerText(),/Meets/);assert.match(await dialog.getByTestId('revision-before').innerText(),/Does not meet/);assert.equal(await dialog.getByTestId('revision-candidate').innerText(),'Встречаемся 24 декабря.');
 const req=requests.filter(r=>r.path==='/api/air-revision');assert.equal(req.length,1);const b=JSON.parse(req[0].body);assert.deepEqual(Object.keys(b).sort(),['workspace','textOnly','model','reasoningEffort','question','original','correction','criterion'].sort());assert.equal(b.original,a);assert.equal(b.question,q);assert.equal(b.model,'instinct');assert.equal(b.reasoningEffort,'low');assert.equal(req[0].headers.authorization,'Bearer '+token);assert.equal(req[0].headers['x-google-access-token'],undefined);assert.ok(!requests.some(r=>r.path!=='/api/air-revision'&&r.body.includes('Укажи реальную дату встречи.')));
 await dialog.getByRole('button',{name:'Start a new check'}).click();mode.value='limit';await generate.click();await dialog.getByRole('alert').filter({hasText:'limit'}).waitFor();assert.equal(await dialog.getByTestId('revision-candidate').count(),0);
 mode.value='hold';await generate.click();await dialog.getByRole('button',{name:'Stop',exact:true}).click();await release();await dialog.getByRole('alert').filter({hasText:'Stopped'}).waitFor();assert.equal(await dialog.getByTestId('revision-candidate').count(),0);
 await dialog.getByRole('button',{name:'Close revision check'}).click();await trigger.waitFor();assert.equal(await page.getByText(a,{exact:true}).count(),1);await trigger.click();assert.equal(await dialog.getByTestId('revision-literal').inputValue(),'');assert.equal(await dialog.getByTestId('revision-candidate').count(),0);assert.equal(requests.filter(r=>r.path==='/api/chat').length,initialChatCount);assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('Укажи реальную дату встречи.')));
});

test('account sign-out discards the open correction and rejects its late response',async t=>{
 const {page,dialog,requests,mode,release}=await openSigned(t);mode.value='hold';
 await dialog.getByTestId('revision-literal').fill('NEW_ACCOUNT_PRIVATE');await dialog.getByTestId('revision-correction').fill('Add the specified phrase.');
 const pending=page.waitForRequest(r=>r.url().endsWith('/api/air-revision')&&r.method()==='POST');await dialog.getByTestId('revision-generate').click();await pending;
 await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.auth.signOut();});await dialog.waitFor({state:'detached',timeout:10_000});await release();
 assert.equal(await page.getByText('Ignored late reply',{exact:true}).count(),0);assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('NEW_ACCOUNT_PRIVATE')));assert.equal(requests.filter(r=>r.path==='/api/air-revision').length,1);
});

test('protected hosting: AIR revision requires both the same-origin hosting session and Firebase identity',async t=>{
 const {dialog,requests,token}=await openSigned(t,{protectedHost:true});
 await dialog.getByTestId('revision-literal').fill('24 декабря');
 await dialog.getByTestId('revision-correction').fill('Укажи реальную дату встречи.');
 await dialog.getByTestId('revision-generate').click();
 const got=await Promise.race([
   dialog.getByTestId('revision-after').waitFor().then(()=>true),
   dialog.getByRole('alert').waitFor().then(()=>false)
 ]);
 const requestsToRevision=requests.filter(r=>r.path==='/api/air-revision');
 assert.equal(requestsToRevision.length,1);
 assert.equal(requestsToRevision[0].headers.authorization,'Bearer '+token);
 assert.ok(requestsToRevision[0].headers.cookie?.includes('fixture_host_session=approved'),
   'The AIR request must retain its same-origin hosting session');
 assert.equal(got,true);
 assert.match(await dialog.getByTestId('revision-candidate').innerText(),/24 декабря/);
});

test('older reply actions require a hold and dismiss outside the reply', async t => {
  const {page} = await open(t, {ru:true, mobile:true});
  const replies = page.locator('.seek-feed [data-role="assistant"]');
  const footers = replies.locator('.seek-reply-options');
  const old = replies.first(), target = old.getByText('Attachment answer', {exact:true});
  assert.equal(await footers.count(), 1);
  await replies.last().locator('.seek-reply-options').waitFor();
  await target.tap();
  assert.equal(await footers.count(), 1);
  await target.evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
  const box = await target.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x:box.x+12,y:box.y+box.height/2}]});
    await old.locator('.seek-reply-options').waitFor({timeout:2500});
    await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
  } finally { await cdp.detach(); }
  assert.equal(await footers.count(), 2);
  await page.locator('.seek-compose textarea').first().tap();
  await old.locator('.seek-reply-options').waitFor({state:'detached'});
  assert.equal(await footers.count(), 1);
});
