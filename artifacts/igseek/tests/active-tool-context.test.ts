import { test } from "node:test";
import assert from "node:assert/strict";
import {getModelExecutionProfile, applyModelContextBudget} from "../src/lib/deepseek-models";
type Row={role:string;content:unknown;tool_calls?:any[];tool_call_id?:string};
const u=(content:unknown):Row=>({role:"user",content});
const a=(content:string):Row=>({role:"assistant",content});
const profile=getModelExecutionProfile("f1","free","low",false);
const select=(rows:Row[])=>applyModelContextBudget(rows,profile);
function group(id:string, name="convert_units", content="123"):Row[]{
  return [{role:"assistant",content:null,tool_calls:[{id,type:"function",function:{name,arguments:"{}"}}]},
    {role:"tool",tool_call_id:id,content}];
}
const tail=()=>[...group("b"),...group("c")];
test("no in-flight tools: unchanged existing four-row window, caps, verbatim system and final user",()=>{
  const text="X".repeat(2200), system={role:"system",content:text};
  const rows=[system,u("old"),a(text),u("earlier"),a(text),u(text)];
  const r=select(rows); assert.deepEqual(r,[system,a(text.slice(0,1200)+"…"),u("earlier"),a(text.slice(0,1200)+"…"),u(text)]);
});
test("prior-only tool chain never widens the turn window for a later ordinary user turn",()=>{
  const old=group("A","debian_files","SENSITIVE_OLD_FILE"),newest=u("New subject");
  assert.deepEqual(select([u("old task"),...old,a("older"),u("next"),a("ok"),newest]),[a("older"),u("next"),a("ok"),newest]);
});
test("active user never becomes system, older real dialogue cannot be resurrected",()=>{
  const current=u("Q "+"constraint".repeat(600)+" trailing marker.");
  const baseline=[{role:"system",content:"unchanged"},u("private previous request"),a("prior answer"),current,
    ...group("a"),...group("b","optimize_schedule"),...group("c")];
  const before=JSON.stringify(baseline),r=select(baseline);
  assert.deepEqual(r,[baseline[0],...baseline.slice(3)]);
  assert.equal(JSON.stringify(baseline),before);
});
test("long current turns, including Unicode, survive verbatim up to 64 KiB, not 64K code points",()=>{
  const current=u("я".repeat(32768)); assert.deepEqual(select([current,...tail()])[0],current);
  const larger="я".repeat(32769)+"ENDS",q=select([u(larger),...tail()])[0];assert.notEqual(q.content,larger);
  assert.match(String(q.content),/^яяя/);assert.match(String(q.content),/ENDS$/);
  for(const name of ["web_search","debian_browser","manage_gmail","share_workspace_file"]){
    const small=u("Q".repeat(5300));assert.deepEqual(select([small,...group("a",name),...group("b",name)])[0],small);
  }
});
test("oversized or attachment-backed current turn is not silently replayed in full outside its old window",()=>{
  for(const content of [
    "Question <!--IGFILE:hello-->SENSITIVE_RAW<!--/IGFILE-->",
    "Question <!--IGFILE:broken SENSITIVE_RAW",
    "Question ![hidden](data:image/png;base64,SENSITIVE_RAW)",
    "Question data:text/plain;charset=utf-8;base64,SENSITIVE_RAW",
    "Question data:APPLICATION/octet-stream;base64,SENSITIVE_RAW",
    [{type:"image_url",image_url:{url:"SENSITIVE_RAW"}}]
  ]){
    const r=select([u(content),...tail()]); assert.equal(r[0].role,"user");
    if(typeof content==="string")assert.match(String(r[0].content),/^Question /);
    assert.doesNotMatch(JSON.stringify(r),/SENSITIVE_RAW/);assert.match(String(r[0].content),/omitted/);
  }
});
test("outside old window, no disclosure or replay of mixed, malformed, oversized or noncalculation groups",()=>{
  const bad=[
    group("a","manage_gmail","SENSITIVE_CONTENT"),group("a","debian_browser","SENSITIVE_CONTENT"),
    group("a","convert_units","X".repeat(20_000)+"SENSITIVE_CONTENT"),
    group("a","convert_units",'"'.repeat(10_000)+"SENSITIVE_CONTENT"),
    group("a","convert_units","я".repeat(9_000)+"SENSITIVE_CONTENT"),
    [group("a")[0],{role:"tool",tool_call_id:"different",content:"SENSITIVE_CONTENT"}],
    [group("a")[0],{role:"tool",tool_call_id:"a",content:"1"},{role:"tool",tool_call_id:"a",content:"SENSITIVE_CONTENT"}],
    group("b","convert_units","SENSITIVE_CONTENT"),
    [{role:"assistant",content:null,tool_calls:[...group("a")[0].tool_calls!,...group("b","debian_browser")[0].tool_calls!]},
      group("a")[1],group("b","debian_browser","SENSITIVE_CONTENT")[1]],
  ];
  for(const rows of bad){
    const current=u("current task"),t=tail();assert.deepEqual(select([current,...rows,...t]),[current,...t]);
  }
});
test("all groups kept inside the ordinary budget remain intact, extra groups have a global size/count cap",()=>{
  const current=u("user");
  assert.deepEqual(select([current,...group("x","web_search","recent-public-result"),...group("y")]),
    [current,...group("x","web_search","recent-public-result"),...group("y")]);
  const all=Array.from({length:20},(_,i)=>group("r"+i));const ids=select([current,...all.flat()]).filter(m=>m.role==="tool").map(m=>m.tool_call_id);
  assert.deepEqual(ids,Array.from({length:10},(_,i)=>"r"+(i+10)));
  const large=Array.from({length:8},(_,i)=>group(String(i),"convert_units","a".repeat(6000)));const chosen=select([current,...large.flat()]);
  assert.deepEqual(chosen.filter(m=>m.role==="tool").map(m=>m.tool_call_id),["4","5","6","7"]);
});
