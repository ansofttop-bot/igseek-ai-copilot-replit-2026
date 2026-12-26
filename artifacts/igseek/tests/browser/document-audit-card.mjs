// Exercise the chat artifact's actual card and actual browser-download helper.
// Fixture only: every network request is blocked; no account or model calls.
import assert from 'node:assert/strict';
import {test,before,after} from 'node:test';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright-core';
import mammoth from 'mammoth';

const root=fileURLToPath(new URL('../../',import.meta.url));
const entry=path.join(root,'__audit_test.tsx');
const source=`
import React from "react";import {createRoot} from "react-dom/client";
import {DocumentAuditCard} from "./src/components/workspace/DocumentAuditCard";
import {parseDocumentAudit,validateAuditEvidence} from "./src/lib/document-audit";
const root=createRoot(document.querySelector('main'));
window.draw=(data,sources,indices,ru)=>root.render(<DocumentAuditCard ru={ru} content={JSON.stringify(validateAuditEvidence(parseDocumentAudit(data),sources,indices))}/>);
window.invalid=()=>root.render(<DocumentAuditCard content="bad data" ru/>);
`;
let bundle,browser;
before(async()=>{
 const result=await build({configFile:false,root,logLevel:'error',resolve:{alias:{'@':path.join(root,'src')}},define:{'process.env.NODE_ENV':'"production"'},plugins:[react(),{
  name:'offline-audit-fixture',resolveId(id){if(id===entry)return entry},load(id){if(id===entry)return source},
 }],build:{write:false,lib:{entry,name:'AuditFixture',formats:['iife']}}});
 bundle=(Array.isArray(result)?result[0]:result).output.find(f=>f.type==='chunk').code;
 browser=await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage','--disable-gpu','--disable-background-networking']});
});
after(async()=>await browser?.close());
const data={version:1,documentType:'contract',sourceCount:2,
 findings:[{category:'penalty',severity:'high',quote:'Штраф 100 руб. <img src=x onerror=alert(1)>',source:2,interpretation:'Возможен риск штрафа.',revision:'Согласовать ограничение.'},{category:'obligation',severity:'high',quote:'Поддельная цитата из договора',source:1,interpretation:'Не отображать',revision:'Не отображать'}],
 marketQuotes:[{quote:'Штраф 100 руб. <img src=x onerror=alert(1)>'},{quote:'Отдельная цена 140 руб. за комплект'}],
};
for(const [width,ru] of [[360,true],[1024,false]]){
 test('chat audit card and actual Word download '+width,async t=>{
  const ctx=await browser.newContext({viewport:{width,height:800},acceptDownloads:true});t.after(()=>ctx.close());
  const page=await ctx.newPage(), requests=[],errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
  await page.setContent('<main></main>');
  await page.addScriptTag({content:bundle});
  await page.evaluate(([d,ru])=>window.draw(d,[d.findings[0].quote,d.marketQuotes[1].quote],[2],ru),[data,ru]);
  const card=page.getByTestId('document-audit-card');
  await card.waitFor();
  assert.ok(await card.getByText('Штраф 100 руб. <img src=x onerror=alert(1)>',{exact:true}).isVisible());
  assert.equal(await card.locator('img').count(),0);
  assert.doesNotMatch(await card.innerText(),/Поддельная цитата|Не отображать/);
  assert.equal(await card.getByText('Отдельная цена 140 руб. за комплект',{exact:true}).count(),1);
  const summary=card.locator('summary').first();
  await summary.focus();await summary.press('Enter');
  assert.equal(await card.locator('details[open]').count(),0);
  await summary.press('Space');assert.equal(await card.locator('details[open]').count(),1);
  const btn=card.getByRole('button',{name:ru?'Скачать протокол Word':'Download Word schedule'});
  const downloaded=page.waitForEvent('download');await btn.click();
  const file=await downloaded;
  assert.ok(file.suggestedFilename().endsWith('.docx'));
  const buffer=await readFile(await file.path());
  const doc=(await mammoth.extractRawText({buffer})).value;
  assert.ok(doc.includes(data.findings[0].quote));assert.ok(doc.includes(data.marketQuotes[1].quote));assert.doesNotMatch(doc,/Поддельная цитата|Не отображать/);
  assert.ok(doc.includes(ru?'не заменяет профильного юриста':'not a substitute for a qualified lawyer'));
  assert.ok(doc.includes(ru?'Проект протокола разногласий':'Draft schedule of disagreements'));
  await page.evaluate(()=>window.invalid());await page.getByRole('alert').waitFor();
  assert.equal(await page.getByRole('button',{name:ru?'Скачать протокол Word':'Download Word schedule'}).count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 });
}
