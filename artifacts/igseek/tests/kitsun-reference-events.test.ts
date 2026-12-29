import { test } from "node:test";
import assert from "node:assert/strict";
import { createReferenceEvents } from "../src/components/assistant/kitsun/reference-events.ts";
import { createReferenceMotion, type ReferencePose } from "../src/components/assistant/kitsun/reference-motion.ts";
import { foxToolFrame, foxOutcome } from "../src/components/assistant/assistant-avatar-state.ts";
import { toolNames, applyActivityFrame, settleActivities } from "../src/lib/tool-activity.ts";
import type { FoxActivityState } from "../src/components/assistant/AssistantFoxMascot.tsx";

const rest=()=>createReferenceMotion().reset();
const isRest=(p:ReferencePose)=>Object.values(p).every(x=>x===0);
const run=(d:ReturnType<typeof createReferenceEvents>,cue:FoxActivityState,sec:number,fps=60)=>{
  let p=rest();
  for(let i=0;i<Math.round(sec*fps);i++) p=d.apply(rest(),cue,1/fps,true);
  return p;
};
test("opening acknowledges once, not when a task settles back to idle",()=>{
  const d=createReferenceEvents();
  assert.ok(isRest(d.apply(rest(),"idle",0,true)));
  assert.ok(run(d,"idle",.4).headYaw>.15);
  assert.ok(isRest(run(d,"idle",2)));
  run(d,"thinking",.4); assert.ok(isRest(run(d,"idle",.4)));
  d.suspend();assert.ok(isRest(run(d,"idle",.4)));
});
test("no terminal one-shot on a history mount, resume or reduced motion",()=>{
  for(const cue of ["success","error"] as const){
    const d=createReferenceEvents();
    assert.ok(isRest(run(d,cue,.5))); run(d,"thinking",.5);
    assert.ok(!isRest(run(d,cue,.5)));assert.ok(isRest(run(d,cue,2.4)));
    for(let i=0;i<8;i++)assert.ok(isRest(d.apply(rest(),cue,.04,false)));
    assert.ok(isRest(run(d,cue,.45)));
    run(d,"thinking",.35);d.suspend();assert.ok(isRest(run(d,cue,.35)));
  }
});
test("each activity has a distinct finite bounded multi-joint performance",()=>{
  const family=["listening","thinking","terminal","files","browser","search","workspace","subagent","speaking","success","error"] as const;
  const samples=new Set<string>();
  for (const cue of family) {
    const d=createReferenceEvents();run(d,"idle",3);
    const sequence:ReferencePose[]=[];
    for(let i=0;i<95;i++){
      const p=d.apply(rest(),cue,1/40,true);
      assert.ok(Object.values(p).every(n=>Number.isFinite(n)&&Math.abs(n)<=1));
      sequence.push(p);
    }
    assert.ok(Object.keys(rest()).filter(k=>sequence.some(p=>Math.abs(p[k as keyof ReferencePose])>.12)).length>=2,cue);
    samples.add(JSON.stringify(sequence));
  }
  assert.equal(samples.size,family.length);
});
test("state interruption preserves first visible pose, times agree at 30/60fps, and dropped frames do not catch up",()=>{
  const d=createReferenceEvents();
  const before=run(d,"browser",.7), after=d.apply(rest(),"files",0,true);
  assert.deepEqual(after,before);
  const a=createReferenceEvents(), b=createReferenceEvents();
  for (const cue of ["thinking","browser","error","idle"] as const){
    const x=run(a,cue,.6,30), y=run(b,cue,.6,60);
    for(const k of Object.keys(x) as (keyof ReferencePose)[])assert.ok(Math.abs(x[k]-y[k])<1e-8);
  }
  const a1=createReferenceEvents(), b1=createReferenceEvents();
  assert.deepEqual(a1.apply(rest(),"files",120,true),b1.apply(rest(),"files",.08,true));
});
test("all registered running tools take precedence over narration; no fake tool from an orphan receipt",()=>{
  assert.equal(new Set(toolNames).size,toolNames.length);
  assert.ok(toolNames.includes("engine_infer_json_type") && toolNames.includes("engine_check_contrast"));
  assert.deepEqual(foxToolFrame(applyActivityFrame([],'{"id":1,"tool":"debian_terminal","state":"complete"}')),{state:"thinking",detail:""});
  for(const tool of toolNames) {
    const incoming=applyActivityFrame([],JSON.stringify({id:1,state:"running",tool}));
    const pose=foxToolFrame(incoming,true).state;assert.ok(!["idle","thinking","speaking","success","error"].includes(pose),tool);
    const closed=applyActivityFrame(incoming,JSON.stringify({id:1,state:"complete",tool}));
    assert.equal(foxToolFrame(closed,true).state,"speaking");
    assert.equal(foxOutcome(closed),"success");
  }
});
test("no happy outcome for failed, unconfirmed or interrupted work",()=>{
  const running=applyActivityFrame([],'{"id":1,"tool":"debian_files","state":"running"}');
  assert.equal(foxOutcome(running),"error");
  assert.equal(foxOutcome(settleActivities(running,false)!),"error");
  assert.equal(foxOutcome(settleActivities(running,true)!),"idle");
  assert.equal(foxOutcome(applyActivityFrame(running,'{"id":1,"tool":"debian_files","state":"failed"}')),"error");
  for(const p of ["unavailable","error","expired"] as const)assert.equal(foxOutcome([],p),"error");
  assert.equal(foxOutcome([],"ready"),"success");
});
