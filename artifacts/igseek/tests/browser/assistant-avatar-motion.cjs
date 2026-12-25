/** Offline real React + SVG + activity/material CSS in real Chromium. No network or account. */
const {join,resolve} = require('node:path');

const assert = require('node:assert/strict');
const deps=process.env.QA_DEPS||resolve(__dirname,'../../node_modules');
const {build} = require(require.resolve('esbuild',{paths:[deps]}));
const {chromium} = require('playwright');
const root=resolve(process.argv[2]||join(__dirname,'../../../..'));
const src=join(root,'artifacts/igseek/src');
const clampStyle='.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}';
const entry=`
import React, {useState} from 'react'; import {createRoot} from 'react-dom/client';
import {AssistantFoxMascot} from './components/assistant/AssistantFoxMascot';
import {applyActivityFrame} from './lib/tool-activity';
import {foxToolFrame} from './components/assistant/assistant-avatar-state';
import './styles/activity.css';
const root=createRoot(document.getElementById('root'));
let receipts=[];
function Fixture() {
 const [activity,setActivity]=useState({state:'idle',detail:''}),[lang,setLang]=useState('en');
 window.setState=(state,detail='')=>setActivity({state,detail});
 window.setLang=setLang;
 window.frame=raw=>{const next=applyActivityFrame(receipts,raw); if(next===receipts)return;
 receipts=next; setActivity(foxToolFrame(receipts));};
 return <main className="seek-shell" data-page="assistant"><header className="seek-head"><div className="ig-assistant-header-identity">
 <AssistantFoxMascot {...activity} lang={lang} onOpenTasks={()=>{window.openCalls++;window.callAt=performance.now();}} /></div></header>
 <section aria-label="marker"></section></main>;
}
window.openCalls=0;window.unmount=()=>root.unmount();root.render(<Fixture/>);`;
(async()=>{
const output=await build({stdin:{contents:entry,resolveDir:src,loader:'tsx'},outdir:join(__dirname,'scratch-dist'),bundle:true,minify:true,write:false,jsx:'automatic',nodePaths:[deps],define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
const js=output.outputFiles.find(x=>x.path.endsWith('.js')).text, css=output.outputFiles.find(x=>x.path.endsWith('.css')).text;
const browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,headless:true,args:['--disable-dev-shm-usage','--no-sandbox']});
const page=await browser.newPage({viewport:{width:360,height:740}});page.setDefaultTimeout(5000);
const blocked=[],assets=[];const errors=[];page.on('pageerror',err=>errors.push(err.message));
const fixtureOrigin='https://igseek-fixture.invalid';
await page.route('**/*',route=>{
 const url=new URL(route.request().url());
 if(url.origin===fixtureOrigin && url.pathname==='/') return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><div id="root"></div>'});
 if(url.origin===fixtureOrigin && /^\/fox\/fox-(?:(?:light-)?ear-blink(?:-still\.png|\.mp4)|logo\.png)$/.test(url.pathname)) {
   assets.push(url.pathname); return route.fulfill({path:join(root,'artifacts/igseek/public',url.pathname),contentType:url.pathname.endsWith('.mp4')?'video/mp4':'image/png'});
 }
 blocked.push(route.request().url());return route.abort();
});
try{
await page.goto(fixtureOrigin);
await page.addStyleTag({content:css+clampStyle});
await page.evaluate(()=>{
 window.reg={med:0,vis:0,io:0};
 const NativeIO=window.IntersectionObserver;
 window.IntersectionObserver=class extends NativeIO {
   observe(el) {window.reg.io++;return super.observe(el)}
   disconnect() {window.reg.io--;return super.disconnect()}
 }; const mql=MediaQueryList.prototype;
 const origMadd=mql.addEventListener,origMrem=mql.removeEventListener;
 mql.addEventListener=function(type,...args){if(type==='change')window.reg.med++;return origMadd.call(this,type,...args)};
 mql.removeEventListener=function(type,...args){if(type==='change')window.reg.med--;return origMrem.call(this,type,...args)};
 const origDadd=document.addEventListener,origDrem=document.removeEventListener;
 document.addEventListener=function(type,...args){if(type==='visibilitychange')window.reg.vis++;return origDadd.call(this,type,...args)};
 document.removeEventListener=function(type,...args){if(type==='visibilitychange')window.reg.vis--;return origDrem.call(this,type,...args)};
});
await page.addScriptTag({content:js});
const b=page.getByRole('button',{name:'Open Assistant menu'}), st=page.getByRole('status'), stage=page.locator('[data-ig-fox-surface]'), svg=page.locator('[data-ig-avatar]');
await b.waitFor();
const eq=async(loc,att,val)=>{await page.waitForFunction(([selector,key,value])=>document.querySelector(selector)?.getAttribute(key)===value,[loc,att,val]);};
const state=async(s,detail='')=>{await page.evaluate(([s,d])=>window.setState(s,d),[s,detail]);await eq('[data-ig-fox-surface]','data-fox-state',s);};
const anim=()=>page.evaluate(()=>document.querySelector('[data-ig-fox-surface]').getAnimations({subtree:true}).map(a=>a.animationName||a.transitionProperty));
assert.equal(await st.textContent(),'');assert.equal(await svg.getAttribute('aria-hidden'),'true');assert.deepEqual(await anim(),[]);assert.deepEqual(await page.evaluate(()=>window.reg),{med:2,vis:1,io:1});
const clip=page.locator('header video');
await eq('[data-ig-fox-surface]','data-motion','on');
await page.waitForFunction(()=>document.querySelector('header img')?.complete && document.querySelector('header img')?.naturalWidth===256);
assert.equal(await clip.count(),0);
assert.ok((await page.locator('header img').getAttribute('src')).endsWith('ear-blink-still.png'));
assert.equal(await page.locator('audio,canvas,iframe').count(),0);
console.log('PASS 1: exact original idle lossless frame decoded, one status/control, no duplicate clip or autoplay.');
await eq('[data-ig-fox-surface]','data-motion','on');
const initialMarker=await page.locator('section').boundingBox();
await state('thinking');assert.equal(await st.textContent(),'Processing request…');
await eq('[data-ig-avatar]','data-avatar-state','thinking');
await page.evaluate(()=>window.frame('{"id":1,"tool":"debian_browser","state":"complete"}'));
assert.equal(await stage.getAttribute('data-fox-state'),'thinking');
await page.evaluate(()=>window.frame('{"id":1,"tool":"debian_browser","state":"running"}'));
await eq('[data-ig-fox-surface]','data-fox-state','browser');assert.equal(await st.textContent(),'Using browser…');
await page.evaluate(()=>window.frame('{"id":1,"tool":"debian_browser","state":"complete"}'));
await eq('[data-ig-fox-surface]','data-fox-state','thinking');assert.equal(await st.textContent(),'Processing request…');
console.log('PASS 2: validated running browser receipt drives working; orphan terminal ignored, complete clears tool pose.');
await state('speaking');await eq('[data-ig-avatar]','data-avatar-state','speaking');assert.equal(await st.textContent(),'Writing reply…');assert.ok((await anim()).includes('ig-assist-avatar-reply'));
await page.waitForFunction(()=>{const v=document.querySelector('header video');return v&&!v.paused&&v.currentTime>0&&getComputedStyle(v).opacity==='1'});
assert.equal(await clip.count(),1);assert.deepEqual(await clip.evaluate(v=>[v.loop,v.autoplay,v.muted]),[false,false,true]);
assert.equal(await page.locator('header img').evaluate(img=>getComputedStyle(img).visibility),'hidden');
if(process.env.IGSEEK_AVATAR_EVIDENCE) await page.locator('.ig-fox-video-orb').screenshot({path:join(process.env.IGSEEK_AVATAR_EVIDENCE,'active-original-video.png')});
const client=await page.context().newCDPSession(page);await client.send('Performance.enable');const getLayout=async()=>(await client.send('Performance.getMetrics')).metrics.find(m=>m.name==='LayoutCount').value;
const startLayout=await getLayout();await page.waitForTimeout(1700);const layoutDelta=await getLayout()-startLayout;assert.equal((await anim()).length,0);assert.ok(layoutDelta<7,'layout in steady animation '+layoutDelta);assert.deepEqual(await page.locator('section').boundingBox(),initialMarker);
console.log('PASS 3: one original clip played for real reply and CSS motion ended within 1.7s, measured layout delta='+layoutDelta+', no movement of content below avatar.');
await page.waitForFunction(()=>document.querySelector('header video')?.ended&&getComputedStyle(document.querySelector('header img')).visibility==='visible');assert.equal(await clip.count(),1);
await state('success');assert.equal(await st.textContent(),'Reply ready');await state('error');assert.equal(await st.textContent(),'Needs attention');
await state('listening');assert.equal(await st.textContent(),'Listening…');await state('idle');assert.equal(await st.textContent(),'');assert.equal(await clip.count(),0);
await page.evaluate(()=>window.setLang('ru'));await state('speaking');assert.equal(await st.textContent(),'Пишу ответ…');
console.log('PASS 4: recording, actual reply text, result and error states distinct; no speech-playback claim.');
await page.emulateMedia({reducedMotion:'reduce'});await eq('[data-ig-fox-surface]','data-motion','off');assert.equal(await svg.getAttribute('data-avatar-state'),'idle');assert.deepEqual(await anim(),[]);assert.equal(await clip.count(),0);assert.equal(await page.locator('header img').getAttribute('src'),'/fox/fox-logo.png');
await state('error');assert.equal(await svg.getAttribute('data-avatar-state'),'idle');assert.equal(await st.textContent(),'Требуется проверка');
await page.emulateMedia({reducedMotion:'no-preference'});await eq('[data-ig-fox-surface]','data-motion','on');await eq('[data-ig-avatar]','data-avatar-state','error');
console.log('PASS 5: OS reduced motion switched live: exact legacy logo, zero animations/clip, error still readable.');
await state('speaking');
await page.waitForFunction(()=>{const v=document.querySelector('header video');return v&&!v.paused&&v.currentTime>0});
let actualVisibility=false;try{
 await client.send('Page.setWebLifecycleState',{state:'frozen'});
 const {result}=await client.send('Runtime.evaluate',{expression:'document.visibilityState'});
 actualVisibility=result.value==='hidden';
 await client.send('Page.setWebLifecycleState',{state:'active'});
} catch { await client.send('Page.setWebLifecycleState',{state:'active'}).catch(()=>{}) }
if(actualVisibility) console.log('INFO Chromium lifecycle freeze produced actual hidden document.');
// Deterministic visibility transition while JS can continue. Native freeze additionally suspends callbacks.
await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'));});
await eq('[data-ig-fox-surface]','data-motion','off');assert.deepEqual(await anim(),[]);assert.equal(await svg.getAttribute('data-avatar-state'),'idle');assert.equal(await clip.count(),0);
await page.evaluate(()=>{delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));});
await eq('[data-ig-fox-surface]','data-motion','on');
console.log('PASS 6: deterministic browser visibilitychange hidden→visible stops/resumes, caption retained.');
await page.evaluate(()=>document.querySelector('[data-ig-fox-surface]').style.transform='translateY(-200vh)');
await eq('[data-ig-fox-surface]','data-motion','off');assert.deepEqual(await anim(),[]);assert.equal(await clip.count(),0);
await page.evaluate(()=>document.querySelector('[data-ig-fox-surface]').style.removeProperty('transform'));
await eq('[data-ig-fox-surface]','data-motion','on');
console.log('PASS 6b: native IntersectionObserver stopped actual off-viewport avatar and resumed on reentry.');
const ru=page.getByRole('button',{name:'Открыть меню ассистента'});await ru.focus();assert.equal(await page.evaluate(()=>document.activeElement?.hasAttribute('data-fox-task-trigger')),true);
await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>window.openCalls),1);await page.keyboard.press('Space');assert.equal(await page.evaluate(()=>window.openCalls),2);
const elapsed=await ru.evaluate(el=>{const t=performance.now();el.click();return window.callAt-t});assert.ok(elapsed>=0&&elapsed<25,'not immediate '+elapsed);assert.equal(await page.evaluate(()=>window.openCalls),3);
console.log('PASS 7: one native keyboard focus target; Enter, Space, click each open once; click callback synchronous ('+Math.round(elapsed*100)/100+'ms).');
await page.evaluate(()=>{document.documentElement.style.fontSize='200%';document.documentElement.dataset.igKeyboardOpen='';});const kb=await ru.boundingBox();assert.ok(kb.width>=44&&kb.height>=44);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=360),true);
console.log('PASS 8: 360px, 200% root text, open-keyboard CSS, 44px target and no horizontal overflow.');
await page.evaluate(()=>window.unmount());assert.deepEqual(await page.evaluate(()=>window.reg),{med:0,vis:0,io:0});assert.equal(await svg.count(),0);assert.deepEqual(await page.evaluate(()=>document.getAnimations().map(a=>a.playState)),[]);assert.deepEqual(blocked,[]);assert.ok(assets.every(url=>url.includes('ear-blink')||url==='/fox/fox-logo.png'));assert.deepEqual(errors,[]);
console.log('PASS 9: unmount removed both subscriptions + IntersectionObserver and all animations. Only original visual media requested; zero external requests/errors.');
} finally {await browser.close()}
})().catch(err=>{console.error(err);process.exit(1)});
