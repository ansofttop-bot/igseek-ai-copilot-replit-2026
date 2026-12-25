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
      if(u.pathname==='/api/playbook-step'&&u.searchParams.get('purpose')==='live-formula'){
        if(protectedHost && !headers.cookie?.split(/;\s*/).includes('fixture_host_session=approved'))
          return r.fulfill({status:401,contentType:'text/html',body:'Hosting authentication required'});
        if(protectedHost && headers.authorization!=='Bearer '+token)
          return r.fulfill({status:401,json:{error:'Sign in required.'}});

        if(mode.value==='limit')return r.fulfill({status:429,json:{error:'limit'}});
        if(mode.value==='hold'){held=r;return;}
        const parsed=JSON.parse(body);
        if(mode.value==='invalid')return r.fulfill({json:{formula:{...cardFormula,outputs:[{label:'Bad',unit:'',expr:{op:'eval',code:'1+1'}}]}}});
        const formula=parsed.source.includes('damaged')?inventoryFormula:parsed.source.includes('unknown capacity')?{...cardFormula,inputs:cardFormula.inputs.map(x=>x.id==='capacity'?{...x,initial:null,quote:null}:x)}:cardFormula;
        return r.fulfill({json:{formula}});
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
  const view=page.locator('.ig-assistant-view'),title=ru?'Живая формула':'Live Formula';
  const dialog=page.getByRole('dialog',{name:title,exact:true});
  if(mobile)await page.addStyleTag({content:'html{font-size:200%!important}'});
  async function open(){
    await page.getByRole('button',{name:ru?'Открыть меню ассистента':'Open Assistant menu',exact:true}).click();
    await page.getByRole('dialog',{name:ru?'Меню ассистента':'Assistant menu',exact:true}).getByRole('button',{name:title,exact:true}).click();
    if(signed)await dialog.waitFor();
  }
  return {page,dialog,view,requests,mode,token,open,release:async()=>{if(held){await held.fulfill({json:{formula:{...cardFormula,title:'LATE_IGNORED'}}}).catch(()=>{});held=null;}}};
}



const ref=id=>({op:'ref',id}),bin=(op,a,b)=>({op,args:[a,b]});
const cardSource="23 participants, 3 cards each, 10 spare cards, 8 cards per sheet. How many sheets? PRIVATE_FORMULA_SOURCE.";
const inventorySource="25 items, 7 damaged, 6 per box. How many boxes? PRIVATE_FORMULA_SOURCE.";
const total=bin('add',bin('mul',ref('people'),ref('each')),ref('spare')),rem=bin('sub',ref('items'),ref('damaged'));
const cardFormula={title:'Card sheets',inputs:[{id:'people',label:'Participants',unit:'people',initial:23,quote:'23 participants'},{id:'each',label:'Cards per person',unit:'cards',initial:3,quote:'3 cards each'},{id:'spare',label:'Spare',unit:'cards',initial:10,quote:'10 spare cards'},{id:'capacity',label:'Sheet capacity',unit:'cards',initial:8,quote:'8 cards per sheet'}],outputs:[{label:'Cards',unit:'cards',expr:total},{label:'Sheets',unit:'sheets',expr:bin('ceilDiv',total,ref('capacity'))}]};
const inventoryFormula={title:'Packing',inputs:[{id:'items',label:'Items',unit:'items',initial:25,quote:'25 items'},{id:'damaged',label:'Damaged',unit:'items',initial:7,quote:'7 damaged'},{id:'box',label:'Box size',unit:'items',initial:6,quote:'6 per box'}],outputs:[{label:'Remaining',unit:'items',expr:rem},{label:'Boxes',unit:'boxes',expr:bin('ceilDiv',rem,ref('box'))}]};
const calls=f=>f.requests.filter(r=>r.path==='/api/playbook-step');
for(const opts of [{ru:false,mobile:false,protectedHost:true},{ru:true,mobile:true}])test("actual Assistant editable arithmetic result, distinct source ("+(opts.ru?"RU 360 200% inventory":"EN protected hosting sheets")+")",async t=>{
 const f=await fixture(t,opts),{page,dialog,view}=f,tr=(en,ru)=>opts.ru?ru:en;
 await view.locator('textarea').fill("EXISTING UNSENT");
 await f.open();assert.equal(calls(f).length,0);
 const src=dialog.getByTestId('formula-source'),send=dialog.getByRole('button',{name:tr('Generate calculator with AI','Создать калькулятор с ИИ'),exact:true});
 const source=opts.ru?inventorySource:cardSource;
 assert.ok(await send.isDisabled());await src.fill(source);assert.equal(calls(f).length,0);await send.click();
 await dialog.getByRole('heading',{name:tr('Review the proposed calculator','Проверьте предложенный калькулятор'),exact:true}).waitFor();
 assert.equal(calls(f).length,1);const call=calls(f)[0],body=JSON.parse(call.body);
 assert.deepEqual(body,{workspace:'chat',textOnly:true,purpose:'live-formula',source,locale:opts.ru?'ru':'en',model:'instinct',reasoningEffort:'low',freeBasic:true});
 assert.equal(call.headers.authorization,'Bearer '+f.token);assert.equal(call.headers['x-google-access-token'],undefined);
 if(opts.protectedHost)assert.match(call.headers.cookie,/fixture_host_session=approved/);
 assert.equal(await dialog.getByTestId('formula-result-0').count(),0);
 assert.match(await dialog.innerText(),opts.ru?/не проверенной трактовкой/:/not validated interpretations/);
 const proposal=opts.ru?inventoryFormula:cardFormula;for(const input of proposal.inputs)assert.ok(await dialog.getByTestId('formula-input-card-'+input.id).getByText(input.quote,{exact:true}).count());
 await dialog.getByRole('button',{name:tr('Open this calculator','Открыть этот калькулятор'),exact:true}).click();
 const calc=i=>dialog.getByTestId('formula-result-'+i),val=id=>dialog.getByTestId('formula-value-'+id);
 assert.match(await calc(0).innerText(),opts.ru?/18 items/:/79 cards/);assert.match(await calc(1).innerText(),opts.ru?/3 boxes/:/10 sheets/);
 if(opts.ru){
  await val('damaged').fill('30');assert.match(await calc(0).innerText(),/Нельзя посчитать/);assert.match(await calc(1).innerText(),/Нельзя посчитать/);
  await val('damaged').fill('7');await val('box').fill('0');assert.match(await calc(0).innerText(),/18 items/);assert.match(await calc(1).innerText(),/Нельзя посчитать/);
 }else{
  await val('people').fill('30');assert.match(await calc(0).innerText(),/100 cards/);assert.match(await calc(1).innerText(),/13 sheets/);
  await val('capacity').fill('0');assert.match(await calc(0).innerText(),/100 cards/);assert.match(await calc(1).innerText(),/Cannot calculate/);
  await val('people').fill('1000000000');await val('each').fill('1000000000');assert.match(await calc(0).innerText(),/Cannot calculate/);
 }
 assert.equal(calls(f).length,1);
 await dialog.getByRole('button',{name:tr('Reset starting values','Сбросить исходные значения'),exact:true}).click();
 assert.match(await calc(0).innerText(),opts.ru?/18 items/:/79 cards/);assert.match(await calc(1).innerText(),opts.ru?/3 boxes/:/10 sheets/);
 assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth+2),false);
 await dialog.getByRole('button',{name:tr('Close','Закрыть'),exact:true}).click();await dialog.waitFor({state:'detached'});
 assert.equal(await view.locator('textarea').inputValue(),"EXISTING UNSENT");
 assert.equal(f.requests.filter(r=>r.path==='/api/chat').length,0);assert.equal(calls(f).length,1);
 assert.ok(!f.requests.some(r=>r.path!=='/api/playbook-step'&&/PRIVATE_FORMULA_SOURCE/.test(r.body)));
 assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('PRIVATE_FORMULA_SOURCE')));
 await dialog.waitFor({state:'detached'});const menu=page.getByRole('dialog',{name:tr('Assistant menu','Меню ассистента'),exact:true});
 await menu.getByRole('button',{name:tr('Live Formula','Живая формула'),exact:true}).click();await dialog.waitFor();assert.equal(await src.inputValue(),'');
});
test("missing initial is truly unknown; malformed/no result, limit, stop and late navigation",async t=>{
 const f=await fixture(t),{page,dialog,mode}=f;await f.open();const src=dialog.getByTestId('formula-source'),send=dialog.getByRole('button',{name:'Generate calculator with AI',exact:true});
 await src.fill(cardSource.replace('8 cards per sheet','unknown capacity'));await send.click();
 await dialog.getByRole('button',{name:'Open this calculator',exact:true}).click();
 assert.equal(await dialog.getByTestId('formula-value-capacity').inputValue(),'');
 assert.match(await dialog.getByTestId('formula-result-0').innerText(),/79 cards/);assert.match(await dialog.getByTestId('formula-result-1').innerText(),/Cannot calculate/);
 await dialog.getByTestId('formula-value-capacity').fill('8');assert.match(await dialog.getByTestId('formula-result-1').innerText(),/10 sheets/);assert.equal(calls(f).length,1);
 await dialog.getByRole('button',{name:'New problem (discard calculator)',exact:true}).click();
 await src.fill(cardSource);mode.value='invalid';await send.click();await dialog.getByRole('alert').waitFor();assert.equal(await dialog.getByTestId('formula-output-0').count(),0);
 mode.value='limit';await send.click();await dialog.getByRole('alert').filter({hasText:'limit'}).waitFor();assert.equal(calls(f).length,3);
 mode.value='hold';let pending=page.waitForRequest(r=>r.url().includes('purpose=live-formula')&&r.method()==='POST');await send.click();await pending;
 await dialog.getByRole('button',{name:'Stop',exact:true}).click();await f.release();assert.equal(await dialog.getByTestId('formula-output-0').count(),0);
 pending=page.waitForRequest(r=>r.url().includes('purpose=live-formula')&&r.method()==='POST');await send.click();await pending;
 await page.evaluate(()=>history.pushState(history.state,'','/app?tab=assistant&mode=plans'));await dialog.waitFor({state:'detached'});await f.release();
 assert.equal(await page.getByText('LATE_IGNORED',{exact:true}).count(),0);assert.equal(calls(f).length,5);assert.equal(f.requests.filter(r=>r.path==='/api/chat').length,0);
 assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('PRIVATE_FORMULA_SOURCE')));
});
test("sign-out aborts selected account request",async t=>{
 const f=await fixture(t),{page,dialog,mode}=f;await f.open();await dialog.getByTestId('formula-source').fill(cardSource);
 mode.value='hold';const pending=page.waitForRequest(r=>r.url().includes('purpose=live-formula')&&r.method()==='POST');
 await dialog.getByRole('button',{name:'Generate calculator with AI',exact:true}).click();await pending;
 await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.auth.signOut();});await dialog.waitFor({state:'detached'});await f.release();
 assert.equal(await page.getByText('LATE_IGNORED',{exact:true}).count(),0);assert.equal(calls(f).length,1);assert.equal(f.requests.filter(r=>r.path==='/api/chat').length,0);
 assert.ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('PRIVATE_FORMULA_SOURCE')));
});
