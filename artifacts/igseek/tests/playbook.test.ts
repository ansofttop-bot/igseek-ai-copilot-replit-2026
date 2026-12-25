import test from "node:test";
import assert from "node:assert/strict";
import {defaultPlaybook,createPlaybook,setPlaybookTemplate,setPlaybookInput,setPlaybookOutput,acceptPlaybookOutput,
  playbookPreview,playbookStepInput,formatPlaybookStep,resetPlaybook,importPlaybook,exportPlaybook,isPlaybookTemplate} from "../src/lib/playbook";

test("two user-controlled reruns: next step receives exact accepted edit only",()=>{
  const preset=defaultPlaybook("ru"); const blank=createPlaybook(preset);
  assert.equal(playbookPreview(blank,0),null);
  const a=setPlaybookInput(blank,"Meeting: 10:00. Private notes.");
  assert.equal(playbookStepInput(a,1),null);
  const fields=playbookStepInput(a,0)!;
  assert.equal(playbookPreview(a,0),formatPlaybookStep(fields));
  assert.deepEqual(fields,{instruction:preset.steps[0],inputLabel:preset.inputLabel,input:a.input});
  const draft=setPlaybookOutput(a,0,"Meeting: 10:00");
  assert.equal(playbookStepInput(draft,1),null);
  const corrected=acceptPlaybookOutput(setPlaybookOutput(draft,0,"Meeting: 11:00"),0);
  assert.deepEqual(playbookStepInput(corrected,1),{instruction:preset.steps[1],previous:"Meeting: 11:00"});
  assert.doesNotMatch(playbookPreview(corrected,1)!,/10:00|Private notes/);
  const finished=acceptPlaybookOutput(setPlaybookOutput(corrected,1,"Meet at 11."),1);
  assert.deepEqual(finished.outputs.map(r=>r?.accepted),[true,true]);
  const replay=resetPlaybook(finished);
  assert.equal(replay.input,"");assert.deepEqual(replay.outputs,[null,null]);assert.deepEqual(replay.template,preset);
  const b=setPlaybookInput(replay,"Workshop at 14:00");assert.match(playbookPreview(b,0)!,/14:00/);
  assert.doesNotMatch(playbookPreview(b,0)!,/Meeting|Private notes/);
});
test("third step and invalidation on input, instruction, approval edit or rerun",()=>{
  const template={...defaultPlaybook("en"),steps:["a","b","c"]};
  let r=setPlaybookInput(createPlaybook(template),"source");
  for(let i=0;i<3;i++){r=acceptPlaybookOutput(setPlaybookOutput(r,i,"answer"+i),i);}
  assert.deepEqual(playbookStepInput(r,2),{instruction:"c",previous:"answer1"});
  assert.deepEqual(setPlaybookTemplate(r,{...template,title:"display only"}).outputs,r.outputs);
  assert.deepEqual(setPlaybookTemplate(r,{...template,inputLabel:"Different slot"}).outputs,[null,null,null]);
  assert.deepEqual(setPlaybookTemplate(r,{...template,steps:["a","new","c"]}).outputs,[r.outputs[0],null,null]);
  assert.deepEqual(setPlaybookInput(r,"corrected source").outputs,[null,null,null]);
  assert.deepEqual(setPlaybookOutput(r,1,"answer1").outputs,[r.outputs[0],{text:"answer1",accepted:false},null]);
  assert.equal(playbookPreview(setPlaybookOutput(r,0,"changed"),2),null);
  assert.deepEqual(setPlaybookTemplate(r,{...template,steps:["a","c"]}).outputs,[r.outputs[0],null]);
  assert.equal(playbookPreview(r,-1),null);assert.equal(playbookPreview(r,0.5),null);assert.equal(playbookPreview(r,3),null);
});
test("portable templates round trip literally, excluding all run data; no hidden fields or invalid instructions",()=>{
  const t={...defaultPlaybook("en"),inputLabel:"{{x}}",steps:["First \"display\".", "Then {{-input}}."]};
  const r=setPlaybookOutput(setPlaybookInput(createPlaybook(t),"PRIVATE_input"),0,"PRIVATE_result");
  const file=exportPlaybook(r.template);assert.deepEqual(importPlaybook(file),t);assert.doesNotMatch(file,/PRIVATE/);
  assert.deepEqual(JSON.parse(playbookPreview(r,0)!.split("\n\n")[1]),{label:"{{x}}",value:"PRIVATE_input"});
  for(const s of [JSON.stringify({...t,input:"private"}),JSON.stringify({...t,outputs:[]}),JSON.stringify({...t,version:2}),
    JSON.stringify({...t,steps:["x"]}),JSON.stringify({...t,steps:["x","","y"]}),JSON.stringify({...t,steps:["x".repeat(601),"y"]}),
    '{"__proto__":{},"version":1,"title":"Title","inputLabel":"Name","steps":["a","b"]}',"[]"," ".repeat(16385),"not JSON"]) {
      assert.throws(()=>importPlaybook(s));
  }
  assert.throws(()=>exportPlaybook(r as never));
  assert.equal(isPlaybookTemplate({...t,steps:Array(3)}),false);
  assert.equal(playbookPreview(setPlaybookInput(r,"\x00bad"),0),null);
  assert.equal(acceptPlaybookOutput(setPlaybookOutput(r,0," "),0).outputs[0]?.accepted,false);
});
