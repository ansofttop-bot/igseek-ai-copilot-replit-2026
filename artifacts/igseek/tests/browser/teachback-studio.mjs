// Local user-path test. No real account, saved lesson, provider calls or external network.
import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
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
for(const mobile of [false,true])test('Chat → Plugins → local Teachback: '+(mobile?'RU mobile':'EN desktop'),async t=>{
  const ctx=await browser.newContext({locale:mobile?'ru-RU':'en-US',viewport:mobile?{width:360,height:720}:{width:1200,height:840},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block',reducedMotion:'reduce'});t.after(()=>ctx.close());
  await ctx.addInitScript(mobile=>{
    localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');
    localStorage.setItem('igseek:local_user',JSON.stringify({uid:'guest',email:'guest@example.invalid',displayName:'Guest',token:'fixture'}));
    localStorage.setItem('igseek:lang',mobile?'ru':'en');
  },mobile);
  const external=[],sent=[],errors=[];
  await ctx.route('**/*',r=>{
    const u=new URL(r.request().url()),body=r.request().postData()||'';
    if(u.origin!==origin){external.push([u.href,body]);return r.abort();}
    if(u.pathname.startsWith('/api/')){sent.push([u.pathname,body]);return r.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});}
    return r.continue();
  });
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
  await page.goto(origin+'/app?tab=chat',{waitUntil:'domcontentloaded'});
  const plus=page.locator('form.seek-compose button.seek-plus'),dialog=page.getByTestId('tb-studio'),get=id=>dialog.getByTestId(id);
  async function open(keyboard=false){
    if(keyboard){await plus.focus();await plus.press('Enter');}else await plus.click();await page.locator('.seek-attach').getByRole('button',{name:mobile?'Плагины':'Plugins',exact:true}).click();
    await page.locator('.seek-plugins [data-more-plugins]').click();
    await page.getByRole('button',{name:mobile?'IGseek Ученик':'IGseek Teachback',exact:true}).click();await dialog.waitFor();
  }
  await open();assert.ok(await get('tb-heading').evaluate(e=>e===document.activeElement));
  for (const k of ['Shift+Tab','Tab','Tab']){await page.keyboard.press(k);assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)));}
  // Once static code has loaded, sever the network. The complete lesson still works.
  await ctx.setOffline(true);
  await page.evaluate(()=>{
    globalThis.tbWrites=[];
    const store=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){globalThis.tbWrites.push(String(k)+':'+String(v));return store.call(this,k,v);};
    for(const k of ['add','put']){const fn=IDBObjectStore.prototype[k];IDBObjectStore.prototype[k]=function(...args){globalThis.tbWrites.push(JSON.stringify(args));return fn.apply(this,args);};}
  });
  const start=[external.length,sent.length],privateText='TEACH_PRIVATE_';
  await get('tb-task').fill(privateText+'Incoming briefs');
  await get('tb-field-0').fill('Deadline');await get('tb-field-1').fill('Known team');
  await get('tb-field-0').fill('Café');await get('tb-field-1').fill('Cafe\u0301');assert.ok(await get('tb-start').isDisabled());
  await get('tb-field-0').fill('Deadline');await get('tb-field-1').fill('Known team');
  await get('tb-label-0').fill('Café');await get('tb-label-1').fill('Cafe\u0301');assert.ok(await get('tb-start').isDisabled());
  await get('tb-label-0').fill('Take now');await get('tb-label-1').fill('Defer');
  await get('tb-more-field').click();await get('tb-field-2').fill('Unused');
  await get('tb-more-field').click();assert.ok(await get('tb-field-3').count());assert.equal(await get('tb-more-field').count(),0);
  await get('tb-less-field').click();await get('tb-less-field').click();
  await get('tb-start').click();
  async function card(name,bits,hold=false){
    await get('tb-add-'+(hold?'holdout':'train')).click();await get('tb-card-title').fill(privateText+name);
    assert.ok(await get('tb-save-card').isDisabled());
    for(let i=0;i<bits.length;i++)await get('tb-v-'+i+'-'+bits[i]).click();
    await get('tb-save-card').click();
  }
  await card('launch',[1,1]);await card('later',[0,0]);await card('switch',[1,0]);await card('unseen',[0,1],true);await card('repeat',[1,1],true);
  await get('tb-all').click();
  await get('tb-mark-c1-1').click();await get('tb-mark-c2-0').click();
  assert.match(await get('tb-count').innerText(),/: 4\b/);assert.match(await get('tb-next').innerText(),/TEACH_PRIVATE_switch/);
  await get('tb-skip').click();assert.equal(await get('tb-next').count(),0);
  await get('tb-mark-c3-1').click();assert.match(await get('tb-count').innerText(),/: 2\b/);
  await get('tb-predict-c4').click();assert.match(await get('tb-prediction').innerText(),/No prediction|Нет прогноза/);assert.equal(await get('tb-verdict-1').count(),0);
  await get('tb-predict-c5').click();assert.match(await get('tb-prediction').innerText(),/Repeat:|Повтор:/);assert.match(await get('tb-prediction').innerText(),/hasn’t been confirmed|не подтверждено/);
  await get('tb-rule').selectOption('literal:0');await get('tb-confirm').click();await get('tb-predict-c4').click();
  assert.match(await get('tb-prediction').innerText(),/Новое сочетание|New combination/);assert.match(await get('tb-prediction').innerText(),/Прогноз: Defer|Prediction: Defer/);await get('tb-verdict-1').click();assert.match(await get('tb-verdict').innerText(),/Не совпало|Different/);
  await card('mistake',[1,1]);assert.equal(await get('tb-prediction').count(),0);await get('tb-mark-c6-0').click();
  assert.match(await get('tb-conflict').innerText(),/TEACH_PRIVATE_launch/);assert.match(await get('tb-conflict').innerText(),/TEACH_PRIVATE_mistake/);
  await get('tb-delete-c6').click();assert.equal(await get('tb-conflict').count(),0);
  // No clipping at 360 CSS pixels or at twice-normal text size.
  const layout=()=>dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.querySelector('[data-testid="tb-analysis"]').scrollWidth<=el.querySelector('[data-testid="tb-analysis"]').clientWidth+1);
  assert.ok(await layout());await page.addStyleTag({content:'html {font-size:200% !important}'});assert.ok(await layout());
  await get('tb-reset').click();await get('tb-reset-warning').waitFor();
  assert.ok(await get('tb-row-c1').isVisible());await get('tb-reset-confirm').click();await get('tb-setup').waitFor();assert.equal(await get('tb-count').count(),0);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});await plus.waitFor();await page.waitForFunction(()=>document.activeElement?.matches('button.seek-plus'));
  assert.ok(!(await page.locator('main').allTextContents()).join('').includes(privateText));
  assert.ok(!(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,globalThis.tbWrites]))).includes(privateText));
  assert.ok(!JSON.stringify([...external.slice(start[0]),...sent.slice(start[1])]).includes(privateText));
  assert.ok(!sent.slice(start[1]).some(([p])=>/chat|completion|assistant|playbook|teachback/i.test(p)));
  await open(true);assert.equal(await get('tb-task').inputValue(),'');assert.equal(await get('tb-row-c1').count(),0);
  assert.deepEqual(errors,[]);
});

test('lesson UI and fitter have no network, history, file or storage APIs',async()=>{
  for(const name of ['src/components/workspace/TeachbackStudio.tsx','src/lib/teachback.ts']){
    const source=await readFile(root+name,'utf8');
    assert.doesNotMatch(source,/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|showSaveFilePicker|FileReader|supabase|firebase|clipboard|postMessage)\b/);
  }
});
