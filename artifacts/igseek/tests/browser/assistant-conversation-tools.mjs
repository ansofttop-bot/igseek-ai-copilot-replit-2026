// Actual Assistant UI and controllers; only auth/API responses are local fixtures.
import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createServer,loadConfigFromFile} from 'vite';
import {chromium} from 'playwright-core';
const root=fileURLToPath(new URL('../../',import.meta.url));
let server,browser,origin;
before(async()=>{
 // Production has no dev-only Replit error modal. A transient browser ResizeObserver
 // notification at 200% text resizing otherwise makes this developer overlay
 // intercept all pointer input. Keep actual page exceptions visible and count UA notices.
 const loaded=await loadConfigFromFile({command:'serve',mode:'development'},root+'vite.config.ts');
 server=await createServer({...loaded.config,root,configFile:false,plugins:loaded.config.plugins.filter(p=>p?.name!=='runtime-error-plugin'),logLevel:'error',server:{...loaded.config.server,host:'127.0.0.1',port:0,strictPort:false,hmr:false}});
 await server.listen();origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
});
after(async()=>{await browser?.close();await server?.close();});
const ref=id=>({op:'ref',id}),bin=(op,a,b)=>({op,args:[a,b]});
const formulaSource='23 participants, 3 cards each, 10 spare cards, 8 cards per sheet. PRIVATE_FORMULA.';
const total=bin('add',bin('mul',ref('people'),ref('each')),ref('spare'));
const formula={title:'Card sheets',inputs:[{id:'people',label:'Participants',unit:'people',initial:23,quote:'23 participants'},{id:'each',label:'Cards per person',unit:'cards',initial:3,quote:'3 cards each'},{id:'spare',label:'Spare',unit:'cards',initial:10,quote:'10 spare cards'},{id:'capacity',label:'Sheet capacity',unit:'cards',initial:8,quote:'8 cards per sheet'}],outputs:[{label:'Cards',unit:'cards',expr:total},{label:'Sheets',unit:'sheets',expr:bin('ceilDiv',total,ref('capacity'))}]};
const intentSource='Bring a poster Friday. No paid images. PRIVATE_INTENT.';
const cards=[{kind:'request',quote:'Bring a poster Friday.',interpretation:'Prepare the poster by Friday'},{kind:'constraint',quote:'No paid images.',interpretation:'Use free images only'}];
const sse=(...frames)=>frames.map(([event,data])=>'event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n').join('');
async function fixture(t,{ru=false,mobile=false}={}){
 const ctx=await browser.newContext({locale:ru?'ru-RU':'en-US',viewport:mobile?{width:360,height:720}:{width:1200,height:840},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block',reducedMotion:'reduce'});t.after(()=>ctx.close());
 await ctx.addCookies([{name:'fixture_host_session',value:'approved',url:origin,httpOnly:true,sameSite:'Lax'}]);
 await ctx.addInitScript(({ru})=>{window.__fixtureResizeNotices=0;window.addEventListener('error',e=>{if(!e.error&&e.message==='ResizeObserver loop completed with undelivered notifications.')window.__fixtureResizeNotices++;});localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');localStorage.setItem('igseek:lang',ru?'ru':'en');},{ru});
 const uid='tool_fixture',now=Math.floor(Date.now()/1000),enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const token=enc({alg:'none',typ:'JWT'})+'.'+enc({sub:uid,user_id:uid,iat:now,exp:now+3600,auth_time:now})+'.local-fixture';
 const page=await ctx.newPage(),requests=[],errors=[];const mode={value:'valid'};let held;
 page.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),body=r.request().postData()||'';
  if(u.hostname==='identitytoolkit.googleapis.com'){
   const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':r.request().headers()['access-control-request-headers']||'*'};
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
   const who={localId:uid,email:'tool@example.invalid',displayName:'Fixture',emailVerified:true,providerUserInfo:[{providerId:'password',rawId:'tool@example.invalid',email:'tool@example.invalid'}]};
   if(u.pathname.endsWith('accounts:signInWithPassword'))return r.fulfill({headers,json:{...who,idToken:token,refreshToken:'fixture-refresh',expiresIn:'3600',registered:true}});
   if(u.pathname.endsWith('accounts:lookup'))return r.fulfill({headers,json:{users:[who]}});
   if(u.pathname.endsWith('/recaptchaConfig'))return r.fulfill({headers,json:{recaptchaEnforcementState:[]}});
  }
  if(u.origin!==origin)return r.abort();
  if(u.pathname==='/__tool_sign_in')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'});
  if(u.pathname.startsWith('/api/')){
   const headers=await r.request().allHeaders();requests.push({path:u.pathname,body,headers});
   if(u.pathname==='/api/background-chat')return r.request().method()==='POST'?r.fulfill({status:503,json:{code:'background_unavailable'}}):r.fulfill({status:404,json:{}});
   if(u.pathname==='/api/chat'){
    const b=JSON.parse(body),action=b.assistantConversationAction;
    if(action){
     assert.equal(headers.authorization,'Bearer '+token);assert.match(headers.cookie,/fixture_host_session=approved/);assert.equal(headers['x-google-access-token'],undefined);
     assert.equal(b.messages.length,1);assert.equal(b.messages[0].role,'user');assert.equal(b.workspace,'assistant');assert.equal(b.reasoningEffort,'low');assert.equal(b.freeBasic,true);
     assert.deepEqual(Object.keys(b).sort(),['agent','assistantConversationAction','browserThreadId','freeBasic','messages','model','reasoningEffort','workspace'].sort());
     const txt=b.messages[0].content,source=txt.includes(': ')?txt.slice(txt.indexOf(': ')+2):undefined;
     const a={id:'action_'+randomUUID(),action};
     if(action==='live-formula')Object.assign(a,{source,formula});
     if(action==='decision-inbox')Object.assign(a,{source,cards:mode.value==='empty'?[]:cards});
     if(action==='run-task')Object.assign(a,{source});
     if(mode.value==='fallback'&&action==='live-formula')delete a.formula;
     if(mode.value==='wrong')a.action='brief';
     const frame=['assistant_action',a],done=['done',{}];
     const frames=mode.value==='missing'?[['delta','Tool executed!'],done]:mode.value==='duplicate'?[frame,frame,done]:mode.value==='partial'?[frame]:[frame,done];
     const resp={contentType:'text/event-stream',body:sse(...frames)};
     if(mode.value==='hold'){held={r,resp};return;}
     return r.fulfill(resp);
    }
    if(b.assistantTask)return r.fulfill({contentType:'text/event-stream',body:sse(['task_phase',{phase:'planning'}],['task_plan',{title:'Rows',steps:[{id:'step1',label:'Count lines'}]}],['task_phase',{phase:'running'}],['task_step',{id:'step1',state:'running'}],['task_step',{id:'step1',state:'done'}],['task_phase',{phase:'verifying'}],['task_artifact',{filename:'report.md',mimeType:'text/markdown;charset=utf-8',content:'# Report\nTwo rows.'}],['done',{}])});
    return r.fulfill({contentType:'text/event-stream',body:sse(['delta','Ordinary answer.'],['done',{}])});
   }
   if(u.pathname==='/api/playbook-step')return r.fulfill({json:{formula}});
   return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
  }
  return r.continue();
 });
 await page.goto(origin+'/__tool_sign_in');await page.evaluate(async()=>{const f=await import('/src/lib/firebase.ts');await f.signInWithEmailAndPassword(f.auth,'tool@example.invalid','fixture-only');});
 await page.goto(origin+'/app?tab=assistant',{waitUntil:'domcontentloaded'});
 const view=page.locator('.ig-assistant-view'),composer=view.locator('form.seek-compose textarea'),panel=view.locator('[data-assistant-inline-tool]');
 await composer.waitFor();if(mobile)await page.addStyleTag({content:'html{font-size:200%!important}'});
 const submit=async text=>{await composer.fill(text);await view.locator('form.seek-compose button[type=submit]').click();};
 const open=async(text,kind)=>{await submit(text);await panel.waitFor();assert.equal(await panel.getAttribute('data-assistant-inline-tool'),kind);assert.equal(await page.getByRole('dialog').count(),0);return panel;};
 const close=async()=>{await panel.locator('.ig-inline-tool-close').click();await panel.waitFor({state:'detached'});};
 const calls=()=>requests.filter(r=>r.path==='/api/chat');
 const actions=()=>calls().map(x=>JSON.parse(x.body)).filter(x=>x.assistantConversationAction);
 return{ctx,page,view,composer,panel,submit,open,close,calls,actions,requests,mode,release:async()=>{if(held){await held.r.fulfill(held.resp).catch(()=>{});held=null;}}};
}
test('Native formula proposal and intent review are real interactive inline controllers, one call before explicit review',async t=>{
 const f=await fixture(t);let panel=await f.open('Create a live formula: '+formulaSource,'formula');
 assert.equal(f.calls().length,1);assert.equal(await panel.getByTestId('formula-result-0').count(),0);
 await panel.getByRole('button',{name:'Open this calculator',exact:true}).click();
 assert.match(await panel.getByTestId('formula-result-0').innerText(),/79 cards/);assert.match(await panel.getByTestId('formula-result-1').innerText(),/10 sheets/);
 await panel.getByTestId('formula-value-people').fill('30');assert.match(await panel.getByTestId('formula-result-1').innerText(),/13 sheets/);
 await panel.getByTestId('formula-value-capacity').fill('0');assert.match(await panel.getByTestId('formula-result-1').innerText(),/Cannot calculate/);await f.close();
 assert.equal(f.calls().length,1);assert.ok(!f.requests.some(r=>r.path==='/api/playbook-step'));assert.ok(!await f.page.evaluate(()=>JSON.stringify(localStorage).includes('PRIVATE_FORMULA')));
 panel=await f.open('Review intentions: '+intentSource,'decision');assert.equal(f.calls().length,2);
 await panel.getByTestId('intent-card-0').getByRole('button',{name:'Accept',exact:true}).click();await panel.getByTestId('intent-card-1').getByRole('button',{name:'Defer',exact:true}).click();
 await panel.getByRole('button',{name:'Create editable draft preview',exact:true}).click();const draft=await panel.getByTestId('intent-preview').inputValue();assert.match(draft,/Prepare the poster/);assert.doesNotMatch(draft,/free images/);
 await panel.getByRole('button',{name:'Append unsent draft',exact:true}).click();await panel.waitFor({state:'detached'});assert.equal(await f.composer.inputValue(),draft);assert.equal(f.calls().length,2);
 assert.ok(!await f.page.evaluate(()=>JSON.stringify(localStorage).includes('PRIVATE_INTENT')));
 await f.composer.fill('');f.mode.value='empty';panel=await f.open('Review intentions: '+intentSource,'decision');await panel.getByTestId('intent-empty').waitFor();assert.equal(f.calls().length,3);await f.close();
});
test('RU narrow mobile CSV and source selection run inline without auto-upload or modal; fox keeps only management',async t=>{
 const f=await fixture(t,{ru:true,mobile:true});let panel=await f.open('Сравни две таблицы CSV','living');
 await panel.getByRole('button',{name:'Подставить пример',exact:true}).click();await panel.getByRole('button',{name:'Проверить и зафиксировать',exact:true}).click();
 await panel.getByLabel('Текст обновлённого CSV').fill('id,group,qty\na,Север,6\nb,Юг,500\nc,Север,3');await panel.getByRole('button',{name:'Перепроверить выводы',exact:true}).click();
 assert.equal(await panel.locator('[data-claim=sum]').getAttribute('data-status'),'changed');assert.equal(await panel.locator('[data-claim=count]').getAttribute('data-status'),'same');assert.equal(await panel.locator('[data-claim=threshold]').getAttribute('data-status'),'changed');assert.equal(f.calls().length,1);assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth+2),false);await f.close();
 panel=await f.open('Выбери мои источники','sources');assert.equal(f.calls().length,2);assert.equal(f.requests.filter(x=>x.path==='/api/library').length,0);
 await panel.getByLabel('Файл-источник').setInputFiles({name:'evidence.txt',mimeType:'text/plain',buffer:Buffer.from('PRIVATE_FILE')});await panel.getByText('evidence.txt',{exact:false}).first().waitFor();assert.equal(f.calls().length,2);assert.ok(!f.requests.some(x=>x.body.includes('PRIVATE_FILE')));
 await panel.getByRole('button',{name:'Вернуться к сообщению',exact:true}).click();await panel.waitFor({state:'detached'});assert.match(await f.view.locator('.ig-compose-attachment').getAttribute('aria-label'),/1/);
 await f.submit('Суммируй этот файл');await f.view.getByText('Ordinary answer.',{exact:true}).waitFor();assert.equal(f.calls().length,3);assert.equal(JSON.parse(f.calls().at(-1).body).assistantSources[0].text,'PRIVATE_FILE');
 await f.page.getByRole('button',{name:'Открыть меню ассистента',exact:true}).click();const menu=f.page.getByRole('dialog',{name:'Меню ассистента',exact:true});
 for(const name of ['Живой вывод','Разбор намерения','Живая формула','Запустить задачу','Памятка диалога','Прикрепить источники'])assert.equal(await menu.getByRole('button',{name,exact:true}).count(),0,name);
 assert.equal(await menu.getByRole('button',{name:'Сверка смыслов',exact:true}).count(),1);
 const resizeNotices=await f.page.evaluate(()=>window.__fixtureResizeNotices);console.log('RU 360@200% resize observer notifications:',resizeNotices);assert.ok(resizeNotices<=10,'Repeated resize loop');
});
test('Task requires explicit file + Run, and brief requires explicit Save/append; no separate screen',async t=>{
 const f=await fixture(t);let panel=await f.open('Run a task: Count lines in selected files','run-task');assert.equal(f.calls().length,1);
 assert.equal(await panel.getByLabel('Task goal').inputValue(),'Count lines in selected files');const run=panel.getByRole('button',{name:'Run task',exact:true});assert.ok(await run.isDisabled());
 await panel.getByLabel('Task source file').setInputFiles({name:'rows.txt',mimeType:'text/plain',buffer:Buffer.from('one\ntwo')});await panel.getByText('rows.txt',{exact:false}).first().waitFor();assert.equal(f.calls().length,1);await run.click();
 await panel.getByText('Report verified',{exact:true}).waitFor();assert.equal(f.calls().length,2);const task=JSON.parse(f.calls().at(-1).body);assert.equal(task.assistantTask.sources[0].text,'one\ntwo');assert.equal(task.assistantConversationAction,undefined);await f.close();
 panel=await f.open('Prepare a conversation brief','brief');await panel.getByLabel('Goal',{exact:true}).fill('Keep the original design');assert.equal(f.calls().length,3);
 assert.ok(!await f.page.evaluate(()=>JSON.stringify(localStorage).includes('Keep the original design')));
 await panel.getByRole('button',{name:'Save on device',exact:true}).click();await panel.getByText('Saved on this device.',{exact:true}).waitFor();assert.ok(await f.page.evaluate(()=>JSON.stringify(localStorage).includes('Keep the original design')));
 await panel.getByRole('button',{name:'Insert into draft',exact:true}).click();await panel.waitFor({state:'detached'});assert.match(await f.composer.inputValue(),/Keep the original design/);assert.equal(f.calls().length,3);
});
test('Fallback is explicit only; missing/duplicate/wrong/partial/stale handoff and ordinary formula mention never open a tool',async t=>{
 const f=await fixture(t);f.mode.value='fallback';let panel=await f.open('Create a live formula: '+formulaSource,'formula');assert.equal(f.calls().length,1);assert.equal(await panel.getByTestId('formula-source').inputValue(),formulaSource);
 assert.equal(f.requests.filter(x=>x.path==='/api/playbook-step').length,0);await panel.getByRole('button',{name:'Generate calculator with AI',exact:true}).click();await panel.getByRole('button',{name:'Open this calculator',exact:true}).waitFor();assert.equal(f.requests.filter(x=>x.path==='/api/playbook-step').length,1);await f.close();
 for(const m of ['missing','duplicate','wrong','partial']){f.mode.value=m;const before=await f.view.locator('[role=alert]').count();await f.submit('Create a live formula: '+formulaSource);await f.view.locator('[role=alert]').nth(before).waitFor();assert.equal(await f.panel.count(),0);assert.equal(await f.view.getByText('Tool executed!',{exact:true}).count(),0);}
 f.mode.value='hold';const pending=f.page.waitForRequest(r=>r.url().endsWith('/api/chat')&&r.method()==='POST');await f.submit('Create a live formula: '+formulaSource);await pending;
 await f.page.evaluate(()=>history.pushState(history.state,'','/app?tab=assistant&mode=plans'));await f.release();await f.page.waitForTimeout(100);assert.equal(await f.panel.count(),0);
 await f.page.goto(origin+'/app?tab=assistant');await f.composer.waitFor();f.mode.value='valid';await f.submit('What is a live formula?');await f.view.getByText('Ordinary answer.',{exact:true}).waitFor();assert.equal(JSON.parse(f.calls().at(-1).body).assistantConversationAction,undefined);assert.equal(await f.panel.count(),0);
});

test('Manual compact tool access remains available offline with existing draft, no fake native receipt or requests',async t=>{
 const f=await fixture(t);await f.composer.fill('EXISTING UNSENT');await f.ctx.setOffline(true);
 await f.view.locator('form.seek-compose .seek-plus').click();await f.view.getByRole('button',{name:'Open Living conclusion',exact:true}).click();await f.panel.waitFor();
 assert.equal(await f.panel.getAttribute('data-assistant-inline-tool'),'living');assert.equal(await f.page.getByRole('dialog').count(),0);assert.equal(f.calls().length,0);
 await f.view.getByText('Opened manually. No AI request was made.',{exact:true}).waitFor();await f.panel.getByRole('button',{name:'Try sample',exact:true}).click();await f.panel.getByRole('button',{name:'Check and fix baseline',exact:true}).click();
 assert.match(await f.panel.getByRole('region',{name:'Fixed baseline'}).innerText(),/8/);await f.close();assert.equal(await f.composer.inputValue(),'EXISTING UNSENT');assert.equal(f.calls().length,0);
 await f.ctx.setOffline(false);
});
