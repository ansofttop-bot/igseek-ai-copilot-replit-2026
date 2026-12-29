import { test } from "node:test";
import assert from "node:assert/strict";
import { createReferenceMotion, type ReferencePose } from "../src/components/assistant/kitsun/reference-motion.ts";
import type { KitsunState } from "../src/components/assistant/kitsun/types.ts";

const states = ["idle", "listening", "thinking", "working", "search", "speaking", "success", "error"] as const;
type Animator = ReturnType<typeof createReferenceMotion>;
function run(a: Animator, seconds: number, state: KitsunState = "idle", fps = 60, gesture = 0) {
  let pose = a.update(0, state, true, gesture);
  for (let frame = 0; frame < Math.round(seconds * fps); frame++) pose = a.update(1 / fps, state, true, gesture);
  return pose;
}
const isZero = (p: ReferencePose) => Object.values(p).every(v => v === 0);
function near(a: ReferencePose, b: ReferencePose, tolerance = 1e-8) {
  for (const k of Object.keys(a) as (keyof ReferencePose)[]) {
    assert.ok(Math.abs(a[k] - b[k]) < tolerance, `${k}: ${a[k]} ≈ ${b[k]}`);
  }
}
function bounds(p: ReferencePose) {
  for (const k of Object.keys(p) as (keyof ReferencePose)[]) {
    const v = p[k];
    const nonnegative = k === "leftBlink" || k === "rightBlink" || k === "mouth";
    assert.ok(Number.isFinite(v) && v >= (nonnegative ? 0 : -1) && v <= 1, `${k}: ${v}`);
  }
}
test("exact reference at mount, rest and reduced motion; no pose drift", () => {
  const a = createReferenceMotion();
  assert.ok(isZero(a.update(0, "idle", true)));
  assert.ok(isZero(run(a, 0.25)));
  for (const state of states) {
    run(a, 1, state);
    assert.ok(isZero(a.update(0, state, false, 1)));
    assert.ok(isZero(a.update(1, state, false, 12)));
    assert.ok(isZero(a.reset()));
  }
  assert.ok(isZero(a.update(0, "success", true, 1)));
  assert.equal(run(a, 0.65, "success", 60, 1).bodyLift, 0);
});

test("analytic timing agrees at 24, 30 and 60fps, including state and gesture transitions", () => {
  const a = createReferenceMotion(), b = createReferenceMotion(), c = createReferenceMotion();
  for (const [seconds, state, g] of [
    [2.5, "idle", 0], [1, "listening", 0], [1.5, "thinking", 0],
    [1, "search", 0], [1.5, "speaking", 0], [0.5, "success", 1],
    [2, "success", 1], [1, "error", 1], [0.5, "idle", 2], [4, "idle", 2],
  ] as const) {
    const x = run(a, seconds, state, 24, g);
    near(x, run(b, seconds, state, 30, g));
    near(x, run(c, seconds, state, 60, g));
  }
});

test("natural blinks, occasional double blink, independent ear flicks, glances, stretch and pauses", () => {
  const a = createReferenceMotion();
  let lastClosed = false, maxEar = 0, maxStretch = 0, minLook = 0, maxLook = 0, maxWag = 0, stillFrames = 0;
  const blinks: number[] = [];
  // Observe a full shuffled idle bag (now seventeen phrases), not an old
  // fixed 39-second loop. Keep the existing motion-strength assertions.
  for (let n = 0; n < 60 * 90; n++) {
    const p = a.update(1 / 60, "idle", true);
    bounds(p);
    const closed = p.leftBlink > 0.85;
    if (closed && !lastClosed) blinks.push(n / 60);
    lastClosed = closed;
    stillFrames += Number(isZero(p));
    maxEar = Math.max(maxEar, Math.abs(p.leftEarCurl - p.rightEarCurl));
    maxStretch = Math.max(maxStretch, p.bodyStretch);
    minLook = Math.min(minLook, p.eyeLookX);
    maxLook = Math.max(maxLook, p.eyeLookX);
    maxWag = Math.max(maxWag, Math.abs(p.tailWag));
  }
  assert.ok(blinks.length >= 10);
  const gaps = blinks.slice(1).map((t, i) => t - blinks[i]);
  assert.ok(gaps.some(t => t < 0.45), "double blink");
  assert.ok(gaps.some(t => t > 3.2), "natural pause");
  assert.ok(maxEar > 0.55);
  assert.ok(maxStretch > 0.22);
  assert.ok(minLook < -0.3 && maxLook > 0.3);
  assert.ok(maxWag > 0.25);
  assert.ok(stillFrames > 25, "idle includes unaltered reference intervals");
});

test("listening, thinking, working, search, speaking and error each have their own expression", () => {
  const listen = run(createReferenceMotion(), 1, "listening");
  const think = run(createReferenceMotion(), 1, "thinking");
  const work = run(createReferenceMotion(), 1, "working");
  const error = run(createReferenceMotion(), 1, "error");
  assert.ok(listen.headTilt > 0.35 && listen.leftEarCurl < -0.2 && listen.rightEarCurl > 0.2);
  assert.ok(think.eyeLookY > 0.35 && think.headYaw < -0.20);
  assert.ok(work.eyeLookY < -0.3 && work.headLift < -0.2);
  assert.ok(error.headLift < -0.20 && error.tailLift < 0 && error.smile < 0);
  assert.equal(error.bodyLift, 0);
  const search = createReferenceMotion(), speaking = createReferenceMotion();
  let min = Infinity, max = -Infinity, open = 0, silent = false;
  for (let n = 0; n < 60 * 7; n++) {
    const s = search.update(1 / 60, "search", true);
    min = Math.min(min, s.eyeLookX);
    max = Math.max(max, s.eyeLookX);
    const p = speaking.update(1 / 60, "speaking", true);
    open = Math.max(open, p.mouth);
    silent ||= n > 120 && p.mouth === 0;
  }
  assert.ok(min < -0.45 && max > 0.45);
  assert.ok(open > 0.35 && silent);
});

test("celebration finite and only after a real success transition; no replay on history mount", () => {
  const a = createReferenceMotion();
  assert.equal(run(a, 1.5, "success").bodyLift, 0);
  run(a, 0.5, "working");
  const result = run(a, 0.4, "success");
  assert.ok(result.bodyLift > 0.4 && result.smile > 0.2);
  assert.equal(run(a, 3, "success").bodyLift, 0);
  assert.equal(run(a, 3, "success").tailWag, 0);
  run(a, 0.5, "thinking");
  assert.ok(run(a, 0.4, "success").bodyLift > 0.4);
  assert.equal(run(a, 0.4, "error").bodyLift, 0);
});
test("four distinct playful reactions per changed tap, previous taps suppressed while paused", () => {
  const a = createReferenceMotion();
  run(a, 0.5, "success");
  const snapshots: ReferencePose[] = [];
  for (let i = 1; i <= 4; i++) {
    snapshots.push(run(a, 0.44, "success", 60, i));
    assert.ok(snapshots.at(-1)!.smile > 0.2);
    assert.equal(run(a, 2, "success", 60, i).bodyLift, 0);
    assert.equal(a.update(1 / 60, "success", true, i).tailWag, 0);
  }
  assert.ok(new Set(snapshots.map(p => [p.headTilt, p.leftBlink, p.rightBlink, p.bodyTilt].join(","))).size >= 4);
  assert.ok(isZero(a.update(0, "success", false, 99)));
  assert.ok(isZero(a.update(0, "success", true, 99)));
  assert.equal(run(a, 0.44, "success", 60, 99).bodyLift, 0);
  assert.ok(run(a, 0.44, "success", 60, 100).smile > 0.2);
});
test("transitions don't snap; long frame stalls clamped; bad frame times inert", () => {
  const a = createReferenceMotion(), b = createReferenceMotion();
  for (const dt of [0, -2, Infinity, NaN]) assert.ok(isZero(a.update(dt, "idle", true)));
  near(a.update(10_000, "idle", true), b.update(0.08, "idle", true));
  const listening = run(a, 1, "listening");
  near(a.update(0, "thinking", true), listening);
  const next = a.update(1 / 60, "thinking", true);
  assert.ok(Math.abs(next.headTilt - listening.headTilt) < 0.1);
  for (const state of states) {
    for (let i = 0; i < 250; i++) bounds(a.update(0.05, state, true, i % 30));
  }
  assert.ok(isZero(a.update(-1, "idle", false)));
});
