import { useCallback, useLayoutEffect, useRef, useState } from "react";

// Leave the most recent action row reachable. Small gestures still stop
// following immediately; this hysteresis only controls the floating button.
const SHOW_JUMP_GAP = 120;
const HIDE_JUMP_GAP = 80;

/** Follow a growing *pane*, never the page. A new token changes the destination
 * of one running frame loop rather than restarting a native smooth scroll. */
export function useAssistantFeedMotion() {
  const feedRef = useRef<HTMLDivElement>(null);
  const follows = useRef(true);
  const frame = useRef<number | null>(null);
  const lastTime = useRef(0);
  const lastWrite = useRef<number | null>(null);
  const [awayFromLatest, setAway] = useState(false);
  const updateJumpVisibility = useCallback((gap: number) => {
    const following = follows.current;
    setAway(shown => !following && (shown ? gap > HIDE_JUMP_GAP : gap >= SHOW_JUMP_GAP));
  }, []);

  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    lastTime.current = 0;
  }, []);
  const follow = useCallback((animate: boolean) => {
    const feed = feedRef.current;
    if (!feed) return;
    if (!follows.current) {
      // New stream content or a resized viewport can grow the distance while
      // the reader remains perfectly still. Refresh the affordance, not scrollTop.
      updateJumpVisibility(feed.scrollHeight - feed.clientHeight - feed.scrollTop);
      return;
    }
    if (!animate || document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      stop();
      feed.scrollTop = feed.scrollHeight;
      lastWrite.current = feed.scrollTop;
      return;
    }
    if (frame.current !== null) return;
    const step = (ts: number) => {
      frame.current = null;
      if (!follows.current || !feed.isConnected) return;
      const goal = Math.max(0, feed.scrollHeight - feed.clientHeight);
      const gap = goal - feed.scrollTop;
      const dt = lastTime.current ? Math.max(1, ts - lastTime.current) : 16;
      lastTime.current = ts;
      const skip = document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // The minimum pixel step converges even when scrollTop is quantized.
      feed.scrollTop = skip || gap <= 1 ? goal : feed.scrollTop + Math.min(gap, Math.max(1, gap * (1 - Math.exp(-dt / 52))));
      lastWrite.current = feed.scrollTop;
      if (!skip && goal - feed.scrollTop > 1) frame.current = requestAnimationFrame(step);
      else lastTime.current = 0;
    };
    frame.current = requestAnimationFrame(step);
  }, [stop, updateJumpVisibility]);
  const jumpToLatest = useCallback(() => {
    follows.current = true;
    setAway(false);
    follow(true);
  }, [follow]);
  const onFeedScroll = useCallback(() => {
    const feed = feedRef.current;
    if (!feed) return;
    const y = feed.scrollTop;
    const goal = Math.max(0, feed.scrollHeight - feed.clientHeight);
    const previous = lastWrite.current;
    if (previous !== null && Math.abs(y - previous) < 1) return;
    // Small upward gestures also mean "let me read". A smaller scroll
    // extent (e.g. keyboard dismissal) may clamp scrollTop without a gesture.
    const readingUp = previous !== null && y < Math.min(previous, goal) - 1;
    lastWrite.current = y;
    const near = goal - y <= 2 || (follows.current && !readingUp && goal - y <= 48);
    follows.current = near;
    updateJumpVisibility(goal - y);
    if (!near) stop();
  }, [stop, updateJumpVisibility]);
  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    // The IME already owns the viewport animation: match each native resize
    // directly rather than running a second delayed keyboard animation.
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
      if (frame.current === null) follow(false);
    }) : null;
    resize?.observe(feed);
    return () => { resize?.disconnect(); stop(); };
  }, [follow, stop]);
  return { feedRef, awayFromLatest, follow, jumpToLatest, onFeedScroll };
}
