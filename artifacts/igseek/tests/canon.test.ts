import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canonDemoWorld,planCanon,applyCanon,bindCanon,acceptCanonSuggestions,canonStorageKey,canonSuggestionInput,readCanonSnapshot,parseCanon} from '../src/lib/canon';
import {toCanonWire,parseCanonWire,parseCanonOutput} from '../src/lib/canon-wire';
const next='Маяк зажигают только в туман';
test('changing a world fact previews every linked dialogue, story and mechanic, without touching any text',()=>{
 const w=canonDemoWorld(),original=JSON.stringify(w);const p=planCanon(w,next);
 assert.deepEqual(p.rows.map(r=>r.method),['literal','review','review']);assert.equal(JSON.stringify(w),original);
 const reviewed=acceptCanonSuggestions(p,[{id:'demo-quest',text:'Ворота откроются, когда в тумане загорится маяк.'}]);
 assert.deepEqual(reviewed.rows.map(r=>r.assessment),['no-change','affected','no-change']);
 const out=applyCanon(w,reviewed,['demo-quest']);
 assert.equal(out.fact,next);assert.equal(out.links[1].basis,next);assert.equal(out.links[1].text,reviewed.rows[1].after);
 assert.deepEqual(out.links[0],w.links[0]);assert.deepEqual(out.links[2],w.links[2]);assert.equal(JSON.stringify(w),original);
 assert.deepEqual(planCanon(out,next).rows.map(r=>r.id),['demo-lamp','demo-scene']);
});
test('unknown, empty, duplicate or stale edits fail closed; manually typed suggestions survive AI re-preview',()=>{
 const w=canonDemoWorld(),p=planCanon(w,next);p.rows[0].method='manual';p.rows[0].after='ручная правка';
 assert.equal(acceptCanonSuggestions(p,[{id:'demo-lamp',text:'Предложение'}]).rows[0].after,'ручная правка');
 for(const ids of [['no'],['demo-quest'],['demo-lamp','demo-lamp']])assert.throws(()=>applyCanon(w,p,ids));
 assert.throws(()=>applyCanon({...w,revision:w.revision+1},p,['demo-lamp']));
 const drift=structuredClone(w);drift.links[0].text='edited elsewhere';assert.throws(()=>applyCanon(drift,p,['demo-lamp']));
 assert.throws(()=>acceptCanonSuggestions(p,[{id:'foreign',text:'bad'}]));
 assert.throws(()=>acceptCanonSuggestions(p,[{id:'demo-quest',text:'x'},{id:'demo-quest',text:'y'}]));
 assert.throws(()=>bindCanon(w,{...w.links[0]}));assert.equal(readCanonSnapshot('{broken'),null);
});
test('only explicit links included; unrelated source copies unchanged; owner and scope partitions are distinct',()=>{
 const w=canonDemoWorld(),copy={...w.links[1],id:'copy',text:'elsewhere'};
 assert.equal(planCanon(w,next).rows.some(row=>row.id===copy.id),false);
 assert.notEqual(canonStorageKey('a|b','c'),canonStorageKey('a','b|c'));assert.notEqual(canonStorageKey('a','c'),canonStorageKey('b','c'));
 assert.equal(canonStorageKey(null,'c'),null);assert.equal(canonStorageKey('signed',''),null);
 assert.deepEqual(readCanonSnapshot(JSON.stringify(w)),w);assert.equal(parseCanon({...w,links:Array(24).fill(w.links[0])}),null);
});
test('opaque wire handles only, no source metadata, no tier/tools, bounded model output',()=>{
 const w=canonDemoWorld(),wire=toCanonWire(canonSuggestionInput(w,planCanon(w,next)));assert.deepEqual(parseCanonWire(wire),wire);
 const data=JSON.stringify(wire);for(const l of w.links){assert.equal(data.includes(l.id),false);assert.equal(data.includes(l.label),false);}
 assert.equal(parseCanonWire({...wire,fragments:[{...wire.fragments[0],kind:['dialogue']}]}),null);assert.equal(parseCanonWire({...wire,messages:[]}),null);assert.equal(parseCanonWire({...wire,fragments:[{...wire.fragments[0],id:'actual-source'}]}),null);
 assert.equal(parseCanonOutput({changes:[{id:'f1',text:'x'}]},wire)?.length,1);assert.deepEqual(parseCanonOutput({changes:[]},wire),[]);
 for(const x of [{changes:[{id:'not-here',text:'x'}]},{changes:[{id:'f0',text:'x',tools:[]}]},{changes:[{id:'f0',text:'x'.repeat(7000)}]}])assert.equal(parseCanonOutput(x,wire),null);
});
