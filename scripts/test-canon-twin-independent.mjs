/** Independent product invariants; runs offline on synthetic fixtures, no customer content. */
import * as assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const require=createRequire(resolve(process.env.IGSEEK_CHECKOUT||process.cwd(),'package.json'));
const ts=require('typescript');
async function load(path) {
  const result=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}});
  return import('data:text/javascript;base64,'+Buffer.from(result.outputText).toString('base64'));
}
const rel='artifacts/igseek/src/lib/';
const base=process.env.IGSEEK_CHECKOUT||process.cwd();
const C=await load(resolve(process.env.CANON_CHECKOUT||base,rel,'canon.ts'));
const T=await load(resolve(process.env.TWIN_CHECKOUT||base,rel,'twin-csv.ts'));
const dirty='PRIVATE-WITNESS-927', cols=['first-'+dirty, 'second-'+dirty, 'third-'+dirty,'fourth-'+dirty];
const twin=(rows,rule)=>T.buildTwin(T.parseTwinCsv([cols,...rows].map(r=>r.join(';')).join('\r\n')),rule);
const readPublic=r=>r.csv.trim().split(/\r?\n/).map(x=>x.split(','));
const ruled=(c)=>e=>e?.code===c;
test('Twin duplicate is minimal and excludes headers, sensitive values and unrelated rows',()=>{
 const r=twin([[dirty,'R','1','123'],[dirty,'S','2','321'],[dirty,'T','3','456'],['different','S','4','999']],{kind:'duplicate',key:0});
 assert.equal(r.sourceRows,4); assert.equal(r.before,2); assert.equal(r.after,1);
 const [h,a,b,...more]=readPublic(r);
 assert.deepEqual(h,['record','key']);assert.equal(more.length,0); assert.equal(a[1],b[1]); assert.notEqual(a[0],b[0]);assert.ok(!r.csv.includes(dirty));
});
test('Twin does not reproduce an overlap across days or at adjacent endpoints',()=>{
 const rows=[[dirty,'03:00','04:00','Monday'],[dirty,'03:30','04:30','Tuesday'],[dirty,'04:00','04:30','Monday']];
 const overlap={kind:'overlap',resource:0,start:1,end:2,day:3};
 assert.throws(()=>twin(rows,overlap),ruled('clean'));
 const r=twin([...rows,[dirty,'03:59','04:10','Monday']],overlap);
 const [h,a,b,...more]=readPublic(r);
 assert.deepEqual(h,['resource','start','end']);assert.equal(more.length,0);assert.equal(a[0],b[0]);
 assert.ok(a[1]<b[2]&&b[1]<a[2]); assert.ok(!r.csv.includes('03:59')&&!r.csv.includes('Monday')&&!r.csv.includes(dirty));
});
test('Twin total preserves direction under decimal comma and excludes the literal amounts',()=>{
 const rule={kind:'total',quantity:1,price:2,total:3};
 for(const [bill,sign] of [['229,18',-1],['232,00',1]]) {
  const r=twin([[dirty,'3','77,00',bill],[dirty,'1','124,18','124,18']],rule);
  const [h,row,...rest]=readPublic(r);const cents=v=>Math.round(Number(v)*100);
  assert.deepEqual(h,['quantity','unit_price','total']);assert.equal(rest.length,0);assert.equal(Math.sign(cents(row[2])-Number(row[0])*cents(row[1])),sign);
  assert.ok(!r.csv.includes(dirty)&&!r.csv.includes('77,00')&&!r.csv.includes(bill));
 }
});
test('Twin rejects unsupported input, empty source keys, ambiguous mappings, malformed or oversized CSV',()=>{
 assert.throws(()=>twin([[dirty,'–','99','99']],{kind:'total',quantity:1,price:2,total:3}),ruled('unsupported'));
 assert.throws(()=>twin([['  ','x','y','z']],{kind:'duplicate',key:0}),ruled('unsupported'));
 assert.throws(()=>twin([[dirty,'1','2','3']],{kind:'total',quantity:1,price:1,total:3}),ruled('columns'));
 assert.throws(()=>T.parseTwinCsv('a,b\n1,"unclosed'),ruled('format'));
 assert.throws(()=>T.parseTwinCsv('a,b\n1,2,3'),ruled('format'));
 assert.throws(()=>T.parseTwinCsv('カ'.repeat(360000)),ruled('limits'));
});
function newWorld() {
 const a={id:'a',kind:'dialogue',label:'quote one',text:'Sky is lilac. Museum is open.'};
 const b={id:'b',kind:'story',label:'quote two',text:'Sky is lilac. Some unrelated text.'};
 return {a,b,w:C.bindCanon(C.bindCanon(C.createCanon('Sky is lilac'),a),b)};
}
test('Canon preview and applying one copy preserve external sources, unselected copy, and its prior basis',()=>{
 const {w,a,b}=newWorld();const inputs=[JSON.stringify(w),JSON.stringify(a),JSON.stringify(b)];
 const p=C.planCanon(w,'Sky is blue');
 assert.deepEqual([JSON.stringify(w),JSON.stringify(a),JSON.stringify(b)],inputs);
 const n=C.applyCanon(w,p,['a']);
 assert.equal(n.fact,'Sky is blue'); assert.equal(n.links[0].text,'Sky is blue. Museum is open.');
 assert.deepEqual(n.links[1],w.links[1]); assert.equal(n.links[1].basis,'Sky is lilac');
 assert.deepEqual([JSON.stringify(w),JSON.stringify(a),JSON.stringify(b)],inputs);
 assert.deepEqual(C.planCanon(n,'Sky is blue').rows.map(x=>x.id),['b']);
});
test('Canon stale or unauthorised selections and ungrounded model responses cannot write',()=>{
 const {w}=newWorld();const p=C.planCanon(w,'Sky is blue');
 const changed=structuredClone(w);changed.links[0].text='Different owner-supplied excerpt';
 assert.throws(()=>C.applyCanon(changed,p,['a']));
 assert.throws(()=>C.applyCanon({...w,revision:w.revision+1},p,['a']));
 assert.throws(()=>C.applyCanon(w,p,['no-such-source']));
 assert.throws(()=>C.applyCanon(w,p,['a','a']));
 assert.throws(()=>C.acceptCanonSuggestions(p,[{id:'no-such-source',text:'new'}]));
 assert.throws(()=>C.acceptCanonSuggestions(p,[{id:'a',text:'first'},{id:'a',text:'second'}]));
 const injected=JSON.parse(JSON.stringify(w));injected.links[0].externalLocation='/not-allowed';assert.ok(!Object.hasOwn(C.parseCanon(injected).links[0],'externalLocation'));
});
test('Canon account and thread scope cannot collide or fall back to absent identity',()=>{
 assert.equal(C.canonStorageKey(null,'t'),null);assert.equal(C.canonStorageKey('u',''),null);
 const keys=[['u','t'],['u','t2'],['u2','t'],['a|b','c'],['a','b|c'],['a%7Cb','c']];
 assert.equal(new Set(keys.map(k=>C.canonStorageKey(...k))).size,keys.length);
});
