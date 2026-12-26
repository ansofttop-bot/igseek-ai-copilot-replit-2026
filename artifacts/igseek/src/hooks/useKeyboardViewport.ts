import { useEffect } from "react";
import { keyboardBounds, keyboardCompactness } from "../lib/keyboard-bounds";

const editor = "textarea, input:not([type]), input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=password],[type=number])";

/** Follow native keyboard frames, not a second, lagging CSS height animation. */
export function useKeyboardViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    const root = document.documentElement;
    if (!viewport) {
      // Resize-content browsers already resize 100dvh. Older WebViews without
      // either API still report the resized layout height through innerHeight.
      if (window.CSS?.supports?.("height", "100dvh")) return;
      const resize = () => {
        if (window.innerHeight > 0) root.style.setProperty("--ig-keyboard-height", window.innerHeight + "px");
      };
      resize();
      window.addEventListener("resize", resize);
      return () => { window.removeEventListener("resize", resize); root.style.removeProperty("--ig-keyboard-height"); };
    }

    let frame = 0;
    let tracking = false;
    let restingGap = 0;
    let width = window.innerWidth;
    // Rotation can move browser chrome while the keyboard is already open.
    // Keep the last known idle gap until the new orientation has a true rest sample.
    let rotatedWhileTracking = false;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const cancelSettle = () => {
      if (settleTimer !== null) clearTimeout(settleTimer);
      settleTimer = null;
    };
    let lastHeight = -1, lastTop = -1, lastCompact = -1;
    const clear = () => {
      delete root.dataset.igKeyboardOpen;
      root.style.removeProperty("--ig-keyboard-height");
      root.style.removeProperty("--ig-keyboard-top");
      root.style.removeProperty("--ig-ime-compact");
      lastHeight = lastTop = lastCompact = -1;
      tracking = false;
      rotatedWhileTracking = false;
      cancelSettle();
    };

    const sync = () => {
      frame = 0;
      const focus = document.activeElement;
      const editing = focus instanceof HTMLElement && (focus.matches(editor) || focus.isContentEditable);
      const layoutHeight = window.innerHeight;
      // Do not discard the browser-chrome baseline on a height-only resize:
      // several browsers dispatch both resize events during the closing frames.
      if (width !== window.innerWidth) {
        width = window.innerWidth;
        if (tracking || editing) rotatedWhileTracking = true;
      }
      cancelSettle();
      if (!editing && !tracking && viewport.scale === 1) restingGap = Math.max(0, layoutHeight - viewport.height);
      const bounds = keyboardBounds(layoutHeight, viewport.height, viewport.offsetTop, viewport.scale, editing, tracking, restingGap);
      if (!bounds) {
        if (tracking) clear();
        return;
      }

      const compact = keyboardCompactness(layoutHeight, viewport.height, restingGap);
      if (!tracking) root.dataset.igKeyboardOpen = "";
      if (lastHeight !== bounds.height) root.style.setProperty("--ig-keyboard-height", bounds.height + "px");
      if (lastTop !== bounds.top) root.style.setProperty("--ig-keyboard-top", bounds.top + "px");
      if (lastCompact !== compact) root.style.setProperty("--ig-ime-compact", String(compact));
      lastHeight = bounds.height; lastTop = bounds.top; lastCompact = compact; tracking = true;
      // Some mobile toolbars have *different* resting gaps in landscape.
      // Only after blur and settled, small occlusion: an active/closing IME
      // remains frame-driven, with no delay added to normal transitions.
      if (rotatedWhileTracking && !editing && compact < 0.6) {
        const sample = layoutHeight - viewport.height;
        settleTimer = setTimeout(() => {
          settleTimer = null;
          const el = document.activeElement;
          if (el instanceof HTMLElement && (el.matches(editor) || el.isContentEditable)) return;
          const gap = window.innerHeight - viewport.height;
          if (viewport.scale !== 1 || Math.abs(gap - sample) > 1) return;
          restingGap = Math.max(0, gap);
          clear();
        }, 320);
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync); };
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("pageshow", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    sync();
    return () => {
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("pageshow", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      cancelAnimationFrame(frame);
      clear();
    };
  }, []);
}
