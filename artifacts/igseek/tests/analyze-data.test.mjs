import test from 'node:test';
import assert from 'node:assert/strict';
import { runAnalyzeData, ANALYZE_DATA_TOOL } from '../src/lib/analyze-data.ts';
const rows=[{label:'A',previous:100,current:125,x:1,y:3},{label:'B',previous:200,current:400,x:2,y:6},{label:'C',previous:0,current:50,x:3,y:9},{label:'D',previous:null,current:20,x:null,y:12}];
test('growth distinguishes mean, matched totals, undefined rates; actual correlation uses complete pairs',()=>{
 const r=runAnalyzeData({rows,metrics:['growth','mean_growth','aggregate_growth','pearson','cagr'],periods:2});
 assert.equal(r.ok,true);assert.equal(r.provenance_verified,false);
 assert.deepEqual(r.rows.map(x=>x.growth_percent),[25,100,null,null]);
 assert.ok(Math.abs(r.rows[0].cagr_percent-(Math.sqrt(1.25)-1)*100)<1e-8);
 assert.equal(r.mean_growth.percent,62.5);assert.equal(r.mean_growth.excluded,2);
 assert.equal(r.aggregate_growth.current_total,575);assert.equal(r.aggregate_growth.count,3);assert.ok(Math.abs(r.aggregate_growth.percent-91.6666666667)<1e-9);
 assert.equal(r.pearson.coefficient,1);assert.equal(r.pearson.count,3);
});
test('unavailable correlations and rates stay null, zero current is valid',()=>{
 const r=runAnalyzeData({rows:[{label:'A',previous:3,current:0,x:1,y:1},{label:'B',previous:0,current:2,x:1,y:2},{label:'C',previous:null,current:4,x:1,y:3}],metrics:['growth','pearson']});
 assert.deepEqual(r.rows.map(x=>x.growth_percent),[-100,null,null]);assert.equal(r.pearson.coefficient,null);assert.equal(r.pearson.count,3);
});
test('reversed and incomplete observations checked',()=>{
 assert.equal(runAnalyzeData({rows:[{label:'a',x:1,y:9},{label:'b',x:2,y:6},{label:'c',x:3,y:3}],metrics:['pearson']}).pearson.coefficient,-1);
 assert.equal(runAnalyzeData({rows:rows.slice(0,2),metrics:['pearson']}).pearson.coefficient,null);
});
test('malformed, duplicate, invalid numeric or unbounded inputs fail truthfully',()=>{
 for(const a of [null,{rows:[],metrics:['growth']},{rows:[{label:'x',current:'2+2'}],metrics:['growth']},{rows:[{label:'X'},{label:'x'}],metrics:['growth']},{rows:[{label:'a'}],metrics:['cagr']},{rows:[{label:'a',x:Infinity}],metrics:['pearson']},{rows:[{label:'a'}],metrics:['unknown']},{rows:[{label:'a',x:1e16}],metrics:['pearson']}])assert.equal(runAnalyzeData(a).ok,false);
 assert.equal(ANALYZE_DATA_TOOL.function.name,'analyze_data');
});
