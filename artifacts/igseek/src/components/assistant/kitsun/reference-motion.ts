import type { KitsunState } from "./types";

/**
 * Additive, dimensionless controls for the portrait deformation rig.
 * Every zero means the *unaltered reference*, not an approximation of it.
 * Signed channels [-1, 1] are interpreted by the local region of the mesh:
 * lift/lookY positive is up; lookX/yaw positive is right. Blink is [0, 1]
 * (fully open/closed) and mouth opens positively. Do not accumulate these
 * offsets into the previous vertex positions.
 */
export interface ReferencePose {
  headYaw: number;
  headTilt: number;
  headLift: number;
  headStretch: number;
  leftEarCurl: number;
  rightEarCurl: number;
  leftBlink: number;
  rightBlink: number;
  eyeLookX: number;
  eyeLookY: number;
  breath: number;
  tailWag: number;
  tailLift: number;
  mouth: number;
  smile: number;
  bodyLift: number;
  bodyStretch: number;
  bodyTilt: number;
}

const rest = (): ReferencePose => ({
  headYaw: 0, headTilt: 0, headLift: 0, headStretch: 0,
  leftEarCurl: 0, rightEarCurl: 0, leftBlink: 0, rightBlink: 0,
  eyeLookX: 0, eyeLookY: 0, breath: 0, tailWag: 0, tailLift: 0,
  mouth: 0, smile: 0, bodyLift: 0, bodyStretch: 0, bodyTilt: 0,
});

const keys = Object.keys(rest()) as (keyof ReferencePose)[];
const PI = Math.PI;
const tau = PI * 2;
const clamp = (v: number, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, v));
function ease(x: number) {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}
/** Both ends have zero velocity, so an action joins a still pose smoothly. */
function bell(t: number, length: number) {
  return t <= 0 || t >= length ? 0 : Math.sin(PI * (t / length)) ** 2;
}
function blink(t: number, length = 0.23) {
  if (t <= 0 || t >= length) return 0;
  const phase = t / length;
  if (phase < 0.34) return ease(phase / 0.34);
  if (phase < 0.43) return 1;
  return 1 - ease((phase - 0.43) / 0.57);
}
function maximumBlink(t: number, starts: readonly number[]) {
  let result = 0;
  for (const at of starts) result = Math.max(result, blink(t - at));
  return result;
}
function blend(a: ReferencePose, b: ReferencePose, alpha: number) {
  const p = rest();
  for (const key of keys) p[key] = a[key] + (b[key] - a[key]) * alpha;
  return p;
}
function signedPulse(t: number, length: number, cycles = 1) {
  return bell(t, length) * Math.sin(tau * cycles * t / length);
}

// Resting character is deliberately not in perpetual motion. Short
// independently timed expressions leave room for the original portrait.
function idleExpression(age: number): ReferencePose {
  const p = rest();
  const t = age % 39.2;
  const sideLook = bell(t - 11.4, 3.4);
  const lookOther = bell(t - 27.1, 3.1);
  const curious = bell(t - 6.30, 2.3);
  const stretch = bell(t - 19.1, 2.8);
  const settle = bell(t - 22.0, 1.2);
  const earLeft = bell(t - 3.9, 0.24) - 0.3 * bell(t - 4.12, 0.22);
  const earRight = bell(t - 8.8, 0.27) - 0.3 * bell(t - 9.02, 0.22);
  const laterEar = bell(t - 31.7, 0.27);
  const wag = signedPulse(t - 1.8, 1.8, 1.25)
    + 0.65 * signedPulse(t - 16.3, 2.0, 1.45)
    + 0.45 * signedPulse(t - 33.2, 1.7);
  p.headYaw = 0.32 * sideLook - 0.28 * lookOther;
  p.headTilt = 0.28 * curious - 0.10 * sideLook + 0.16 * stretch;
  p.headLift = 0.12 * curious + 0.30 * stretch - 0.13 * settle;
  p.headStretch = 0.26 * stretch;
  p.eyeLookX = 0.4 * sideLook - 0.40 * lookOther;
  p.eyeLookY = 0.12 * curious - 0.07 * stretch;
  p.leftEarCurl = 0.62 * earLeft - 0.11 * curious + 0.14 * stretch;
  p.rightEarCurl = -0.62 * earRight + 0.48 * laterEar + 0.24 * curious + 0.12 * stretch;
  // A lazy, brief expression in addition to the irregular natural blinks.
  p.leftBlink = 0.42 * stretch + 0.12 * settle;
  p.rightBlink = 0.39 * stretch + 0.12 * settle;
  p.tailWag = 0.45 * wag;
  p.tailLift = 0.22 * stretch + 0.16 * bell(t - 16.0, 2.0);
  p.bodyStretch = 0.26 * stretch - 0.12 * settle;
  p.bodyLift = 0.10 * stretch;
  p.smile = 0.18 * curious;
  p.mouth = 0.17 * bell(t - 20.25, 0.8);
  return p;
}

/** State expression, separate from natural blink, breathing and one-shot events. */
function expression(state: KitsunState, age: number): ReferencePose {
  if (state === "idle") return idleExpression(age);
  const p = rest();
  switch (state) {
    case "listening": {
      const attentive = bell(age % 5.2, 1.55);
      p.headTilt = 0.36 + 0.21 * attentive;
      p.headLift = 0.20 + 0.1 * attentive;
      p.headYaw = -0.10;
      p.leftEarCurl = -0.25 - 0.22 * attentive;
      p.rightEarCurl = 0.19 + 0.25 * attentive;
      p.eyeLookY = 0.10;
      p.eyeLookX = 0.10 * attentive;
      p.tailLift = 0.18;
      p.tailWag = 0.23 * signedPulse(age % 4.9, 1.50);
      p.smile = 0.14;
      break;
    }
    case "thinking": {
      const glance = bell((age + 0.6) % 6.0, 3.5);
      const reconsider = bell((age + 2.1) % 7.8, 1.6);
      p.eyeLookY = 0.29 + 0.22 * glance;
      p.eyeLookX = -0.12 - 0.27 * glance;
      p.headLift = 0.20 + 0.10 * glance;
      p.headYaw = -0.20 - 0.10 * glance;
      p.headTilt = -0.27 + 0.15 * reconsider;
      p.leftEarCurl = 0.12 + 0.24 * reconsider;
      p.rightEarCurl = 0.18;
      p.tailWag = -0.09 * glance;
      p.smile = 0.06;
      break;
    }
    case "working": {
      const nod = bell(age % 4.7 - 0.7, 0.74);
      const ear = bell(age % 6.2 - 1.4, 0.24);
      p.headLift = -0.27 - 0.14 * nod;
      p.headYaw = 0.13 + 0.09 * Math.sin(age * 0.85);
      p.headTilt = -0.12;
      p.headStretch = -0.09;
      p.eyeLookY = -0.31;
      p.eyeLookX = 0.12;
      p.leftEarCurl = 0.12 + 0.22 * ear;
      p.rightEarCurl = -0.16;
      p.tailWag = 0.15 * signedPulse(age % 5.5, 1.2);
      p.tailLift = -0.08;
      break;
    }
    case "search": {
      // Read forward, hold on a finding, then travel gently back across it.
      const scan = Math.tanh(2.15 * Math.sin(age * 1.22));
      p.headYaw = 0.35 * scan;
      p.eyeLookX = 0.56 * scan;
      p.eyeLookY = -0.15 + 0.07 * Math.cos(age * 0.81);
      p.headLift = -0.09;
      p.headTilt = 0.14 * scan;
      p.leftEarCurl = -0.16 * scan;
      p.rightEarCurl = 0.19 * scan;
      p.tailWag = 0.15 * signedPulse(age % 5.6, 1.7);
      break;
    }
    case "speaking": {
      const syllable = 0.7 * bell(age % 0.43, 0.26)
        + 0.3 * bell((age + 0.095) % 0.71, 0.37);
      const phrase = bell(age % 2.35 + 0.19, 1.90);
      const nod = bell(age % 2.35 - 0.3, 0.85);
      p.mouth = 0.52 * syllable * phrase;
      p.smile = 0.15 + 0.09 * phrase;
      p.headLift = 0.03 + 0.10 * nod;
      p.headTilt = 0.07 * Math.sin(age * 1.9);
      p.headYaw = 0.06 * Math.sin(age * 0.9);
      p.headStretch = 0.045 * syllable * phrase;
      p.tailWag = 0.19 * signedPulse(age % 4.15, 1.4);
      p.rightEarCurl = -0.10 * nod;
      break;
    }
    case "error": {
      // Concern, not a frantic "error animation"; she calmly waits.
      p.headLift = -0.29;
      p.headTilt = 0.15;
      p.eyeLookY = -0.24;
      p.headStretch = -0.07;
      p.leftEarCurl = 0.23;
      p.rightEarCurl = -0.23;
      p.tailLift = -0.18;
      p.smile = -0.12;
      p.bodyStretch = -0.10;
      break;
    }
    case "success":
      // A real success transition celebrates exactly once (below).
      break;
  }
  return p;
}

const blinkSchedule = [
  2.68, 6.3, 10.1, 10.43, 14.5, 18.39, 23.97, 27.35,
  31.61, 31.97, 36.23,
] as const;
const ambientPeriod = 39.2;

function addAmbient(p: ReferencePose, t: number, state: KitsunState) {
  const phase = t % ambientPeriod;
  const open = maximumBlink(phase, blinkSchedule);
  const calm = state === "error" ? 0.58 : 1;
  // Slightly offset closure gives softly asynchronous lids, not a wink.
  p.leftBlink = Math.max(p.leftBlink, open);
  p.rightBlink = Math.max(p.rightBlink, maximumBlink(phase - 0.012, blinkSchedule));
  // Local chest/ruff expansion with a pause between breaths.
  const breathing = 0.27 * bell(t % 4.55 - 0.38, 3.6) * calm;
  p.breath += breathing;
  p.headLift += 0.037 * breathing;
}

function addSuccess(p: ReferencePose, t: number) {
  const joy = bell(t, 1.6);
  p.bodyLift += 0.48 * bell(t - 0.08, 0.66) + 0.17 * bell(t - 0.77, 0.50);
  p.bodyTilt += 0.31 * signedPulse(t, 1.5, 0.85);
  p.bodyStretch += 0.20 * joy;
  p.headLift += 0.27 * joy;
  p.headTilt += 0.23 * joy;
  p.leftEarCurl -= 0.32 * joy;
  p.rightEarCurl += 0.29 * joy;
  p.tailWag += 0.82 * signedPulse(t, 1.60, 2.45);
  p.tailLift += 0.42 * joy;
  p.smile += 0.55 * joy;
  p.mouth += 0.10 * bell(t - 0.2, 0.50);
  p.leftBlink = Math.max(p.leftBlink, blink(t - 0.34), 0.8 * blink(t - 1.07));
  p.rightBlink = Math.max(p.rightBlink, blink(t - 0.35), 0.8 * blink(t - 1.08));
}
function addPet(p: ReferencePose, t: number, variant: number) {
  const touch = bell(t, 1.21);
  const wag = signedPulse(t, 1.3, 1.65);
  p.smile += 0.34 * touch;
  p.bodyLift += 0.20 * bell(t - 0.06, 0.58);
  p.headLift += 0.17 * touch;
  p.tailLift += 0.27 * touch;
  p.tailWag += 0.36 * wag;
  if (variant === 0) {
    p.headTilt += 0.55 * touch;
    p.leftEarCurl += 0.40 * bell(t - 0.1, 0.33);
    p.rightEarCurl -= 0.31 * touch;
  } else if (variant === 1) {
    p.headTilt -= 0.41 * touch;
    p.headYaw += 0.21 * touch;
    p.rightBlink = Math.max(p.rightBlink, 0.94 * blink(t - 0.27, 0.37));
  } else if (variant === 2) {
    p.headLift -= 0.31 * bell(t, 0.6);
    p.leftBlink = Math.max(p.leftBlink, blink(t - 0.16));
    p.rightBlink = Math.max(p.rightBlink, blink(t - 0.17));
    p.leftEarCurl -= 0.36 * touch;
    p.rightEarCurl += 0.36 * touch;
  } else {
    p.bodyTilt += 0.23 * signedPulse(t, 1.21);
    p.headTilt += 0.25 * touch;
    p.tailWag += 0.24 * wag;
    p.leftEarCurl += 0.24 * bell(t - 0.12, 0.24);
    p.rightEarCurl -= 0.24 * bell(t - 0.43, 0.24);
  }
}
function normalize(p: ReferencePose) {
  for (const key of keys) {
    const v = p[key];
    const nonnegative = key === "leftBlink" || key === "rightBlink" || key === "mouth";
    p[key] = clamp(v, nonnegative ? 0 : -1, 1);
  }
  return p;
}

const validGesture = (x: number) => Number.isFinite(x) ? Math.max(0, Math.trunc(x)) : 0;

/**
 * Time is active playback time, in seconds. Long frame stalls never catch up by
 * jumping a gesture. An unchanged state cannot retrigger celebration; pausing
 * remembers the latest state/gesture and resets to the exact reference.
 */
export function createReferenceMotion() {
  let enabled = false;
  let t = 0;
  let age = 0;
  let previousState: KitsunState | undefined;
  let previousGesture: number | undefined;
  let fromExpression = rest();
  let activeExpression = rest();
  let lastPose = rest();
  let successAt = -Infinity;
  let petAt = -Infinity;
  let petVariant = 0;

  function reset(): ReferencePose {
    enabled = false;
    t = age = 0;
    previousState = previousGesture = undefined;
    fromExpression = activeExpression = lastPose = rest();
    successAt = petAt = -Infinity;
    petVariant = 0;
    return rest();
  }

  function update(dt: number, state: KitsunState, motion: boolean, gesture = 0): ReferencePose {
    const g = validGesture(gesture);
    if (!motion) {
      reset();
      previousState = state;
      previousGesture = g;
      return rest();
    }
    const first = !enabled;
    enabled = true;
    if (first) {
      // History and gestures seen while paused are not new events.
      previousState = state;
      previousGesture = g;
    } else {
      if (state !== previousState) {
        fromExpression = activeExpression;
        age = 0;
        successAt = state === "success" ? t : -Infinity;
      }
      if (g > 0 && g !== previousGesture) {
        petAt = t;
        petVariant = (g - 1) % 4;
      }
    }
    previousState = state;
    previousGesture = g;
    const step = Number.isFinite(dt) ? clamp(dt, 0, 0.08) : 0;
    if (step === 0) return { ...lastPose };
    t += step;
    age += step;

    // Crossfade state posture (not blink timing) from the exact previous
    // expression. Analytic blending gives the same answer across frame rates.
    activeExpression = blend(fromExpression, expression(state, age), ease(age / 0.36));
    const p = { ...activeExpression };
    addAmbient(p, t, state);
    if (state === "success" && t - successAt < 1.6) addSuccess(p, t - successAt);
    if (t - petAt < 1.3) addPet(p, t - petAt, petVariant);
    lastPose = normalize(p);
    return { ...lastPose };
  }

  return { update, reset };
}
