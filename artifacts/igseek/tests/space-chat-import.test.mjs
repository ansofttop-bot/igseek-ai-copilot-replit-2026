import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from '../../api-server/node_modules/esbuild/lib/main.js';

// To exercise the SQL integration, create a DISPOSABLE empty local PostgreSQL
// database/role and set IGSEEK_IMPORT_TEST_URL as below. No permissive remote URL.
const raw=process.env.IGSEEK_IMPORT_TEST_URL;
if(raw && !/^postgresql:\/\/igseek_import_test@127\.0\.0\.1:\d+\/postgres$/.test(raw))throw Error('Use an isolated local test database only');
if(raw){for(const k of Object.keys(process.env))if(/^(SPACE_(POSTGRES|SUPABASE|DATABASE)|SUPABASE_|PGHOST|DATABASE_URL|POSTGRES_|NEON_DATABASE_URL)/.test(k))delete process.env[k];process.env.SPACE_POSTGRES_URL=raw;}
const root=fileURLToPath(new URL('../',import.meta.url));
const result=await build({stdin:{contents:`export {handleSyncRequest} from './src/routes/api/sync';export * from './src/lib/space-chat-import';export {getSpacePool,PostgresSpaceStore} from './src/lib/space-store';export {prepareSpacePublication} from './src/lib/space-validation';`,resolveDir:root},bundle:true,platform:'node',format:'cjs',packages:'bundle',external:['pg','sharp','@img/*'],write:false,logLevel:'error',plugins:[{name:'fixture-auth',setup(b){b.onResolve({filter:/^\.\.\/\.\.\/lib\/memory-server$/},args=>args.importer.endsWith('/api/sync.ts')?{path:'auth',namespace:'fixture'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export async function getUserFromToken(token){return ['buyer','seller','outsider','guest'].includes(token)?{id:token,isJwt:true,signInProvider:token==='guest'?'anonymous':'password'}:null}`}));}}]});
const box={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(box,box.exports,createRequire(import.meta.url));const {handleSyncRequest,openAcquiredChat,acquisitionOfThread,acquisitionBranchId,PostgresSpaceStore,getSpacePool,prepareSpacePublication}=box.exports;
const call=(who,body)=>handleSyncRequest(new Request('https://fixture.invalid/api/sync',{method:'POST',headers:{authorization:'Bearer '+who,'content-type':'application/json'},body:JSON.stringify(body)}));
const action=(id)=>({action:'import_space_chat',copyId:id});
const get=async(who,query)=>(await handleSyncRequest(new Request('https://fixture.invalid/api/sync?'+query,{headers:{authorization:'Bearer '+who}}))).json();
const okResp=x=>new Response(JSON.stringify(x),{status:200});
test('client opens only the confirmed owner-scoped acquisition; cannot send copied text/tool instructions',async()=>{
 const copyId=randomUUID(),chatId='space-'+copyId;let sent,called=0;
 const run=()=>openAcquiredChat(copyId,async()=>'buyer',()=>true,async(url,r)=>{called++;assert.equal(url,'/api/sync');sent=JSON.parse(r.body);return okResp({ok:true,durable:true,copyId,chatId})});
 assert.equal(await run(),chatId);assert.deepEqual(sent,action(copyId));assert.equal(called,1);
 for(const body of [{ok:true,copyId,chatId},{ok:true,durable:true,copyId:randomUUID(),chatId},{ok:true,durable:true,copyId,chatId:'space-'+randomUUID()}])await assert.rejects(openAcquiredChat(copyId,async()=>'buyer',()=>true,async()=>okResp(body)),/unconfirmed/);
 let valid=true;await assert.rejects(openAcquiredChat(copyId,async()=>'buyer',()=>valid,async()=>{valid=false;return okResp({ok:true,durable:true,copyId,chatId});}),/account_changed/);
 assert.equal(acquisitionOfThread(chatId),copyId);const branch=acquisitionBranchId(chatId,randomUUID());assert.equal(acquisitionOfThread(branch),copyId);assert.equal(acquisitionOfThread(acquisitionBranchId(branch,randomUUID())),copyId);assert.equal(acquisitionOfThread(randomUUID()),null);
});
test('verified account and strict source-free body are required',async()=>{
 const id=randomUUID();for(const actor of ['','guest'])assert.equal((await call(actor,action(id))).status,401);
 for(const body of [{...action(id),snapshot:{kind:'chat',messages:[]}},{...action(id),owner:'other'},action('bogus')])assert.equal((await call('buyer',body)).status,400);
 assert.equal((await call('buyer',{action:'delete',collection:'space_chat_imports',docId:id})).status,400);
});
test('real PostgreSQL, actual Space acquisition → chat transport → sync history → independent edits → lineage and soft failures',{skip:!raw},async()=>{
 const store=new PostgresSpaceStore(),pool=getSpacePool(),requestId=randomUUID();
 const messages=[{role:'user',content:'Какая завтра погода?'},{role:'assistant',content:'Уточните город.'}];
 const original={kind:'chat',messages},offer={priceMinor:0,buyerLimit:2,copyLimit:2,terms:'Укажите автора.'};
 try{
  const post=await store.publish('seller',prepareSpacePublication({action:'publish',confirmed:true,title:'Погода',authorName:'Автор',snapshot:original,offer},'seller'));
  const copy=await store.acquire('buyer',post.id,requestId,1);
  await store.editCopy('buyer',copy.id,{title:'Мой черновик',snapshot:{kind:'chat',messages:[{role:'user',content:'Отдельная правка в коллекции'}]}});
  assert.equal((await call('outsider',action(copy.id))).status,404);assert.equal((await call('seller',action(copy.id))).status,404);
  const send=async(url,init)=>handleSyncRequest(new Request('https://fixture.invalid'+url,init));
  const open=()=>openAcquiredChat(copy.id,async()=>'buyer',()=>true,send);
  const ids=await Promise.all([open(),open(),open()]);assert.equal(new Set(ids).size,1);const id=ids[0];
  const query='collection=chat_messages&chatId='+id;
  const headers=(await get('buyer','collection=chats')).docs;assert.equal(headers.length,1);assert.equal(headers[0].id,id);
  const sorted=(await get('buyer',query)).docs.sort((a,b)=>a.position-b.position);assert.equal(sorted.length,2);
  for(const [i,row] of sorted.entries()){assert.equal(row.user_id,'buyer');assert.equal(row.chat_id,id);assert.deepEqual({role:row.role,content:row.content},messages[i]);assert.deepEqual(Object.keys(row).sort(),['id','user_id','userId','created_at','createdAt','updated_at','updatedAt','chat_id','chatId','role','content','position'].sort());}
  assert.deepEqual((await get('outsider',query)).docs,[]);
  assert.equal((await call('buyer',{action:'upsert',collection:'chat_messages',docId:sorted[0].id,data:{...sorted[0],content:'Погода в Казани'}})).status,200);
  assert.equal(await open(),id);assert.equal((await get('buyer',query)).docs.find(r=>r.id===sorted[0].id).content,'Погода в Казани');assert.deepEqual((await store.get(post.id,'seller')).snapshot,original);
  const published=await store.publish('buyer',prepareSpacePublication({action:'publish',confirmed:true,title:'Моя версия',authorName:'Получатель',snapshot:{kind:'chat',messages:[{role:'user',content:'Погода в Казани'}]},offer:{...offer,buyerLimit:1,copyLimit:1},sourceCopyId:acquisitionOfThread(acquisitionBranchId(id,randomUUID()))},'buyer'));
  assert.equal(published.offer.rootId,post.id);assert.equal(published.offer.history.length,2);assert.equal(published.offer.history[0].authorName,'Автор');
  // Simulate an INSERT that fails after reserving the private receipt. Nothing
  // becomes visible and the next retry remains possible.
  const other=await store.acquire('outsider',post.id,randomUUID(),1),conflict='space-'+other.id;
  await pool.query(`INSERT INTO igseek_sync.igseek_cloud_docs(user_id,collection,doc_id,data) VALUES ('outsider','chats',$1,'{}')`,[conflict]);
  const failed=await call('outsider',action(other.id));assert.equal(failed.status,503);
  assert.equal((await pool.query(`SELECT doc_id FROM igseek_sync.igseek_cloud_docs WHERE user_id='outsider' AND collection='space_chat_imports' AND doc_id=$1`,[other.id])).rowCount,0);
  assert.deepEqual((await get('outsider','collection=chat_messages&chatId='+conflict)).docs,[]);
  assert.equal((await call('buyer',{action:'delete',collection:'chats',docId:id})).status,200);assert.equal((await call('buyer',action(copy.id))).status,410);
 }finally{await pool.end();}
});
