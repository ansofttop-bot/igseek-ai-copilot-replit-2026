import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";

export interface UseAutoResizeTextareaOptions {
  maxViewportFraction?: number | null;
  maxHeightPx?: number | null;
  minCapPx?: number;
  deps?: ReadonlyArray<unknown>;
}

export function useAutoResizeTextarea(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  options: UseAutoResizeTextareaOptions = {},
): () => void {
  const { maxViewportFraction = null, maxHeightPx = null, minCapPx = 240, deps = [] } = options;
  const lastWidthRef = useRef<number>(0);

  const syncHeight = useCallback(() => {
    const el = ref.current;
    if (!el) return;

    const scrollParent = el.closest<HTMLElement>(".overflow-y-auto, [data-scroll-container]");
    const prevScrollTop = scrollParent ? scrollParent.scrollTop : 0;

    el.style.height = "auto";
    const contentHeight = el.scrollHeight;

    let cap = Infinity;
    if (typeof maxViewportFraction === "number" && maxViewportFraction > 0 && typeof window !== "undefined") {
      const vh = window.visualViewport?.height || window.innerHeight || 800;
      cap = Math.max(minCapPx, Math.floor(vh * maxViewportFraction));
    }
    if (typeof maxHeightPx === "number" && maxHeightPx > 0) {
      cap = Math.min(cap, maxHeightPx);
    }

    const nextHeight = Math.min(contentHeight, cap);
    if (nextHeight > 0) {
      el.style.height = `${nextHeight}px`;
    }
    el.style.overflowY = contentHeight > cap ? "auto" : "hidden";

    if (scrollParent && scrollParent.scrollTop !== prevScrollTop) {
      scrollParent.scrollTop = prevScrollTop;
    }
  }, [ref, maxViewportFraction, maxHeightPx, minCapPx]);

  useLayoutEffect(() => {
    syncHeight();
  }, [syncHeight, value, ...deps]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    lastWidthRef.current = el.clientWidth;

    // Mobile browsers often emit both window and visualViewport resize for
    // a single IME frame. Never force two scrollHeight layouts in that frame.
    // Text edits still measure synchronously in useLayoutEffect above.
    let resizeFrame = 0;
    const onViewportResize = () => {
      if (!resizeFrame) resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; syncHeight(); });
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const nextWidth = Math.round(entry.contentRect.width);
        if (nextWidth !== lastWidthRef.current) {
          lastWidthRef.current = nextWidth;
          // A synchronous height write during delivery can trigger another
          // observation of the same editor in the current layout pass.
          onViewportResize();
        }
      });
      ro.observe(el);
    }

    window.addEventListener("resize", onViewportResize);
    window.visualViewport?.addEventListener("resize", onViewportResize);

    return () => {
      cancelAnimationFrame(resizeFrame);
      ro?.disconnect();
      window.removeEventListener("resize", onViewportResize);
      window.visualViewport?.removeEventListener("resize", onViewportResize);
    };
  }, [ref, syncHeight, ...deps]);

  return syncHeight;
}
