// Real isolated React component in Chromium with local synthetic search receipts, no live model.
import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
let browser, bundle;
before(async () => {
  const root=fileURLToPath(new URL('../../',import.meta.url)), entry=resolve(root,'__evidence_test.tsx');
  const result=await build({configFile:false,root,define:{'process.env.NODE_ENV':JSON.stringify('production')},logLevel:'error',plugins:[react(),{
    name:'igseek-test-evidence',resolveId(id){if(id===entry)return entry;},load(id){if(id===entry)return `
      import React from 'react'; import {createRoot} from 'react-dom/client';
      import {ResearchEvidencePanel as Panel} from './src/components/research/ResearchEvidencePanel';
      const view=createRoot(document.querySelector('main'));window.draw=p=>view.render(React.createElement(Panel,p));`;}
  }],build:{write:false,lib:{entry,name:'EvidenceFixture',formats:['iife']}}});
  bundle=(Array.isArray(result)?result[0]:result).output.find(f=>f.type==='chunk').code;
  browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,args:['--disable-dev-shm-usage','--disable-gpu']});
});
after(async()=>{await browser?.close()});
const rows=[{id:'one',title:'A study <em>not markup</em>',url:'https://example.org/study',snippet:'A short **excerpt**.'},
  {id:'alias',title:'Repeated',url:'https://example.org/study'},
  {id:'bad',title:'Invalid URL',url:'data:text/plain,not-a-page'}];
const rounds=[{query:'What evidence supports this?',status:'found',sourceIds:['one']},{query:'Where is the follow-up?',status:'failed',sourceIds:[]}];
async function mount(t,mobile=false) {
  const ctx=await browser.newContext({viewport:{width:mobile?320:1024,height:mobile?650:800},isMobile:mobile,hasTouch:mobile,acceptDownloads:true});
  t.after(()=>ctx.close()); const requests=[];await ctx.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
  const page=await ctx.newPage(); await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font-family:system-ui;margin:0}main{box-sizing:border-box;width:min(92vw,540px);margin:0 auto;padding:10px}</style><main></main>');
  await page.addScriptTag({content:bundle}); return {page,requests,render:props=>page.evaluate(p=>window.draw(p),props)};
}
test('keyboard: real results only, full plan with partial failure, safe Markdown notes download',async t=>{
  const {page,render,requests}=await mount(t);
  await render({isRu:false,phase:'done',topic:'Where did [this](tag) come from?',rounds,sources:rows});
  await page.getByRole('region',{name:'Research notebook'}).waitFor();
  const plan=page.locator('summary').filter({hasText:'Search plan (2)'});await plan.focus();await page.keyboard.press('Enter');
  assert.equal(await page.getByText('Where is the follow-up?').isVisible(),true);
  assert.equal(await page.getByText('Search failed',{exact:true}).isVisible(),true);
  assert.equal(await page.getByText('Some searches did not return sources.').isVisible(),true);
  const sources=page.locator('summary').filter({hasText:'Sources (1)'});await sources.focus();await page.keyboard.press('Space');
  const link=page.getByRole('link');assert.equal(await link.count(),1);assert.equal(await link.getAttribute('href'),'https://example.org/study');
  assert.match(await link.innerText(),/example.org/);assert.match(await link.innerText(),/<em>not markup<\/em>/);assert.equal(await link.locator('em').count(),0);
  assert.match(await page.getByRole('region').innerText(),/not independent fact checks/);assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
  const dl=page.waitForEvent('download');await page.getByRole('button',{name:'Download notes (.md)'}).click();const file=await dl;
  assert.equal(file.suggestedFilename(),'IGseek-research-notes.md');const text=await readFile(await file.path(),'utf8');
  assert.match(text,/not the final report/);assert.match(text,/Search failed/);assert.match(text,/<https:\/\/example.org\/study>/);
  assert.match(text,/&lt;em&gt;/);assert.match(text,/\\\*\\\*excerpt/);assert.doesNotMatch(text,/data:text|Invalid URL/);assert.deepEqual(requests,[]);
});
test('narrow touchscreen: cancellation preserves sources, long text fits, disclosure is finger-sized',async t=>{
  const {page,render,requests}=await mount(t,true);const long='длинныйпоисковыйзапрос'.repeat(16);
  await render({isRu:true,phase:'cancelled',rounds:[{query:long,status:'found',sourceIds:['one']}],sources:[{...rows[0],snippet:'текст'.repeat(160)}]});
  await page.getByRole('region',{name:'Материалы исследования'}).waitFor();
  const summary=page.locator('summary').filter({hasText:'План поиска'});const box=await summary.boundingBox();assert.ok(box.height>=44&&box.width>=44);
  await summary.tap();await page.getByText(long).waitFor();assert.equal(await page.getByText(long).isVisible(),true);
  await page.locator('summary').filter({hasText:'Источники'}).tap();const link=page.getByRole('link');assert.equal(await link.isVisible(),true);
  const linkBox=await link.boundingBox();assert.ok(linkBox.height>=44 && linkBox.x>=0 && linkBox.x+linkBox.width<=320);
  assert.match(await page.getByRole('region').innerText(),/до остановки исследования/);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(requests,[]);
});
test('plan, empty, error and finalizing states are distinct; no invented links or empty exports',async t=>{
  const {page,render}=await mount(t); const draw=async (phase,rounds=[])=>{await render({isRu:false,phase,rounds,sources:[]});};
  await draw('plan');await page.getByRole('status').filter({hasText:/Preparing search queries/}).waitFor({state:'attached'});
  assert.equal(await page.getByRole('button').count(),0);
  await draw('report',[{query:'No matching pages',status:'empty'}]);await page.getByRole('status').filter({hasText:/Writing the report/}).waitFor({state:'attached'});
  await draw('error');await page.getByText('No source links were collected.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('link').count(),0);assert.equal(await page.getByRole('button').count(),0);
  assert.match(await page.getByRole('region').innerText(),/Research interrupted/);
});
test('selection counts and insufficient evidence are visible and included in export; no rejected URLs',async t=>{
  const {page,render,requests}=await mount(t);
  const selected=[{query:'Primary source',status:'found',sourceIds:['one'],discardedCount:2},{query:'Comparison',status:'empty',discardedCount:4}];
  await render({isRu:false,phase:'done',rounds:selected,sources:[rows[0]]});
  const region=page.getByRole('region',{name:'Research notebook'});
  await region.getByText('Selected sources: 1',{exact:true}).waitFor();
  assert.match(await region.innerText(),/Filtered out across searches: 6/);
  assert.match(await region.innerText(),/Some queries have insufficient evidence/);
  assert.match(await region.innerText(),/not by whether their claims are true/);
  await page.locator('summary').filter({hasText:'Search plan (2)'}).click();
  assert.match(await region.innerText(),/Excluded as insufficiently relevant.*Search results filtered out: 4/);
  await page.locator('summary').filter({hasText:'Sources (1)'}).click();
  assert.equal(await region.getByRole('link').count(),1);
  const downloading=page.waitForEvent('download');await region.getByRole('button',{name:'Download notes (.md)'}).click();
  const notes=await readFile(await (await downloading).path(),'utf8');
  assert.match(notes,/Filtered out across searches: 6/);
  assert.match(notes,/Search results filtered out: 4/);
  assert.match(notes,/Some queries have insufficient evidence/);
  assert.deepEqual(requests,[]);
});
test('Russian mobile: all results excluded, no empty report or fabricated sources UI', async t=>{
  const {page,render,requests}=await mount(t,true);
  await render({isRu:true,phase:'error',rounds:[{query:'Наклон земной оси',status:'empty',discardedCount:6}],sources:[]});
  const region=page.getByRole('region',{name:'Материалы исследования'});
  await region.getByText('Отобрано источников: 0',{exact:true}).waitFor();
  assert.match(await region.innerText(),/Отсеяно в поиске: 6/);
  assert.match(await region.innerText(),/Попробуйте уточнить тему/);
  await page.locator('summary').filter({hasText:'План поиска'}).tap();
  assert.match(await region.innerText(),/Отсеяно результатов: 6/);
  assert.equal(await region.getByRole('link').count(),0);
  assert.equal(await region.getByRole('button').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(requests,[]);
});
