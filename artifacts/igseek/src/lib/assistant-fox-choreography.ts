import { useEffect, useMemo, useRef, useState } from "react";
import type { FoxActivityState } from "../components/assistant/AssistantFoxMascot";
import { earsClip } from "./assistant-fox-ears.ts";
import { tailClip } from "./assistant-fox-tail.ts";

export type FoxGesture = "still" | "tail" | "ears" | "roll" | "breathe" | "peek" | "stretch";
type Accent = Exclude<FoxGesture, "still">;
type Phase = "idle" | "thinking" | "listening" | "speaking" | "success" | "error";
type Cue = readonly [restBeforeMs: number, gesture: Exclude<Accent, "roll">];

// A receipt selects a posture. The choreography only decorates it: it cannot
// set application state, infer progress, speak a status or finish a request.
function phaseFor(state: FoxActivityState): Phase {
  switch (state) {
    case "idle": return "idle";
    case "listening": return "listening";
    case "speaking": return "speaking"; // Real text deltas, not audible speech.
    case "success": return "success";
    case "error": return "error";
    case "thinking": case "terminal": case "files": case "browser":
    case "search": case "workspace": case "subagent": return "thinking";
  }
}

const duration: Readonly<Record<Accent, number>> = {
  tail: Math.max(tailClip(false).durationMs, tailClip(true).durationMs),
  ears: Math.max(earsClip(false).durationMs, earsClip(true).durationMs),
  breathe: 2480,
  peek: 1500,
  stretch: 2050,
  roll: 1080,
};

// Body language is quiet most of the time. A short introductory phrase is
// followed by spacious rests; the first accent is not repeated on a fixed beat.
const phrases: Readonly<Record<Exclude<Phase, "success" | "error">, {
  intro: Cue; cycle: readonly Cue[];
}>> = {
  idle: { intro: [2200, "tail"], cycle: [[7300, "ears"], [12400, "breathe"], [9700, "stretch"], [8700, "tail"], [11200, "peek"]] },
  thinking: { intro: [320, "breathe"], cycle: [[1000, "ears"], [2600, "tail"], [2300, "peek"], [3300, "breathe"], [1700, "ears"]] },
  listening: { intro: [150, "ears"], cycle: [[3400, "breathe"], [4800, "peek"], [7900, "ears"]] },
  speaking: { intro: [1300, "breathe"], cycle: [[4800, "tail"], [4900, "stretch"], [6900, "breathe"], [8200, "ears"]] },
};

type FoxFrame = Readonly<{ gesture: FoxGesture; sequence: number }>;
type Cancel = () => void;
// Never install a clock while not mounted. The caller's gate combines
// intersection, document visibility and the system reduced-motion preference.
type After = (ms: number, callback: () => void) => Cancel;
const after: After = (ms, callback) => {
  const id = setTimeout(callback, ms);
  return () => clearTimeout(id);
};

/** Pure scheduler; exactly one pending one-shot timer and no catch-up on resume. */
export function createFoxChoreographer(present: (frame: FoxFrame) => void, delay: After = after) {
  let phase: Phase | undefined;
  let enabled = false;
  let serial = 0;
  let epoch = 0;
  let cancel: Cancel | undefined;
  function cancelPhrase() {
    ++epoch; // An already queued callback must not re-arm after cancellation.
    cancel?.();
    cancel = undefined;
    enabled = false;
  }
  function show(gesture: FoxGesture) {
    present({ gesture, sequence: ++serial });
  }
  function enter(next: Phase, motion: boolean) {
    if (phase === next && enabled === motion) return;
    const previous = phase;
    cancelPhrase();
    phase = next;
    enabled = motion;
    const ownEpoch = epoch;
    const schedule = (ms: number, action: () => void) => {
      if (!enabled || epoch !== ownEpoch) return;
      cancel = delay(ms, () => {
        if (!enabled || epoch !== ownEpoch) return;
        cancel = undefined;
        action();
      });
    };
    if (!motion || next === "error") { show("still"); return; }
    if (next === "success") {
      // Only celebrate the edge once. Do not replay an old success by mounting
      // the header, changing tabs, toggling motion, or resuming from sleep.
      if (previous !== undefined && previous !== "success") {
        show("roll");
        schedule(duration.roll, () => show("still"));
      } else show("still");
      return;
    }
    show("still");
    const phrase = phrases[next];
    let step = 0;
    function play([pause, gesture]: Cue) {
      schedule(pause, () => {
        show(gesture);
        schedule(duration[gesture], () => {
          show("still");
          play(phrase.cycle[step++ % phrase.cycle.length]);
        });
      });
    }
    play(phrase.intro);
  }
  return {
    enter: (state: FoxActivityState, motion: boolean) => enter(phaseFor(state), motion),
    cancel: cancelPhrase,
  };
}

const STILL: FoxFrame = { gesture: "still", sequence: 0 };
/** Key only the aria-hidden artwork by sequence, never the menu trigger. */
export function useFoxChoreography(state: FoxActivityState, motion: boolean): FoxFrame {
  const phase = phaseFor(state);
  // Distinct identity for each visit suppresses stale pre-effect frames even
  // if motion is toggled off and back on in the same activity.
  const visit = useMemo(() => ({}), [phase, motion]);
  const visitRef = useRef(visit);
  const [presented, setPresented] = useState<{visit: object; frame: FoxFrame} | null>(null);
  const director = useRef<ReturnType<typeof createFoxChoreographer> | null>(null);
  if (!director.current)
    director.current = createFoxChoreographer(frame => setPresented({ visit: visitRef.current, frame }));
  // The concrete receipt name can change without restarting a waiting phrase.
  // The canonical state is used here so the dependencies describe the timeline exactly.
  useEffect(() => {
    visitRef.current = visit;
    const current = director.current!;
    current.enter(phase, motion);
    return current.cancel;
  }, [visit, phase, motion]);
  return motion && presented?.visit === visit ? presented.frame : STILL;
}
