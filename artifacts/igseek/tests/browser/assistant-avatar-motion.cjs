/** Production Kitsun, Chat tool icon and actual WebGL in Chromium. All network is locally fulfilled. */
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
import {foxToolFrame,foxOutcome} from './components/assistant/assistant-avatar-state';
import './styles/activity.css';
import './components/assistant/assistant-layout.css';
const root=createRoot(document.getElementById('root')); let receipts=[];
function Fixture() {
 const [activity,setActivity]=useState({state:'idle',detail:''}),[lang,setLang]=useState('en'),[chat,setChat]=useState(true);
 window.setState=(state,detail='')=>setActivity({state,detail});window.setLang=setLang;window.regularChat=(value=true)=>setChat(value);
 window.delta=()=>setActivity(foxToolFrame(receipts,true));window.finish=()=>setActivity({state:foxOutcome(receipts),detail:''});
 window.frame=raw=>{const next=applyActivityFrame(receipts,raw); if(next===receipts)return; receipts=next;setActivity(foxToolFrame(receipts));};
 return <main className="seek-shell" data-page={chat?'chat':'assistant'}>
 {chat?<ToolProgress items={[{id:'one',tool:'debian_browser',state:'running'}]} streaming waiting reasoning={false} />:
 <header className="seek-head"><div className="ig-assistant-header-identity">
 <AssistantFoxMascot {...activity} lang={lang} onOpenTasks={()=>{window.openCalls++;window.callAt=performance.now();}} /></div></header>}
 <section aria-label="marker"></section></main>;
}
window.openCalls=0;window.unmount=()=>root.unmount();root.render(<Fixture/>);`;
(async()=>{
 const output=await build({stdin:{contents:entry,resolveDir:src,loader:'tsx'},tsconfig:join(app,'tsconfig.json'),outdir:join(__dirname,'scratch-dist'),bundle:true,minify:true,write:false,jsx:'automatic',splitting:true,format:'esm',chunkNames:'[name]-[hash]',nodePaths:[deps],define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
 const files=new Map(output.outputFiles.map(f=>['/'+basename(f.path),f.contents]));
 const entryPath=[...files.keys()].find(p=>p.endsWith('/stdin.js'));
 const css=[...files.entries()].find(([p])=>p.endsWith('/stdin.css'));
 const lazyPart=[...files.keys()].find(p=>p.startsWith('/KitsunReferenceAvatar-'));
 assert.ok(entryPath&&css&&lazyPart,'avatar is in a separate on-demand chunk');
 const browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,headless:true,args:['--disable-dev-shm-usage','--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try {
 for(const mode of ['webgl-dark','webgl-light','no-webgl','failed-chunk']){
 const light=mode==='webgl-light', page=await browser.newPage({viewport:{width:360,height:740},colorScheme:light?'light':'dark'});page.setDefaultTimeout(15000);
 const resources=[],unexpected=[],origin='https://igseek-fixture.invalid';
 if(mode==='no-webgl') await page.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){if(type.startsWith('webgl'))return null;return original.call(this,type,...args);};});
 await page.route('**/*',route=>{
   const url=new URL(route.request().url()),p=url.pathname;
   if(url.origin!==origin) {unexpected.push(url.href);return route.abort();}
   resources.push(p);
   if(p==='/') return route.fulfill({contentType:'text/html',body:`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="${entryPath}"></script>`});
   if(mode==='failed-chunk'&&p===lazyPart)return route.abort();
   if(files.has(p))return route.fulfill({contentType:p.endsWith('.css')?'text/css':'application/javascript',body:Buffer.from(files.get(p))});
   if(/^\/(kitsun|fox)\/[\w.-]+\.(png|webp)$/.test(p))return route.fulfill({path:join(app,'public',p)});
   unexpected.push(url.href);return route.abort();
 });
 await page.goto(origin);await page.addStyleTag({content:Buffer.from(css[1]).toString()+clampStyle});
 await page.locator('.ig-tool-motion-icon[data-tool="debian_browser"][data-status="running"]').first().waitFor();
 assert.equal(resources.includes(lazyPart),false);assert.equal(resources.some(p=>p.startsWith('/kitsun/')),false);
 await page.evaluate(light=>{localStorage.setItem('igseek:assistant-appearance:v1:guest','kitsun');const el=document.documentElement;el.style.setProperty('--seek-bg',light?'#f9f9fb':'#09090b');window.regularChat(false);},light);
 const stage=page.locator('[data-ig-fox-surface]'),st=stage.getByRole('status'),button=stage.getByRole('button');
 await stage.waitFor();await page.waitForFunction(()=>document.querySelector('[data-ig-fox-surface]')?.dataset.motion==='on');
 assert.equal(await stage.locator('.ig-fox-name').innerText(),'Kitsun');
 assert.equal(await stage.getAttribute('data-fox-theme'),light?'light':'dark');assert.equal(await st.textContent(),'');
 async function set(value){await page.evaluate(s=>window.setState(s),value);await page.waitForFunction(s=>document.querySelector('[data-ig-fox-surface]')?.dataset.foxState===s,value);}
 if(mode.startsWith('webgl')){
   await stage.locator('[data-kitsun-renderer="webgl"] canvas').waitFor();
   const marker=await page.locator('section').boundingBox();
   await set('thinking');assert.equal(await st.textContent(),'Processing request…');
   await page.evaluate(()=>window.frame('{"id":1,"tool":"debian_browser","state":"complete"}'));assert.equal(await stage.getAttribute('data-fox-state'),'thinking');
   await page.evaluate(()=>window.frame('{"id":1,"tool":"debian_browser","state":"running"}'));await page.waitForFunction(()=>document.querySelector('[data-kitsun-state]')?.dataset.kitsunState==='working');
   assert.equal(await st.textContent(),'Using browser…');
   assert.equal(await stage.locator('[data-kitsun-cue]').getAttribute('data-kitsun-cue'),'browser');
   await page.evaluate(()=>window.delta());assert.equal(await st.textContent(),'Using browser…');
   await page.evaluate(()=>window.frame('{"id":1,"tool":"debian_browser","state":"failed"}'));
   await page.evaluate(()=>window.finish());await page.waitForFunction(()=>document.querySelector('[data-kitsun-cue]')?.dataset.kitsunCue==='error');
   assert.equal(await st.textContent(),'Needs attention');
   for(const cue of ['terminal','files','browser','workspace','subagent']){
     await set(cue);assert.equal(await stage.locator('[data-kitsun-cue]').getAttribute('data-kitsun-cue'),cue);
     assert.equal(await stage.locator('[data-kitsun-state]').getAttribute('data-kitsun-state'),'working');
   }
   for(const state of ['search','speaking','success','error','listening','idle']){
     await set(state);assert.equal(await stage.locator('.ig-kitsun-portrait').getAttribute('data-kitsun-state'),state);
   }
   assert.deepEqual(await page.locator('section').boundingBox(),marker);
   const gate=async value=>page.waitForFunction(v=>document.querySelector('[data-ig-fox-surface]')?.dataset.motion===v,value);
   await page.emulateMedia({reducedMotion:'reduce'});await gate('off');await page.emulateMedia({reducedMotion:'no-preference'});await gate('on');
   await stage.evaluate(el=>el.style.transform='translateY(-200vh)');await gate('off');await stage.evaluate(el=>el.style.removeProperty('transform'));await gate('on');
   await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'));});await gate('off');
   await page.evaluate(()=>{delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));});await gate('on');
 }else{
   await page.waitForFunction(()=>{const im=document.querySelector('[data-kitsun-poster], .ig-kitsun-poster');return im instanceof HTMLImageElement && im.complete && im.naturalWidth>32;});
   assert.equal(await stage.locator('canvas:visible').count(),0);
 }
 await button.focus();await page.keyboard.press('Enter');await page.keyboard.press('Space');assert.equal(await page.evaluate(()=>window.openCalls),2);
 await page.evaluate(()=>{document.documentElement.style.fontSize='200%';document.documentElement.dataset.igKeyboardOpen=''});const box=await button.boundingBox();assert.ok(box.width>=44&&box.height>=44);
 await page.evaluate(()=>window.regularChat());await page.locator('.ig-tool-motion-icon[data-tool="debian_browser"][data-status="running"]').first().waitFor();assert.equal(await page.locator('canvas,[data-ig-fox-surface]').count(),0);
 await page.evaluate(()=>window.unmount());assert.deepEqual(unexpected,[]);await page.close();
 console.log('PASS '+mode+'; normal Chat isolated, menu trigger and nickname available');
 }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exit(1)});
