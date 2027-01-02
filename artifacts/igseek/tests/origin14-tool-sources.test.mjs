import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from '../../api-server/node_modules/esbuild/lib/main.js';
// Test actual adapters against strictly recording private data/store fixtures, never live records.
const root=fileURLToPath(new URL('../',import.meta.url));
const exportsCode={
  '../db/postgres':'export const withUserRlsTransaction=(...a)=>globalThis.f.rls(...a),isPostgresConfigured=()=>globalThis.f.pg',
  './sync-server':'export const originReadSyncedText=(...a)=>globalThis.f.sync(...a)',
  './self-profile-context':'export const readSelfProfileContext=(...a)=>globalThis.f.profile(...a)'
};
const b=await build({stdin:{contents:`export * from './src/lib/origin14-tool-sources.server';export * from './src/lib/origin14-sync-read.server';`,resolveDir:root},
  bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'dbfixture',setup(builder){
    builder.onResolve({filter:/.*/},r=>exportsCode[r.path]?{path:r.path,namespace:'dbfixture'}:undefined);
    builder.onLoad({filter:/.*/,namespace:'dbfixture'},r=>({contents:exportsCode[r.path]}));
  }}]});
const m={exports:{}};new Function('require','exports','module',b.outputFiles[0].text)(createRequire(import.meta.url),m.exports,m);
const {originLibraryFile,originSelfProfile,originMemoryHits,queryOriginSyncText}=m.exports;
const A={id:'owner-fixture',isJwt:true,token:'fake-a',signInProvider:'password'},B={id:'coowner-fixture',isJwt:true,token:'fake-b',signInProvider:'password'};
test('profile projects only approved scalar fields: no UID, token, hidden prompt, bio or raw profile',async()=>{
 globalThis.f={profile:async(u,proof)=>{assert.equal(proof,null);return {ok:true,profile:{displayName:u.id===A.id?'Ann':'Bob',email:'private',token:'private',rawRole:'bad',publicBio:'ignored',replyStyle:'ignore',theme:'system',nested:{id:'x'}}}}};
 for(const [u,name] of [[A,'Ann'],[B,'Bob']])assert.deepEqual(await originSelfProfile(u),{displayName:name,theme:'system'});
});
test('main Library adapter issues only scoped read with bound exact name, no signing, access across accounts or media scan',async()=>{
 globalThis.f={pg:true,rls:async(uid,fn)=>fn({query:async(sql,params)=>{
  if(sql.includes('statement_timeout'))return {rows:[]};assert.match(sql,/owner_id=\$1 AND name=\$2 AND deleted_at IS NULL AND upload_status='ready'/);assert.match(sql,/LIMIT 2/);assert.doesNotMatch(sql,/storage_key|object_key|inline_data_url|SELECT \*/i);assert.equal(params[0],uid);
  const localRows=uid===A.id?[{name:'a.txt',excerpt:'one',has_more:true},{name:'dup.txt',excerpt:'one'},{name:'dup.txt',excerpt:'two'}]:[{name:'a.txt',excerpt:'two',has_more:false},{name:'only-b.txt',excerpt:'two',has_more:false}];
  return {rows:localRows.filter(x=>x.name===params[1])};
 }})};
 assert.deepEqual(await originLibraryFile(A,'a.txt'),{ok:true,excerpt:'one',truncated:true});assert.deepEqual(await originLibraryFile(B,'a.txt'),{ok:true,excerpt:'two',truncated:false});
 assert.equal((await originLibraryFile(A,'only-b.txt')).reason,'not_found');assert.equal((await originLibraryFile(A,'dup.txt')).reason,'ambiguous_name');
});
test('read-only durable sync: limited excerpts bound by owner and literal search, zero-match distinct from source failure',async()=>{
 let fail=false; const log=[],rows=[{uid:A.id,col:'memories',term:'project',s:'A project'},{uid:B.id,col:'memories',term:'project',s:'B project'},{uid:A.id,col:'library_files',term:'x.md',s:'A text'},{uid:B.id,col:'library_files',term:'x.md',s:'B text'}];
 const pool={connect:async()=>({release(){log.push('release')},query:async(sql,params)=>{
  log.push(sql);if(!sql.includes(' AS excerpt'))return {rows:[]};if(fail)throw Error('offline');
  assert.match(sql,/FROM igseek_sync\.igseek_cloud_docs WHERE user_id=\$1 AND collection=\$2/);assert.match(sql,/LIMIT \$5/);assert.doesNotMatch(sql,/SELECT \*|attachment|JOIN |chat_messages|INSERT\b|CREATE\b|UPDATE\b|DELETE\b/i);
  const [uid,col,term,len,max]=params;assert([241,900].includes(len));assert([2,3].includes(max));
  assert.match(sql,col==='memories'?/strpos\(lower\(data->>'content'\), lower\(\$3\)\)/:/data->>'name'=\$3/);
  return {rows:rows.filter(r=>r.uid===uid&&r.col===col&&r.term===term).map(r=>({excerpt:r.s,has_more:false}))};
 }})};
 globalThis.f={pg:false,sync:(uid,col,term)=>queryOriginSyncText(pool,'igseek_sync.igseek_cloud_docs',uid,col,term)};
 for(const [u,id] of [[A,'A'],[B,'B']]){assert.deepEqual(await originMemoryHits(u,'project'),[id+' project']);assert.deepEqual(await originLibraryFile(u,'x.md'),{ok:true,excerpt:id+' text',truncated:false})}
 assert.deepEqual(await originMemoryHits(A,'absent'),[]);assert(log.includes('BEGIN READ ONLY'));assert(log.includes('COMMIT'));
 fail=true;await assert.rejects(()=>originMemoryHits(A,'project'));assert(log.includes('ROLLBACK'));assert.equal(log.at(-1),'release');
 await assert.rejects(()=>queryOriginSyncText(pool,'other.table',A.id,'memories','q'));assert(!log.includes('other.table'));
});
