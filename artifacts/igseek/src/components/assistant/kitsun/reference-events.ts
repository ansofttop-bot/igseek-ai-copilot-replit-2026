import type { FoxActivityState } from "../AssistantFoxMascot";
import type { ReferencePose } from "./reference-motion";

// Local joint accents on top of the original portrait rig. The canvas remains a
// single draw: no alternative artwork, CSS layout animation, or new timer.
type Joint = "eyeLookX" | "eyeLookY" | "leftEarCurl" | "rightEarCurl" | "headTilt" | "headYaw" | "headLift" | "bodyStretch" | "smile" | "tailLift" | "tailWag";
type Beat = readonly [Joint, start: number, duration: number, amplitude: number];
type Score = { readonly repeat?: number; readonly beats: readonly Beat[] };
const scores: Record<Exclude<FoxActivityState, "idle"> | "hello", Score> = {
  // Look at the visitor, lift the nearer ear, then let the tail follow.
  hello: {beats: [["eyeLookX",0,.66,.28],["headYaw",.06,1.12,.36],["leftEarCurl",.13,.53,-.42],["rightEarCurl",.24,.57,.29],["tailLift",.25,1.18,.34],["tailWag",.48,.91,.38],["smile",.20,1.28,.19]]},
  listening: {repeat:5.7, beats:[["rightEarCurl",0,.79,.37],["leftEarCurl",.17,1.05,-.28],["headYaw",.24,1.19,.25]]},
  thinking: {repeat:7.6, beats:[["eyeLookX",0,1.35,-.32],["eyeLookY",.14,1.15,.18],["headTilt",.32,1.55,-.23],["rightEarCurl",1.17,.43,.28]]},
  // Terminal: two short, low glances as if following successive lines.
  terminal: {repeat:5.5, beats:[["eyeLookY",0,.60,-.33],["headLift",.13,.64,-.20],["eyeLookX",.69,.55,.31],["headLift",.83,.56,-.17],["leftEarCurl",1.24,.35,.27]]},
  // Files: trace down a page, turn, then lift the eyes to the other side.
  files: {repeat:7.1, beats:[["eyeLookX",0,1.2,-.44],["headYaw",.12,1.38,-.22],["eyeLookY",.43,1.4,-.23],["eyeLookX",1.55,.86,.35],["rightEarCurl",1.7,.54,.24]]},
  // Browser: gaze leads a wider glance before the shoulders settle.
  browser: {repeat:6.4, beats:[["eyeLookX",0,1.33,.51],["headYaw",.17,1.47,.36],["eyeLookY",.37,.93,.21],["headTilt",.62,1.14,.20]]},
  search: {repeat:8.1, beats:[["rightEarCurl",0,.55,-.40],["leftEarCurl",.21,.66,.31],["headLift",.27,.85,.19],["tailLift",.70,1.37,.21]]},
  workspace: {repeat:6.7, beats:[["eyeLookY",0,1.12,-.22],["headTilt",.18,1.21,.33],["bodyStretch",.60,.94,.18],["tailWag",1.04,.93,-.25]]},
  // Two independent ears orient to opposite sides, rather than a second spin.
  subagent: {repeat:6.9, beats:[["leftEarCurl",0,.62,-.51],["headYaw",.14,.89,-.29],["rightEarCurl",.76,.73,.47],["eyeLookX",.78,1.05,.37],["headYaw",.95,.99,.33]]},
  speaking: {repeat:6.2, beats:[["bodyStretch",0,1.24,.16],["tailLift",.18,1.70,.29],["headTilt",.65,.83,.18]]},
  success: {beats:[["headLift",.06,.53,.20],["tailWag",.46,.86,-.25],["headTilt",.94,.55,.21]]},
  error: {beats:[["rightEarCurl",0,.83,-.37],["headYaw",.13,1.04,-.22],["eyeLookY",.22,.91,-.21],["headLift",1.08,.88,.15]]},
};

function envelope(t:number, start:number, duration:number) {
  const x = (t-start)/duration;
  return x<=0 || x>=1 ? 0 : Math.sin(Math.PI*x)**2;
}

type Offset = Partial<Record<Joint, number>>;
const quiet: Offset = Object.freeze({});
const clamp = (x:number) => Math.max(-1,Math.min(1,x));

/** Scores advance only on frames the existing renderer actually paints.
 * Receipt identity/states never depend on decoration. Entering idle after a
 * task does not replay hello. Neither does returning from a background tab.
 */
export function createReferenceEvents() {
  let previous: FoxActivityState | undefined, age=0, seen=false;
  let score: Score | undefined, offset: Offset={}, carry:Offset={};
  function suspend() {
    previous=undefined;score=undefined;age=0;offset={};carry={};
  }
  function apply(p:ReferencePose, cue:FoxActivityState | undefined, dt:number, allow:boolean) {
    if (!allow || !cue) { if(previous!==undefined)suspend(); return p; }
    if (previous!==cue) {
      // No new terminal outcome was observed if it was already on screen on mount/resume.
      score = cue==="idle" ? (!seen?scores.hello:undefined)
        : !previous && (cue==="success" || cue==="error") ? undefined : scores[cue];
      carry=offset; offset={}; age=0; previous=cue; seen=true;
    }
    age+=Number.isFinite(dt)?Math.min(.08, Math.max(0,dt)):0;
    const fade=Math.max(0,1-age/.23)**2;
    if (!score && !fade) {carry=offset=quiet; return p;}
    // A one-shot can release its score after it ends; no recurring timer is needed.
    if(score && !score.repeat && age>2.2){score=undefined;offset={};return p;}
    const t=score?.repeat ? age%score.repeat : age;
    const next:Offset={};
    if(fade) for(const key in carry) {
      const joint=key as Joint; next[joint]=carry[joint]!*fade;
    }
    for (const [joint,start,length,amount] of score?.beats??[]) {
      const amountNow=amount*envelope(t,start,length);
      if(amountNow)next[joint]=(next[joint]??0)+amountNow;
    }
    for (const key in next) {
      const joint=key as Joint;
      p[joint]=clamp(p[joint]+next[joint]!);
    }
    offset=next;
    return p;
  }
  return {apply, suspend};
}
