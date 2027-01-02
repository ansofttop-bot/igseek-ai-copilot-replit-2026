// Run after the frontend build with IGSEEK_TEST_CHROMIUM when using system Chrome.
// Exercise the same production route and portals as the app, with demo-only local
// account data. Deny external traffic; opening the menus must not invoke a model.
import assert from "node:assert/strict";
import {after, before, test} from "node:test";
import {mkdir} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright-core";
import {preview} from "vite";

let server, origin;
const screenshots = process.env.IGSEEK_TOOL_WINDOW_SHOTS;
before(async () => {
  server = await preview({
    root: fileURLToPath(new URL("../../", import.meta.url)), configFile: false, logLevel: "error",
    build: {outDir: process.env.IGSEEK_TEST_DIST || "dist/public"}, preview: {host: "127.0.0.1", port: 0},
  });
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  if (screenshots) await mkdir(screenshots, {recursive: true});
});
after(async () => { await server?.close(); });

async function fits(loc) {
  assert.ok(await loc.evaluate(e => {
    const rect = e.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= innerWidth+1 && e.scrollWidth <= e.clientWidth+1;
  }), 'No viewport or content overflow: '+loc);
}
async function capture(loc, name) {
  if (screenshots) await loc.screenshot({path:join(screenshots, name+'.png'), animations:'disabled'});
}
const configs = [
  ['mobile',390,844,'dark','default','new'], ['desktop',1360,820,'light','default','new'],
  ['custom',320,640,'light','emerald','new'], ['classic',390,844,'dark','default','old'],
];
for (const [name,width,height,theme,accent,layout] of configs) test('Tool menus: '+name, async t => {
  const browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM,
    args:["--disable-gpu","--disable-dev-shm-usage"]});
  t.after(()=>browser.close());
  const ctx=await browser.newContext({viewport:{width,height}, isMobile:width<600, hasTouch:width<600,
    locale:'ru-RU', colorScheme:theme, serviceWorkers:'block', reducedMotion:name==='custom'?'reduce':'no-preference'});
  await ctx.addInitScript(({theme,accent,layout})=>{
    if(localStorage.getItem('igseek:clean_slate_v6'))return;
    const uid='tool_menus_fixture',user={uid,email:'demo@example.invalid',displayName:'Demo',token:'fixture'};
    const profile={id:uid,theme,accent,lang:'ru',defaults_v2_migrated:true,new_chat_layout:layout};
    const values={clean_slate_v6:'1',has_logged_in:'1',theme,accent,lang:'ru',local_user:JSON.stringify(user),
      ['new-chat-layout:'+uid]:layout,['local_db:profiles']:JSON.stringify({[uid]:profile}),['pro_reg_offer_shown:'+uid]:'1'};
    for(const [k,v] of Object.entries(values))localStorage.setItem('igseek:'+k,v);
  },{theme,accent,layout});
  const providerCalls=[],errors=[];
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) return route.abort();
    if(url.pathname==='/api/chat') providerCalls.push(url.pathname);
    if(url.pathname.startsWith('/api/')) return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page=await ctx.newPage();page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  const open=async tab=>{
    await page.goto(origin+'/app?tab='+tab,{waitUntil:'domcontentloaded'});
    await page.locator('#ig-launch').waitFor({state:'detached'});
    await page.locator('.seek-root[data-workspace-interface="'+(layout==='new'?'signature':'classic')+'"]').waitFor();
  };
  await open('chat');
  await page.locator('.seek-plus').click();
  const attach=page.locator('.seek-attach'); await fits(attach);
  assert.equal(await attach.locator('.ig-tools-attach-title').isVisible(),layout==='new');
  await attach.locator('[data-disclosure]').click();
  const menu=page.locator('.seek-plugins');await fits(menu);
  if(layout==='new'){
    const expected=theme==='dark'?'rgb(0, 0, 0)':'rgb(255, 255, 255)';
    const bg=loc=>loc.evaluate(e=>getComputedStyle(e).backgroundColor);
    assert.equal(await bg(menu),expected);
    assert.equal(await page.locator('html').getAttribute('data-accent'),accent);
    if(name==='custom') assert.equal(await menu.evaluate(e=>getComputedStyle(e).animationName),'none');
    for(const row of await menu.locator('.seek-option button').all()) assert.ok((await row.boundingBox()).height>=44);
    await capture(menu,name+'-tools');
    if (screenshots) await page.screenshot({path:join(screenshots,name+'-screen.png'),animations:'disabled'});
    await menu.locator('.seek-option button').first().focus();await page.keyboard.press('End');
    assert.ok(await menu.locator('button:enabled').last().evaluate(e=>e===document.activeElement));
    assert.equal(await menu.locator('.seek-option > button').count(),4);
    assert.equal(await menu.getByText('IGseek Canon').count(),0);
    await page.locator('.seek-plugins [data-more-plugins]').click();
    await menu.getByRole('button',{name:'IGseek Canon',exact:true}).click();
    const canon=page.locator('[data-igseek-local-tool="canon"] > section');await canon.waitFor();
    assert.equal(await bg(canon),expected);await fits(canon);
    await canon.locator('button[aria-label]').first().click();
    await page.locator('.seek-model-trigger').click();
    const model=page.locator('.ig-model-sheet');await model.waitFor();await fits(model);
    assert.equal(await bg(model),expected);await page.keyboard.press('Escape');
    await model.waitFor({state:'hidden'});
    if(name!=='custom'){
      await page.locator('.seek-plus').click();
      await page.locator('.seek-attach [data-disclosure]').click();
      await page.locator('.seek-plugins [data-more-plugins]').click();
      await page.locator('.seek-plugins').getByRole('button',{name:'IGseek Playbook',exact:true}).click();
      const studio=page.locator('[data-testid=playbook-studio]');await studio.waitFor();await fits(studio);
      assert.equal(await bg(studio),expected);await page.keyboard.press('Escape');
      await studio.waitFor({state:'hidden'});
      await open('assistant');
      await page.locator('[data-fox-task-trigger]').first().click();
      const fox=page.locator('.ig-fox-menu');await fox.waitFor();await fits(fox);
      assert.equal(await bg(fox),expected);
      assert.ok(await fox.locator('.ig-fox-menu-tools button').count()>2);
      await capture(fox,name+'-kitsun-tools');
      await page.keyboard.press('Escape');await fox.waitFor({state:'hidden'});
    }
  }
  assert.deepEqual(errors,[]);assert.deepEqual(providerCalls,[]);
});
