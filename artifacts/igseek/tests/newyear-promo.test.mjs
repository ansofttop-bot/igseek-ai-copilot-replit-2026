import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const {build}=await import(process.env.IGSEEK_TEST_ESBUILD||'../../api-server/node_modules/esbuild/lib/main.js');
const root=fileURLToPath(new URL('../',import.meta.url));
const b=await build({stdin:{contents:'export * from "./src/lib/newyear-promo"',resolveDir:root},platform:'node',bundle:true,format:'cjs',write:false,logLevel:'error',plugins:[{name:'fixture',setup(b){b.onResolve({filter:/^\.\/space-store$/},()=>({path:'space-store',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export function getSpacePool(){throw Error("no live network")}' }));}}]});
const mod={exports:{}};new Function('require','module','exports',b.outputFiles[0].text)(createRequire(import.meta.url),mod,mod.exports);const {calculateNewYearReward,createNewYearStore,PromoSoldOutError}=mod.exports;
const now=Date.parse('2026-12-31T17:20:00Z'),day=86400000,exp=new Date(now+20*day).toISOString();
test('adds requested days to existing expiry; upgrades without discarding remaining days',()=>{
 assert.deepEqual(calculateNewYearReward('free',null,now),{plan:'pro',bonusDays:10,expiresAt:now+10*day});
 assert.deepEqual(calculateNewYearReward('pro',exp,now),{plan:'ultra',bonusDays:7,expiresAt:now+27*day});
 assert.deepEqual(calculateNewYearReward('ultra',exp,now),{plan:'ultra',bonusDays:10,expiresAt:now+30*day});
 assert.deepEqual(calculateNewYearReward('pro',new Date(now-1).toISOString(),now),{plan:'pro',bonusDays:10,expiresAt:now+10*day});
});
function fakePool(){const receipts=new Map();let queue=Promise.resolve();const rows=(data=[])=>({rows:data,rowCount:data.length});
 const query=async(q,args)=>{if(q.includes('SELECT uid,slot,proof,bonus_days'))return rows(receipts.has(args[0])?[receipts.get(args[0])]:[]);if(q.includes('count(*)'))return rows([{used:receipts.size}]);if(q.includes('pg_namespace')||q.includes('pg_class'))return rows([{}]);if(q.includes('pg_policies')||q.includes('FROM pg_roles WHERE rolname=$1'))return rows();if(q.includes('generate_series')){const used=new Set([...receipts.values()].map(x=>x.slot));return rows(Array.from({length:300},(_,i)=>i+1).filter(i=>!used.has(i)).slice(0,1).map(slot=>({slot})));}if(q.includes('INSERT INTO')){const [uid,slot,proof,bonus_days]=args;if(receipts.has(uid)||[...receipts.values()].some(x=>x.slot===slot))throw Error('duplicate');const x={uid,slot,proof,bonus_days};receipts.set(uid,x);return rows([x]);}return rows();};
 return {query,async connect(){let unlock;return {async query(q,args){if(q.includes('pg_advisory_xact_lock')){const prev=queue;queue=new Promise(r=>unlock=r);await prev;return rows();}if(q==='COMMIT'||q==='ROLLBACK'){unlock?.();return rows();}return query(q,args);},release(){unlock?.();}};}};}
test('concurrent 320 claim attempts grant exactly 300 slots, same account retry returns original proof',async()=>{
 const store=createNewYearStore(()=>fake);const fake=fakePool();
 assert.equal(await store.remaining(),300);
 const claim=(uid)=>store.claim(uid,slot=>({proof:`proof-${uid}-${slot}`,bonusDays:10}));
 const r=await Promise.allSettled(Array.from({length:320},(_,i)=>claim('uid-'+i)));assert.equal(r.filter(x=>x.status==='fulfilled').length,300);assert.equal(r.filter(x=>x.status==='rejected'&&x.reason instanceof PromoSoldOutError).length,20);assert.equal(await store.remaining(),0);
 const a=await store.read('uid-0');const recovered=await store.claim('uid-0',()=>{throw Error('must not extend twice')});assert.equal(recovered.recovered,true);assert.deepEqual(recovered.receipt,a);
});
