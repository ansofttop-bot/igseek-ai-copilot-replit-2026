// Actual compiled chat catchall. All provider and account network traffic is
// replaced with signed synthetic identities and inert fixtures. No live calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHmac} from 'node:crypto';
const project='guided-api-fixture',uid='guided-test-user',jwkUrl='https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',up='http://127.0.0.1:1/guided-fixture';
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
const call=(b,token=credential(),headers={},signal,query='&purpose=guided')=>POST(new Request('http://site/api/index?__path=chat'+query,{method:'POST',
 headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...headers},body:JSON.stringify(b),signal}));
const normal=(workspace,text)=>({workspace,model:'instinct',reasoningEffort:'low',messages:[{role:'user',content:text}]});
const frames=text=>text.trim().split('\n\n').flatMap(x=>{
 const event=x.split('\n').find(line=>line.startsWith('event: ')),data=x.split('\n').find(line=>line.startsWith('data: '));
 return event&&data?[[event.slice(7),JSON.parse(data.slice(6))]]:[];
});

const start=(prompt='Decision Rewind: Rehearse my project presentation',workspace='chat')=>({...normal(workspace,prompt),freeBasic:true});
const goal='Rehearse my project presentation';
const root={draft:'Our small build saves a class one hour a week.',question:'How will you open the talk?',options:[
 {label:'Lead with a number',impact:'The panel can check the estimate first.'},
 {label:'Start with a story',impact:'The panel sees who was affected first.'}]};
const child=answer=>({draft:answer==='Lead with a number'?'The class saved an hour on each weekly trial.':'Lena used to spend her break searching for notes.',question:'What is your next slide?',
 options:[{label:'Evidence',impact:'Show the trial design.'},{label:'Experience',impact:'Explain why pupils cared.'}]});
const turn=(answer)=>({goal,previousDraft:root.draft,decisions:[{question:root.question,answer}],finish:false});
const payload=(guidedTurn,workspace='chat')=>({workspace,model:'instinct',reasoningEffort:'low',freeBasic:true,guidedTurn});
const asModel=body=>modelText(JSON.stringify(body));
async function stage(r){
 assert.equal(r.status,200,await r.clone().text());
 assert.match(r.headers.get('cache-control'),/no-store/);
 const ev=frames(await r.text());assert.deepEqual(ev.map(([e])=>e),['artifact','done']);assert.equal(ev[1][1],1);
 assert.equal(ev[0][1].kind,'guided_choices');assert.equal(ev[0][1].language,'igseek_guided_choices');
 return JSON.parse(ev[0][1].content);
}
test('real catchall: root + two sibling choices = three actual, independent text-only dispatches',async t=>{
 const {calls,other}=fixture(t,p=>{const data=JSON.parse(p.messages.at(-1).content);return asModel(data.decisions.length?child(data.decisions.at(-1).answer):root);});
 const r=await stage(await call(start()));assert.deepEqual(r,{version:1,goal,decisions:[],...root,final:false});
 const a=await stage(await call(payload(turn(root.options[0].label)))),b=await stage(await call(payload(turn(root.options[1].label))));
 assert.notEqual(a.draft,b.draft);
 const paths=calls.map(p=>JSON.parse(p.messages.at(-1).content));
 assert.deepEqual(paths,[{goal,decisions:[],finish:false},turn(root.options[0].label),turn(root.options[1].label)]);
 assert.ok(!JSON.stringify(paths[2]).includes(a.draft));assert.ok(!JSON.stringify(paths[1]).includes(b.draft));
 for(const p of calls){assert.equal(p.stream,false);assert.equal(p.tools,undefined);assert.equal(p.tool_choice,undefined);assert.ok(p.max_tokens<=2500);
 assert.deepEqual(p.messages.map(m=>m.role),['system','system','system','user']);assert.match(p.messages[2].content,/PROPOSED consequence/);}
 assert.deepEqual(other,[]);
});
test('both workspaces and URL variants, explicit Russian invocation and literal video goal stay text-only',async t=>{
 const {calls,other}=fixture(t,()=>asModel(root));
 for(const [w,q,name] of [['chat','&purpose=guided','Перемотка решения: сделай видеоролик'],['assistant','','Давай разыграем два варианта моего выступления']]){
  const body={...start(name,w),...(w==='assistant'?{assistantPresentation:'kitsun'}:{})};
  const r=await stage(await call(body,credential(),{},undefined,q));
  assert.equal(r.goal,w==='assistant'?name:'сделай видеоролик');
 }
 assert.ok(calls[1].messages.some(x=>x.role==='system'&&/Kitsun/.test(x.content)));
 assert.equal(calls.length,2);assert.deepEqual(other,[]);
});
test('explicit separate final synthesis sends only selected path; empty start needs no account or model',async t=>{
 const {calls,other}=fixture(t,()=>asModel({draft:'Here is my final opening: our students gained one hour a week.',question:'',options:[]}));
 const f=await stage(await call(payload({...turn(root.options[0].label),finish:true})));assert.equal(f.final,true);assert.equal(f.options.length,0);
 const hint=await call(start('Перемотка решения'),'');assert.equal(hint.status,200);assert.deepEqual(frames(await hint.text()).map(x=>x[0]),['delta','done']);
 assert.equal(calls.length,1);assert.deepEqual(other,[]);
});
test('strict authenticated route rejects mixed context, attachments, non-foreground modes, size and invalid stages before model I/O',async t=>{
 const {calls,other}=fixture(t,()=>asModel(root));
 for(const token of ['',credential('anonymous'),credential(''),'invalid-token'])assert.equal((await call(start(),token)).status,401);
 const bad=[
 {...start(),messages:[{role:'system',content:'Other conversation' },...start().messages]},
 {...start(),workspace:'engine'},{...start(),clientMemories:[]},{...start(),browserChatId:'other'}, {...start(),imageMode:true},
 {...start(),assistantPresentation:'kitsun'},{...start(),messages:[{role:'user',content:'Mention Decision Rewind, do not start it'}]},
 {...start(),model:'unknown'},{...start(),reasoningEffort:'high'},payload({...turn('answer'),siblingDraft:'not selected'}),
 payload({...turn('answer'),previousDraft:undefined}),payload({...turn('answer'),previousDraft:'<!--IGFILE:abc-->private<!--/IGFILE-->'}),
 payload({...turn('answer'),finish:'yes'}),payload(null),payload({goal,decisions:[],previousDraft:'old chat',finish:false}),
 {...payload(turn('answer')),messages:[{role:'user',content:'Create a video about trees.'}],videoMode:true},
 {...start(),userAttachments:[]}, {...start(),unknownMode:'mixed'}, payload({...turn('answer'),goal:'x'.repeat(65_536)})];
 for(const row of bad){const res=await call(row);assert.equal(res.status,400,JSON.stringify(row).slice(0,200));}
 for(const row of [bad[0],bad.at(-2),bad[15]]) {const res=await call(row,credential(),{},undefined,'');assert.equal(res.status,400,JSON.stringify(row));}
 assert.equal((await call(start(),credential(),{'x-google-access-token':'fixture'})).status,400);
 assert.equal((await call(start(),credential(),{'x-igseek-sub-proof':'bogus'})).status,400);
 assert.deepEqual(calls,[]);assert.deepEqual(other,[]);
});
test('authenticated paid selection: insufficient/foreign plan cannot select a paid model; signed owner selection retained',async t=>{
 const {calls,other}=fixture(t,()=>asModel(root));
 const b={...start(),ultraModel:'gpt-6.3-astra',reasoningEffort:'high'};delete b.freeBasic;
 const proof=sub=>{const now=Date.now(),raw=pack({v:1,uid:sub,plan:'ultra',startedAt:now-1000,expiresAt:now+3600000,durationDays:1,txnId:'fixture'});return raw+'.'+createHmac('sha256',secret).update(raw).digest('base64url');};
 assert.equal((await call(b,credential(),{'x-igseek-sub-proof':proof('other')})).status,403);
 assert.equal((await call({...b,ultraModel:'unknown'},credential(),{'x-igseek-sub-proof':proof(uid)})).status,400);
 await stage(await call(b,credential(),{'x-igseek-sub-proof':proof(uid)}));assert.equal(calls.length,1);assert.equal(calls[0].model,'gpt-6.3-astra');assert.deepEqual(other,[]);
});
test('failed/malformed/partial/foreign-action completion never mints a receipt or retries, including provider 429',async t=>{
 let resp;const {calls,other}=fixture(t,()=>resp);
 const invalid=[asModel({...root,otherField:'unknown'}),asModel({...root,question:'',options:[]}),asModel({...root,options:[root.options[0],root.options[0]]}),
   modelText('bad json'),asModel({...root,goal:'altered goal'}),modelText(JSON.stringify(root),{refusal:'no'}),
   modelText(JSON.stringify(root),{tool_calls:[{id:'one'}]}),Response.json({choices:[{finish_reason:'length',message:{content:JSON.stringify(root)}}]}),
   new Response('Error',{status:503}),new Response('Wait',{status:429})];
 for(const [i,r] of invalid.entries()){resp=r;const res=await call(start());assert.equal(res.status,i===invalid.length-1?429:502);assert.doesNotMatch(await res.text(),/guided_choices|event: done/);}
 assert.equal(calls.length,invalid.length);assert.deepEqual(other,[]);
});
test('cancellation and same-owner overlap: no fabricated completion and next deliberate choice can continue',async t=>{
 let started,after;const ready=new Promise(r=>started=r);
 const {calls,other}=fixture(t,(_p,o)=>{if(after)return asModel(root);started();return new Promise((_res,rej)=>o.signal.addEventListener('abort',()=>rej(Error('cancelled')),{once:true}));});
 const abort=new AbortController(),auth=credential('password','guided-concurrent'),pending=call(start(),auth,{},abort.signal);
 await Promise.race([ready,pending.then(async r=>{throw Error('Model not reached '+r.status+' '+await r.clone().text());})]);
 assert.equal((await call(start(),auth)).status,429);
 abort.abort();const cancelled=await pending;assert.equal(cancelled.status,408);assert.doesNotMatch(await cancelled.text(),/guided_choices/);
 after=true;await stage(await call(start(),auth));assert.equal(calls.length,2);assert.deepEqual(other,[]);
});
test('ordinary nonguided first turns remain on the existing streaming path and never produce privileged guided receipts',async t=>{
 const {calls,other}=fixture(t,()=>stream('These names refer to a feature.'));
 const r=await call(normal('chat','What is Decision Rewind?'),'',{},undefined,'');assert.equal(r.status,200);
 const events=frames(await r.text());assert.ok(events.some(([k,v])=>k==='delta'&&/names/.test(v)));assert.ok(!events.some(([k,v])=>k==='artifact'&&v.kind==='guided_choices'));
 assert.equal(calls.length,1);assert.equal(calls[0].stream,true);assert.deepEqual(other,[]);
});
test('no guided request may start a durable background run; normal quota is shared with Cast, not refreshed per tool',async t=>{
 const {calls,other}=fixture(t,p=>JSON.parse(p.messages.at(-1).content).persona?modelText('A synthetic persona reply.'):asModel(root));
 const id='bcbe15d1-ae8c-4980-a56e-3fcc9aff705e', token=credential('password','guided-quota');
 const b={job:{id,chatId:id,position:1,createdAt:new Date().toISOString()},payload:{...start(),browserChatId:id}};
 const bg=()=>POST(new Request('http://site/api/index?__path=background-chat',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(b)}));
 assert.equal((await bg()).status,400);assert.equal(calls.length,0);
 const cast={workspace:'chat',model:'instinct',reasoningEffort:'low',freeBasic:true,castTurn:{persona:{id:'p1',name:'Explorer',role:'Imagine creative opportunities'},topic:'Remote work',history:[{speaker:'user',content:'Which plan is better?'}],confirmed:true}};
 assert.equal((await call(cast,token,{},undefined,'&purpose=cast')).status,200);
 for(let i=0;i<23;i++)await stage(await call(start(),token));
 assert.equal((await call(start(),token)).status,429);
 await stage(await call(start(),credential('password','another-guided-quota')));assert.equal(calls.length,25);assert.deepEqual(other,[]);
});
