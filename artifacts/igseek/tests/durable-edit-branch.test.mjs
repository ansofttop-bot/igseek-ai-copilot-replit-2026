// Real sync route, Firebase JWT verifier and private SQL transaction; all I/O mocked
// locally, no credentials or real database. SQL parameter/transaction assertions
// protect against an optimistic or partial branch commit.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import test from "node:test";
import { generateKeyPairSync,sign } from "node:crypto";
import { build } from "../../api-server/node_modules/esbuild/lib/main.js";
import { fileURLToPath } from "node:url";
const root=fileURLToPath(new URL('../',import.meta.url));
const result=await build({stdin:{contents:`export {handleSyncRequest} from './src/routes/api/sync'; export {prepareEditBranch} from './src/lib/chat-edit-branch';export {branchSyncRequest,sendDurableEditBranch} from './src/lib/chat-edit-branch-transport';`,resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'mock-branched-db',setup(b){b.onResolve({filter:/^(\.\.\/db\/postgres|\.\/space-store)$/},args=>args.importer.endsWith('/sync-server.ts')?{path:args.path,namespace:'mock-db'}:undefined);b.onLoad({filter:/.*/,namespace:'mock-db'},()=>({contents:`export const isPostgresConfigured=()=>false;export const getPostgresPool=()=>{throw Error('wrong schema')};export const getSpacePool=()=>globalThis.__branchPool;`,loader:'js'}));}}]});
const box={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(box,box.exports,createRequire(import.meta.url));const {handleSyncRequest,prepareEditBranch,branchSyncRequest,sendDurableEditBranch}=box.exports;
const owner='fixture-owner',other='fixture-other',project='branch-fixture',stamp='2026-01-02T00:00:00.000Z';process.env.FIREBASE_PROJECT_ID=project;process.env.SPACE_POSTGRES_URL='postgresql://fixture.invalid/no-connection';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function jwt(uid=owner,provider='password'){const now=Math.floor(Date.now()/1000),input=enc({alg:'RS256',kid:'local-branch'})+'.'+enc({sub:uid,iat:now,exp:now+3600,iss:'https://securetoken.google.com/'+project,aud:project,firebase:{sign_in_provider:provider}});return input+'.'+sign('RSA-SHA256',Buffer.from(input),privateKey).toString('base64url');}
const textRows=[{id:'m1',role:'user',content:'One'},{id:'m2',role:'assistant',content:'Ответ',reasoning:'hidden reasoning',variants:[{content:'private alternate'}]},{id:'m3',role:'user',content:'Edit me'},{id:'m4',role:'assistant',content:'Later'}];
const makeReq=(target='m3',title='Branch: revision')=>branchSyncRequest('old',prepareEditBranch(textRows,target,'Unsent draft\nnext paragraph',title));
function initial(uid=owner){return [{user_id:uid,collection:'chats',doc_id:'old',chat_id:null,data:{user_id:uid,userId:uid,id:'old',title:'Original',chat_type:'chat'}},...textRows.map((m,position)=>({user_id:uid,collection:'chat_messages',doc_id:m.id,chat_id:'old',data:{...m,user_id:uid,userId:uid,chat_id:'old',chatId:'old',position,created_at:stamp}}))];}
const key=r=>`${r.user_id}/${r.collection}/${r.doc_id}`;
function makeFixture(t,{rows=initial(),primary=[],primaryStatus=200,failInsert=false,loseCommit=false}={}){
 const store=new Map(rows.map(r=>[key(r),structuredClone(r)]));let primaryReads=0,writes=0,commits=0,rollbacks=0;
 function connection(){let tx,dirty=false;const wrap=rows=>({rows,rowCount:rows.length});return {release(){},async query(sql,args=[]){
  if(sql.startsWith('BEGIN')){tx=structuredClone(store);return wrap([])}
  if(sql==='COMMIT'){if(dirty){commits++;store.clear();for(const [k,v]of tx)store.set(k,v);if(loseCommit){loseCommit=false;tx=undefined;throw Error('lost acknowledgement')}}tx=undefined;return wrap([])}
  if(sql==='ROLLBACK'){rollbacks++;tx=undefined;return wrap([])}
  if(/SELECT current_user AS role/.test(sql))return wrap([{role:'owner-db'}]);
  if(/SELECT 1 FROM pg_namespace/.test(sql))return wrap([{}]);
  if(/SELECT 1 FROM pg_policies|SELECT 1 FROM pg_roles WHERE rolname/.test(sql))return wrap([]);
  if(/SET LOCAL|SELECT pg_advisory_xact_lock|CREATE SCHEMA|REVOKE ALL/.test(sql))return wrap([]);
  assert.match(sql,/igseek_sync\.igseek_cloud_docs/, 'only private sync table');
  if(sql.startsWith('INSERT INTO')){assert.ok(tx);writes++;dirty=true;const [uid,serialized]=args;const docs=JSON.parse(serialized);const inserted=[];for(const [i,d]of docs.entries()){const row={...d,user_id:uid};if(tx.has(key(row))||(failInsert&&i===docs.length-1))continue;tx.set(key(row),row);inserted.push({doc_id:row.doc_id});}return wrap(inserted)}
  assert.match(sql,/WHERE user_id\s*=\s*\$1/,'owner predicate required');const [uid,v,third]=args;const values=Array.from((tx||store).values()).filter(r=>r.user_id===uid);
  if(/collection='chats'/.test(sql))return wrap(values.filter(r=>r.collection==='chats'&&r.doc_id===v));
  if(/collection='chat_messages'/.test(sql))return wrap(values.filter(r=>r.collection==='chat_messages'&&r.chat_id===v).sort((a,b)=>a.data.position-b.data.position).slice(0,third));
  if(sql.includes('collection = $2'))return wrap(values.filter(r=>r.collection===v&&(!sql.includes('doc_id = $3')||r.doc_id===third)&&(!sql.includes('chat_id = $3')||r.chat_id===third)));
  throw Error('unexpected SQL '+sql);
 }};}
 globalThis.__branchPool={connect:async()=>connection(),query:(sql,args)=>connection().query(sql,args)};
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const dest=String(url);
  if(dest.endsWith('/jwk/securetoken@system.gserviceaccount.com'))return Response.json({keys:[{...publicKey.export({format:'jwk'}),kid:'local-branch',alg:'RS256',use:'sig'}]});
  assert.match(dest,/^https:\/\/firestore.googleapis.com\/v1\/projects\/branch-fixture\/databases\/[^/]+\/documents:batchGet$/);primaryReads++;
  if(primaryStatus!==200)return new Response('quota/private trace', {status:primaryStatus});
  const body=JSON.parse(opts.body);assert.ok(body.mask.fieldPaths.includes('content'));assert.ok(!body.mask.fieldPaths.includes('reasoning')&&!body.mask.fieldPaths.includes('variants'));
  const encode=v=>v===null?{nullValue:null}:typeof v==='string'?{stringValue:v}:typeof v==='number'?{integerValue:String(v)}:typeof v==='boolean'?{booleanValue:v}:{arrayValue:{values:[]}};
  return Response.json(body.documents.map(name=>{const parts=name.split('/');const data=primary.find(r=>r.collection===parts.at(-2)&&r.doc_id===parts.at(-1)&&opts.headers.authorization==='Bearer '+authToken);return data?{found:{name,updateTime:stamp,fields:Object.fromEntries(Object.entries(data.data).filter(([k])=>body.mask.fieldPaths.includes(k)).map(([k,v])=>[k,encode(v)]))}}:{missing:name};}));
 });
 let authToken=jwt();const call=(body,token=authToken)=>handleSyncRequest(new Request('https://fixture.invalid/api/sync',{method:'POST',headers:{authorization:token?'Bearer '+token:'','content-type':'application/json'},body:JSON.stringify(body)}));
 const get=(col,params)=>handleSyncRequest(new Request('https://fixture.invalid/api/sync?collection='+col+'&'+params,{headers:{authorization:'Bearer '+authToken}}));
 return {store,call,get,counts:()=>({writes,commits,rollbacks,primaryReads})};
}

test('first edited request with no prefix creates durable empty header; original unchanged and retry exact',async t=>{
 const fx=makeFixture(t),request=makeReq('m1'),before=structuredClone(fx.store);const r=await fx.call(request);assert.equal(r.status,200,await r.clone().text());assert.deepEqual(await r.json(),{ok:true,durable:true,branchId:request.header.id,rowIds:[]});
 for(const [k,v]of before)assert.deepEqual(fx.store.get(k),v);assert.equal(fx.store.size,before.size+1);
 const res=await fx.get('chats','docId='+request.header.id);const stored=await res.json();assert.equal(stored.durable,true);assert.equal(stored.docs[0].id,request.header.id);assert.equal(stored.docs[0].title,request.header.title);
 assert.equal((await(await fx.get('chat_messages','chatId='+request.header.id)).json()).docs.length,0);
 const retry=await fx.call(request);assert.equal(retry.status,200);assert.equal(fx.counts().writes,1);assert.equal(fx.counts().primaryReads,0);
});
test('copies verified visible prefix only, collision and changed source do not alter original or destination',async t=>{
 const fx=makeFixture(t),request=makeReq(),before=structuredClone(fx.store);assert.equal((await fx.call(request)).status,200);
 const saved=Array.from(fx.store.values()).filter(r=>r.chat_id===request.header.id);assert.deepEqual(saved.map(r=>r.data.content),['One','Ответ']);assert.doesNotMatch(JSON.stringify(saved),/private alternate|hidden reasoning|Edit me|Later|Unsent draft/);
 for(const [k,v]of before)assert.deepEqual(fx.store.get(k),v);
 const branch=fx.store.get(owner+'/chats/'+request.header.id);branch.data.title='User renamed';assert.equal((await fx.call(request)).status,409);assert.equal(branch.data.title,'User renamed');
 const changed=makeReq();changed.source[0].content='Stale';assert.equal((await fx.call(changed)).status,409);assert.equal(fx.counts().primaryReads,0);
});
test('owner authentication and strict request validation fail closed',async t=>{
 const fx=makeFixture(t),request=makeReq(),before=structuredClone(fx.store);
 for(const token of ['', 'not-a-token', jwt(owner,'anonymous')])assert.equal((await fx.call(request,token)).status,401);
 for(const patch of [{draft:'private'},{owner:other},{rowIds:[request.source[0].id,...request.rowIds.slice(1)]},{source:[{...request.source[0],content:'<!--hidden-->'},...request.source.slice(1)]}])assert.equal((await fx.call({...request,...patch})).status,400);
 assert.equal((await fx.call(request,jwt(other))).status,409);assert.deepEqual(fx.store,before);
});
test('missing SQL source is checked against exact Firebase primary and fork committed only to SQL; no source mutation',async t=>{
 const fx=makeFixture(t,{rows:[],primary:initial()});const request=makeReq();const r=await fx.call(request);assert.equal(r.status,200,await r.clone().text());assert.equal(fx.store.size,3);assert.ok(!fx.store.has(owner+'/chats/old'));assert.equal(fx.counts().primaryReads,1);assert.equal(fx.counts().commits,1);
 const retry=await fx.call(request);assert.equal(retry.status,200);assert.equal(fx.counts().primaryReads,1);assert.equal(fx.counts().writes,1);
});
test('missing primary quota and incomplete SQL insert remain unconfirmed, no fork writes',async t=>{
 const fx=makeFixture(t,{rows:[],primary:initial(),primaryStatus:429});assert.equal((await fx.call(makeReq())).status,503);assert.equal(fx.store.size,0);
});
test('partial insert rolls back every new row',async t=>{
 const fx=makeFixture(t,{failInsert:true}),before=structuredClone(fx.store);assert.equal((await fx.call(makeReq())).status,409);assert.deepEqual(fx.store,before);assert.ok(fx.counts().rollbacks>=1);
});
test('unknown committed acknowledgement can retry exact IDs without double insertion or Firestore fallback',async t=>{
 const fx=makeFixture(t,{loseCommit:true}),request=makeReq();assert.equal((await fx.call(request)).status,503);assert.equal(fx.counts().writes,1);assert.equal((await fx.call(request)).status,200);assert.equal(fx.counts().writes,1);assert.equal(fx.counts().primaryReads,0);
});
test('transport accepts only exact durable receipt; no fallback for ambiguous failures, legacy only on explicit code',async()=>{
 const request=makeReq();assert.doesNotMatch(JSON.stringify(request),/Unsent draft/);
 const receipt={ok:true,durable:true,branchId:request.header.id,rowIds:request.rowIds};const send=async(url,opts)=>{assert.equal(url,'/api/sync');assert.deepEqual(JSON.parse(opts.body),request);assert.equal(opts.headers.authorization,'Bearer fixture');return Response.json(receipt)};
 assert.equal(await sendDurableEditBranch(request,'fixture',()=>true,send),'durable');
 assert.equal(await sendDurableEditBranch(request,'fixture',()=>true,async()=>Response.json({code:'branch_legacy_backend'},{status:409})),'legacy');
 for(const reply of [Response.json({...receipt,durable:false}),Response.json({...receipt,rowIds:[]}),Response.json({code:'branch_legacy_backend'},{status:503}),Response.json({code:'branch_source_changed'},{status:409})])await assert.rejects(sendDurableEditBranch(request,'fixture',()=>true,async()=>reply));
});
