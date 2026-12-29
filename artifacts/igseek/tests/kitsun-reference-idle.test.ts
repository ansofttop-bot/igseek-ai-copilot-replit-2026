import { test } from "node:test";
import assert from "node:assert/strict";
import { createReferenceIdle, IDLE_PHRASES } from "../src/components/assistant/kitsun/reference-idle.ts";
import { createReferenceMotion, type ReferencePose } from "../src/components/assistant/kitsun/reference-motion.ts";

function neutral(): ReferencePose { return createReferenceMotion().reset(); }
const zero=neutral();
function sequence(seed:number) {
  const troupe=createReferenceIdle(seed);
  const observed:{name:string;start:number;end:number}[]=[];
  let previous:string|null=null;
  for(let n=0;n<60*300 && observed.length<3*IDLE_PHRASES.length+1;n++) {
    const t=n/60;
    const current=troupe.sample({...zero},t);
    if(current && current!==previous) observed.push({name:current,start:t,end:t});
    if(current) observed[observed.length-1].end=t;
    previous=current;
  }
  return observed;
}

test("all seventeen authored mesh phrases are distinct, bounded, and start and end at the exact approved portrait",()=>{
  assert.equal(new Set(IDLE_PHRASES.map(s=>s.name)).size,17);
  const signatures = IDLE_PHRASES.map(phrase=>{
    const fingerprint:number[]=[];
    for(const u of [0,.001, .2,.4,.6,.8,.999,1]) {
      const pose={...zero}; phrase.play(pose,u);
      if(u===0||u===1) assert.ok(Object.values(pose).every(v=>v===0),phrase.name);
      for(const value of Object.values(pose)) {
        assert.ok(Number.isFinite(value)&&Math.abs(value)<=1,phrase.name);
        if(u===.001||u===.999) assert.ok(Math.abs(value)<.005,phrase.name);
      }
      fingerprint.push(...Object.values(pose).map(v=>Math.round(v*100)));
    }
    assert.ok(fingerprint.some(Math.abs),phrase.name);
    return fingerprint.join(",");
  });
  assert.equal(new Set(signatures).size,IDLE_PHRASES.length);
});

test("each visit has its own sequence; all seventeen play once per bag and never immediately repeat",()=>{
  for(const seed of [0,1,335,0xffffffff]) {
    const seen=sequence(seed);
    assert.ok(seen.length>=3*IDLE_PHRASES.length);
    for(let i=0;i<3*IDLE_PHRASES.length;i+=IDLE_PHRASES.length) assert.equal(new Set(seen.slice(i,i+IDLE_PHRASES.length).map(s=>s.name)).size,IDLE_PHRASES.length);
    for(let i=1;i<seen.length;i++) {
      assert.notEqual(seen[i].name,seen[i-1].name);
      assert.ok(seen[i].start-seen[i-1].end>=.77,"quiet interval between phrases");
    }
    assert.ok(seen[0].start>=.43 && seen[0].start<=.74,"a gesture starts promptly but not right at mount");
    assert.ok(IDLE_PHRASES.find(s=>s.name===seen[0].name)?.opening);
  }
  assert.notDeepEqual(sequence(0).map(s=>s.name), sequence(1).map(s=>s.name));
  assert.deepEqual(sequence(42), sequence(42));
});

test("switching away and back starts with a pause rather than replaying the initial sequence",()=>{
  const deck=createReferenceIdle(43);
  const plays=new Set<string>();
  for(let visit=0;visit<IDLE_PHRASES.length;visit++){
    deck.enter(); const p={...zero}; assert.equal(deck.sample(p,.1),null); assert.deepEqual(p,zero);
    // All first starts are in [.44,.72), and each first phrase lasts >1s.
    const name=deck.sample({...zero},1.4); assert.ok(name); plays.add(name);
  }
  assert.equal(plays.size,IDLE_PHRASES.length);
});

test("no pose or queued actions during reduced motion and active action poses are seed-independent",()=>{
  for(const seed of [10,99,1234]) {
    const a=createReferenceMotion(seed);
    for(let i=0;i<600;i++) a.update(1/30,"idle",true);
    for(let i=0;i<100;i++) assert.deepEqual(a.update(1/30,"idle",false),zero);
    assert.deepEqual(a.update(.08,"idle",true),zero);
  }
  for(const state of ["working","speaking","listening","search","thinking","success","error"] as const) {
    const a=createReferenceMotion(42), b=createReferenceMotion(43);
    for(let i=0;i<130;i++) assert.deepEqual(a.update(1/30,state,true),b.update(1/30,state,true));
  }
});

test("exactly five new idle-only opening phrases, all selectable and visibly articulated early",()=>{
  const opening=IDLE_PHRASES.filter(p=>p.opening);
  assert.equal(opening.length,5);
  const observed=new Set<string>();
  for(let seed=0;seed<44;seed++){
    const troupe=createReferenceIdle(seed*13792433);
    const p={...zero};const phrase=troupe.sample(p,.75);
    assert.ok(phrase && opening.some(s=>s.name===phrase));
    observed.add(phrase);
    const atOneAndHalf={...zero};troupe.sample(atOneAndHalf,1.5);
    assert.ok(Object.values(atOneAndHalf).some(v=>Math.abs(v)>.25),phrase);
  }
  assert.equal(observed.size,5);
  for(const phrase of opening){
    const axes = ["headTilt","headLift","bodyStretch","tailWag","leftBlink","rightBlink"] as const;
    const max = {headTilt:0,headLift:0,bodyStretch:0,tailWag:0,leftBlink:0,rightBlink:0};
    for(let i=0;i<=100;i++){
      const p={...zero};phrase.play(p,i/100);
      for(const axis of axes) max[axis]=Math.max(Math.abs(p[axis]),max[axis]);
    }
    assert.ok(Object.values(max).some(v=>v>=.60),phrase.name+" must be readable even on mobile");
  }
});
