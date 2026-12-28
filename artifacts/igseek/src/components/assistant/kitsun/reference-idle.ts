import type { ReferencePose } from "./reference-motion.ts";

/**
 * Choreography for the approved portrait, using its articulated mesh (zero = the
 * source pixels). The ears and eyes can lead the head and the tail can settle
 * after the body; we never translate the whole image like a sticker.
 * Durations are seconds. Envelopes are sampled analytically at normalized
 * time, so pauses and small timing variation do not depend on frame rate.
 */
type Phrase = { name: string; seconds: number; play: (p: ReferencePose, u: number) => void };
const smooth = (v: number) => { const x = Math.min(1, Math.max(0, v)); return x*x*(3-2*x); };
const hold = (u: number, a: number, b: number, c: number, d: number) =>
  smooth((u-a)/(b-a))*(1-smooth((u-c)/(d-c)));
const arc = (u: number, a: number, b: number) =>
  u <= a || u >= b ? 0 : Math.sin(Math.PI * (u-a)/(b-a))**2;

/** One readable intention per phrase; all join exactly to rest. */
export const IDLE_PHRASES: readonly Phrase[] = [
  {name:"ear-echo", seconds:1.28, play(p,u) {
    // One twitch travels to the far ear; the second response is quieter.
    p.leftEarCurl = .72*arc(u,.03,.24)-.19*arc(u,.22,.46);
    p.rightEarCurl = -.52*arc(u,.47,.70)+.12*arc(u,.68,.94);
    p.eyeLookY = .16*arc(u,.12,.87);
  }},
  {name:"window-glance", seconds:2.08, play(p,u) {
    p.eyeLookX = -.62*hold(u,.01,.13,.57,.79);
    p.headYaw = -.42*hold(u,.12,.32,.62,.94);
    p.headTilt = -.17*arc(u,.11,.99);
    p.leftEarCurl = -.27*arc(u,.07,.63);
  }},
  {name:"follow-a-speck", seconds:2.32, play(p,u) {
    // Eyes lead, move a little higher, then pause before the head comes back.
    p.eyeLookX = .58*hold(u,.02,.28,.61,.90);
    p.eyeLookY = .36*hold(u,.17,.42,.58,.82);
    p.headYaw = .35*arc(u,.14,.97);
    p.headLift = .17*arc(u,.25,.99);
    p.rightEarCurl = .21*arc(u,.31,.89);
  }},
  {name:"tail-swish", seconds:1.87, play(p,u) {
    p.tailLift = .30*arc(u,.03,.79);
    p.tailWag = -.48*arc(u,.01,.36)+.63*arc(u,.24,.68)-.20*arc(u,.63,.98);
    p.bodyTilt = .043*arc(u,.27,.68);
  }},
  {name:"morning-stretch", seconds:2.50, play(p,u) {
    const reach=hold(u,.02,.36,.53,.88);
    p.bodyStretch = .38*reach-.08*arc(u,.76,.98);
    p.headLift = .30*reach; p.headStretch = .24*reach;
    p.tailLift = .30*arc(u,.18,.88);
    p.leftBlink = .40*reach; p.rightBlink = .38*reach;
    p.smile = .13*reach;
  }},
  {name:"slow-blink", seconds:1.48, play(p,u) {
    p.leftBlink = .95*hold(u,.04,.32,.46,.77);
    p.rightBlink = .94*hold(u,.05,.33,.47,.80);
    p.headLift = -.12*arc(u,.20,.97); p.smile=.15*arc(u,.22,.91);
  }},
  {name:"catch-a-scent", seconds:1.70, play(p,u) {
    const sniff=.58*arc(u,.08,.32)+.80*arc(u,.35,.64);
    p.headLift = .16*arc(u,.01,.93)+.16*sniff;
    p.headStretch = .15*sniff; p.breath=.10*sniff;
    p.mouth=.11*sniff; p.leftEarCurl=-.16*arc(u,.28,.91);
  }},
  {name:"comfortable-seat", seconds:2.18, play(p,u) {
    const settle=hold(u,.17,.44,.60,.99);
    p.bodyTilt = -.20*settle; p.bodyStretch=-.19*arc(u,.28,.89);
    p.headTilt = .18*arc(u,.14,.91); // counterbalances the planted body
    p.tailWag = .35*arc(u,.03,.49)-.13*arc(u,.52,.91);
    p.tailLift = -.19*settle;
  }},
  {name:"hear-something", seconds:1.86, play(p,u) {
    p.rightEarCurl=.68*hold(u,.02,.17,.43,.70);
    p.leftEarCurl=-.26*arc(u,.15,.78);
    p.headTilt=.42*hold(u,.15,.39,.59,.97);
    p.eyeLookX=.22*arc(u,.09,.85);
  }},
  {name:"sleepy-nod", seconds:2.34, play(p,u) {
    const dip=hold(u,.04,.44,.55,.83);
    p.headLift=-.27*dip+.06*arc(u,.78,.99);
    p.leftBlink=.65*dip; p.rightBlink=.63*dip;
    p.bodyStretch=-.13*dip;
    p.leftEarCurl=.17*arc(u,.42,.92);
  }},
  {name:"tail-tuck", seconds:2.04, play(p,u) {
    p.tailWag=.46*hold(u,.02,.42,.59,.90);
    p.tailLift=.37*arc(u,.09,.97);
    p.eyeLookX=.25*arc(u,.04,.65); p.eyeLookY=-.26*arc(u,.06,.71);
    p.headTilt=.16*arc(u,.19,.82);
  }},
  {name:"quiet-exhale", seconds:2.20, play(p,u) {
    const inhale=arc(u,.03,.42), release=arc(u,.35,.99);
    p.breath=.33*inhale-.12*release;
    p.headLift=.11*inhale-.14*release;
    p.leftEarCurl=.18*release; p.rightEarCurl=-.12*release;
    p.smile=.23*release; p.mouth=.10*arc(u,.40,.73);
  }},
];

/** Small per-mount shuffle bag. Never repeat until the repertoire is exhausted,
 * including at a bag boundary. Do not schedule background timers or renders. */
export function createReferenceIdle(seed: number) {
  let bits = seed >>> 0;
  let previous = -1;
  let deck: number[] = [];
  let active: {index:number; start:number; duration:number} | undefined;
  function random() {
    // Seeded specifically to make choreography reproducible in visual tests.
    bits=(Math.imul(bits,1664525)+1013904223)>>>0;
    return bits / 4294967296;
  }
  function next() {
    if (!deck.length) {
      deck=IDLE_PHRASES.map((_,i)=>i);
      for(let i=deck.length-1;i>0;i--) {
        const j=Math.floor(random()*(i+1)); [deck[i],deck[j]]=[deck[j],deck[i]];
      }
      const last=deck.length-1;
      if(deck[last]===previous) [deck[0],deck[last]]=[deck[last],deck[0]];
    }
    previous=deck.pop()!;
    return previous;
  }
  function schedule(start:number) {
    const index=next();
    return {index,start,duration:IDLE_PHRASES[index].seconds*(.91+.18*random())};
  }
  return {
    /** Entering idle again resets its clock, but not the repertoire. */
    enter() { active=undefined; },
    sample(p:ReferencePose, age:number) {
      if(!active) active=schedule(.67+.65*random());
      while(age>=active.start+active.duration) {
        const end=active.start+active.duration;
        active=schedule(end+.78+1.23*random());
      }
      if(age<=active.start) return null;
      const phrase=IDLE_PHRASES[active.index];
      phrase.play(p,(age-active.start)/active.duration);
      return phrase.name;
    },
  };
}
