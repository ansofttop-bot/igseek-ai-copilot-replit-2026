import { test } from "node:test";
import assert from "node:assert/strict";
import { createFoxChoreographer, type FoxGesture } from "../src/lib/assistant-fox-choreography.ts";
import { tailClip } from "../src/lib/assistant-fox-tail.ts";
import { earsClip } from "../src/lib/assistant-fox-ears.ts";

function rig() {
  let now = 0;
  let queued: { at:number; run:()=>void } | undefined;
  const frames: { at:number; gesture:FoxGesture; sequence:number }[] = [];
  const runner = createFoxChoreographer(frame => frames.push({ at:now, ...frame }), (ms,run) => {
    assert.equal(queued,undefined,"only one timer per mascot");
    assert.ok(ms > 0 && Number.isFinite(ms));
    const task = { at:now + ms, run };
    queued = task;
    return () => { if (queued === task) queued = undefined; };
  });
  const advance = (ms:number) => {
    const end = now + ms;
    while (queued && queued.at <= end) {
      const current = queued;
      queued = undefined;
      now = current.at;
      current.run();
    }
    now = end;
  };
  return { ...runner, frames, advance, pending:()=>queued,
    accents:()=>frames.filter(f => f.gesture !== "still").map(f=>f.gesture) };
}

test("idle tail reaches the end; rests separate all accents; no idle roll", () => {
  const x = rig();
  x.enter("idle",true);
  x.advance(2199); assert.deepEqual(x.accents(),[]);
  x.advance(1); assert.deepEqual(x.accents(),["tail"]);
  x.advance(tailClip(true).durationMs);
  assert.equal(x.frames.at(-1)?.gesture,"still");
  x.advance(7300); assert.deepEqual(x.accents(),["tail","ears"]);
  x.advance(120000);
  assert.ok(x.accents().includes("breathe"));
  assert.ok(x.accents().includes("peek"));
  assert.ok(x.accents().includes("stretch"));
  assert.ok(!x.accents().includes("roll"));
  assert.deepEqual(x.frames.map(i=>i.sequence),x.frames.map((_,i)=>i+1));
});

test("thinking and running tools share one continuous phrase, even during receipt churn", () => {
  const x = rig();
  x.enter("thinking",true);
  x.advance(300);
  for (const task of ["terminal","files","browser","search","workspace","subagent"] as const) x.enter(task,true);
  x.advance(20); assert.equal(x.frames.at(-1)?.gesture,"breathe");
  x.advance(2480); assert.equal(x.frames.at(-1)?.gesture,"still");
  x.advance(1000); assert.equal(x.frames.at(-1)?.gesture,"ears");
  x.advance(earsClip(true).durationMs + 2600);
  assert.equal(x.frames.at(-1)?.gesture,"tail");
  x.advance(60000); assert.ok(x.accents().includes("peek")); assert.ok(!x.accents().includes("roll"));
});

test("real success interrupts once and settles before the 2200ms receipt hold ends", () => {
  const x = rig();
  x.enter("speaking",true); x.advance(1300);
  const old = x.pending()!;
  x.enter("success",true); assert.equal(x.frames.at(-1)?.gesture,"roll");
  old.run(); x.enter("success",true); x.advance(1079);
  assert.equal(x.frames.at(-1)?.gesture,"roll");
  x.advance(1); assert.equal(x.frames.at(-1)?.gesture,"still");
  assert.equal(x.pending(),undefined);
  x.advance(2000); assert.deepEqual(x.accents(),["breathe","roll"]);
});

test("no celebrations from mount, stale success, hidden delivery, or preference changes", () => {
  const x = rig();
  x.enter("success",true); x.advance(10000); x.enter("success",false); x.enter("success",true);
  x.enter("thinking",false); x.enter("success",false); x.enter("success",true);
  assert.deepEqual(x.accents(),[]);
  x.enter("speaking",true); x.enter("success",true); x.enter("success",false);
  x.enter("success",true); x.advance(10000);
  assert.deepEqual(x.accents(),["roll"]);
});

test("error has no timer; unmount cancels queued callbacks; resume does not catch up", () => {
  const x = rig();
  x.enter("thinking",true); const queued = x.pending()!;
  x.enter("error",true); queued.run(); x.advance(60000);
  assert.deepEqual(x.accents(),[]); assert.equal(x.pending(),undefined);
  x.enter("idle",true); const beforePause=x.pending()!;
  x.enter("idle",false); x.advance(180000); beforePause.run(); assert.equal(x.pending(),undefined);
  x.enter("idle",true); x.advance(2199); assert.deepEqual(x.accents(),[]);
  const beforeUnmount=x.pending()!; x.cancel(); beforeUnmount.run();
  x.advance(60000); assert.deepEqual(x.accents(),[]); assert.equal(x.pending(),undefined);
});

test("listening, typing, motion-off and fast state changes do not leave orphan gestures", () => {
  const x = rig();
  x.enter("listening",true); x.advance(150); assert.equal(x.frames.at(-1)?.gesture,"ears");
  x.enter("speaking",true); assert.equal(x.frames.at(-1)?.gesture,"still");
  x.advance(1299); x.enter("browser",true); x.advance(319);
  x.enter("idle",false); x.advance(600000);
  assert.deepEqual(x.accents(),["ears"]); assert.equal(x.pending(),undefined);
});
