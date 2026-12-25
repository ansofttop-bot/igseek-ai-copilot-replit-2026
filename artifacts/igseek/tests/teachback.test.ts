import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeTeachback, confirmTeachRule, evaluateTeachRule, formatTeachRule, gradeTeachPrediction,
  predictTeachback, type TeachCard,
} from "../src/lib/teachback.ts";

const ab = ["Срок сегодня", "До 15 минут"];
const card = (id: string, binary: string, label: boolean | null = null, holdout = false): TeachCard =>
  ({ id, title: id, values: Array.from(binary, n => n === "1"), label, holdout });
const base = [card("yes","11",true),card("no","00",false)];
const plane = (n: number) => Array.from({length: 1 << n}, (_,i) =>
  Array.from({length:n}, (_,j) => Boolean(i & (1 << (n - 1 - j)))));

test("all allowed expressions yield different truth tables, and fit exactly the examples", () => {
  for (const [n,count] of [[2,12],[3,30],[4,56]]) {
    const fields = ["A","B","C","D"].slice(0,n), vectors = plane(n);
    const all = analyzeTeachback(fields,[]).rules;
    assert.equal(all.length,count);
    assert.equal(new Set(all.map(r => vectors.map(v=> +evaluateTeachRule(r,v)).join(""))).size,count);
    assert.equal(new Set(all.map(r => r.id)).size,count);
    // Construct labels without evaluating the implementation's rules.
    const rows = vectors.map((v,i)=>({...card(String(i),"0"),values:v,label: !v[0] || v[1]!}));
    const found = analyzeTeachback(fields,rows);
    assert.equal(found.rules.length,1);
    assert.equal(found.rules[0]!.op,"or");
    assert.deepEqual(found.rules[0]!.literals,[{index:0,negated:true},{index:1,negated:false}]);
  }
});
test("four hypotheses remain, ask a real card; one answer need not finish learning", () => {
  const x = card("first","10"), y = card("second","01");
  const rows = [...base,x,y];
  const a = analyzeTeachback(ab,rows);
  assert.equal(a.rules.length,4); assert.equal(a.nextCardId,x.id);
  assert.equal(evaluateTeachRule(a.split!.yes,x.values),true);
  assert.equal(evaluateTeachRule(a.split!.no,x.values),false);
  x.label = true;
  const b = analyzeTeachback(ab,rows); assert.equal(b.rules.length,2); assert.equal(b.nextCardId,y.id);
  y.label = false;
  const c = analyzeTeachback(ab,rows); assert.equal(c.rules.length,1); assert.equal(c.nextCardId,null);
  assert.equal(formatTeachRule(c.rules[0]!,ab,"ru"),"«Срок сегодня»");
});
test("select a maximally distinguishing actual eligible card, not the first merely useful one", () => {
  const fields = ["a","b","c","d"], vs = plane(4);
  const rows = vs.map((values,i) => ({...card(String(i),"0"), values}));
  rows[2]!.label = true; rows[8]!.label = false;
  rows[3]!.skipped = true; rows[5]!.holdout = true;
  const a = analyzeTeachback(fields,rows);
  const scores = rows.filter(c=>c.label === null && !c.skipped && !c.holdout).map(c=>{
    const yes = a.rules.filter(r => evaluateTeachRule(r,c.values)).length;
    return [c.id,Math.min(yes,a.rules.length-yes)] as const;
  });
  const max = Math.max(...scores.map(([,n])=>n));
  assert.ok(max > 0);
  assert.equal(a.nextCardId,scores.find(([,score])=> score === max)![0]);
  assert.equal(a.suggestedValues,null);
});
test("no invented input: hypothetical suggestion excludes every real card, skipped or reserved", () => {
  const rows = [...base,card("blind","10",null,true)];
  const a = analyzeTeachback(ab,rows);
  assert.equal(a.nextCardId,null); assert.equal(a.split,null);
  assert.deepEqual(a.suggestedValues,[false,true]);
  assert.equal(a.evidenceCount,2); assert.equal(rows.length,3);
  assert.equal(analyzeTeachback(ab,[...rows,{...card("skip","01"),skipped:true}]).suggestedValues,null);
});
test("contradictions are attributable; unsupported XOR is not a contradictory label", () => {
  const rows = [...base,card("duplicate","00",false),card("opposite","00",true),card("blind","11",false,true)];
  const a = analyzeTeachback(ab,rows);
  assert.equal(a.evidenceCount,2); assert.deepEqual(a.conflictIds,["no","duplicate","opposite"]);
  assert.deepEqual(a.rules,[]);
  const xor = analyzeTeachback(ab,[card("a","00",false),card("b","01",true),card("c","10",true),card("d","11",false)]);
  assert.deepEqual(xor.rules,[]); assert.deepEqual(xor.conflictIds,[]);
});
test("ambiguous blind predictions abstain unless a real possible rule is confirmed", () => {
  const rows = [...base,card("test","01",null,true)];
  const a = analyzeTeachback(ab,rows);
  assert.equal(confirmTeachRule(a,"nonexistent"),null);
  const p = predictTeachback(ab,rows,"test")!;
  assert.equal(p.decision,null); assert.equal(p.seenCombination,false); assert.equal(p.agreement,false);
  assert.equal(gradeTeachPrediction(ab,rows,p,true),null);
  const chosen = a.rules.find(r=>r.op === "literal" && r.literals[0]!.index === 0)!;
  const ok = confirmTeachRule(a,chosen.id)!;
  const qualified = predictTeachback(ab,rows,"test",ok)!;
  assert.equal(qualified.decision,false); assert.equal(qualified.ruleId,chosen.id);
  assert.equal(qualified.agreement,false);
  assert.deepEqual(gradeTeachPrediction(ab,rows,qualified,true),{matches:false});
  assert.deepEqual(gradeTeachPrediction(ab,rows,qualified,false),{matches:true});
  assert.equal(gradeTeachPrediction(ab,rows,{...qualified,decision:true},true),null);
});
test("a genuinely unseen combination can have agreement despite unresolved rule identity", () => {
  const f = ["A","B","C"];
  const rows = [card("yes","111",true),card("no","000",false),card("yes2","100",true),card("blind","101",null,true)];
  const a = analyzeTeachback(f,rows);
  assert.equal(a.rules.length,3);
  const p = predictTeachback(f,rows,"blind")!;
  assert.equal(p.decision,true); assert.equal(p.agreement,true); assert.equal(p.ruleId,null);
  assert.equal(p.seenCombination,false); assert.equal(rows[3]!.label,null);
  assert.deepEqual(gradeTeachPrediction(f,rows,p,true),{matches:true});
  assert.equal(analyzeTeachback(f,rows).rules.length,3);
  rows.push(card("different title","101",true));
  assert.equal(predictTeachback(f,rows,"blind")!.seenCombination,true);
});
test("holdout never counts as evidence, label, query, or silently applied correction", () => {
  const rows = [...base,card("blind contradicted","11",false,true),card("unsolved","10",null,true)];
  const a = analyzeTeachback(ab,rows);
  assert.equal(a.evidenceCount,2); assert.equal(a.rules.length,4); assert.deepEqual(a.conflictIds,[]);
  assert.equal(a.nextCardId,null); assert.equal(predictTeachback(ab,rows,"blind contradicted"),null);
  assert.equal(predictTeachback(ab,rows,"yes"),null); assert.equal(predictTeachback(ab,rows,"absent"),null);
  const empty = analyzeTeachback(ab,[]);
  assert.equal(confirmTeachRule(empty,empty.rules[0]!.id),null);
  assert.equal(predictTeachback(ab,[card("blind","10",null,true)],"blind"),null);
});
test("editing any field or card invalidates prior confirmation and committed prediction; reset has no leakage", () => {
  const rows = [...base,card("blind","11",null,true)];
  const a = analyzeTeachback(ab,rows), conf = confirmTeachRule(a,a.rules[0]!.id)!;
  const before = predictTeachback(ab,rows,"blind",conf)!;
  const changed: [string[],TeachCard[]][] = [
    [["B","C"],rows], [ab,[rows[1]!,rows[0]!,rows[2]!]], [ab,[...rows,card("new","01")]],
    [ab,rows.map((c,i)=>i===0?{...c,title:"edited"}:c)], [ab,rows.map((c,i)=>i===0?{...c,label:null}:c)],
  ];
  for (const [f,cs] of changed) {
    assert.equal(predictTeachback(f,cs,"blind",conf),null);
    assert.equal(gradeTeachPrediction(f,cs,before,true),null);
  }
  assert.equal(gradeTeachPrediction(ab,[],before,true),null);
});
test("bounds checked before fitting; sparse, missing, duplicate, or malformed inputs are rejected", () => {
  const cases: [string[],TeachCard[]][] = [
    [[],[]], [["one"],[]], [["a","b","c","d","e"],[]], [["a"," A "],[]], [["","b"],[]],
    [["a".repeat(81),"b"],[]], [ab,Array.from({length:33},(_,i)=>card(String(i),"11"))],
    [ab,[card("a","1")]], [ab,[card("same","01"),card("same","11")]], [ab,[card("","01")]],
    [ab,[{...card("a","00"),values:Array(2)}]], [ab,[{...card("a","00"),title:"x".repeat(241)}]],
  ];
  for (const [f,cs] of cases) {
    const a=analyzeTeachback(f,cs); assert.equal(a.valid,false); assert.ok(a.error); assert.deepEqual(a.rules,[]);
  }
  assert.equal(analyzeTeachback(ab,Array.from({length:32},(_,i)=>card(String(i),"11"))).valid,true);
});
test("fit / confirm / test / grade can run without fetch, network, or browser storage", () => {
  const old = Object.getOwnPropertyDescriptor(globalThis,"fetch");
  const storage = Object.getOwnPropertyDescriptor(globalThis,"localStorage");
  const trap = () => { throw Error("nonlocal side effect"); };
  Object.defineProperty(globalThis,"fetch",{configurable:true,get:trap});
  Object.defineProperty(globalThis,"localStorage",{configurable:true,get:trap});
  try {
    const rows = [...base,card("blind","00",null,true)];
    const a = analyzeTeachback(ab,rows), c = confirmTeachRule(a,a.rules[0]!.id)!;
    const p = predictTeachback(ab,rows,"blind",c)!;
    assert.deepEqual(gradeTeachPrediction(ab,rows,p,false),{matches:true});
  } finally {
    if (old) Object.defineProperty(globalThis,"fetch",old); else Reflect.deleteProperty(globalThis,"fetch");
    if (storage) Object.defineProperty(globalThis,"localStorage",storage); else Reflect.deleteProperty(globalThis,"localStorage");
  }
});
