import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

// Real Assistant components, deterministic local stream; no provider, auth, or remote calls.
const root = fileURLToPath(new URL('../../', import.meta.url));
let browser, server, origin = process.env.IGSEEK_TEST_URL;
before(async () => {
  if (!origin) {
    server = await preview({ root, configFile: root + 'vite.config.ts', logLevel: 'error', build: {outDir: process.env.IGSEEK_TEST_OUT_DIR || root + 'dist/public'}, preview: { host: '127.0.0.1', port: 0 } });
    origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  }
  browser = await chromium.launch({ executablePath: process.env.IGSEEK_TEST_CHROMIUM, args: ['--disable-gpu', '--disable-dev-shm-usage'] });
});
after(async () => { await browser?.close(); await server?.close(); });
for (const [width, height, theme, reducedMotion] of [[360, 800, 'dark', 'no-preference'], [1024, 800, 'light', 'reduce']]) {
  test(`Assistant motion, ${width}px ${theme}, ${reducedMotion}`, async t => {
    const ctx = await browser.newContext({ viewport: {width, height}, isMobile: width < 600, hasTouch: width < 600, reducedMotion, serviceWorkers: 'block' });
    t.after(() => ctx.close());
    await ctx.addInitScript(theme => {
      localStorage.setItem('igseek:local_user', JSON.stringify({uid:'local_motion_assistant',email:'motion@example.invalid',displayName:'Fixture',token:'fixture'}));
      for (const [key,value] of Object.entries({clean_slate_v6:'1', has_logged_in:'1', lang:'en', theme})) localStorage.setItem('igseek:' + key,value);
      window.bubbleArrivals = {user:0,assistant:0};
      document.addEventListener('transitionrun', event => { const role = event.target.dataset?.assistantBubble; if(role && event.propertyName === 'translate') window.bubbleArrivals[role]++; });
      const previous = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (new URL(input instanceof Request ? input.url : input, location.href).pathname !== '/api/chat') return previous(input, init);
        const body = new ReadableStream({ start(controller) { const encoder=new TextEncoder(); window.emitFrame = (name, data) => {
          controller.enqueue(encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)); if(name === 'done') controller.close();
        }; }});
        return Promise.resolve(new Response(body, {headers:{'Content-Type':'text/event-stream'}}));
      };
    }, theme);
    await ctx.route('**/*', route => {
      const u = new URL(route.request().url());
      if(u.origin !== origin) return route.abort();
      if(u.pathname === '/api/background-chat') return route.fulfill({status:503,json:{code:'background_unavailable'}});
      if(u.pathname.startsWith('/api/')) return route.fulfill({json:{ok:true,items:[],messages:[],data:{}}});
      return route.continue();
    });
    const page=await ctx.newPage(), errors=[];page.on('pageerror', e => errors.push(e.message));page.setDefaultTimeout(15000);
    await page.goto(origin+'/app?tab=assistant', {waitUntil:'domcontentloaded'});
    const feed=page.locator('.ig-a-feed'), intro=feed.locator('.ig-a-welcome h2'), form=page.locator('.ig-assistant-view form.seek-compose');
    const motion = reducedMotion === 'no-preference';
    await intro.waitFor(); await page.waitForFunction(()=>!document.getElementById('ig-launch'));
    const keyframe = loc => loc.evaluate(el=>getComputedStyle(el).animationName);
    assert.equal(await keyframe(intro), motion ? 'ig-am-settle' : 'none');
    const summary=feed.locator('.ig-a-examples summary'); await summary.focus(); await page.keyboard.press('Enter');
    const example=feed.locator('.ig-a-examples[open] > p'); await example.waitFor(); assert.equal(await keyframe(example),motion ? 'ig-am-settle' : 'none');
    const name=page.locator('.ig-fox-name-edit'); await name.click(); await page.getByTestId('assistant-name-dialog').waitFor(); await page.keyboard.press('Escape'); await page.getByTestId('assistant-name-dialog').waitFor({state:'hidden'}); await page.waitForFunction(()=>document.activeElement?.classList.contains('ig-fox-name-edit'));
    assert.equal(await name.evaluate(e=>document.activeElement===e),true);
    const field = form.locator('textarea'), send = form.locator('button[type=submit]');
    await field.fill('Explain the weather in two sentences.');
    const focused = () => field.evaluate(el => el.ownerDocument.activeElement === el);
    await field.dispatchEvent('compositionstart');
    if (width < 600) await send.tap(); else await send.click();
    assert.equal(await feed.locator('[data-assistant-turn="user"]').count(), 0, 'IME candidate must not submit or clear draft');
    assert.equal(await focused(), true);
    await field.dispatchEvent('compositionend');
    if (width < 600) await send.tap(); else await field.press('Enter');
    await page.waitForFunction(()=>typeof window.emitFrame==='function');
    assert.equal(await focused(), width >= 600, 'dismiss only the mobile editing session');
    await field.fill('Keep this next draft');
    const frame = (name, data) => page.evaluate(([n,d])=>window.emitFrame(n,d),[name,data]);
    const receipt=feed.locator('.ig-assistant-receipt');
    await frame('tool_activity',{id:1,tool:'web_search',state:'running'});await receipt.waitFor();
    await frame('delta','Today looks clear.'); const answer=feed.locator('[data-assistant-bubble="assistant"]'); await answer.waitFor();
    if(motion) await page.waitForFunction(()=>window.bubbleArrivals.assistant===1);
    await frame('delta',' Tomorrow may differ.');
    await page.waitForFunction(()=>document.querySelector('[data-assistant-bubble="assistant"]')?.textContent.includes('Tomorrow'));
    assert.equal(await focused(), true, 'later stream chunks must not close a reopened keyboard');
    assert.equal(await field.inputValue(), 'Keep this next draft');
    // Long growth while following, then an intentional scroll away. A later
    // chunk may not move the reader; an explicit jump returns to the tail.
    await frame('delta', ' Additional fixture words.'.repeat(420));
    const atBottom=()=>page.waitForFunction(()=>{ const f=document.querySelector('.ig-a-feed'); return f && f.scrollHeight-f.clientHeight>200 && f.scrollHeight-f.clientHeight-f.scrollTop<=2; });
    await atBottom();
    // A small deliberate upward scroll during streaming is still reading intent.
    const nearTail = await feed.evaluate(el => {const y=el.scrollTop-24; el.scrollTop=y; return y;});
    const jump=page.getByRole('button',{name:'Jump to latest'});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await jump.count(),0,'do not overlay the tail after a small upward gesture');
    await frame('delta',' Small tail check.');
    await page.waitForFunction(()=>document.querySelector('[data-assistant-bubble="assistant"]').textContent.includes('Small tail check.'));
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.ok(Math.abs((await feed.evaluate(el=>el.scrollTop))-nearTail)<=2, 'small reader scroll should not be overridden');
    // The paused reader may become far from the tail without another scroll
    // gesture when more content arrives. That alone should reveal the button.
    await frame('delta','\n\n'+('Later paragraph for the local fixture.\n\n').repeat(12)+'Last added paragraph.');
    await jump.waitFor({timeout:1800});
    assert.ok(Math.abs((await feed.evaluate(el=>el.scrollTop))-nearTail)<=2, 'growing gap must reveal the button without stealing reading position');
    await feed.evaluate(el => {el.scrollTop=70;});
    await jump.waitFor();
    await frame('delta',' Additional detail.'.repeat(160)+' Last chunk.');
    await page.waitForFunction(()=>document.querySelector('[data-assistant-bubble="assistant"]').textContent.includes('Last chunk.'));
    assert.ok(Math.abs((await feed.evaluate(el=>el.scrollTop))-70)<=2, 'reading position must not move by itself');
    await jump.click(); await atBottom();
    await frame('tool_activity',{id:1,tool:'web_search',state:'complete'}); await frame('done',{});
    const completion=receipt.locator('button.is-done > .ig-exec-done-ico');await completion.waitFor();
    assert.equal(await keyframe(completion),motion ? 'ig-am-ink' : 'none');
    await receipt.getByRole('button').first().click(); const detail=page.getByRole('dialog'); await detail.waitFor(); await page.keyboard.press('Escape');await detail.waitFor({state:'hidden'});
    await feed.locator('.ig-a-turn-actions button').first().waitFor();
    assert.deepEqual(await page.evaluate(()=>window.bubbleArrivals),motion?{user:1,assistant:1}:{user:0,assistant:0});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await page.goto(origin+'/app?tab=chat',{waitUntil:'domcontentloaded'}); await page.waitForFunction(()=>document.querySelector('.seek-shell:not([data-page="assistant"])'));
    assert.equal(await page.evaluate(()=>document.getAnimations().some(a=>(a.animationName||'').startsWith('ig-am-'))),false);
    assert.deepEqual(errors,[]);
  });
}

// A small deliberate scroll must relinquish following, but must not place the
// floating return button over the completed message's actionable toolbar.
for (const [width, height, reducedMotion] of [[320,740,'no-preference'],[390,844,'reduce'],[1280,800,'no-preference']]) {
  test(`Assistant tail actions stay hittable: ${width}px, ${reducedMotion}`, async t => {
    const ctx = await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600,reducedMotion,serviceWorkers:'block'});
    t.after(()=>ctx.close());
    await ctx.addInitScript(()=>{
      localStorage.setItem('igseek:local_user',JSON.stringify({uid:'local_tail_actions',email:'tail@example.invalid',displayName:'Fixture',token:'fixture'}));
      for(const [key,value] of Object.entries({clean_slate_v6:'1',has_logged_in:'1',lang:'ru',theme:'dark'})) localStorage.setItem('igseek:'+key,value);
      const previous=window.fetch.bind(window);
      window.fetch=(input,init)=>{
        if(new URL(input instanceof Request?input.url:input,location.href).pathname!=='/api/chat')return previous(input,init);
        const body=new ReadableStream({start(controller){
          const encoder=new TextEncoder();
          controller.enqueue(encoder.encode('event: delta\ndata: '+JSON.stringify(Array.from({length:80},(_,i)=>'Строка '+i+' проверочного сообщения.').join('\n\n'))+'\n\nevent: done\ndata: 1\n\n'));
          controller.close();
        }});
        return Promise.resolve(new Response(body,{headers:{'Content-Type':'text/event-stream'}}));
      };
    });
    await ctx.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin)return route.abort();
      if(u.pathname==='/api/background-chat')return route.fulfill({status:503,json:{code:'background_unavailable'}});
      if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],messages:[],data:{}}});
      return route.continue();
    });
    const page=await ctx.newPage();page.setDefaultTimeout(15000);
    await page.goto(origin+'/app?tab=assistant',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>!document.getElementById('ig-launch'));
    const feed=page.locator('.ig-a-feed');
    const form=page.locator('.ig-assistant-view form.seek-compose');
    await form.locator('textarea').fill('Локальный проверочный запрос.');
    await form.locator('button[type=submit]').click();
    const actions=feed.locator('.ig-a-turn-actions').last();
    await actions.getByRole('button',{name:'Повторить',exact:true}).waitFor();
    await page.waitForFunction(()=>{const f=document.querySelector('.ig-a-feed');return f&&f.scrollTop>200&&f.scrollHeight-f.clientHeight-f.scrollTop<=2;});
    const jump=page.getByRole('button',{name:'К последнему сообщению'});
    const setGap=gap=>feed.evaluate(async (el,gap)=>{
      el.scrollTop=el.scrollHeight-el.clientHeight-gap;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      return el.scrollHeight-el.clientHeight-el.scrollTop;
    },gap);
    const assertActionsHit=async ()=>{
      const hits=await actions.locator('button').evaluateAll(buttons=>buttons.map(button=>{
        const r=button.getBoundingClientRect();
        const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        return {name:button.textContent.trim(),hit:hit?.closest('button')?.textContent.trim(),ok:button.contains(hit)};
      }));
      assert.ok(hits.length>=3,JSON.stringify(hits));
      assert.ok(hits.every(x=>x.ok),JSON.stringify({width,hits}));
    };
    assert.ok(Math.abs((await setGap(6))-6)<=1);
    await assertActionsHit();
    assert.equal(await jump.count(),0,'no overlay while the latest actions remain in reach');
    await setGap(140);await jump.waitFor();
    await setGap(100);assert.equal(await jump.count(),1,'avoid flicker during a near-threshold gesture');
    await setGap(6);await jump.waitFor({state:'detached'});
    await assertActionsHit();
    await setGap(100);assert.equal(await jump.count(),0,'avoid flicker into the threshold band from below');
    await setGap(140);await jump.click();
    await page.waitForFunction(()=>{const f=document.querySelector('.ig-a-feed');return f.scrollHeight-f.clientHeight-f.scrollTop<=2;});
    assert.equal(await jump.count(),0);
  });
}
