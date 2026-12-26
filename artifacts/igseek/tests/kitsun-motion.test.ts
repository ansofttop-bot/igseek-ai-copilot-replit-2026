import { test } from "node:test";
import assert from "node:assert/strict";
import { Group } from "three";
import { createKitsunMotion } from "../src/components/assistant/kitsun/motion.ts";
import type {
  KitsunRig,
  KitsunState,
} from "../src/components/assistant/kitsun/types.ts";

function subject() {
  const keys = [
    "root",
    "head",
    "body",
    "face",
    "tail",
    "tailTip",
    "leftEar",
    "rightEar",
    "leftEye",
    "rightEye",
    "mouth",
  ] as const;
  const rig = Object.fromEntries(
    keys.map((key, i) => {
      const o = new Group();
      o.position.set(i / 19, -i / 13, i / 31);
      o.rotation.set(i / 109, -i / 83, i / 71);
      o.scale.set(1 + i / 37, 1 + i / 17, 1 + i / 47);
      return [key, o];
    }),
  ) as Required<KitsunRig>;
  const packed = () =>
    Object.values(rig).flatMap((n) => [
      ...n.position.toArray(),
      n.rotation.x,
      n.rotation.y,
      n.rotation.z,
      ...n.scale.toArray(),
    ]);
  const baseline = packed(),
    animator = createKitsunMotion(rig);
  function run(
    seconds: number,
    state: KitsunState = "idle",
    hz = 60,
    gesture = 0,
  ) {
    for (let n = 0; n < Math.round(seconds * hz); n++)
      animator.update(1 / hz, state, true, gesture);
  }
  return { rig, animator, packed, baseline, run };
}
function near(a: number, b: number, tolerance = 1e-8) {
  assert.ok(Math.abs(a - b) < tolerance, `expected ${a} ≈ ${b}`);
}

test("motion-off/reset restores every authored rest transform exactly across repeated cycles", () => {
  const a = subject();
  const all: KitsunState[] = [
    "listening",
    "thinking",
    "working",
    "search",
    "speaking",
    "success",
    "error",
    "idle",
  ];
  for (const s of all) {
    a.run(1, s);
    assert.notDeepEqual(a.packed(), a.baseline);
    a.animator.update(1, s, false);
    assert.deepEqual(a.packed(), a.baseline);
    a.animator.update(0.02, "success", false, 8);
    assert.deepEqual(a.packed(), a.baseline);
    a.animator.update(0.001, "success", true, 8);
    near(a.rig.root.position.y, 0); // don't replay old success or click
    a.animator.reset();
    assert.deepEqual(a.packed(), a.baseline);
  }
});
test("common samples at 24, 30 and 60fps agree across idle, blink, and state transitions", () => {
  const a = subject(),
    b = subject(),
    c = subject();
  for (const [seconds, state, gesture] of [
    [3, "idle", 0],
    [2, "listening", 0],
    [2, "working", 0],
    [1, "search", 0],
    [1, "speaking", 0],
    [0.5, "success", 1],
    [4, "idle", 1],
  ] as const) {
    a.run(seconds, state, 24, gesture);
    b.run(seconds, state, 30, gesture);
    c.run(seconds, state, 60, gesture);
    a.packed().forEach((v, i) => {
      near(v, b.packed()[i]);
      near(v, c.packed()[i]);
    });
  }
});
test("celebrates once on success transition only; manual reaction is once per token", () => {
  const a = subject();
  a.run(1, "success");
  near(a.rig.root.position.y, 0); // never celebrate history on mount
  a.run(0.5, "working");
  a.run(0.5, "success");
  assert.ok(a.rig.root.position.y > 0.03);
  a.run(4, "success");
  near(a.rig.root.position.y, 0);
  a.run(0.4, "success", 60, 1);
  assert.ok(a.rig.root.position.y > 0.015);
  a.run(2, "success", 60, 1);
  near(a.rig.root.position.y, 0);
  a.run(0.4, "success", 60, 2);
  assert.ok(a.rig.root.position.y > 0.015);
  a.run(0.5, "working", 60, 2);
  a.run(0.5, "success", 60, 2);
  assert.ok(a.rig.root.position.y > 0.03);
});
test("blinks with uneven intervals and independently twitches ears, without closing eyes at rest", () => {
  const a = subject(),
    l = a.rig.leftEye.scale.y,
    r = a.rig.rightEye.scale.y;
  const closedAt: number[] = [];
  let closed = false;
  let maxEarDifference = 0;
  const lz = a.rig.leftEar.rotation.z,
    rz = a.rig.rightEar.rotation.z;
  for (let n = 0; n < 60 * 24; n++) {
    a.animator.update(1 / 60, "idle", true);
    const eyeL = a.rig.leftEye.scale.y / l,
      eyeR = a.rig.rightEye.scale.y / r;
    near(eyeL, eyeR);
    assert.ok(eyeL > 0.05 && eyeL <= 1);
    if (!closed && eyeL < 0.2) closedAt.push(n / 60);
    closed = eyeL < 0.2;
    maxEarDifference = Math.max(
      maxEarDifference,
      Math.abs(
        a.rig.leftEar.rotation.z - lz - (a.rig.rightEar.rotation.z - rz),
      ),
    );
  }
  assert.ok(closedAt.length >= 4);
  assert.ok(
    new Set(closedAt.slice(1).map((t, i) => Math.round((t - closedAt[i]) * 10)))
      .size > 2,
  );
  assert.ok(maxEarDifference > 0.15);
  a.animator.reset();
  near(a.rig.leftEye.scale.y, l);
});
test("stalled clock cannot cause a large jump; nonfinite or negative frames are inert", () => {
  const a = subject(),
    b = subject();
  for (const t of [NaN, Infinity, -10, 0]) a.animator.update(t, "idle", true);
  assert.deepEqual(a.packed(), a.baseline);
  a.animator.update(140, "idle", true);
  b.animator.update(0.08, "idle", true);
  assert.deepEqual(a.packed(), b.packed());
});
test("listening inclines, thinking lifts its gaze, work focuses down and search scans both ways", () => {
  const listen = subject(),
    think = subject(),
    work = subject(),
    search = subject(),
    quiet = subject(),
    speaking = subject();
  listen.run(2, "listening");
  think.run(2, "thinking");
  work.run(2, "working");
  quiet.run(2, "error");
  assert.ok(listen.rig.head.rotation.z - think.rig.head.rotation.z > 0.13);
  assert.ok(work.rig.head.rotation.x - think.rig.head.rotation.x > 0.15);
  let min = Infinity,
    max = -Infinity,
    open = 0;
  const mouthScale = speaking.rig.mouth.scale.y;
  for (let t = 0; t < 420; t++) {
    search.animator.update(1 / 60, "search", true);
    const v = search.rig.head.rotation.y;
    min = Math.min(min, v);
    max = Math.max(max, v);
    speaking.animator.update(1 / 60, "speaking", true);
    open = Math.max(open, speaking.rig.mouth.scale.y / mouthScale);
  }
  assert.ok(max - min > 0.17);
  assert.ok(open > 1.12);
  near(quiet.rig.root.position.y, 0);
});
test("minimal optional rig works, and reduced motion discards events on zero-time frames", () => {
  const s = subject();
  const { tailTip: _tip, mouth: _mouth, ...minimal } = s.rig;
  const a = createKitsunMotion(minimal);
  a.update(0, "idle", true, 1);
  a.update(0, "success", true, 2);
  a.update(0, "success", false, 2);
  for (let i = 0; i < 30; i++) a.update(1 / 60, "success", true, 2);
  near(minimal.root.position.y, 0);
  a.reset();
  assert.deepEqual(s.packed(), s.baseline);
});
