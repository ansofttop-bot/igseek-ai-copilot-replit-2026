// Bundle the real Space components, exercise the UI against explicit HTTP fixtures.
// Run from artifacts/igseek with CHROME_PATH set if system Chromium isn't installed.
import {strict as assert} from 'node:assert';

import path from 'node:path';import {mkdtemp,readFile,rm} from 'node:fs/promises';import os from 'node:os';
import {build} from 'vite';
import tailwindcss from "@tailwindcss/vite";
import {chromium} from 'playwright-core';
const root=process.cwd(),work=await mkdtemp(path.join(os.tmpdir(),'space-market-ui-'));
const entry=path.join(root,'tests/browser/space-market-ui-fixture.tsx');
let browser;
try{
 await build({configFile:false,plugins:[tailwindcss()],root,publicDir:false,define:{'process.env.NODE_ENV':'"production"'},logLevel:'error',resolve:{alias:{'@':path.join(root,'src')},dedupe:['react','react-dom']},oxc:{jsx:{runtime:'automatic'}},build:{outDir:work,emptyOutDir:false,write:true,minify:false,lib:{entry,name:'SpaceTest',formats:['iife'],fileName:()=> 'market.js',cssFileName:'market'}}});
 const css=await readFile(path.join(work,'market.css'));const js=await readFile(path.join(work,'market.js'));const html='<meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/market.css"><div id="root"></div><script src="/market.js"></script>';
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const date='2026-03-01T10:00:00Z',id='194365fa-d0d5-4c33-9efb-42ca2474ddd0',pid='194365fa-d0d5-4c33-9efb-42ca2474ddd1',cid='194365fa-d0d5-4c33-9efb-42ca2474dddf';
 for(const width of [320,360,760]){
 const page=await browser.newPage({viewport:{width,height:780}});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 const h={id,title:'Заметки',authorName:'Кицун',createdAt:date,priceMinor:0,currency:null};
 const source={...h,kind:'chat',description:'Демо',status:'public',mine:false,excerpt:'DO_NOT_RENDER_RAW_SOURCE',offer:{priceMinor:0,buyerLimit:1,copyLimit:1,terms:'Укажите автора',currency:null,rootId:id,rootTitle:h.title,rootAuthor:h.authorName,rootCreatedAt:date,rootPriceMinor:0,rootCurrency:null,buyers:0,sold:0,remaining:1,soldOut:false,checkoutAvailable:false,sourceId:null,history:[{...h,terms:'Авторство сохраняется'}]}};
 const paid={...source,id:pid,title:'Платный проект',offer:{...source.offer,priceMinor:100,currency:'EUR'}};
 let acquired=false,edits=0;let snapshot={kind:'chat',messages:[{role:'user',content:'ONLY_IN_LIBRARY'}]};
 const copy={id:cid,postId:id,kind:'chat',authorName:h.authorName,title:h.title,priceMinor:0,acquiredAt:date,quantity:1,remainingQuantity:1,offer:source.offer};
 await page.route('https://space.test/**',async route=>{const p=new URL(route.request().url()).pathname;return route.fulfill({contentType:p==='/market.js'?'application/javascript':p==='/market.css'?'text/css':'text/html',body:p==='/market.js'?js:p==='/market.css'?css:html})});
 await page.route('**/api/space*',async route=>{
 const req=route.request(),u=new URL(req.url()),r=(data)=>route.fulfill({json:{ok:true,...data}});
 if(req.method()==='POST'){const body=req.postDataJSON();if(body.action==='acquire'){assert.equal(body.id,id);assert.equal(body.confirmed,true);acquired=true;return r({copy})}if(body.action==='editCopy'){edits++;snapshot=body.snapshot;return r({copy:{...copy,snapshot}})}throw new Error('unexpected POST: '+body.action)}
 if(u.searchParams.has('id'))return r({post:u.searchParams.get('id')===pid?paid:source});
 if(u.searchParams.has('copy'))return r({copy:{...copy,snapshot,originalSnapshot:snapshot}});
 if(u.searchParams.has('library'))return r({items:acquired?[copy]:[]});
 return r({items:acquired?[paid]:[source,paid],nextCursor:null,canModerate:false});
 });
 page.setDefaultTimeout(7500);page.on('pageerror',console.error);await page.goto('https://space.test/',{timeout:10000});await page.locator('[data-space-card]').first().waitFor({timeout:10000});
 assert(!await page.locator('body').innerText().then(s=>s.includes('DO_NOT_RENDER_RAW_SOURCE')));
 const flow=await page.locator('[data-space-help]').evaluate(el=>{const r=document.createRange(),n=Array.from(el.childNodes).find(n=>n.nodeType===3);r.selectNodeContents(n);return {lines:[...r.getClientRects()].length,viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}});assert.equal(flow.lines,1);assert.equal(flow.viewport,flow.scroll);
 await page.locator('[data-space-card="'+pid+'"]').click();await page.getByText('Оплата пока недоступна.',{exact:false}).waitFor();assert.equal(await page.locator('[data-space-acquire]').count(),0);
 await page.keyboard.press('Escape');
 await page.locator('[data-space-card="'+id+'"]').click();await page.locator('[data-space-acquire]').click();await page.getByRole('button',{name:'Подтвердить',exact:true}).click();
 await page.locator('[data-space-library-detail] [data-space-transcript]').waitFor();assert.equal(acquired,true);
 await page.getByRole('button',{name:'Изменить копию'}).click();await page.locator('[data-space-library-detail] textarea').fill('MY_EDIT');await page.getByRole('button',{name:'Сохранить копию'}).click();await page.getByText('MY_EDIT').waitFor();assert.equal(edits,1);
 await page.getByRole('button',{name:'Опубликовать версию'}).click();await page.locator('[data-space-draft-dialog]').waitFor();assert.equal(await page.locator('[data-space-draft-dialog] [data-space-transcript]').innerText().then(s=>s.includes('MY_EDIT')),true);
 assert.equal(await page.locator('[data-space-publish]').isDisabled(),true);assert.deepEqual(errors,[]);await page.close();console.log(width+'px: Share single-line; paid gate; acquire + independent edit + republish; no pageerror.');
 }
}finally{await browser?.close();await rm(work,{recursive:true,force:true})}
