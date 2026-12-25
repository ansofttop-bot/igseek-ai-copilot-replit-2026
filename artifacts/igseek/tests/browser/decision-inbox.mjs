// User-facing tests through ordinary Chat. All auth, backend and model replies are
// isolated fixtures, not claims about live accounts or provider quality.
import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('../../',import.meta.url));
let server,browser,origin;
before(async()=>{
  server=await createServer({root,configFile:root+'vite.config.ts',logLevel:'error',server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false}});
  await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
});
after(async()=>{await browser?.close();await server?.close();});

async function fixture(t,{ru=false,mobile=false,signed=true,protectedHost=false}={}){
  const ctx=await browser.newContext({locale:ru?'ru-RU':'en-US',viewport:mobile?{width:360,height:720}:{width:1200,height:840},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block',reducedMotion:'reduce'});t.after(()=>ctx.close());
  await ctx.grantPermissions(['clipboard-write','clipboard-read'],{origin});
  // Simulate an existing, same-origin hosting session independently of Firebase.
  // This is a local test-only cookie; it never authenticates an application owner.
  if(protectedHost) await ctx.addCookies([{name:'fixture_host_session',value:'approved',url:origin,httpOnly:true,sameSite:'Lax'}]);
  await ctx.addInitScript(({ru,signed})=>{
    localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');localStorage.setItem('igseek:lang',ru?'ru':'en');
    if(!signed)localStorage.setItem('igseek:local_user',JSON.stringify({uid:'guest',email:'guest@example.invalid',displayName:'Guest',token:'fixture'}));
  },{ru,signed});
  const uid='playbook_fixture',now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const token=enc({alg:'none',typ:'JWT'})+'.'+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+'.local-fixture';
  const page=await ctx.newPage(), requests=[], errors=[];const mode={value:'success'};let held;
  t.after(()=>assert.deepEqual(errors,[]));page.on('pageerror',e=>errors.push(e.message));
  await ctx.route('**/*',async r=>{
    const u=new URL(r.request().url()), body=r.request().postData()||'';
    if(signed&&u.hostname==='identitytoolkit.googleapis.com'){
      const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'*'};
      if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
      const who={localId:uid,email:'playbook@example.invalid',displayName:'Fixture',emailVerified:true,providerUserInfo:[{providerId:'password',rawId:'playbook@example.invalid',email:'playbook@example.invalid'}]};
      if(u.pathname.endsWith('accounts:signInWithPassword'))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:'fixture-refresh',expiresIn:'3600',registered:true}});
      if(u.pathname.endsWith('accounts:lookup'))return r.fulfill({headers,json:{users:[who]}});
      if(u.pathname.endsWith('/recaptchaConfig'))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
    }
    if(u.origin!==origin){requests.push({path:u.hostname,body});return r.abort();}
    if(u.pathname==='/__playbook_sign_in')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
    if(u.pathname.startsWith('/api/')){
      const headers=await r.request().allHeaders();
      requests.push({path:u.pathname,body,headers});
      if(u.pathname==='/api/playbook-step'&&u.searchParams.get('purpose')==='decision-inbox'){
        if(protectedHost && !headers.cookie?.split(/;\s*/).includes('fixture_host_session=approved'))
          return r.fulfill({status:401,contentType:'text/html',body:'Hosting authentication required'});
        if(protectedHost && headers.authorization!=='Bearer '+token)
          return r.fulfill({status:401,json:{error:'Sign in required.'}});

        if(mode.value==='limit')return r.fulfill({status:429,json:{error:'limit'}});
        if(mode.value==='hold'){held=r;return;}
        const parsed=JSON.parse(body);
        if(mode.value==='invalid')return r.fulfill({json:{cards:[{kind:'request',quote:'Not in source',interpretation:'bad'}]}});
        if(mode.value==='empty')return r.fulfill({json:{cards:[]}});
        return r.fulfill({json:{cards:[{kind:'request',quote:'Make a poster by Friday.',interpretation:'Poster by Friday'},{kind:'constraint',quote:'No paid photos.',interpretation:'Use no paid photos'},{kind:'constraint',quote:'Agree the color.',interpretation:'Pick blue'},{kind:'question',quote:'Time is unknown.',interpretation:'What time is needed?'}]}});
      }
      return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    }
    return r.continue();
  });
  if(signed){
    await page.goto(origin+'/__playbook_sign_in');
    await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.signInWithEmailAndPassword(f.auth,'playbook@example.invalid','fixture-only');});
  }
  await page.goto(origin+'/app?tab=assistant',{waitUntil:'domcontentloaded'});
  const view=page.locator('.ig-assistant-view'),title=ru?'Разбор намерения':'Decision Inbox';
  const dialog=page.getByRole('dialog',{name:title,exact:true});
  if(mobile)await page.addStyleTag({content:'html{font-size:200%!important}'});
  async function open(){
    await page.getByRole('button',{name:ru?'Открыть меню ассистента':'Open Assistant menu',exact:true}).click();
    await page.getByRole('dialog',{name:ru?'Меню ассистента':'Assistant menu',exact:true}).getByRole('button',{name:title,exact:true}).click();
    if(signed)await dialog.waitFor();
  }
  return {page,dialog,view,requests,mode,token,open,release:async()=>{if(held){await held.fulfill({json:{cards:[{kind:'request',quote:'LATE_IGNORED',interpretation:'bad'}]}}).catch(()=>{});held=null;}}};
}


const source="Make a poster by Friday. No paid photos. Agree the color. Time is unknown. PRIVATE_SOURCE_MARKER.";
const calls=f=>f.requests.filter(r=>r.path==='/api/playbook-step');
for(const opts of [{ru:false,mobile:false,protectedHost:true},{ru:true,mobile:true}])test("real Assistant UI review, consent, exact text, draft append ("+(opts.ru?"RU 360 200%":"EN protected hosting")+")",async t=>{
 const f=await fixture(t,opts),{page,dialog,view}=f,tr=(en,ru)=>opts.ru?ru:en;
 await view.locator('textarea').fill("EXISTING UNSENT");
 await f.open();assert.equal(calls(f).length,0);
 const src=dialog.getByTestId('intent-source'),send=dialog.getByRole('button',{name:tr('Send text for AI review','Отправить текст на разбор ИИ'),exact:true});
 assert.ok(await send.isDisabled());await src.fill(source);assert.equal(calls(f).length,0);await send.click();
 const first=dialog.getByTestId('intent-card-0');await first.waitFor();
 assert.equal(calls(f).length,1);const call=calls(f)[0],body=JSON.parse(call.body);
 assert.deepEqual(body,{workspace:'chat',textOnly:true,purpose:'decision-inbox',source,locale:opts.ru?'ru':'en',model:'instinct',reasoningEffort:'low',freeBasic:true});
 assert.equal(call.headers.authorization,'Bearer '+f.token);assert.equal(call.headers['x-google-access-token'],undefined);
 if(opts.protectedHost)assert.match(call.headers.cookie,/fixture_host_session=approved/);
 assert.equal(await dialog.getByTestId('intent-coverage').innerText(),source);
 assert.deepEqual(await dialog.locator('mark').allTextContents(),['Make a poster by Friday.','No paid photos.','Agree the color.','Time is unknown.']);
 const create=dialog.getByRole('button',{name:tr('Create editable draft preview','Создать редактируемый черновик'),exact:true});assert.ok(await create.isDisabled());
 await first.getByTestId('intent-edit-0').fill("Corrected poster deadline");await first.getByRole('button',{name:tr('Accept','Принять'),exact:true}).click();
 await dialog.getByTestId('intent-card-1').getByRole('button',{name:tr('Defer','Отложить'),exact:true}).click();
 await dialog.getByTestId('intent-card-2').getByRole('button',{name:tr('Reject','Отклонить'),exact:true}).click();
 await dialog.getByTestId('intent-card-3').getByRole('button',{name:tr('Include question','Включить вопрос'),exact:true}).click();
 await first.getByTestId('intent-edit-0').fill("Revised by user");assert.ok(await create.isDisabled());await first.getByRole('button',{name:tr('Accept','Принять'),exact:true}).click();
 assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('PRIVATE_SOURCE_MARKER')));
 await create.click();const preview=dialog.getByTestId('intent-preview'),draft=await preview.inputValue();
 assert.match(draft,/Revised by user/);assert.match(draft,/What time is needed/);assert.match(draft,opts.ru?/Открытый вопрос \(не решён\)/:/Open question \(unresolved\)/);
 assert.doesNotMatch(draft,/No paid photos|Pick blue|Corrected poster deadline|PRIVATE_SOURCE_MARKER/);
 await preview.fill(draft+"\nManual missing detail");assert.equal(calls(f).length,1);
 assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth+2),false);
 await dialog.getByRole('button',{name:tr('Append unsent draft','Добавить в поле без отправки'),exact:true}).click();await dialog.waitFor({state:'detached'});
 assert.equal(await view.locator('textarea').inputValue(),"EXISTING UNSENT\n\n"+draft+"\nManual missing detail");
 assert.equal(f.requests.filter(r=>r.path==='/api/chat').length,0);assert.equal(calls(f).length,1);
 assert.ok(!f.requests.some(r=>r.path!=='/api/playbook-step'&&/PRIVATE_SOURCE_MARKER/.test(r.body)));
 assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('PRIVATE_SOURCE_MARKER')));
 await f.open();assert.equal(await src.inputValue(),'');
});
test("invalid responses, rate limit, explicit stop and late response never become accepted cards",async t=>{
 const f=await fixture(t),{page,dialog,mode}=f;await f.open();const src=dialog.getByTestId('intent-source'),send=dialog.getByRole('button',{name:'Send text for AI review',exact:true});
 await src.fill(source);mode.value='invalid';await send.click();await dialog.getByRole('alert').waitFor();assert.equal(dialog.locator('[data-testid^=intent-card-]').count?await dialog.locator('[data-testid^=intent-card-]').count():0,0);
 mode.value='limit';await send.click();await dialog.getByRole('alert').filter({hasText:'limit'}).waitFor();assert.equal(calls(f).length,2);
 mode.value='hold';let pending=page.waitForRequest(r=>r.url().includes('purpose=decision-inbox')&&r.method()==='POST');await send.click();await pending;
 await dialog.getByRole('button',{name:'Stop',exact:true}).click();await f.release();assert.equal(await dialog.getByTestId('intent-card-0').count(),0);
 pending=page.waitForRequest(r=>r.url().includes('purpose=decision-inbox')&&r.method()==='POST');await send.click();await pending;
 await page.evaluate(()=>history.pushState(history.state,'','/app?tab=assistant&mode=plans'));await dialog.waitFor({state:'detached'});await f.release();
 assert.equal(await page.getByText('LATE_IGNORED',{exact:true}).count(),0);assert.equal(calls(f).length,4);assert.equal(f.requests.filter(r=>r.path==='/api/chat').length,0);
 assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('PRIVATE_SOURCE_MARKER')));
});
test("sign-out aborts the selected account's request; a late result cannot appear",async t=>{
 const f=await fixture(t),{page,dialog,mode}=f;await f.open();await dialog.getByTestId('intent-source').fill(source);
 mode.value='hold';const pending=page.waitForRequest(r=>r.url().includes('purpose=decision-inbox')&&r.method()==='POST');
 await dialog.getByRole('button',{name:'Send text for AI review',exact:true}).click();await pending;
 await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.auth.signOut();});await dialog.waitFor({state:'detached'});await f.release();
 assert.equal(await page.getByText('LATE_IGNORED',{exact:true}).count(),0);assert.equal(calls(f).length,1);assert.equal(f.requests.filter(r=>r.path==='/api/chat').length,0);
 assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('PRIVATE_SOURCE_MARKER')));
});

for(const opts of [{ru:false,mobile:false,protectedHost:true},{ru:true,mobile:true}]) test("valid no-proposals review: source remains visible, no draft or retry ("+(opts.ru?"RU mobile":"EN")+")",async t=>{
 const f=await fixture(t,opts),{page,dialog,view,mode}=f,tr=(en,ru)=>opts.ru?ru:en;
 const emptySource=tr("Hello. Thank you. It was good to see you.","Привет! Спасибо. Было приятно увидеться.");
 await view.locator('textarea').fill("EXISTING UNSENT");
 await f.open();
 const src=dialog.getByTestId('intent-source'),send=dialog.getByRole('button',{name:tr('Send text for AI review','Отправить текст на разбор ИИ'),exact:true});
 await src.fill(emptySource);assert.equal(calls(f).length,0);
 mode.value='empty';await send.click();
 const empty=dialog.getByTestId('intent-empty');
 const outcome=await Promise.race([
   empty.waitFor().then(()=>true),
   dialog.getByRole('alert').waitFor().then(()=>false)
 ]);
 assert.equal(outcome,true,"The prescribed empty response must produce a valid empty review, not an error");
 assert.equal(await empty.innerText(),tr("No proposals identified","Предложения не выявлены"));
 assert.ok((await dialog.innerText()).includes(tr("The model may have missed something.","ИИ мог что-то пропустить.")));
 assert.equal(await dialog.getByTestId('intent-coverage').innerText(),emptySource);
 assert.equal(await dialog.locator('mark').count(),0);
 assert.equal(await dialog.locator('[data-testid^=intent-card-]').count(),0);
 assert.equal(await dialog.getByTestId('intent-preview').count(),0);
 assert.equal(await dialog.getByRole('alert').count(),0);
 for(const label of [tr('Create editable draft preview','Создать редактируемый черновик'),tr('Append unsent draft','Добавить в поле без отправки'),tr('Accept','Принять'),tr('Include question','Включить вопрос')])
   assert.equal(await dialog.getByRole('button',{name:label,exact:true}).count(),0);
 assert.equal(await send.count(),0);
 assert.ok(await empty.evaluate(el=>document.activeElement===el));
 assert.equal(await view.locator('textarea').inputValue(),"EXISTING UNSENT");
 assert.equal(calls(f).length,1);assert.equal(f.requests.filter(r=>r.path==='/api/chat').length,0);
 assert.ok(!await page.evaluate(text=>JSON.stringify(localStorage).includes(text),emptySource));
 await dialog.getByRole('button',{name:tr('New review (discard this board)','Новый разбор (сбросить этот)'),exact:true}).click();
 assert.equal(await src.inputValue(),'');assert.equal(await empty.count(),0);assert.equal(await send.isDisabled(),true);
 assert.equal(calls(f).length,1);assert.equal(await view.locator('textarea').inputValue(),"EXISTING UNSENT");
});
