import { useEffect } from "react";
import { keyboardBounds } from "../lib/keyboard-bounds";

const editor = "textarea, input:not([type]), input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=password],[type=number])";

/** Follow native keyboard frames, not a second, lagging CSS height animation. */
export function useKeyboardViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    let frame = 0;
    let tracking = false;
    let restingGap = 0;
    let layoutHeight = window.innerHeight;
    const clear = () => {
      delete root.dataset.igKeyboardOpen;
      root.style.removeProperty("--ig-keyboard-height");
      root.style.removeProperty("--ig-keyboard-top");
    };
    const sync = () => {
      frame = 0;
      const focus = document.activeElement;
      const editing = focus instanceof HTMLElement && (focus.matches(editor) || focus.isContentEditable);
      // Compare with the idle visual viewport (which can exclude browser chrome).
      // This follows the first keyboard frame instead of jumping 100px into its animation.
      if (layoutHeight !== window.innerHeight) {
        layoutHeight = window.innerHeight;
        restingGap = 0;
      }
      if (!editing && !tracking && viewport.scale === 1) {
        restingGap = Math.max(0, layoutHeight - viewport.height);
      }
      const bounds = keyboardBounds(layoutHeight, viewport.height, viewport.offsetTop, viewport.scale, editing, tracking, restingGap);
      if (bounds) {
        root.dataset.igKeyboardOpen = "";
        root.style.setProperty("--ig-keyboard-height", bounds.height + "px");
        root.style.setProperty("--ig-keyboard-top", bounds.top + "px");
      } else if (tracking) {
        clear();
      }
      tracking = !!bounds;
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync); };
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    sync();
    return () => {
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      cancelAnimationFrame(frame);
      clear();
    };
  }, []);
}
