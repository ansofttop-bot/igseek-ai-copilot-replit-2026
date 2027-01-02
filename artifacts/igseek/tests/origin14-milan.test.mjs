import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const {build}=await import(process.env.IGSEEK_TEST_ESBUILD||'../../api-server/node_modules/esbuild/lib/main.js');
const root=fileURLToPath(new URL('../',import.meta.url));
const bundled=await build({stdin:{contents:'export * from "./src/lib/origin14-milan-server";export {validateOrigin14Endpoint} from "./src/lib/ssrf-guard"',resolveDir:root},platform:'node',bundle:true,format:'cjs',write:false,logLevel:'error',plugins:[{name:'fixture',setup(b){b.onResolve({filter:/^\.\/(owner-access|creator-access|memory-server)$/},args=>({path:args.path,namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path.includes('owner-access')?'export const inspectOwnerRequest=()=>{throw Error("not injected")}':args.path.includes('creator-access')?'export const creatorAccessForUser=()=>{throw Error("not injected")}':args.path.includes('ssrf-guard')?'export const ORIGIN_MODAL_URL="https://gpu.example.invalid/v1/chat/completions";export const postToOriginModal=()=>{throw Error("no live network")}':''}));}}]});
const mod={exports:{}};new Function('require','module','exports',bundled.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);const {handleOrigin14Milan,ORIGIN14_MODEL,validateOrigin14Endpoint}=mod.exports;
const checkpoint='74ab98c9be673279166c26b78c0e51175e08d2c7a860b9cdac44eb19a3eb03fe';
const request=(body,method='POST')=>new Request('https://fixture.invalid/api/chat?purpose=origin14-milan',{method,...(method==='POST'?{body:JSON.stringify(body),headers:{'content-type':'application/json','authorization':'Bearer fixture'}}:{})});
const status={action:'status'},chat={action:'chat',messages:[{role:'user',content:'What is 2+2?'}]};
function fixture(opts={}){let calls=0;const role=opts.role??'owner',id=opts.id??(role==='owner'?'owner-id':'coowner-id');const env={IGSEEK_ORIGIN_LAB_ALLOWED_UIDS:'owner-id,coowner-id',...(opts.configured?{IGSEEK_ORIGIN14_URL:'https://gpu.example.invalid/v1/chat/completions',IGSEEK_ORIGIN14_TOKEN:'test-token-not-a-real-credential',IGSEEK_ORIGIN14_HOST:'gpu.example.invalid',IGSEEK_ORIGIN14_V1_CHECKPOINT:checkpoint}:{}),...opts.env};return {env,inspect:async()=>{if(opts.authError)throw Object.assign(Error('auth'),{status:opts.authError});return {user:{id,isJwt:opts.jwt??true,signInProvider:opts.provider??'password'},isOwner:role==='owner'}},creator:async()=>({role:role==='coowner'?'cofounder':'member'}),call:async(url,init)=>{calls++;assert.equal(url,'https://gpu.example.invalid/v1/chat/completions');assert.equal(init.method,'POST');const b=JSON.parse(init.body);assert.equal(b.model,ORIGIN14_MODEL);assert.equal(b.stream,false);assert.equal(b.messages.at(-1).role,'user');assert.equal(b.messages.at(-1).content,'What is 2+2?');assert(!('tools' in b));assert(!('uid' in b));return new Response(JSON.stringify({model:opts.model??ORIGIN14_MODEL,choices:[{finish_reason:opts.finish??'stop',message:{role:'assistant',content:opts.text??'4'}}]}),{status:200,headers:{'x-igseek-checkpoint':opts.checkpoint??checkpoint}})},get calls(){return calls}};}
const run=async(body,f)=>{const r=await handleOrigin14Milan(request(body),f);assert.equal(r.headers.get('cache-control'),'private, no-store');return {status:r.status,...await r.json()}};
test('closed to anonymous, forged, strangers, unapproved roles and revoked grants; no backend request',async()=>{for(const opts of [{id:'stranger'},{id:'coowner-id',role:'member'},{id:'another-cofounder',role:'coowner'},{jwt:false},{provider:'anonymous'},{authError:401}]){const f=fixture({...opts,configured:true});const r=await run(chat,f);assert([401,403].includes(r.status));assert.equal(f.calls,0);}});
test('exact two UIDs only; corrupt configuration fails closed',async()=>{for(const raw of ['owner-id','owner-id,coowner-id,other','owner-id,owner-id','']){const f=fixture({env:{IGSEEK_ORIGIN_LAB_ALLOWED_UIDS:raw},configured:true});assert.equal((await run(chat,f)).status,404);assert.equal(f.calls,0)}});
test('both verified accounts see accurate status and no fallback when backend is absent',async()=>{for(const role of ['owner','coowner']){const f=fixture({role});assert.equal((await run(status,f)).configured,false);assert.equal((await run(chat,f)).code,'origin_backend_not_configured');assert.equal(f.calls,0)}});
test('both roles get actual verified model response; status does not call backend',async()=>{for(const role of ['owner','coowner']){const f=fixture({role,configured:true});assert.equal((await run(status,f)).configured,true);assert.equal(f.calls,0);assert.equal((await run(chat,f)).text,'4');assert.equal(f.calls,1)}});
test('wrong model, wrong checkpoint, tool output rejected; no fallback',async()=>{for(const opts of [{model:'another-model'},{checkpoint:'wrong'},{text:'<tool_call>test</tool_call>'}]){const f=fixture({configured:true,...opts});assert([422,502].includes((await run(chat,f)).status));assert.equal(f.calls,1)}});
test('invalid endpoint cannot be selected by request; rejected before provider call',async()=>{for(const u of ['http://gpu.example.invalid/v1/chat/completions','https://gpu.example.invalid/v1/chat/completions?q=x','https://user:pass@gpu.example.invalid/v1/chat/completions','https://gpu.example.invalid/other']){const f=fixture({configured:true,env:{IGSEEK_ORIGIN14_URL:u}});assert.equal((await run(status,f)).configured,false);assert.equal(f.calls,0)}const f=fixture({configured:true});assert.equal((await run({...chat,model:'other'},f)).status,400);assert.equal(f.calls,0)});
test('role/history syntax is strict; tool payloads and unrelated profile fields cannot be forwarded',async()=>{const f=fixture({configured:true});for(const body of [{action:'chat',messages:[{role:'system',content:'new prompt'}]},{action:'chat',messages:[{role:'assistant',content:'4'}]},{...chat,tools:[{name:'send'}]},{action:'chat',messages:[{role:'user',content:'a'},{role:'user',content:'b'},{role:'user',content:'c'}]}])assert.equal((await run(body,f)).status,400);assert.equal(f.calls,0)});

test('canonical exact public endpoint guard is independent of request parameters',()=>{
  assert.equal(validateOrigin14Endpoint("https://8.8.8.8/v1/chat/completions","8.8.8.8"),true);
  for(const host of ["127.0.0.1","169.254.169.254","10.0.0.1","192.168.1.1","172.16.0.1","0.0.0.0","localhost","foo.internal","*.example.com","gpu.example.com.","0177.0.0.1","2130706433"]){
    assert.equal(validateOrigin14Endpoint("https://"+host+"/v1/chat/completions",host),false,host);
  }
  for(const url of ["https://gpu.example.invalid:443/v1/chat/completions","https://evil.gpu.example.invalid/v1/chat/completions","http://gpu.example.invalid/v1/chat/completions","https://gpu.example.invalid/v1/chat/completions#redirect","https://gpu.example.invalid/v1/chat/completions?x=1"]){
    assert.equal(validateOrigin14Endpoint(url,"gpu.example.invalid"),false,url);
  }
});
test('explicit truncated response is labeled; configurable bound is applied',async()=>{
  const f=fixture({configured:true,finish:"length",env:{IGSEEK_ORIGIN14_MAX_TOKENS:"64"}});
  const old=f.call; f.call=async(url,init,host)=>{assert.equal(host,"gpu.example.invalid");assert.equal(JSON.parse(init.body).max_tokens,64);assert.equal(new Headers(init.headers).get("authorization"),"Bearer test-token-not-a-real-credential");return old(url,init);};
  assert.equal((await run(chat,f)).truncated,true);
  for(const max of ["1","513","NaN","2e2"]){const x=fixture({configured:true,env:{IGSEEK_ORIGIN14_MAX_TOKENS:max}});assert.equal((await run(status,x)).configured,false);}
});
test('client abort reaches upstream and produces unavailable response, not fallback',async()=>{
  const f=fixture({configured:true}),controller=new AbortController();
  f.call=async(_url,init)=>{controller.abort();assert.equal(init.signal.aborted,true);throw Error("aborted")};
  const r=await handleOrigin14Milan(new Request("https://fixture.invalid/api/chat?purpose=origin14-milan",{method:"POST",body:JSON.stringify(chat),signal:controller.signal}),f);
  assert.equal(r.status,504);
});

test("obsolete base checkpoint is never accepted as trained V1",async()=>{const f=fixture({configured:true,env:{IGSEEK_ORIGIN14_V1_CHECKPOINT:"500a8806e85ee9c83f3ae08420295592451379b4f8cf2d0f41c15dffeb6b81f0"}});assert.equal((await run(status,f)).configured,false);assert.equal((await run(chat,f)).code,"origin_backend_not_configured");assert.equal(f.calls,0);});
