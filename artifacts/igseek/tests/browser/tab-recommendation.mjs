// IGSEEK_TEST_CHROMIUM=/path/to/chromium node --test tests/browser/tab-recommendation.mjs
// Full app clients with a synthetic SSE server and strictly blocked off-origin requests.
import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {chromium,devices} from 'playwright-core';
const root=fileURLToPath(new URL('../../',import.meta.url));
let server,browser,base;
before(async()=>{
  server=await createServer({root,configFile:root+'vite.config.ts',logLevel:'error',server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false}});
  await server.listen();base='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--disable-gpu','--renderer-process-limit=2']});
});
after(async()=>{await browser?.close();await server?.close();});
for(const size of ['desktop','mobile'])for(const origin of ['chat','assistant','engine'])test(size+' '+origin+' recommendation, explicit actions only',{timeout:90000},async t=>{
  const language=size==='mobile'?'ru':'en',target=origin==='engine'?'chat':'engine',request='Visible routing request.';
  const ctx=await browser.newContext({...(size==='mobile'?{...devices['Pixel 7'],deviceScaleFactor:1}:{viewport:{width:1250,height:840}}),permissions:['clipboard-read','clipboard-write'],serviceWorkers:'block',reducedMotion:'reduce'});t.after(()=>ctx.close());
  await ctx.addInitScript(lang=>{
    const uid='local_route_fixture';
    localStorage.setItem('igseek:local_user',JSON.stringify({uid,email:'demo@example.invalid',displayName:'Fixture',token:'fixture'}));
    localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:has_logged_in','1');localStorage.setItem('igseek:lang',lang);
  },language);
  let requests=0;
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url());if(url.origin!==base)return route.abort();
    if(url.pathname==='/api/chat'){requests++;return route.fulfill({contentType:'text/event-stream',body:'event: tab_transition_event\ndata: '+JSON.stringify({targetTab:target,suggestedPrompt:'PRIVATE_FOREIGN_TEXT',title:'UNTRUSTED_LABEL'})+'\n\nevent: done\ndata: 1\n\n'});}
    if(url.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,data:{},items:[],messages:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();await page.goto(base+'/app?tab='+origin,{waitUntil:'domcontentloaded'});
  const input=page.locator('textarea:visible').last();await input.fill(request,{timeout:35000});
  if(origin==='assistant')await input.evaluate(e=>e.closest('form').requestSubmit());
  else if(origin==='chat')await page.getByRole('button',{name:language==='ru'?'Отправить':'Send',exact:true}).click();
  else await input.press('Enter');
  const card=page.locator('[data-tab-recommendation="'+target+'"]');
  await card.waitFor({timeout:15000}).catch(async e=>{throw new Error('No card: '+requests+' request(s). '+(await page.locator('body').innerText()).slice(-800),{cause:e});});
  assert.equal(new URL(page.url()).searchParams.get('tab'),origin);assert.equal(requests,1);
  assert.ok(!(await card.textContent()).includes('PRIVATE_FOREIGN_TEXT'));assert.ok(!(await card.textContent()).includes('UNTRUSTED_LABEL'));
  const box=await card.boundingBox();assert.ok(box.width>80 && box.x>=-1 && box.x+box.width<=page.viewportSize().width+1);
  await card.getByRole('button',{name:language==='ru'?'Скопировать мой запрос':'Copy my request'}).click();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),request);assert.equal(requests,1);
  const open=card.getByRole('button',{name:new RegExp(language==='ru'?'Открыть':'Open')});await open.click();
  await page.waitForURL(u=>u.searchParams.get('tab')===target,{timeout:12000});
  assert.equal(requests,1);assert.ok(!page.url().includes('Visible')&&!page.url().includes('PRIVATE'));
  const destInput=page.locator('textarea:visible').last();if(await destInput.count())assert.notEqual(await destInput.inputValue(),request);
});
