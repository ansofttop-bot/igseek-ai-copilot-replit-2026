// Actual compiled chat catchall. All provider and account network traffic is
// replaced with signed synthetic identities and inert fixtures. No live calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHmac} from 'node:crypto';
const project='canon-api-fixture',uid='guided-test-user',jwkUrl='https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',up='http://127.0.0.1:1/guided-fixture';
const secret='guided-fixture-only-not-a-real-signing-key';
process.env.FIREBASE_PROJECT_ID=project;process.env.AIKEYS_API_KEY='fixture-only';process.env.AIKEYS_BASE_URL=up;process.env.SUBSCRIPTION_SIGNING_SECRET=secret;
const {POST}=await import('../../api/index.mjs');
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const pack=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function credential(provider='password',subject=uid){
 const now=Math.floor(Date.now()/1000);
 const raw=pack({alg:'RS256',kid:'guided-test'})+'.'+pack({iss:'https://securetoken.google.com/'+project,aud:project,sub:subject,iat:now,exp:now+3600,...(provider?{firebase:{sign_in_provider:provider}}:{})});
 return raw+'.'+sign('RSA-SHA256',Buffer.from(raw),privateKey).toString('base64url');
}
const modelText=(content='A useful contribution.',patch={})=>Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content,...patch}}]});
const stream=content=>new Response('data: '+JSON.stringify({choices:[{delta:{content},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
function fixture(t,respond){
 const calls=[],other=[];
 t.mock.method(globalThis,'fetch',async(u,o)=>{
  const dest=String(u);
  if(dest===jwkUrl)return Response.json({keys:[{...publicKey.export({format:'jwk'}),kid:'guided-test',alg:'RS256',use:'sig'}]});
  if(dest===up+'/chat/completions'){const payload=JSON.parse(o.body);calls.push(payload);return respond(payload,o);}
  if(dest.split('?')[0]==='https://identitytoolkit.googleapis.com/v1/accounts:lookup')return Response.json({users:[{localId:uid}]});
  if(dest.startsWith('https://firestore.googleapis.com/')&&(!o?.method||o.method==='GET')&&!/runQuery|commit|memories|library/i.test(dest))return new Response(null,{status:404});
  other.push(dest.split('?')[0]);throw Error('Non-fixture I/O');
 });
 return {calls,other};
}
const call=(b,token=credential(),headers={},signal,query='&purpose=canon')=>POST(new Request('http://site/api/index?__path=chat'+query,{method:'POST',
 headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...headers},body:JSON.stringify(b),signal}));

const sample={oldFact:'The gate opens at dawn.',newFact:'The gate only opens in fog.',fragments:[{id:'f0',kind:'dialogue',text:'Meet me before sunrise by the gate.',basis:'The gate opens at dawn.'}]};
test('real production catchall forwards exactly one isolated, authenticated text-only revision; no tool/side effects',async t=>{
 const expected={changes:[{id:'f0',text:'Meet me by the gate when the fog rolls in.'}]};const f=fixture(t,()=>modelText(JSON.stringify(expected)));
 const res=await call(sample);assert.equal(res.status,200,await res.clone().text());assert.deepEqual(await res.json(),expected);
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].tools,undefined);assert.equal(f.calls[0].stream,false);
 assert.equal(f.calls[0].messages.filter(x=>x.role==='user').length,1);assert.deepEqual(JSON.parse(f.calls[0].messages.filter(x=>x.role==='user')[0].content),sample);
 assert.ok(f.calls[0].messages.some(x=>x.role==="system"&&x.content.includes("You are a continuity editor")),"Canon task schema must reach the actual provider payload");assert.deepEqual(f.other,[]);assert.match(res.headers.get('cache-control'),/no-store/);
});
test('rejects unsigned, anonymous, malformed, oversized and extra capabilities before calling model',async t=>{
 const f=fixture(t,()=>modelText('bad'));
 for(const [data,cred,out] of [[sample,null,401],[sample,credential('anonymous'),401],[{...sample,tools:['start']},credential(),400],
 [{...sample,fragments:[{...sample.fragments[0],text:'x'.repeat(120000)}]},credential(),400]]){
  assert.equal((await call(data,cred)).status,out);
 }assert.equal(f.calls.length,0);
});
test('invalid IDs, executed-tool responses and truncated output never become a suggestion',async t=>{
 let n=0;fixture(t,()=>[modelText('{"changes":[{"id":"other","text":"bad"}]}'),modelText('{"changes":[]}',{tool_calls:[{name:'bad'}]}),Response.json({choices:[{finish_reason:'length',message:{content:'{"changes":[]}'}}]})][n++]);
 for(let i=0;i<3;i++){assert.equal((await call(sample)).status,502);}
});
