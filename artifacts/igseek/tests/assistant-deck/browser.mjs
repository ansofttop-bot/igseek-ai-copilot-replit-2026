/** Run from an IGseek checkout with jszip + Playwright/Chromium installed. No external traffic. */
import {createServer} from 'node:http';import {readFile,mkdir} from 'node:fs/promises';import {join,resolve} from 'node:path';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
const require=createRequire(import.meta.url), src=fileURLToPath(new URL('../../src/components/assistant/deck/',import.meta.url));
const jszip=require.resolve('jszip/dist/jszip.min.js'), out=resolve(process.argv[2]||'assistant-deck-output');
await mkdir(out,{recursive:true});
const html=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script type=importmap>{"imports":{"jszip":"/zip.mjs"}}</script><style>*{box-sizing:border-box}body{margin:8px} textarea,input,select{max-width:100%}label{display:block}[hidden]{display:none!important}.sr-only{position:absolute;width:1px;overflow:hidden}</style><main><p>DO-NOT-INCLUDE-NEIGHBOR</p><article class="prose"><h2>Введение</h2><p>Материал слайда <a href="https://hidden.invalid">ONLY-VISIBLE</a><button>COPY-CONTROL</button><span hidden>DO-NOT-INCLUDE-HIDDEN</span><span class="sr-only">DO-NOT-INCLUDE-SR</span><span style="display:none">DO-NOT-INCLUDE-CSS</span></p><h2>Итог</h2><p>Второй абзац</p></article><button id="open">Открыть</button><div id="host"></div></main><script type=module>import {mountDeck} from '/deck-view.mjs';window.dis=null;openBtn();function openBtn(){document.getElementById('open').onclick=()=>{window.dis?.();window.dis=mountDeck(document.querySelector('#host'),document.querySelector('.prose'),false,()=>{window.dis();window.dis=null;document.getElementById('open').focus()});}}</script>`;
const paths=new Set(['deck-model.mjs','deck-pptx.mjs','deck-view.mjs']);
const server=createServer(async(req,res)=>{try{
 const path=req.url.split('?')[0];if(path==='/'){res.setHeader('content-type','text/html; charset=utf-8');res.end(html);return;}
 res.setHeader('content-type','text/javascript; charset=utf-8');
 if(path==='/vendor.js')res.end(await readFile(jszip));
 else if(path==='/zip.mjs')res.end("import './vendor.js';export default globalThis.JSZip;");
 else if(paths.has(path.slice(1)))res.end(await readFile(join(src,path.slice(1))));
 else{res.statusCode=404;res.end();}
 }catch{res.statusCode=500;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--no-sandbox']});
try {
 const page=await browser.newPage({viewport:{width:360,height:720},acceptDownloads:true}),errs=[],foreign=[];
 page.on('pageerror',e=>errs.push(e.message));await page.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){foreign.push(route.request().url());return route.abort();}return route.continue();});
 await page.goto(origin);
 const structured=await page.evaluate(async()=>{
   const {readVisibleBlocks,splitSlides}=await import('/deck-model.mjs');
   const {makePptx}=await import('/deck-pptx.mjs');
   const root=document.createElement('article');document.body.append(root);
   function split(html){
     root.innerHTML=html;return splitSlides(readVisibleBlocks(root),true);
   }
   const english=split('<p><strong>Slide 1: Welcome</strong></p><p>First body</p><p><strong>Slide 2: Plan</strong></p><p>Second body</p>');
   const russian=split('<p><strong>Слайд 1 — Начало</strong></p><p>Первый текст</p><p><strong>Слайд 2 – План</strong></p><p>Второй текст</p>');
   const ordinary=split('<p><strong>Important</strong></p><p><strong>Slide 1: Inline</strong> is a sentence.</p><p>Slide 2: plain</p><p><strong>Slide 3: Hidden</strong><span> not standalone</span></p><p><strong>Lead<br>Slide 4: Not standalone</strong></p>');
   const semantic=split('<h2>Section A</h2><p>First body</p><h2>Section B</h2><p>Second body</p>');
   root.remove();
   return {english,russian,ordinary,semantic,bytes:Array.from(await makePptx(english))};
 });
 assert.deepEqual(structured.english,[{title:'Slide 1: Welcome',body:'First body'},{title:'Slide 2: Plan',body:'Second body'}]);
 assert.deepEqual(structured.russian,[{title:'Слайд 1 — Начало',body:'Первый текст'},{title:'Слайд 2 – План',body:'Второй текст'}]);
 assert.equal(structured.ordinary.length,1);assert.match(structured.ordinary[0].body,/Important\nSlide 1: Inline is a sentence\.\nSlide 2: plain\nSlide 3: Hidden not standalone\nLead\nSlide 4: Not standalone/);
 assert.equal(structured.semantic.length,2);
 const pptx=await require('jszip').loadAsync(Uint8Array.from(structured.bytes),{checkCRC32:true});
 assert.equal(Object.keys(pptx.files).filter(p=>/^ppt\/slides\/slide\d+\.xml$/.test(p)).length,2);
 assert.match(await pptx.file('ppt/slides/slide2.xml').async('string'),/Slide 2: Plan.*Second body/s);
 console.log('PASS numbered standalone bold slide labels, no arbitrary bold or inline heading, actual generated PPTX has two slides.');
 await page.locator('#open').click();const btn=n=>page.getByRole('button',{name:n,exact:true});
 const title=page.getByLabel('Заголовок'),body=page.getByLabel('Текст',{exact:true}),selector=page.getByRole('combobox');
 assert.equal(await selector.inputValue(),'0');assert.equal(await title.inputValue(),'Введение');
 await selector.selectOption('1');await title.fill('Отредактировано <&> 😀');await body.fill('Конечное значение');await btn('Сдвинуть раньше').click();
 assert.equal(await selector.inputValue(),'0');assert.equal(await title.inputValue(),'Отредактировано <&> 😀');
 await btn('Добавить слайд').click();assert.equal(await selector.locator('option').count(),3);await title.fill('');assert.equal(await btn('Подготовить .pptx').isEnabled(),false);await btn('Удалить слайд').click();assert.equal(await selector.locator('option').count(),2);
 const link=page.getByRole('link',{name:'Скачать .pptx'});await btn('Подготовить .pptx').click();await link.waitFor();const href=await link.getAttribute('href');assert.ok(href.startsWith('blob:'));
 const download=page.waitForEvent('download');await link.click();const f=await download;await f.saveAs(join(out,'actual-download.pptx'));assert.equal(f.suggestedFilename(),'IGseek-slides.pptx');
 await body.fill('retry');assert.ok(await link.count()===0);assert.equal(await page.evaluate(async h=>{try{await fetch(h);return 'alive';}catch{return 'revoked';}},href),'revoked');
 await btn('Закрыть черновик').click();assert.equal(await page.locator('#host').innerText(),'');await page.locator('#open').click();assert.equal(await title.inputValue(),'Введение');assert.ok(!(await page.locator('#host').innerText()).includes('Отредактировано'));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=360),true);
 assert.deepEqual(errs,[]);assert.deepEqual(foreign,[]);console.log('PASS real Chromium: extract only rendered reply, edit/reorder/add/delete/validate, prepare/download, revoke old Blob, close and reopen fresh, fixture 360px, no external requests.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
