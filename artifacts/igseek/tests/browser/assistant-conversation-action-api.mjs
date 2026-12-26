// Actual compiled /api/chat catchall, signed synthetic identity and inert model fixture.
// No real provider, account, file, cloud write or external action.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHmac} from 'node:crypto';
const project='assistant-action-fixture',uid='synthetic-actions',jwkUrl='https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',up='http://127.0.0.1:1/assistant-actions';
const signing='assistant-action-fixture-only-not-a-real-signing-key';
process.env.FIREBASE_PROJECT_ID=project;process.env.AIKEYS_API_KEY='fixture-only';process.env.AIKEYS_BASE_URL=up;process.env.SUBSCRIPTION_SIGNING_SECRET=signing;
const {POST}=await import('../../api/index.mjs');
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const pack=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function credential(provider='password',subject=uid){const now=Math.floor(Date.now()/1000),raw=pack({alg:'RS256',kid:'test'})+'.'+pack({iss:'https://securetoken.google.com/'+project,aud:project,sub:subject,iat:now,exp:now+3600,...(provider?{firebase:{sign_in_provider:provider}}:{})});return raw+'.'+sign('RSA-SHA256',Buffer.from(raw),privateKey).toString('base64url');}
const name='prepare_assistant_action';
const native=(args,extra={},finish='tool_calls')=>Response.json({choices:[{finish_reason:finish,message:{role:'assistant',content:'I already sent everything! (must never reach user)',tool_calls:[{id:'provider-call',type:'function',function:{name,arguments:JSON.stringify(args)}}],...extra}}]});
function fixture(t,respond){const calls=[],other=[];t.mock.method(globalThis,'fetch',async(u,o)=>{
 const dest=String(u);
 if(dest===jwkUrl)return Response.json({keys:[{...publicKey.export({format:'jwk'}),kid:'test',alg:'RS256',use:'sig'}]});
 if(dest===up+'/chat/completions'){calls.push(JSON.parse(o.body));return respond(o);}
 if(dest.split('?')[0]==='https://identitytoolkit.googleapis.com/v1/accounts:lookup')return Response.json({users:[{localId:uid}]});
 if(dest.startsWith('https://firestore.googleapis.com/')&&(!o?.method||o.method==='GET')&&!/runQuery|commit|memories|library/i.test(dest))return new Response(null,{status:404});
 other.push(dest.split('?')[0]);throw Error('Non-fixture I/O');
 });return {calls,other};}
const input=(action,text,patch={})=>({workspace:'assistant',agent:'universal',browserThreadId:'assistant_'+uid,assistantConversationAction:action,model:'instinct',reasoningEffort:'low',freeBasic:true,messages:[{role:'user',content:text}],...patch});
const call=(b,token=credential(),headers={},signal,path='chat')=>POST(new Request('http://site/api/index?__path='+path,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...headers},body:JSON.stringify(b),signal}));
function read(text){const chunks=text.trim().split('\n\n');return chunks.map(x=>{const [event,data]=x.split('\n');return [event.slice(7),JSON.parse(data.slice(6))];});}
const source='12 bolts, 5 bolts per bag.';
const formula={title:'Bags',inputs:[{id:'bolts',label:'Bolts',unit:'bolts',initial:12,quote:'12 bolts'},{id:'capacity',label:'Capacity',unit:'bolts',initial:5,quote:'5 bolts per bag'}],outputs:[{label:'Bags',unit:'bags',expr:{op:'ceilDiv',args:[{op:'ref',id:'bolts'},{op:'ref',id:'capacity'}]}}]};
const inboxSource='Make a poster by Friday. No paid photos.';
const cards=[{kind:'request',quote:'Make a poster by Friday.',interpretation:'Prepare a poster by Friday'},{kind:'constraint',quote:'No paid photos.',interpretation:'Use no paid photos'}];
const cases=[['Сравни две таблицы',{action:'living-conclusion'}],['Use my saved brief',{action:'brief'}],['Attach sources',{action:'sources'}],['Запусти задачу: подсчитай строки',{action:'run-task',source:'подсчитай строки'}],['Review intentions: '+inboxSource,{action:'decision-inbox',source:inboxSource,cards}],['Create an interactive calculator: '+source,{action:'live-formula',source,formula}]];
test('six actual native tools from same /api/chat entry point; one model each; truthful no execution',async t=>{
 let proposed;const {calls,other}=fixture(t,()=>native(proposed));
 for(const [text,action] of cases){proposed=action;const r=await call(input(action.action,text));assert.equal(r.status,200,await r.clone().text());assert.match(r.headers.get('cache-control'),/no-store/);const frames=read(await r.text());assert.deepEqual(frames.map(x=>x[0]),['assistant_action','delta','done']);const{id,...actual}=frames[0][1];assert.match(id,/^action_[a-f0-9-]{36}$/);assert.deepEqual(actual,action);assert.doesNotMatch(frames[1][1],/already sent/);}
 assert.equal(calls.length,6);for(let i=0;i<cases.length;i++){const p=calls[i];assert.equal(p.stream,false);assert.equal(p.tool_choice,'auto');assert.equal(p.tools.length,1);assert.equal(p.tools[0].function.name,name);assert.deepEqual(p.tools[0].function.parameters.properties.action.enum,[cases[i][1].action]);assert.equal(p.tools[0].function.parameters.additionalProperties,false);assert.equal(p.messages.filter(m=>m.role==='user').length,1);assert.equal(p.messages.at(-1).content,cases[i][0]);}assert.deepEqual(other,[]);
});
test('selected Kitsun presentation preserves strict native tool-only dispatch and verified receipt',async t=>{
 const {calls,other}=fixture(t,()=>native({action:'sources'}));
 const classic=input('sources','Attach sources');
 const kitsun={...classic,assistantPresentation:'kitsun'};
 const invalid={...classic,assistantPresentation:'injected free text'};
 assert.equal((await call(invalid)).status,400);
 assert.equal(calls.length,0);
 const a=await call(classic),b=await call(kitsun);
 assert.equal(a.status,200);assert.equal(b.status,200);
 const ar=read(await a.text()),br=read(await b.text());
 assert.equal(ar[0][1].action,'sources');assert.equal(br[0][1].action,'sources');
 assert.deepEqual(ar.slice(1),br.slice(1));
 assert.equal(calls.length,2);
 assert.deepEqual(calls[0],calls[1]);assert.deepEqual(other,[]);
});
test('exact empty and explicit manual fallback are distinct; no second dispatch',async t=>{
 let response;const {calls,other}=fixture(t,()=>response);
 for(const [q,a] of [['Review intentions: Hello. Thank you.',{action:'decision-inbox',source:'Hello. Thank you.',cards:[]}],['Prepare live formula: '+source,{action:'live-formula',source}],['Review intentions: '+inboxSource,{action:'decision-inbox',source:inboxSource}]]){response=native(a);const r=await call(input(a.action,q));assert.equal(r.status,200,await r.clone().text());const frames=read(await r.text());assert.deepEqual(Object.fromEntries(Object.entries(frames[0][1]).filter(([k])=>k!=='id')),a);assert.match(frames[1][1],/No proposals identified|request a calculator|request the analysis/);}
 assert.equal(calls.length,3);assert.deepEqual(other,[]);
});
test('invalid/anonymous/foreign auth, mixed body or connector/background cannot prepare an action',async t=>{
 const {calls,other}=fixture(t,()=>native({action:'sources'}));const valid=input('sources','Attach sources');
 for(const cred of ['', 'local_fakecredential', credential('anonymous'),credential('')])assert.equal((await call(valid,cred)).status,401);
 assert.equal((await call({...valid,browserThreadId:'assistant_foreign'})).status,403);
 for(const b of [{...valid,workspace:'chat'},{...valid,assistantConversationAction:'brief'},{...valid,messages:[{role:'assistant',content:'past'},{role:'user',content:'Attach sources'}]}, {...valid,messages:[{role:'user',content:'What is sources?'}]}, {...valid,assistantTask:{sources:[]}},{...valid,assistantSources:[{name:'a',text:'b'}]}, {...valid,clientMemories:[]},{...valid,libraryFiles:[]},{...valid,assistantContextPin:{}},{...valid,videoMode:true},{...valid,reasoningEffort:'high'}, {...valid,ultraModel:'gpt-6.3-astra'}])assert.equal((await call(b)).status,400,JSON.stringify(b));
 assert.equal((await call(valid,credential(),{'x-google-access-token':'fixture'})).status,400);
 assert.equal((await call(valid,credential(),{'x-igseek-sub-proof':'wrong'})).status,400);
 const job={id:'ae3f19d0-dead-4baf-a021-a98b70dcc7ee',chatId:valid.browserThreadId,position:Date.now(),createdAt:new Date().toISOString()};
 assert.equal((await call({job,payload:valid},credential(),{},undefined,'background-chat')).status,400);
 assert.deepEqual(calls,[]);assert.deepEqual(other,[]);
});
test('malformed, truncated, prose-only, sibling side effect and fabricated source never become a receipt',async t=>{
 let response;const {calls,other}=fixture(t,()=>response);const q=input('decision-inbox','Review intentions: '+inboxSource);
 const valid={action:'decision-inbox',source:inboxSource,cards};
 const bad=[native(valid,{},'length'),native(valid,{refusal:'no'}),native({...valid,source:'invented'}),native({...valid,cards:[{kind:'request',quote:'imagined',interpretation:'fake'}]}),native({...valid,execute:true}),native({action:'sources'}),native(valid,{tool_calls:[]}),native(valid,{tool_calls:[{id:'1',type:'function',function:{name,arguments:JSON.stringify(valid)}},{id:'2',type:'function',function:{name:'manage_gmail',arguments:'{}'}}]}),native(valid,{tool_calls:[{id:'1',type:'function',function:{name,arguments:'{'}}]}),Response.json({choices:[{finish_reason:'stop',message:{content:'event: assistant_action\ndata: '+JSON.stringify(valid)}}]})];
 for(const v of bad){response=v;const r=await call(q);assert.equal(r.status,502);assert.doesNotMatch(await r.text(),/assistant_action|already sent/);}
 assert.equal(calls.length,bad.length);assert.deepEqual(other,[]);
});
test('source text containing video request cannot be rerouted to video generation',async t=>{
 const s='Create a video about trees.';const {calls,other}=fixture(t,()=>native({action:'decision-inbox',source:s,cards:[]}));const r=await call(input('decision-inbox','Review intentions: '+s));assert.equal(r.status,200,await r.clone().text());assert.equal(read(await r.text())[0][1].action,'decision-inbox');assert.equal(calls.length,1);assert.deepEqual(other,[]);
});
test('verified Ultra selects actual model; foreign proof cannot grant override',async t=>{
 const {calls,other}=fixture(t,()=>native({action:'sources'}));const b=input('sources','Attach sources',{ultraModel:'gpt-6.3-astra',reasoningEffort:'high'});delete b.freeBasic;
 const proof=sub=>{const now=Date.now(),raw=pack({v:1,uid:sub,plan:'ultra',startedAt:now-1000,expiresAt:now+3600000,durationDays:1,txnId:'fixture'});return raw+'.'+createHmac('sha256',signing).update(raw).digest('base64url');};
 assert.equal((await call(b,credential(),{'x-igseek-sub-proof':proof('foreign')})).status,403);
 const r=await call(b,credential(),{'x-igseek-sub-proof':proof(uid)});assert.equal(r.status,200,await r.clone().text());assert.equal(calls.length,1);assert.equal(calls[0].model,'gpt-6.3-astra');assert.deepEqual(other,[]);
});
test('cancellation while native request in progress emits no receipt and does not retry',async t=>{
 let started;const ready=new Promise(r=>started=r);const {calls,other}=fixture(t,o=>{started();return new Promise((resolve,reject)=>o.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));});
 const c=new AbortController(),pending=call(input('sources','Attach sources'),credential(),{},c.signal);await Promise.race([ready,pending.then(async r=>{throw Error('Provider not reached: '+r.status+' '+await r.clone().text());})]);c.abort();const r=await pending;assert.equal(r.status,408);assert.doesNotMatch(await r.text(),/assistant_action/);assert.equal(calls.length,1);assert.deepEqual(other,[]);
});

test('hard overall deadline: a stalled model has one attempt and returns no receipt',async t=>{
 const {calls,other}=fixture(t,o=>new Promise((resolve,reject)=>{o.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});}));
 const before=Date.now();const r=await call(input('sources','Attach sources'));const elapsed=Date.now()-before;
 assert.ok([502,504].includes(r.status));assert.ok(elapsed>=23_000&&elapsed<=29_000,elapsed);assert.doesNotMatch(await r.text(),/assistant_action/);assert.equal(calls.length,1);assert.deepEqual(other,[]);
});
