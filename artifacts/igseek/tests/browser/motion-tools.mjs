// Offline interaction checks. Mount the actual plug-in, evidence and Radix Studio
// components; isolated markup models the other workspaces without running a job.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { test, before, after } from 'node:test';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../../', import.meta.url));
const css = await readFile(path.join(root, 'src/styles/motion-tools.css'), 'utf8');
const entry = path.join(root, '__motion_tools_fixture.tsx');
const entrySource = `
import React, {useState} from 'react'; import {createRoot} from 'react-dom/client';
import {ResearchEvidencePanel} from './src/components/research/ResearchEvidencePanel';
import {VideoStudioModal} from './src/components/video/VideoStudioModal';
import {PluginsView} from './src/components/plugins/PluginsView';
function Fixture(){
 const [open,setOpen]=useState(false);
 return <><PluginsView isGuest onChat={()=>{}} onSettings={()=>{}} onMore={()=>{}} onRequireAuth={()=>document.body.dataset.signIn="requested"}/><button id="studio" onClick={()=>setOpen(true)}>Open studio</button>
 <VideoStudioModal isOpen={open} onClose={()=>setOpen(false)}/>
 <div className="ig-dr-card"><div className="mt-2"><ResearchEvidencePanel
 phase="done" isRu={false} topic="Test"
 rounds={[{query:"Local test",status:"found",sourceIds:["a"]}]}
 sources={[{id:"a",url:"https://example.org/a",title:"Test source"}]}/></div></div></>;
}
createRoot(document.querySelector('main')).render(<Fixture/>);`;
const mocks = {
  '@/lib/firebase': 'export const auth={currentUser:null,onAuthStateChanged(){return ()=>{}}}',
  '@/lib/i18n': 'export const useLang=()=>"en",useT=()=>s=>s;',
  '@/lib/google-workspace-auth': 'export const connectGoogleWorkspace=()=>{throw Error("offline")},getWorkspaceUserEmail=()=>"";',
  '@/lib/google-drive': 'export const recentDriveFiles=()=>[];',
  '@/lib/plugins-store': 'export const loadPluginsState=()=>({installed:{}}),countInstalledPlugins=()=>0,isGoogleAuthorizedNow=()=>false,connectGitHubByToken=denied,connectGooglePluginsBundle=denied,disconnectGitHubPlugin=denied,disconnectGooglePluginsBundle=denied,listGitHubRepos=denied,setPluginInstalled=denied; function denied(){throw Error("offline")}',
};
const fixture = `<div class="ig-engine-start"><div class="ig-task-grid"><button class="ig-spot"><span>A</span><span class="truncate">First</span></button><button class="ig-spot"><span>B</span></button></div></div>
<div class="ig-studio-flow"><div class="studio-step"><div><div><div><svg class="lucide-check"></svg></div></div></div></div></div>
<div class="ig-engine-editor"><div data-engine-view="files"><textarea>Existing text</textarea></div></div>
<div class="ig-local-page"><div class="studio-model-section">Installed</div></div>
<div class="ig-wave-page"><div class="ig-ux-waveform"><span></span></div><div class="studio-wave-transcript"><div>Transcript</div><div><div dir="auto">A real entry.</div></div></div></div>
<div class="seek-welcome"><button class="ig-spot"><span>Chat</span></button></div>`;
let browser, bundle;
before(async()=>{
 const result=await build({configFile:false,root,logLevel:'error',resolve:{alias:{'@/lib/api-response':path.join(root,'src/lib/api-response.ts')}},define:{'process.env.NODE_ENV':'"production"'},plugins:[react(),{
  name:'offline-tools-fixture',enforce:'pre',resolveId(id){if(id===entry)return entry;if(id in mocks)return '\0offline:'+id},load(id){if(id===entry)return entrySource;if(id.startsWith('\0offline:'))return mocks[id.slice(9)];},
 }],build:{write:false,lib:{entry,name:'MotionToolsFixture',formats:['iife']}}});
 bundle=(Array.isArray(result)?result[0]:result).output.find(f=>f.type==='chunk').code;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage','--disable-gpu','--disable-background-networking']});
});
after(async()=>{await browser?.close()});
for (const [w,motion] of [[360,'no-preference'],[1024,'no-preference'],[360,'reduce']]){
 test(`tool surfaces, real switches and keyboard: ${w}px / ${motion}`,async t=>{
  const moving=motion==='no-preference', errors=[],requests=[];
  const page=await browser.newPage({viewport:{width:w,height:800},reducedMotion:motion});
  t.after(()=>page.close());page.on('pageerror',err=>errors.push(err.message));
  await page.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
  await page.setContent('<style>[hidden]{display:none}svg{width:16px;height:16px}</style><main></main>'+fixture);
  await page.addStyleTag({content:css});await page.addScriptTag({content:bundle});
  const style=(selector,property)=>page.locator(selector).first().evaluate((el,p)=>getComputedStyle(el)[p],property);
  const animation=async(sel,name)=>assert.equal(await style(sel,'animationName'),moving?name:'none',sel);
  const provider=page.locator('#ig-provider-github button').first();
  await provider.waitFor();
  await page.evaluate(()=>{window.starts=[];document.addEventListener('animationstart',e=>{
    if(e.animationName.startsWith('ig-tool-')) window.starts.push([e.target.id||e.target.querySelector('textarea')?.id||'',e.animationName]);
  });});
  assert.equal(await page.locator('#ig-provider-google').isVisible(),true);
  assert.equal(await page.locator('#ig-provider-github').isVisible(),true);
  await provider.focus();await provider.press('Enter');
  assert.equal(await page.locator('body').getAttribute('data-sign-in'),'requested');
  assert.equal(await provider.evaluate(e=>document.activeElement===e),true);
  await animation('#ig-provider-google','ig-tool-surface');
  await animation('#ig-provider-github','ig-tool-surface');
  const summary=page.locator('.ig-evidence details').last().locator('summary');
  await summary.focus();await summary.press('Enter');
  assert.equal(await page.locator('.ig-evidence details[open] .ie-link').getAttribute('href'),'https://example.org/a');
  await animation('.ig-evidence details[open] .ie-list','ig-tool-surface');
  await page.locator('#studio').click();await page.getByRole('dialog').waitFor();
  await animation('.studio-video-overlay','ig-tool-veil');
  const modes=page.locator('.studio-mode-switch button');
  await modes.nth(1).click();await page.locator('#ig-studio-code').fill('code draft');
  if(moving) await page.waitForFunction(()=>window.starts.some(e=>e[0]==='ig-studio-code'&&e[1]==='ig-tool-surface'));
  await animation('.studio-mode-switch + div','ig-tool-surface');
  await modes.first().click();await page.locator('#ig-studio-prompt').fill('prompt draft');
  await modes.nth(1).click();assert.equal(await page.locator('#ig-studio-code').inputValue(),'code draft');
  if(moving) await page.waitForFunction(()=>window.starts.filter(e=>e[0]==='ig-studio-code'&&e[1]==='ig-tool-surface').length===2);
  await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
  await animation('.ig-engine-editor [data-engine-view]','ig-tool-surface');
  await animation('.ig-local-page .studio-model-section','ig-tool-surface');
  await animation('.ig-wave-page [dir=auto]','ig-tool-arrive');
  await animation('.ig-studio-flow svg.lucide-check','ig-tool-settle');
  await animation('.ig-task-grid button:nth-child(2) span','ig-tool-arrive');
  assert.equal(await style('.ig-task-grid button:nth-child(2) span','animationDelay'),moving?'0.018s':'0s');
  for(const s of ['.ig-ux-waveform span','.seek-welcome .ig-spot > span','.ig-task-grid > button'])assert.equal(await style(s,'animationName'),'none');
  const pen=page.locator('.ig-engine-editor textarea');
  await pen.focus();await pen.press('End');await pen.pressSequentially('!');assert.equal(await pen.inputValue(),'Existing text!');
  if(!moving) assert.deepEqual(await page.evaluate(()=>window.starts),[]);
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 });
}
