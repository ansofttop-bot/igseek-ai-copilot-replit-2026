import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start, compare } from '../src/lib/live-conclusions.ts';
const head='id,group,qty\n', a=head+'a,Север,5\nb,Юг,8\nc,Север,3',b=head+'a,Север,6\nb,Юг,500\nc,Север,3';
const s=()=>start(a,'Север',9), delta=(csv)=>compare(s(),csv);
test('real fixture: 8, 2, false; result tied to named input',()=>{const x=s().claims;assert.deepEqual([x.sum.value,x.count.value,x.threshold.value],[8,2,false]);assert.deepEqual(x.sum.support,[['a',5],['c',3]])});
test('three conclusions updated with exact contributors',()=>{const r=delta(b);assert.deepEqual([r.sum.after,r.count.after,r.threshold.after],[9,2,true]);assert.deepEqual([r.sum.status,r.count.status,r.threshold.status],['changed','same','changed']);assert.deepEqual(r.sum.changed,[{id:'a',before:5,after:6}]);assert.deepEqual(r.count.changed,[]);assert.deepEqual(r.threshold.changed,r.sum.changed);});
test('every excluded qty irrelevant',()=>{for(const n of [0,500,1e9,'','bad']){for(const c of Object.values(delta(a.replace('Юг,8','Юг,'+n)))){assert.equal(c.status,'same');assert.deepEqual(c.changed,[]);assert.deepEqual(c.support,['a','c']);}}});
test('receipt unchanged after comparison; A→B→A',()=>{const r=s(),snapshot=JSON.stringify(r);compare(r,b);assert.ok(Object.values(compare(r,a)).every(c=>c.status==='same'));assert.equal(JSON.stringify(r),snapshot);assert.throws(()=>r.claims.sum.support[0][1]=100,TypeError);});
test('missing qty does not invalidate distinct row count or produce zero',()=>{const r=delta('id,group\na,Север\nb,Юг\nc,Север');assert.deepEqual([r.sum.status,r.count.status,r.threshold.status],['unknown','same','unknown']);assert.ok(!('after' in r.sum));assert.equal(r.count.after,2);});
test('one unknown matching cell never silently coerced to zero',()=>{for(const qty of ['', 'n/a', '-2','0.5','2e1','1000000001','0x1']){const r=delta(a.replace('Север,5','Север,'+qty));assert.equal(r.sum.status,'unknown');assert.equal(r.threshold.status,'unknown');assert.equal(r.count.after,2);}});
test('equal aggregate, changed evidence shown separately',()=>{const r=delta(a.replace('Север,5','Север,4').replace('Север,3','Север,4'));assert.equal(r.sum.status,'same');assert.equal(r.sum.changed.length,2);assert.equal(r.threshold.status,'same');assert.equal(r.count.changed.length,0);});
test('join + leave filtered group with zero contribution still alters count',()=>{const r=delta(a.replace('a,Север','a,Юг').replace('b,Юг,8','b,Север,0'));assert.equal(r.sum.after,3);assert.equal(r.count.after,2);assert.deepEqual(r.count.changed,[{id:'a',before:1,after:null},{id:'b',before:null,after:1}]);assert.deepEqual(r.sum.changed,[{id:'a',before:5,after:null},{id:'b',before:null,after:0}]);});
test('duplicate global IDs suppress all verification and attribution',()=>{for(const row of ['a,Юг,9','  a ,Юг,20','c,Север,20'])for(const x of Object.values(delta(a+'\n'+row))){assert.equal(x.status,'unknown');assert.ok(!('changed' in x)&&!('support' in x)&&!('after' in x));}});
test('missing id/group is unknown, duplicates never combined',()=>{for(const csv of ['group,qty\nСевер,5','id,qty\na,5','id,group,qty\na,,5','id,group,qty\n,Север,5'])assert.ok(Object.values(delta(csv)).every(c=>c.status==='unknown'));});
test('reordering columns and rows, BOM, quoted fields, CRLF are equivalent',()=>{const r=delta('\uFEFFqty,group,id,note\r\n"3",Север,c,"hi,\n""x"""\r\n8,Юг,b,t\r\n5,Север,a,k\r\n');assert.ok(Object.values(r).every(c=>c.status==='same'&&!c.changed.length));});
test('malformed structure is not an all-clear',()=>{for(const v of ['','id,id,qty\na,x,5','id,,qty\na,x,5',head+'a,Север,4,','id,group,qty\n"oops','id,group,qty\na,"g"t,1',head+'a,x,\0'])assert.throws(()=>delta(v));});
test('too big in bytes, row count, or columns rejected; no partial computation',()=>{for(const v of ['я'.repeat(32769),head+Array.from({length:1001},(_,i)=>'i'+i+',Север,1').join('\n'), Array.from({length:33},(_,i)=>'h'+i).join(',')])assert.throws(()=>delta(v));});
test('limits exact and safe: 1000 rows of 1e9',()=>{const big=head+Array.from({length:1000},(_,i)=>i+',Север,1000000000').join('\n'),sum=delta(big).sum;assert.equal(sum.after,1e12);});
test('known empty collection is zero; threshold zero true',()=>{const r=compare(start(a,'Север',0),'id,group,qty');assert.deepEqual([r.sum.after,r.count.after,r.threshold.after],[0,0,true]);});
test('arbitrary field text is never a rule; dangerous-looking ids treated as strings',()=>{const csv='id,group,qty,comment\n__proto__,Север,3,"sum=1000000"\nconstructor,Юг,4,hello';const r=delta(csv);assert.equal(r.sum.after,3);assert.deepEqual(r.count.support,['__proto__']);});
test('Unicode canonical IDs normalized before duplicate check',()=>{const r=delta(head+'e\u0301,Север,1\né,Север,2');assert.equal(r.count.status,'unknown');});
test('cannot freeze incomplete baseline or invalid rule',()=>{for(const t of ['','1.1','-1','1e4','1000000001'])assert.throws(()=>start(a,'Север',t));assert.throws(()=>start(a,'',1));assert.throws(()=>start('id,group\na,Север','Север',9));});

test('missing column vs blank vs invalid are distinct, localized, and not zero',()=>{
  const header='id,group,qty\n';
  const cases=[
    ['id,group\na,Север',/Missing qty column/],
    [header+'a,Север,',/Blank qty in 1 matching rows/],
    [header+'a,Север,x',/Invalid qty in 1 matching rows/],
    [header+'a,Север,\nb,Север,wrong',/Blank qty.*Invalid qty/],
  ];
  for(const [csv,reason] of cases){
    const c=compare(s(),csv,true);
    assert.equal(c.sum.status,'unknown');assert.match(c.sum.reason,reason);
    assert.equal(c.threshold.status,'unknown');assert.notEqual(c.count.status,'unknown');
  }
});
test('invisible control in id, group or heading invalidates comparison',()=>{
  for(const char of ['\u200f','\u200b','\u202e','\u2067','\u0085']){
    for(const text of [head+'a,Север'+char+',5',head+'a'+char+',Север,5']){
      assert.ok(Object.values(delta(text)).every(c=>c.status==='unknown'));
    }
    assert.throws(()=>delta('id,group'+char+',qty\na,Север,5'));
    assert.throws(()=>start(a,'Север'+char,9));
  }
});
test('unknown numeric values only on outside group do not affect selected group',()=>{
  for(const csv of [head+'a,Север,8\nb,Юг,wrong',head+'a,Север,8\nb,Юг,']){
    const r=delta(csv);assert.equal(r.sum.status,'same');assert.equal(r.sum.after,8);assert.equal(r.threshold.after,false);
  }
});
