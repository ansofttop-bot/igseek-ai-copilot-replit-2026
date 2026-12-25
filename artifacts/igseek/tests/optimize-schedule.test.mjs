import { test } from "node:test";
import assert from "node:assert/strict";
import { runOptimizeSchedule, OPTIMIZE_SCHEDULE_TOOL } from "../src/lib/optimize-schedule.ts";

const rows = [
  ["A","X",4,10,3], ["B","Y",3,7,4], ["C","X",2,15,2], ["D","Y",5,17,5],
  ["E","X",3,13,4], ["F","Y",2,12,3], ["G","X",4,23,2],
];
const benchmark = {
  jobs: rows.map(([id,type,duration,due,weight]) => ({id,type,duration,due,weight})),
  setup: 2, precedence: [["A","D"],["B","E"],["C","G"],["F","D"]],
};
test("verifies the seven-job scheduling challenge and the model's valid-but-suboptimal candidate", () => {
  const r = runOptimizeSchedule({...benchmark,candidate:[..."BACEFDG"]});
  assert.equal(OPTIMIZE_SCHEDULE_TOOL.function.name,"optimize_schedule");
  assert.equal(r.ok,true);
  assert.deepEqual(r.optimal.order,[..."BFAECDG"]);
  assert.deepEqual(r.optimal.steps.map(j=>j.end),[3,5,11,14,16,23,29]);
  assert.deepEqual(r.optimal.steps.map(j=>j.penalty),[0,0,3,4,2,30,12]);
  assert.equal(r.optimal.makespan,29); assert.equal(r.optimal.penalty,51);
  assert.equal(r.feasible_orders,420); assert.equal(r.tied_on_penalty_and_makespan,2);
  assert.equal(r.candidate.valid,true); assert.equal(r.candidate.penalty,64);
  assert.equal(r.candidate.penalty_gap,13); assert.equal(r.candidate.is_selected_optimum,false);
});
test("distinguishes a selected optimum, a lexicographic tie and invalid proposals", () => {
  const check = seq => runOptimizeSchedule({...benchmark,candidate:seq.split("")}).candidate;
  assert.equal(check("BFAECDG").is_selected_optimum,true);
  const tie = check("FBAECDG");
  assert.equal(tie.valid,true); assert.equal(tie.penalty_gap,0); assert.equal(tie.is_selected_optimum,false);
  for (const bad of ["BFDACEG","AAECDGF","BFAECD","BFAECDZ"]) {
    assert.equal(check(bad).valid,false); assert.ok(check(bad).reason);
  }
});
test("minimizes makespan before ID ordering; no setup before first or same-type jobs", () => {
  const r = runOptimizeSchedule({jobs:[["C","x"],["B","y"],["A","x"]].map(([id,type])=>({id,type,duration:1,due:100})),
    setup:5,candidate:["A","B","C"]});
  assert.deepEqual(r.optimal.order,["A","C","B"]);
  assert.deepEqual(r.optimal.steps.map(j=>j.setup),[0,0,5]);
  assert.equal(r.optimal.makespan,8); assert.equal(r.candidate.makespan,13);
  assert.equal(r.tied_on_penalty_and_makespan,4);
});
test("enumerates all 8! bounded candidates and preserves exact max-bound scores", () => {
  const N=1_000_000;
  const r=runOptimizeSchedule({jobs:[..."HGFEDCBA"].map(id=>({id,type:id,weight:N,duration:N,due:0})),setup:N});
  assert.deepEqual(r.optimal.order,[..."ABCDEFGH"]); assert.equal(r.feasible_orders,40320);
  assert.equal(r.tied_on_penalty_and_makespan,40320); assert.equal(r.optimal.penalty,N*N*64);
});
test("defaults support a single job or ordinary jobs without types, including zero penalties", () => {
  assert.deepEqual(runOptimizeSchedule({jobs:[{id:"Д",duration:3,due:1}]}).optimal.steps,
    [{id:"Д",setup:0,start:0,end:3,tardiness:2,penalty:2}]);
  const r=runOptimizeSchedule({jobs:[{id:"2",duration:1,due:0,weight:0},{id:"10",duration:2,due:0,weight:0}],setup:9});
  assert.deepEqual(r.optimal.order,["10","2"]);
  assert.equal(r.optimal.makespan,3); assert.equal(r.optimal.penalty,0);
});
test("returns input errors for unsupported constraints, invalid values and cycles", () => {
  const j={id:"A",duration:1,due:2}, b={...j,id:"B"};
  for(const x of [null,{}, {jobs:[]},{jobs:Array(9).fill(j)}, {jobs:[j,j]},
    {jobs:[{...j,release:1}]},{jobs:[{...j,duration:0}]},{jobs:[{...j,due:Infinity}]},
    {jobs:[{...j,duration:"2"}]}, {jobs:[{...j,weight:0.25}]}, {jobs:[{...j,id:"\n"}]},
    {jobs:[j],setup:-1},{jobs:[j],setup:1_000_001},{jobs:[j],precedence:[["A","Z"]]},
    {jobs:[j],precedence:[["A","A"]]}, {jobs:[j,b],precedence:[["A","B"],["B","A"]]},
    {jobs:[j],candidate:"A"}, {jobs:[j],timezone:"Europe/Berlin"}]){
    const r=runOptimizeSchedule(x);assert.equal(r.ok,false); assert.equal(typeof r.error,"string");
  }
});
