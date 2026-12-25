import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FoxActivityState } from "./AssistantFoxMascot";

export type AvatarPose = "idle" | "thinking" | "working" | "speaking" | "error";

export function avatarPose(state: FoxActivityState): AvatarPose {
  switch (state) {
    case "idle": case "success": return "idle";
    case "thinking": case "listening": return "thinking";
    case "speaking": return "speaking"; // text output, not synthesized audio
    case "error": return "error";
    default: return "working";
  }
}

let preference: MediaQueryList | undefined;
const motionPreference = () => {
  if (typeof window !== "undefined" && !preference)
    preference = window.matchMedia?.("(prefers-reduced-motion: no-preference)");
  return preference;
};
const canMove = () => motionPreference()?.matches === true && document.visibilityState === "visible";
const staticOnServer = () => false;
function subscribe(changed: () => void) {
  const media = motionPreference();
  document.addEventListener("visibilitychange", changed);
  if (media?.addEventListener) media.addEventListener("change", changed);
  else media?.addListener?.(changed); // legacy Safari
  return () => {
    document.removeEventListener("visibilitychange", changed);
    if (media?.removeEventListener) media.removeEventListener("change", changed);
    else media?.removeListener?.(changed);
  };
}

/** No animation clock. Offscreen tabs and reduced-motion users get the still
 * brand mark. CSS also guards the very first frame before React handles events. */
export function useAvatarMotion() {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const documentCanMove = useSyncExternalStore(subscribe, canMove, staticOnServer);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver !== "function") return;
    let mounted = true;
    const observer = new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      if (mounted && entry) setInView(entry.isIntersecting && entry.intersectionRatio > 0);
    }, {threshold: [0, 0.01]});
    observer.observe(element);
    return () => { mounted = false; observer.disconnect(); };
  }, []);
  return {ref, motion: documentCanMove && inView};
}
