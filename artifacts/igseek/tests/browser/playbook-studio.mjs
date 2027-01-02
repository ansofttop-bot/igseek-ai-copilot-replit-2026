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
      if(u.pathname==='/api/playbook-step'){
        if(protectedHost && !headers.cookie?.split(/;\s*/).includes('fixture_host_session=approved'))
          return r.fulfill({status:401,contentType:'text/html',body:'Hosting authentication required'});
        if(protectedHost && headers.authorization!=='Bearer '+token)
          return r.fulfill({status:401,json:{error:'Sign in required.'}});

        if(mode.value==='limit')return r.fulfill({status:429,json:{error:'limit'}});
        if(mode.value==='hold'){held=r;return;}
        const parsed=JSON.parse(body);
        return r.fulfill({json:{output:parsed.previous?'Announcement: '+parsed.previous:'Confirmed: 10:00.'}});
      }
      return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    }
    return r.continue();
  });
  if(signed){
    await page.goto(origin+'/__playbook_sign_in');
    await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.signInWithEmailAndPassword(f.auth,'playbook@example.invalid','fixture-only');});
  }
  await page.goto(origin+'/app?tab=chat',{waitUntil:'domcontentloaded'});
  const dialog=page.getByRole('dialog',{name:'IGseek Playbook',exact:true});
  async function open(){
    await page.locator('form.seek-compose button.seek-plus').click();
    await page.locator('.seek-attach').getByRole('button',{name:ru?'Плагины':'Plugins',exact:true}).click();
    await page.locator('.seek-plugins [data-more-plugins]').click();
    await page.getByRole('button',{name:'IGseek Playbook',exact:true}).click();await dialog.waitFor();
  }
  await open();
  return {page,dialog,requests,mode,token,open,release:async()=>{if(held){await held.fulfill({json:{output:'LATE_IGNORED'}}).catch(()=>{});held=null;}}};
}

for (const opts of [{ru:false,mobile:false},{ru:true,mobile:true},{ru:false,mobile:false,protectedHost:true}]) test('ordinary Chat: confirmed handoff, export/import, replay and privacy ('+(opts.protectedHost?'protected hosting':opts.ru?'RU mobile':'EN desktop')+')',async t=>{
  const {page,dialog,requests,open,token}=await fixture(t,opts),get=(id)=>dialog.getByTestId(id);
  const calls=()=>requests.filter(r=>r.path==='/api/playbook-step');
  assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth),false);
  assert.equal(calls().length,0);assert.ok(await get('pb-generate-0').isDisabled());
  await get('pb-input').fill('PRIVATE_SOURCE: meetup at 10:00');
  assert.ok((await get('pb-preview-0').innerText()).includes('10:00'));assert.equal(calls().length,0);
  await get('pb-generate-0').click();
  if(opts.protectedHost){
    const firstOutcome=await Promise.race([
      get('pb-output-0').waitFor().then(()=>true),
      dialog.getByRole('alert').waitFor().then(()=>false),
    ]);
    assert.equal(calls().length,1,'Run must reach the hosting gate exactly once');
    assert.equal(calls()[0].headers.authorization,'Bearer '+token);
    assert.ok(calls()[0].headers.cookie?.includes('fixture_host_session=approved'),
      'The request reaches the gate with Firebase identity but omits the same-origin hosting session');
    assert.equal(firstOutcome,true,'A same-origin hosted session must not be discarded');
  }
  await get('pb-output-0').waitFor();
  assert.equal(calls().length,1);const first=JSON.parse(calls()[0].body);assert.ok(await dialog.getByText('Free · Low',{exact:false}).count());assert.equal(first.freeBasic,true);assert.equal(first.model,'instinct');assert.equal(first.reasoningEffort,'low');assert.equal(first.input,'PRIVATE_SOURCE: meetup at 10:00');
  assert.equal(calls()[0].headers.authorization,'Bearer '+token);assert.equal(calls()[0].headers['x-google-access-token'],undefined);
  await get('pb-output-0').fill('APPROVED: meetup at 11:00');
  await get('pb-accept-0').click();await get('pb-preview-1').waitFor();
  assert.equal(calls().length,1);const preview=await get('pb-preview-1').innerText();
  assert.match(preview,/APPROVED: meetup at 11:00/);assert.doesNotMatch(preview,/PRIVATE_SOURCE|10:00/);
  await get('pb-generate-1').click();await get('pb-output-1').waitFor();await get('pb-accept-1').click();
  assert.equal(calls().length,2);const second=JSON.parse(calls()[1].body);
  if(opts.protectedHost){
    assert.match(calls()[1].headers.cookie,/fixture_host_session=approved/);
    assert.equal(calls()[1].headers.authorization,'Bearer '+token);
  }
  assert.equal(second.previous,'APPROVED: meetup at 11:00');assert.equal(second.input,undefined);assert.equal(second.inputLabel,undefined);
  assert.ok(!calls()[1].body.includes('PRIVATE_SOURCE'));assert.ok(!calls()[1].body.includes('10:00'));assert.match(await get('pb-output-1').inputValue(),/11:00/);
  await get('pb-copy-final').click();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'Announcement: APPROVED: meetup at 11:00');
  await get('pb-edit-template').click();
  const gotFile=page.waitForEvent('download');await get('pb-export').click();const downloaded=await gotFile;assert.equal(downloaded.suggestedFilename(),'igseek-playbook.json');
  const saved=JSON.parse(await readFile(await downloaded.path(),'utf8'));assert.deepEqual(Object.keys(saved).sort(),['version','inputLabel','title','steps'].sort());
  assert.doesNotMatch(JSON.stringify(saved),/PRIVATE_SOURCE|APPROVED|10:00|11:00/);
  await get('pb-instruction-0').fill('List facts precisely.');assert.equal(await get('pb-output-0').count(),0);assert.equal(await get('pb-output-1').count(),0);assert.ok(await dialog.locator('[data-step-heading="1"]').isDisabled());
  await get('pb-new-run').click();assert.equal(await get('pb-input').inputValue(),'');
  await get('pb-edit-template').click();assert.equal(await get('pb-instruction-0').inputValue(),'List facts precisely.');
  await get('pb-import').setInputFiles({name:'spec.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...saved,title:'OWN_TEMPLATE_TITLE'}))});
  await dialog.getByRole('button',{name:opts.ru?'Применить шаблон':'Use imported template',exact:true}).click();
  await dialog.getByRole('heading',{name:'OWN_TEMPLATE_TITLE'}).waitFor();assert.equal(await get('pb-input').inputValue(),'');
  assert.equal(calls().length,2);assert.ok(!requests.some(r=>r.path!=='/api/playbook-step'&&/PRIVATE_SOURCE|APPROVED|OWN_TEMPLATE_TITLE/.test(r.body)));
  assert.ok(!await page.evaluate(()=>/PRIVATE_SOURCE|APPROVED|OWN_TEMPLATE_TITLE/.test(JSON.stringify(localStorage)+JSON.stringify(sessionStorage))));
  await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  assert.ok(await page.locator('form.seek-compose button.seek-plus').evaluate(el=>el===document.activeElement));
  await open();assert.equal(await get('pb-input').inputValue(),'');assert.equal(await dialog.getByRole('heading',{name:'OWN_TEMPLATE_TITLE'}).count(),0);
  assert.equal(requests.filter(r=>r.path==='/api/chat').length,0);
});

test('Stop, rate limit, late responses, sign-out never accept an answer or start another call',async t=>{
  const {page,dialog,mode,requests,release}=await fixture(t),get=id=>dialog.getByTestId(id);
  await get('pb-input').fill('PRIVATE_HOLD');mode.value='limit';await get('pb-generate-0').click();await dialog.getByRole('alert').filter({hasText:'limit'}).waitFor();
  assert.equal(await get('pb-output-0').count(),0);assert.equal(await get('pb-input').inputValue(),'PRIVATE_HOLD');
  const sent=()=>page.waitForRequest(r=>r.url().endsWith('/api/playbook-step')&&r.method()==='POST');
  mode.value='hold';let pending=sent();await get('pb-generate-0').click();await pending;await get('pb-stop').click();await release();
  assert.equal(await get('pb-output-0').count(),0);assert.equal(await get('pb-input').inputValue(),'PRIVATE_HOLD');
  pending=sent();await get('pb-generate-0').click();await pending;await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.auth.signOut();});await dialog.waitFor({state:'detached'});await release();
  assert.equal(await page.getByText('LATE_IGNORED',{exact:true}).count(),0);assert.equal(requests.filter(r=>r.path==='/api/playbook-step').length,3);
  assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('PRIVATE_HOLD')));
});

test('guest can inspect a draft but never calls a model; invalid import preserves input',async t=>{
  const {dialog,requests}=await fixture(t,{signed:false});const get=id=>dialog.getByTestId(id);
  await get('pb-input').fill('Guest draft');await get('pb-preview-0').waitFor();assert.ok(await get('pb-generate-0').isDisabled());
  await get('pb-edit-template').click();await get('pb-import').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"version":1,"runtimeOutput":"forbidden"}')});await dialog.getByRole('alert').waitFor();
  assert.equal(await get('pb-input').inputValue(),'Guest draft');assert.equal(requests.filter(r=>r.path==='/api/playbook-step').length,0);
});
