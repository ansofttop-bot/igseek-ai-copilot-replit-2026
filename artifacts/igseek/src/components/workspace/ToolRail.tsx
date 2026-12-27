import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "@/lib/i18n";

// Keep the chips as ordinary buttons. Touch users can swipe and a mouse
// without a horizontal wheel can advance the same list from either edge.
export function ToolRail({ compact, label, children }: {
  compact: boolean;
  label: string;
  children: ReactNode;
}) {
  const t = useT();
  const id = useId();
  const rail = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState(0);

  useLayoutEffect(() => {
    const node = rail.current;
    if (!node || compact) { setEdges(0); return; }
    const measure = () => {
      // RTL scrollLeft is negative. Clamp elastic overscroll at both ends.
      const offset = Math.abs(node.scrollLeft);
      setEdges((offset > 1 ? 1 : 0) | (node.scrollWidth - node.clientWidth - offset > 1 ? 2 : 0));
    };
    measure();
    node.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(node);
    for (const chip of node.children) observer?.observe(chip);
    if (!observer) window.addEventListener("resize", measure);
    return () => {
      node.removeEventListener("scroll", measure);
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", measure);
    };
  }, [compact]);

  function advance(direction: number) {
    const node = rail.current;
    if (!node) return;
    node.scrollBy({
      left: Math.max(100, node.clientWidth - 100) * direction * (getComputedStyle(node).direction === "rtl" ? -1 : 1),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <div className="ig-tool-rail" data-start={!!(edges & 1)} data-end={!!(edges & 2)}>
      <div id={id} ref={rail} className="seek-chips" data-compact={compact || undefined}
        role="group" aria-label={label}
        onWheel={({ currentTarget, deltaX, deltaY, ctrlKey }) => {
          if (!deltaX && !ctrlKey)
            currentTarget.scrollLeft += deltaY * ((getComputedStyle(currentTarget).direction === "rtl") ? -1 : 1);
        }}
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          const { currentTarget, key } = event;
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
          const buttons = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          if (index < 0) return;
          event.preventDefault();
          const forward = (key === "ArrowRight") !== (getComputedStyle(currentTarget).direction === "rtl");
          const next = key === "Home" ? 0 : key === "End" ? buttons.length - 1 : index + (forward ? 1 : -1);
          buttons[next]?.focus({ preventScroll: true });
        }}
        onFocus={({ target }) => {
          if (target.matches(":focus-visible")) target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
        }}
      >
        {children}
      </div>
      {/* Every tool remains in the tab order. Paging is a pointer shortcut. */}
      <button type="button" className="ig-tool-page ig-tool-prev" tabIndex={-1}
        aria-controls={id} aria-label={t("Previous tools")} disabled={!(edges & 1)} onClick={() => advance(-1)}>
        <ChevronLeft size={17} aria-hidden />
      </button>
      <button type="button" className="ig-tool-page ig-tool-next" tabIndex={-1}
        aria-controls={id} aria-label={t("More tools")} disabled={!(edges & 2)} onClick={() => advance(1)}>
        <ChevronRight size={17} aria-hidden />
      </button>
    </div>
  );
}
