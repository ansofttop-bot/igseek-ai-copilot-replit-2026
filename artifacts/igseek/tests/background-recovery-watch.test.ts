import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchRecovery} from '../src/lib/background-recovery-watch';
import {registerJob, forgetJobs, readRegisteredJobs, saveLocalBackground, BG_CHANGED, type BackgroundMeta, type RecoveredBackground} from '../src/lib/background-recovery';

const tick = () => new Promise<void>(r=>setImmediate(r));
function fixture(age=0, count=1) {
  const start = Date.now(); let now = start, uid:string|null = 'alice', skip=false;
  const data = new Map<string,string>();
  const storage = {getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);}};
  const events=new EventTarget(), jobs:BackgroundMeta[]=[], calls:string[]=[], received:RecoveredBackground[]=[];
  for(let i=0;i<count;i++) {
    const meta={owner:'alice',chatId:'room',position:i,id:`a4a4b4d2-70b8-4282-a7f3-${String(i).padStart(12,'0')}`,createdAt:new Date(start-age-i).toISOString()};
    jobs.push(meta);registerJob(storage,meta);
  }
  const wire=(meta:BackgroundMeta,status='complete',content='Recovered')=>({status,deadline:new Date(start+240000).toISOString(),result:{id:meta.id,chatId:meta.chatId,role:'assistant',content}});
  let responder:(url:string)=>Promise<Response>=async()=>new Response(null,{status:503});
  const timers=new Map<number,{fn:()=>void,due:number}>(); let seq=0;
  const env={currentUser:()=>uid?{uid,getIdToken:async()=>'fixture'}:null,storage,events,now:()=>now,
    fetch:async(path:RequestInfo|URL)=>{calls.push(String(path));return responder(String(path));},
    later:(fn:()=>void,delay:number)=>{timers.set(++seq,{fn,due:now+delay});return seq as unknown as ReturnType<typeof setTimeout>;},clear:(id:ReturnType<typeof setTimeout>)=>{timers.delete(id as unknown as number);}};
  const begin=()=>watchRecovery(env,'alice','room',r=>received.push(r),()=>skip);
  const next=async()=>{const t=[...timers].sort((a,b)=>a[1].due-b[1].due)[0];if(!t)return null;timers.delete(t[0]);const delay=t[1].due-now;now=t[1].due;t[1].fn();await tick();return delay;};
  return {start,jobs,wire,storage,calls,events,received,begin,next,timers,env,setResponse:(fn:typeof responder)=>{responder=fn;},setOwner:(v:string|null)=>{uid=v;},setSkip:(v:boolean)=>{skip=v;}};
}
test('terminal device copy on old or active job is restored without cloud reads or recurring timers, including remount',async()=>{
  for(const age of [0,86_400_000]) {
    const f=fixture(age);saveLocalBackground(f.storage,f.jobs[0],f.wire(f.jobs[0]));
    for(let i=0;i<2;i++) {const stop=f.begin();await tick();f.events.dispatchEvent(new Event('focus'));await tick();stop();}
    assert.deepEqual(f.calls,[]);assert.equal(f.received.length,2);assert.ok(f.received.every(r=>r.content==='Recovered'&&r.localOnly));assert.equal(f.timers.size,0);
    assert.equal(readRegisteredJobs(f.storage,'alice').length,1);
  }
});
test('persistent 503 backs off, focus/storage cannot accelerate it, then pauses without manufacturing failure',async()=>{
  const f=fixture();const stop=f.begin();await tick();assert.equal(f.calls.length,1);
  for(let i=0;i<20;i++) f.events.dispatchEvent(new Event(i%2?'storage':'focus'));await tick();assert.equal(f.calls.length,1);
  const delays=[];for(let i=0;i<12;i++){const ms=await f.next();if(ms===null)break;delays.push(ms);}
  assert.deepEqual(delays,[8000,16000,32000,60000,60000]);assert.equal(f.calls.length,6);assert.deepEqual(f.received,[]);assert.equal(f.timers.size,0);
  assert.equal(readRegisteredJobs(f.storage,'alice').length,1);stop();
});
test('old remote-only jobs get one archival read on outage, without a failed answer or retries',async()=>{
  const f=fixture(86_400_000,20);const stop=f.begin();await tick();assert.equal(f.calls.length,1);assert.equal(f.timers.size,0);assert.deepEqual(f.received,[]);
  f.events.dispatchEvent(new Event('focus'));await tick();assert.equal(f.calls.length,1);assert.equal(readRegisteredJobs(f.storage,'alice').length,20);stop();
});
test('expiry caps automatic retry and only confirmed 404 reports no result',async()=>{
  const f=fixture(299000);f.setResponse(async()=>new Response(null,{status:404}));const stop=f.begin();await tick();assert.equal(await f.next(),1000);
  assert.equal(f.calls.length,2);assert.equal(f.received.length,1);assert.equal(f.received[0].status,'failed');assert.equal(f.timers.size,0);stop();
});
test('healthy running job polls on normal cadence; recovered complete stops',async()=>{
  const f=fixture();let i=0;f.setResponse(async()=>Response.json(f.wire(f.jobs[0],++i===1?'running':'complete')));const stop=f.begin();await tick();assert.equal(await f.next(),4000);
  assert.deepEqual(f.received.map(r=>r.status),['running','complete']);assert.equal(f.timers.size,0);stop();
});
test('active jobs beyond newest eight get a read even when the first eight back off',async()=>{
  const f=fixture(0,10);const stop=f.begin();await tick();assert.equal(f.calls.length,8);await f.next();assert.equal(new Set(f.calls).size,10);stop();
});
test('newest continuously running jobs do not starve older active jobs',async()=>{
  const f=fixture(0,10);f.setResponse(async url=>Response.json(f.wire(f.jobs.find(j=>url.endsWith(j.id))!,'running')));
  const stop=f.begin();await tick();assert.equal(f.calls.length,8);await f.next();assert.equal(new Set(f.calls).size,10);stop();
});
test('auth change, disposal and removed jobs suppress in-flight results',async()=>{
  for(const outcome of ['switch','dispose','forget']) {
    const f=fixture();let resolve!:(r:Response)=>void;f.setResponse(()=>new Promise(r=>resolve=r));const stop=f.begin();await tick();
    if(outcome==='switch')f.setOwner('bob');if(outcome==='dispose')stop();if(outcome==='forget')forgetJobs(f.storage,'alice',{id:f.jobs[0].id});
    resolve(Response.json(f.wire(f.jobs[0])));await tick();assert.equal(f.received.length,0);assert.equal(f.timers.size,0);stop();
  }
});
test('local save is recoverable after remote attempts paused; new active job is not blocked by stale outage',async()=>{
  const f=fixture(86_400_000);const stop=f.begin();await tick();assert.equal(f.calls.length,1);
  saveLocalBackground(f.storage,f.jobs[0],f.wire(f.jobs[0]));const fresh={...f.jobs[0],id:'a4a4b4d2-70b8-4282-a7f3-000000000022',createdAt:new Date(f.start).toISOString()};
  registerJob(f.storage,fresh);f.setResponse(async()=>Response.json(f.wire(fresh)));f.events.dispatchEvent(new Event(BG_CHANGED));await tick();
  assert.deepEqual(f.received.map(r=>r.meta.id),[f.jobs[0].id,fresh.id]);assert.equal(f.calls.length,2);assert.equal(f.timers.size,0);stop();
});
test('a terminal local answer saved while cloud response body is pending takes precedence',async()=>{
  const f=fixture();
  let controller!:ReadableStreamDefaultController<Uint8Array>;
  f.setResponse(async()=>new Response(new ReadableStream<Uint8Array>({start(c){controller=c;}}),{headers:{'content-type':'application/json'}}));
  const stop=f.begin();await tick();assert.equal(f.calls.length,1);
  // Headers have arrived, but the cloud's old answer has not been consumed.
  // A generation saved on this device must not be overwritten by that old row.
  assert.equal(saveLocalBackground(f.storage,f.jobs[0],f.wire(f.jobs[0],'complete','Fresh local answer')),true);
  f.events.dispatchEvent(new Event(BG_CHANGED));
  controller.enqueue(new TextEncoder().encode(JSON.stringify(f.wire(f.jobs[0],'complete','Stale cloud answer'))));
  controller.close();await tick();while(f.timers.size)await f.next();
  assert.deepEqual(f.received.map(r=>[r.content,r.localOnly]),[['Fresh local answer',true]]);
  assert.equal(f.calls.length,1);stop();
});
