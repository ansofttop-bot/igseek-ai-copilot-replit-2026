import type { Group } from "three";
import type { KitsunRig, KitsunState } from "./types";

// Y is up, +Z is towards the viewer. Every pose is an offset from the sculpt,
// never from last frame: repeated changes of state cannot deform the fox.
const states: readonly KitsunState[] = [
  "idle",
  "listening",
  "thinking",
  "working",
  "search",
  "speaking",
  "success",
  "error",
];
const index: Record<KitsunState, number> = {
  idle: 0,
  listening: 1,
  thinking: 2,
  working: 3,
  search: 4,
  speaking: 5,
  success: 6,
  error: 7,
};
const { sin, cos, PI } = Math;
const tau = PI * 2;
const ease = (n: number) => {
  const t = Math.max(0, Math.min(1, n));
  return t * t * (3 - 2 * t);
};
// A short action with zero velocity at both ends, rather than a looping GIF.
function bell(t: number, duration: number) {
  if (t <= 0 || t >= duration) return 0;
  return sin((PI * t) / duration) ** 2;
}
function blink(t: number) {
  if (t < 0 || t > 0.233) return 0;
  if (t < 0.08) return ease(t / 0.08);
  return 1 - ease((t - 0.091) / 0.142);
}
const snap = (node: Group) => ({
  node,
  p: node.position.clone(),
  r: node.rotation.clone(),
  s: node.scale.clone(),
});

export function createKitsunMotion(rig: KitsunRig) {
  const root = snap(rig.root),
    body = snap(rig.body),
    head = snap(rig.head);
  const le = snap(rig.leftEar),
    re = snap(rig.rightEar),
    tail = snap(rig.tail);
  const tip = rig.tailTip && snap(rig.tailTip);
  const left = snap(rig.leftEye),
    right = snap(rig.rightEye),
    mouth = rig.mouth && snap(rig.mouth);
  const moving = [root, body, head, le, re, tail, tip, left, right, mouth];
  const weight = new Float64Array(states.length);
  let enabled = false;
  let t = 0,
    alive = 0,
    lastState: KitsunState | undefined,
    lastGesture: number | undefined;
  let successAt = -100,
    petAt = -100,
    nextBlink = 2.71,
    nextEar = 4.65;
  let blinkAt = -100,
    doubleBlink = false,
    earAt = -100,
    earSide = 1,
    earCount = 0;
  let blinkSeed = 2171,
    earSeed = 7231;
  function restore() {
    for (const n of moving)
      if (n) {
        n.node.position.copy(n.p);
        n.node.rotation.copy(n.r);
        n.node.scale.copy(n.s);
      }
  }
  function reset() {
    restore();
    enabled = false;
    t = 0;
    alive = 0;
    lastState = undefined;
    lastGesture = undefined;
    successAt = petAt = blinkAt = earAt = -100;
    nextBlink = 2.71;
    nextEar = 4.65;
    doubleBlink = false;
    earSide = 1;
    earCount = 0;
    blinkSeed = 2171;
    earSeed = 7231;
    weight.fill(0);
  }
  function update(
    dt: number,
    state: KitsunState,
    motion: boolean,
    gesture = 0,
  ) {
    if (!motion) {
      if (enabled) reset();
      // Record what happened while still. Don't 'celebrate' an old result on resume.
      lastState = state;
      lastGesture = gesture;
      return;
    }
    enabled = true;
    if (state === "error") successAt = -100;
    if (lastState !== undefined && lastState !== state && state === "success")
      successAt = t;
    if (lastGesture !== undefined && lastGesture !== gesture && gesture > 0)
      petAt = t;
    lastState = state;
    lastGesture = gesture;
    const dtSafe = Number.isFinite(dt) ? Math.min(0.08, Math.max(0, dt)) : 0;
    if (!dtSafe) return;
    t += dtSafe;
    alive = ease(t / 0.7);
    const k = -Math.expm1(-dtSafe * 7);
    const active = index[state];
    for (let i = 0; i < weight.length; ++i)
      weight[i] += ((active === i ? 1 : 0) - weight[i]) * k;
    const listening = weight[1],
      thinking = weight[2],
      work = weight[3],
      search = weight[4],
      talk = weight[5],
      error = weight[7];

    // Separate schedules keep irregular blinks, double blinks and individual ear
    // flicks from polling the frame rate, or from drifting into synchrony.
    if (t >= nextBlink) {
      blinkAt = nextBlink;
      blinkSeed = (Math.imul(blinkSeed, 1664525) + 1013904223) >>> 0;
      doubleBlink = (blinkSeed & 7) === 0;
      nextBlink += 2.45 + 3.65 * (blinkSeed / 4294967296);
    }
    if (t >= nextEar) {
      earAt = nextEar;
      earSeed = (Math.imul(earSeed, 1664525) + 1013904223) >>> 0;
      earSide = ++earCount % 3 === 1 ? 1 : -1;
      nextEar += 3.5 + 4.55 * (earSeed / 4294967296);
    }
    const shut = Math.max(
      blink(t - blinkAt),
      doubleBlink ? 0.91 * blink(t - blinkAt - 0.32) : 0,
    );
    const flickT = t - earAt;
    const flick =
      (bell(flickT, 0.16) - 0.4 * bell(flickT - 0.13, 0.22)) *
      (1 - 0.7 * error);
    const successT = t - successAt,
      touchT = t - petAt;
    const celebrate = state === "error" ? 0 : bell(successT, 1.15);
    const pet = bell(touchT, 0.81);
    const calm = 1 - 0.78 * error;
    const breath = (0.74 * sin(1.46 * t) + 0.26 * sin(1.13 * t + 0.4)) * alive;
    const slow = sin(0.91 * t + 0.35 * sin(0.26 * t));
    // Searching scans a short arc, then holds; working studies a close point;
    // listening cocks one ear; thinking looks up. These poses blend in place.
    const scan = Math.tanh(2.4 * sin(1.16 * t + 0.2));
    const glance = 0.65 * sin(0.42 * t + 0.38) + 0.35 * sin(0.79 * t + 0.12);
    const syllable =
      (0.56 * bell(t % 0.44, 0.29) + 0.44 * bell((t + 0.03) % 0.73, 0.35)) *
      (0.64 + 0.36 * cos(2.8 * t));
    const tailSwing =
      (0.095 + 0.04 * listening + 0.025 * work) * sin(t * 0.99 + 0.34 * slow) +
      0.028 * sin(1.62 * t + 0.44) +
      0.245 * celebrate * sin(8.7 * successT) +
      0.12 * pet * sin(7.5 * touchT);

    root.node.position.y = root.p.y + alive * (0.04 * celebrate + 0.018 * pet);
    root.node.rotation.z =
      root.r.z +
      alive * (0.073 * celebrate * sin(successT * 5.7) - 0.029 * pet);
    body.node.scale.y = body.s.y * (1 + 0.014 * breath + 0.012 * celebrate);
    body.node.scale.x = body.s.x * (1 - 0.0038 * breath - 0.004 * celebrate);
    head.node.position.y =
      head.p.y +
      0.008 * breath +
      alive * (0.012 * listening - 0.012 * work + 0.01 * celebrate);
    head.node.rotation.x =
      head.r.x +
      alive *
        (0.018 * slow * calm -
          0.07 * listening -
          0.084 * thinking +
          0.105 * work +
          0.052 * search +
          talk * (0.018 + 0.046 * syllable) +
          0.065 * error -
          0.05 * pet);
    head.node.rotation.y =
      head.r.y +
      alive *
        (0.056 * glance * calm -
          0.1 * thinking +
          0.041 * listening +
          0.11 * scan * search +
          0.042 * glance * work +
          0.06 * pet);
    head.node.rotation.z =
      head.r.z +
      alive *
        (0.027 * slow * calm +
          0.098 * listening -
          0.076 * thinking -
          0.038 * work +
          0.021 * scan * search +
          0.029 * error -
          0.15 * pet +
          0.047 * celebrate);
    le.node.rotation.z =
      le.r.z +
      alive *
        (-0.076 * listening -
          0.055 * thinking +
          0.062 * error -
          0.042 * pet +
          (earSide === 1 ? 0.194 * flick : -0.019 * flick));
    re.node.rotation.z =
      re.r.z +
      alive *
        (0.022 * listening -
          0.048 * thinking -
          0.062 * error +
          0.069 * pet -
          (earSide === -1 ? 0.186 * flick : -0.018 * flick));
    le.node.rotation.x =
      le.r.x +
      alive *
        (-0.075 * listening +
          0.036 * work +
          0.038 * error +
          0.023 * slow * calm);
    re.node.rotation.x =
      re.r.x +
      alive *
        (-0.095 * listening +
          0.045 * thinking +
          0.038 * error -
          0.017 * slow * calm);
    tail.node.rotation.y = tail.r.y + tailSwing * alive * calm;
    tail.node.rotation.z =
      tail.r.z +
      alive * (0.032 * sin(0.99 * t - 0.25) * calm + 0.046 * celebrate);
    if (tip) {
      tip.node.rotation.y =
        tip.r.y +
        alive *
          calm *
          (0.075 * sin(0.99 * t - 0.65) +
            0.095 * celebrate * sin(8.7 * successT - 0.46));
      tip.node.rotation.z =
        tip.r.z + alive * calm * 0.024 * sin(1.05 * t - 0.74);
    }
    const eyeHeight = 1 - alive * (0.944 * shut + 0.048 * error * (1 - shut));
    left.node.scale.y = left.s.y * eyeHeight;
    right.node.scale.y = right.s.y * eyeHeight;
    if (mouth) {
      mouth.node.scale.y = mouth.s.y * (1 + alive * talk * syllable * 0.3);
    }
  }
  reset();
  return { update, reset };
}
