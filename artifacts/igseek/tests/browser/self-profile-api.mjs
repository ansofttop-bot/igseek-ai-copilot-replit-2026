// Exercise actual compiled Vercel /api/chat with locally signed Firebase test
// tokens and fake Supabase/provider transport. No live credentials or records.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
const project='self-profile-test',base='https://self-profile.invalid',provider='http://127.0.0.1:1/self-profile-provider';
for(const key of Object.keys(process.env))if(/^(?:SPACE_|SUPABASE_DB_URL|SUPABASE_POSTGRES_URL|POSTGRES_|DATABASE_URL|PGHOST|PGUSER|PGDATABASE|IGSEEK_OWNER_)/.test(key))delete process.env[key];
process.env.FIREBASE_PROJECT_ID=project;process.env.AIKEYS_API_KEY='fixture-inert';process.env.AIKEYS_BASE_URL=provider;
process.env.SUPABASE_URL=base;process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-inert';
const {POST}=await import('../../api/index.mjs');
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const pack=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function token(uid,method='password'){const now=Math.floor(Date.now()/1000),body=pack({alg:'RS256',kid:'test'})+'.'+pack({iss:'https://securetoken.google.com/'+project,aud:project,sub:uid,iat:now,exp:now+3600,firebase:{sign_in_provider:method}});return body+'.'+sign('RSA-SHA256',Buffer.from(body),privateKey).toString('base64url')}
const sse=(delta,finish_reason='stop')=>new Response('data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
const fixtures={alpha:{display_name:'Alice Fixture',lang:'ru',theme:'dark',email:'secret-alpha@example.test',subscription_proof:'SECRET_ALPHA',role:'owner',plan:'ultra',ai_length:'short'},beta:{display_name:'Bob Fixture',lang:'en',theme:'light',email:'secret-beta@example.test',subscription_proof:'SECRET_BETA',role:'owner',plan:'ultra'}};
function setup(t,{tool=false,badArgs=false}={}){const calls=[],reads=[],unexpected=[];const mock=t.mock.method(globalThis,'fetch',async(u,o={})=>{const dest=String(u),url=new URL(dest);
 if(url.hostname==='www.googleapis.com'&&url.pathname.includes('/jwk/'))return Response.json({keys:[{...publicKey.export({format:'jwk'}),kid:'test',alg:'RS256',use:'sig'}]});
 if(dest===provider+'/chat/completions'){
  const q=JSON.parse(o.body);calls.push(q);
  if(q.stream===false)return Response.json({choices:[{message:{content:'No tools.'}}]});
  if(tool&&calls.filter(x=>x.stream).length===1&&q.tools?.some(t=>t.function.name==='get_my_profile'))return sse({tool_calls:[{index:0,id:'profile-1',type:'function',function:{name:'get_my_profile',arguments:JSON.stringify(badArgs?{uid:'beta'}:{})}}]},'tool_calls');
  return sse({content:'Profile response.'});
 }
 if(url.origin===base){
  if(url.pathname==='/rest/v1/igseek_cloud_docs'&&url.searchParams.get('collection')==='eq.profiles'){
   assert.equal(o.method,'GET');const uid=url.searchParams.get('user_id')?.slice(3);assert.equal(url.searchParams.get('doc_id'),'eq.'+uid);assert.ok(fixtures[uid]);reads.push(uid);return Response.json([{doc_id:uid,data:{id:uid,...fixtures[uid]}}]);
  }
  return Response.json([]);
 }
 if(url.hostname==='firestore.googleapis.com'){
  // Allow the existing memory and entitlement reads; no profile context follows these.
  if(o.method==='POST')return Response.json([]);
  return new Response(null,{status:404});
 }
 if(url.hostname==='identitytoolkit.googleapis.com')return Response.json({users:[]});
 unexpected.push(dest.split('?')[0]);throw Error('Unexpected non-fixture request');
 });return {calls,reads,unexpected,restore:()=>mock.mock.restore()}}
async function turn(tokenValue,text,workspace='chat',overrides={}){const r=await POST(new Request('https://fixture.invalid/api/index?__path=chat',{method:'POST',headers:{'content-type':'application/json',...(tokenValue?{authorization:'Bearer '+tokenValue}:{})},body:JSON.stringify({workspace,model:'chat',reasoningEffort:'none',messages:[{role:'user',content:text}],...overrides})}));assert.equal(r.status,200,await r.clone().text());const frames=await r.text();assert.match(frames,/event: done/);return frames;}
function contexts(q){return q.messages.flatMap(m=>{try{return [JSON.parse(m.content).accountProfile].filter(Boolean)}catch{return[]}})}
test('current real verified account only: profile question reaches provider in all three chat workspaces',async t=>{for(const space of ['chat','assistant','engine']){const f=setup(t);try{await turn(token('alpha'),'Как меня зовут? Мой аккаунт?',space,{uid:'beta',profile:fixtures.beta});assert.deepEqual(f.reads,['alpha']);const sent=f.calls.flatMap(contexts);assert.ok(sent.some(x=>x.profile?.displayName==='Alice Fixture'));assert.doesNotMatch(JSON.stringify(f.calls),/SECRET_ALPHA|secret-alpha@example|Bob Fixture|SECRET_BETA/);assert.deepEqual(f.unexpected,[]);}finally{f.restore()}}});
test('same endpoint never reads guest, anonymous or forged/local sessions',async t=>{for(const value of ['',token('alpha','anonymous'),'local_alpha',token('alpha').split('.').slice(0,2).join('.')+'.AA']){const f=setup(t);try{await turn(value,'Как меня зовут?');assert.deepEqual(f.reads,[]);assert.ok(f.calls.flatMap(contexts).some(x=>x.availability==='sign_in_required'));assert.doesNotMatch(JSON.stringify(f.calls),/Alice Fixture|Bob Fixture|SECRET/);}finally{f.restore()}}});
test('model can call a real parameterless profile tool; a different account argument is rejected before storage',async t=>{for(const badArgs of [false,true]){const f=setup(t,{tool:true,badArgs});try{await turn(token('alpha'),'Can you tailor this answer to me?');assert.ok(f.calls[0].tools.some(x=>x.function.name==='get_my_profile'));const receipts=f.calls.flatMap(x=>x.messages).filter(x=>x.role==='tool'&&x.tool_call_id==='profile-1').map(x=>JSON.parse(x.content));assert.ok(receipts.length);if(badArgs){assert.deepEqual(f.reads,[]);assert.ok(receipts.every(x=>!x.ok));}else{assert.deepEqual(f.reads,['alpha']);assert.ok(receipts.some(x=>x.profile?.displayName==='Alice Fixture'));}assert.doesNotMatch(JSON.stringify(f.calls),/SECRET_ALPHA|Bob Fixture/);}finally{f.restore()}}});
test('ordinary signed-in turn advertises read access but does not eagerly read or expose profile fields',async t=>{const f=setup(t);try{await turn(token('alpha'),'Explain the difference between average and median.');assert.deepEqual(f.reads,[]);assert.ok(f.calls.some(q=>q.tools?.some(x=>x.function.name==='get_my_profile')));assert.equal(f.calls.flatMap(contexts).length,0);assert.doesNotMatch(JSON.stringify(f.calls),/Alice Fixture|SECRET_ALPHA/);}finally{f.restore()}});
