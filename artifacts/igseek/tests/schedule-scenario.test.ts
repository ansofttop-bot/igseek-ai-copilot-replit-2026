import { test } from "node:test";
import assert from "node:assert/strict";
import { readArtifactFrame } from "../src/lib/artifact-payload";
import { parseScheduleScenario, runScheduleScenarioTool, solveScheduleVariant } from "../src/lib/schedule-scenario";

const input = {jobs:[
  {id:"Макет",duration:3,due:3,weight:2}, {id:"Текст",duration:2,due:5,weight:4}, {id:"Фото",duration:1,due:6,weight:1},
],setup:0,precedence:[]};
test("successful optimizer receipt alone makes a bounded typed card with independently reproduced baseline", () => {
  const {receipt,artifact}=runScheduleScenarioTool({...input,candidate:["Фото","Текст","Макет"]},"call1");
  assert.ok(receipt.ok && artifact);
  const a=readArtifactFrame(JSON.stringify(artifact)); assert.equal(a?.kind,"schedule_scenario");
  assert.deepEqual(Object.keys(JSON.parse(artifact.content)),["version","input"]);
  assert.ok(!JSON.stringify(artifact).includes("candidate"));
  const parsed=parseScheduleScenario(artifact.content); assert.ok(parsed);
  assert.deepEqual(parsed.baseline,receipt.optimal);
  assert.deepEqual(parsed.baseline.order,["Макет","Текст","Фото"]);
  assert.equal(parsed.baseline.penalty,0); assert.equal(parsed.baseline.makespan,6);
  assert.ok(Object.isFrozen(parsed.input.jobs[0]) && Object.isFrozen(parsed.baseline.steps));
  const variant=solveScheduleVariant({...parsed.input,jobs:parsed.input.jobs.map(j=>j.id==="Текст"?{...j,due:2}:j)});
  assert.ok(variant.ok); assert.deepEqual(variant.optimal.order,["Текст","Макет","Фото"]);
  assert.equal(variant.optimal.penalty - parsed.baseline.penalty,4);
  assert.equal(variant.optimal.makespan,6); assert.deepEqual(parsed.baseline.steps.map(j=>j.end),[3,5,6]);
  assert.equal(parsed.input.jobs.find(j=>j.id==="Текст")?.due,5);
});

test("UI/parser never trusts claimed optimal scores, a model language label, or forged typed frame", () => {
  const {artifact}=runScheduleScenarioTool(input,"trusted");
  assert.ok(artifact); const d=JSON.parse(artifact.content);
  for(const payload of [{...d,baseline:{penalty:-1}}, {...d,input:{...input, candidate:[]}}, {...d,version:2},
    {...d,input:{...input,unknown:true}}, {...d,input:{jobs:[...input.jobs,input.jobs[0]]}},
    {...d,input:{jobs:input.jobs,precedence:[["Макет","Текст"],["Текст","Макет"]]}},
    {...d,input:{jobs:input.jobs.map(j=>({...j,duration:"1"}))}}]) {
    const content=JSON.stringify(payload); assert.equal(parseScheduleScenario(content),null);
    assert.equal(readArtifactFrame(JSON.stringify({...artifact,content})),null);
  }
  for(const bad of [{...artifact,kind:undefined},{...artifact,kind:"workspace_file"},
    {...artifact,language:"json"},{...artifact,id:""},{...artifact,content:" ".repeat(16385)}])
    assert.equal(readArtifactFrame(JSON.stringify(bad)),null);
  assert.equal(readArtifactFrame(JSON.stringify({...artifact,kind:undefined,language:"json"}))?.kind,undefined);
});

test("failed, unsupported or malformed schedules never become a card",()=>{
  for (const bad of [null,{}, {jobs:[]}, {jobs:Array(9).fill(input.jobs[0])}, {jobs:[{id:"A",duration:0,due:1}]},
    {jobs:[{id:"A\u202e",duration:1,due:1}]}, {...input,setup:1.2}, {...input,releaseTimes:[]},
    {...input,precedence:[["Текст","Нет"]]},{...input,precedence:[["Текст","Текст"]]}]) {
    const {receipt,artifact}=runScheduleScenarioTool(bad,"call2"); assert.equal(artifact,null);assert.equal(receipt.ok,false);
  }
  assert.equal(runScheduleScenarioTool(input," ").artifact,null);
});

test("type-switch costs, defaults and precedence edges survive the roundtrip; original args stay untouched",()=>{
  const args={jobs:[{id:"B",duration:1,due:1},{id:"A",duration:2,due:1,type:"x"}],setup:2,precedence:[["A","B"]]};
  const before=JSON.stringify(args);const {receipt,artifact}=runScheduleScenarioTool(args,"abc");assert.ok(receipt.ok&&artifact);
  const p=parseScheduleScenario(artifact.content)!;
  assert.equal(p.input.jobs[1].type,undefined); assert.equal(p.input.jobs[0].weight,1);
  assert.deepEqual(p.input.precedence,[["A","B"]]);assert.equal(p.baseline.penalty,5);assert.equal(p.baseline.makespan,5);
  const v=solveScheduleVariant({...p.input,setup:0});assert.ok(v.ok);assert.equal(v.optimal.penalty,3);
  assert.equal(JSON.stringify(args),before);
});
