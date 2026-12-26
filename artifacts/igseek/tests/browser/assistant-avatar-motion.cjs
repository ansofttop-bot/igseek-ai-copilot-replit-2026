/** Original production components and original media in Chromium. All network is locally fulfilled. */
const {join,resolve,basename} = require('node:path');
const assert = require('node:assert/strict');
const deps=process.env.QA_DEPS||resolve(__dirname,'../../node_modules');
const {build}=require(require.resolve('esbuild',{paths:[deps,require.resolve('vite',{paths:[deps]})]}));
const {chromium}=require(require.resolve('playwright-core',{paths:[deps]}));
const root=resolve(process.argv[2]||join(__dirname,'../../../..'));
const app=join(root,'artifacts/igseek'),src=join(app,'src');
const clampStyle='.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}';
const entry=`
import React,{useState} from 'react'; import {createRoot} from 'react-dom/client';
import {AssistantFoxMascot} from './components/assistant/AssistantFoxMascot';
import {ToolProgress} from './components/workspace/ToolProgress';
import {applyActivityFrame} from './lib/tool-activity';
import {foxToolFrame} from './components/assistant/assistant-avatar-state';
import './styles/activity.css';
import './components/assistant/assistant-layout.css';
const root=createRoot(document.getElementById('root')); let receipts=[];
function Fixture() {
 const [activity,setActivity]=useState({state:'idle',detail:''}),[lang,setLang]=useState('en'),[chat,setChat]=useState(false);
 window.setState=(state,detail='')=>setActivity({state,detail});window.setLang=setLang;window.regularChat=()=>setChat(true);
 window.frame=raw=>{const next=applyActivityFrame(receipts,raw); if(next===receipts)return; receipts=next;setActivity(foxToolFrame(receipts));};
 return <main className="seek-shell" data-page={chat?'chat':'assistant'}>
 {chat?<ToolProgress items={[{id:'one',tool:'debian_browser',state:'running'}]} streaming waiting reasoning={false} />:
 <header className="seek-head"><div className="ig-assistant-header-identity">
 <AssistantFoxMascot {...activity} lang={lang} onOpenTasks={()=>{window.openCalls++;window.callAt=performance.now();}} /></div></header>}
 <section aria-label="marker"></section></main>;
}
window.openCalls=0;window.unmount=()=>root.unmount();root.render(<Fixture/>);`;
(async()=>{
 const output=await build({stdin:{contents:entry,resolveDir:src,loader:'tsx'},tsconfig:join(app,'tsconfig.json'),outdir:join(__dirname,'scratch-dist'),bundle:true,minify:true,write:false,jsx:'automatic',nodePaths:[deps],define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
 const js=output.outputFiles.find(x=>x.path.endsWith('.js')).text, css=output.outputFiles.find(x=>x.path.endsWith('.css')).text;
 const browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,headless:true,args:['--disable-dev-shm-usage','--no-sandbox']});
 try {
 for(const light of [false,true]){
 const page=await browser.newPage({viewport:{width:360,height:740},colorScheme:light?'light':'dark'});page.setDefaultTimeout(8000);
 const blocked=[],assets=[],errors=[];let failClips=false;
 page.on('pageerror',err=>errors.push(err.message));
 const origin='https://igseek-fixture.invalid';
 await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin===origin&&url.pathname==='/') return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><div id="root"></div>'});
   if(url.origin===origin&&/^\/fox\/[\w-]+\.(?:png|mp4|webm)$/.test(url.pathname)) {
     assets.push(url.pathname);if(failClips&&!url.pathname.endsWith('.png')) return route.abort();
     return route.fulfill({path:join(app,'public',url.pathname),contentType:url.pathname.endsWith('.mp4')?'video/mp4':url.pathname.endsWith('.webm')?'video/webm':'image/png'});
   } blocked.push(url.href);return route.abort();
 });
 await page.goto(origin);await page.addStyleTag({content:css+clampStyle});
 await page.evaluate(light=>{const el=document.documentElement;el.classList.add(light?'light':'dark');el.style.setProperty('--seek-bg',light?'#f9f9fb':'#09090b');},light);await page.addScriptTag({content:js});
 const stage=page.locator('[data-ig-fox-surface]'), avatar=stage.locator('[data-ig-avatar]'),st=stage.getByRole('status');
 const gesture=async g=>page.waitForFunction(g=>document.querySelector('[data-ig-avatar]')?.dataset.foxGesture===g,g);
 const gate=async value=>page.waitForFunction(v=>document.querySelector('[data-ig-fox-surface]')?.dataset.motion===v,value);
 const state=async s=>{await page.evaluate(s=>window.setState(s),s);await page.waitForFunction(s=>document.querySelector('[data-ig-fox-surface]')?.dataset.foxState===s,s)};
 const visibleStill=()=>page.waitForFunction(()=>{const i=document.querySelector('header img');return i?.complete&&i.naturalWidth===256&&getComputedStyle(i).visibility==='visible'});
 const play=()=>page.waitForFunction(()=>{const v=document.querySelector('header video');return v&&!v.paused&&v.currentTime>0&&getComputedStyle(v).opacity==='1'});
 const focus=stage.getByRole('button'),floating=stage.locator('.ig-fox-float');await gate('on');await visibleStill();await focus.focus();
 assert.ok(await floating.evaluate(e=>e.getAnimations().some(a=>a.animationName==='ig-fox-float-idle')));
 assert.equal(await stage.getAttribute('data-fox-theme'),light?'light':'dark');assert.equal(await st.textContent(),'');
 const marker=await page.locator('section').boundingBox();
 await gesture('tail');await play();const tail=await page.locator('header video').evaluate(v=>({src:v.getAttribute('src'),loop:v.loop,muted:v.muted,autoplay:v.autoplay}));
 assert.equal(tail.loop,false);assert.equal(tail.muted,true);assert.equal(tail.autoplay,false);
 assert.equal(await page.locator('header img').evaluate(i=>getComputedStyle(i).visibility),'hidden');
 assert.equal(await focus.evaluate(el=>el===document.activeElement),true);
 await gesture('still');await visibleStill();assert.deepEqual(await page.locator('section').boundingBox(),marker);console.log('PASS '+(light?'light':'dark')+' idle→finite tail→still + focus: '+tail.src);
 await state('thinking');await gesture('breathe');assert.equal(await st.textContent(),'Processing request…');
 assert.ok(await floating.evaluate(e=>e.getAnimations().some(a=>a.animationName==='ig-fox-float-thinking')));
 assert.ok(await avatar.evaluate(el=>el.getAnimations().length>0));
 await page.evaluate(()=>window.frame('{"id":1,"tool":"debian_browser","state":"complete"}'));assert.equal(await stage.getAttribute('data-fox-state'),'thinking');
 await page.evaluate(()=>window.frame('{"id":1,"tool":"debian_browser","state":"running"}'));await page.waitForFunction(()=>document.querySelector('[data-ig-fox-surface]')?.dataset.foxState==='browser');
 assert.equal(await st.textContent(),'Using browser…');
 assert.ok(await floating.evaluate(e=>e.getAnimations().some(a=>a.animationName==='ig-fox-float-working')));await gesture('breathe');await page.evaluate(()=>window.frame('{"id":1,"tool":"debian_browser","state":"complete"}'));await page.waitForFunction(()=>document.querySelector('[data-ig-fox-surface]')?.dataset.foxState==='thinking');
 await gesture('ears');await play();const ears=await page.locator('header video').getAttribute('src');assert.notEqual(ears,tail.src);console.log('PASS actual waiting + validated tool states, real ears playback: '+ears);
 await state('speaking');assert.equal(await st.textContent(),'Writing reply…');assert.ok(await floating.evaluate(e=>e.getAnimations().some(a=>a.animationName==='ig-fox-float-writing')));await state('success');await gesture('roll');assert.equal(await st.textContent(),'Reply ready');
 assert.ok(await avatar.evaluate(el=>el.getAnimations().some(a=>(a.animationName||'').includes('roll'))));
 await gesture('still');assert.equal(await avatar.evaluate(el=>el.getAnimations().length),0);assert.deepEqual(await page.locator('section').boundingBox(),marker);
 console.log('PASS one-shot success roll settled; content and trigger stayed put.');
 await page.evaluate(()=>window.setLang('ru'));await state('error');assert.equal(await st.textContent(),'Требуется проверка');
 await state('listening');await gesture('ears');await play();await page.emulateMedia({reducedMotion:'reduce'});await gate('off');await visibleStill();
 assert.equal(await avatar.getAttribute('data-fox-gesture'),'still');assert.equal(await stage.locator('video').count(),0);
 assert.equal(await stage.evaluate(el=>el.getAnimations({subtree:true}).length),0);assert.equal(await st.textContent(),'Слушаю…');
 await page.emulateMedia({reducedMotion:'no-preference'});await gate('on');
 await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'));});await gate('off');assert.equal(await stage.locator('video').count(),0);
 await page.evaluate(()=>{delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));});await gate('on');
 await stage.evaluate(el=>el.style.transform='translateY(-200vh)');await gate('off');assert.equal(await stage.locator('video').count(),0);await stage.evaluate(el=>el.style.removeProperty('transform'));await gate('on');
 console.log('PASS reduced motion, hidden tab and actual off-viewport stop media and retain accessible status.');
 await focus.focus();await page.keyboard.press('Enter');await page.keyboard.press('Space');assert.equal(await page.evaluate(()=>window.openCalls),2);
 await page.evaluate(()=>{document.documentElement.style.fontSize='200%';document.documentElement.dataset.igKeyboardOpen=''});const box=await focus.boundingBox();assert.ok(box.width>=44&&box.height>=44);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=360),true);
 // Confirm fallback with actual media error, also when a decoded clip was previously cached.
 await state('idle');await gesture('still');failClips=true;await page.route('**/fox/*.mp4',r=>r.abort());await state('listening');await gesture('ears');
 await page.waitForFunction(()=>document.querySelector('header video')===null);await visibleStill();
 await page.evaluate(()=>window.regularChat());await page.locator('.ig-mini-fox img').waitFor();
 const before=assets.length;await page.locator('.ig-exec-trigger').click();await page.getByRole('dialog').waitFor();await page.locator('[role="dialog"] .ig-mini-fox img').waitFor();
 assert.equal(await page.locator('video,[data-ig-fox-surface]').count(),0);assert.ok(assets.slice(before).every(url=>url.endsWith('.png')));
 await page.keyboard.press('Escape');await page.evaluate(()=>window.unmount());assert.equal(await page.locator('[data-ig-avatar]').count(),0);assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
 console.log('PASS blocked media fallback, keyboard, 200% mobile, regular Chat receipt + dialog static, unmount.');
 await page.close();
 }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exit(1)});
