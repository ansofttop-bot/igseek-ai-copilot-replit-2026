import test from 'node:test';
import assert from 'node:assert/strict';
import {getSpacePost,listSpaceCopies,getSpaceCopy,acquireSpace,saveSpaceCopy,validateSpaceDraft,reportSpacePost,publishSpace} from '../src/lib/space-client.ts';
const id='194365fa-d0d5-4c33-9efb-42ca2474ddd0',cid='194365fa-d0d5-4c33-9efb-42ca2474dddf',date='2026-03-01T10:00:00Z';
const h={id,title:'Проект',authorName:'лиса',createdAt:date,priceMinor:0,currency:null};
const offer={priceMinor:0,buyerLimit:1,copyLimit:1,terms:'Указание авторства',currency:null,rootId:id,rootTitle:h.title,rootAuthor:h.authorName,rootCreatedAt:date,rootPriceMinor:0,rootCurrency:null,buyers:0,sold:0,remaining:1,soldOut:false,checkoutAvailable:false,sourceId:null,history:[{...h,privateAccount:'never-visible'}]};
const post={...h,kind:'chat',description:'demo',status:'public',mine:false,excerpt:'',offer};
const snapshot={kind:'chat',messages:[{role:'user',content:'independent text'}]};
const copy={id:cid,postId:id,kind:'chat',authorName:h.authorName,title:h.title,priceMinor:0,acquiredAt:date,quantity:1,remainingQuantity:1,offer};
const ok=obj=>Response.json({ok:true,...obj});
test('new offer detail does not require public payload; strict public history strips arbitrary private fields',async t=>{
 t.mock.method(globalThis,'fetch',async()=>ok({post}));
 const p=await getSpacePost(id);assert.equal(p.snapshot,undefined);assert.equal(p.offer.rootAuthor,'лиса');assert.equal(p.offer.history[0].privateAccount,undefined);
});
test('owned library and acquisitions require own token before any network call',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('no token'));for(const task of [()=>listSpaceCopies(''),()=>getSpaceCopy(cid,''),()=>acquireSpace(id,1,cid,''),()=>saveSpaceCopy(cid,'a',snapshot,'')])await assert.rejects(task,e=>e.status===401);
});
test('acquire is idempotency-keyed and explicit; owned snapshot editable without mutating listing',async t=>{
 const calls=[];t.mock.method(globalThis,'fetch',async(url,init)=>{calls.push([url,init]);if(url.includes('library=1'))return ok({items:[copy]});if(url.includes('copy=')||init.body?.includes('editCopy'))return ok({copy:{...copy,snapshot, originalSnapshot:snapshot,privateOwner:'s'}});return ok({copy});});
 assert.equal((await acquireSpace(id,1,cid,'auth')).id,cid);assert.deepEqual(JSON.parse(calls[0][1].body),{action:'acquire',id,quantity:1,requestId:cid,confirmed:true});
 assert.equal((await listSpaceCopies('auth')).items.length,1);const c=await getSpaceCopy(cid,'auth');assert.deepEqual(c.snapshot,snapshot);assert.equal(c.privateOwner,undefined);await saveSpaceCopy(cid,'edited',snapshot,'auth');assert.deepEqual(JSON.parse(calls.at(-1)[1].body),{action:'editCopy',id:cid,title:'edited',snapshot,confirmed:true});
});
test('resale source accompanies edited content; paid only valid with explicit currency',async t=>{
 const terms={buyerLimit:1,copyLimit:1,terms:'Credit author',priceMinor:100};const draft={title:'Version',snapshot,offer:terms,sourceCopyId:cid};
 assert.equal(validateSpaceDraft(draft),false);const ready={...draft,offer:{...terms,currency:'EUR'}};assert.equal(validateSpaceDraft(ready),true);
 let body;t.mock.method(globalThis,'fetch',async(u,i)=>{body=JSON.parse(i.body);return ok({post:{...post,mine:true,snapshot}})});await publishSpace(ready,'auth');assert.equal(body.sourceCopyId,cid);assert.equal(body.offer.currency,'EUR');
 await reportSpacePost(id,'appeal','auth','evidence');assert.deepEqual(body,{action:'report',id,reason:'appeal',evidence:'evidence'});
});
