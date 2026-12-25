// Actual Assistant composer and SSE parser; simulated provider, no real account or writes.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {preview} from 'vite';
import {chromium} from 'playwright-core';
test('mobile Assistant: an optimizer result does not suggest Google sign-in; explicit calendar request still does',async t=>{
  const root=fileURLToPath(new URL('../../',import.meta.url));
  const server=await preview({root,configFile:false,logLevel:'error',build:{outDir:process.env.IGSEEK_TEST_DIST||'dist/public'},preview:{host:'127.0.0.1',port:0}});
  t.after(()=>server.close());const origin='http://127.0.0.1:'+server.httpServer.address().port;
  const browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-gpu','--disable-dev-shm-usage']});t.after(()=>browser.close());
  const ctx=await browser.newContext({locale:'ru-RU',viewport:{width:393,height:852},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await ctx.addInitScript(()=>{
    localStorage.setItem('igseek:local_user',JSON.stringify({uid:'calendar_fixture',email:'qa@example.invalid',displayName:'QA',token:'fixture'}));
    localStorage.setItem('igseek:has_logged_in','1');localStorage.setItem('igseek:clean_slate_v6','1');localStorage.setItem('igseek:lang','ru');
  });
  let requests=0;const ev=(k,d)=>`event: ${k}\ndata: ${JSON.stringify(d)}\n\n`;
  await ctx.route('**/*',route=>{
    const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
    if(u.pathname==='/api/background-chat'&&route.request().method()==='POST')return route.fulfill({status:503,json:{code:'background_unavailable'}});
    if(u.pathname==='/api/chat'){
      const n=++requests;
      return route.fulfill({contentType:'text/event-stream',body:(n===1?ev('tool_activity',{id:1,state:'complete',tool:'optimize_schedule'}):'')+ev('delta',`Результат ${n}.`)+ev('done',1)});
    }
    if(u.pathname.startsWith('/api/')) return route.fulfill({json:{ok:true,plan:'free',status:'free',data:{},items:[],messages:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();await page.goto(origin+'/app?tab=assistant',{waitUntil:'domcontentloaded'});
  const composer=page.locator('form textarea').last();
  async function send(text,n){await composer.fill(text);await composer.locator('xpath=ancestor::form').locator('button[type="submit"]').click();await page.getByText(`Результат ${n}.`,{exact:true}).last().waitFor();await page.waitForFunction(()=>!document.querySelector('form button[title="Stop generation"]'));}
  await send('Оптимизируй расписание работ одного станка по срокам.',1);
  const hint=page.getByText('Вход в Google Календарь',{exact:true});assert.equal(await hint.count(),0);
  await send('Открой мой календарь',2);await hint.waitFor();assert.equal(requests,2);
});
