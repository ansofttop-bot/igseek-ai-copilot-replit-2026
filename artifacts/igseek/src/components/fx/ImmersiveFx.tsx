import { useEffect } from "react";

/**
 * Global interaction layer, mounted once.
 *
 *  - Spotlight: elements matching SPOT_SELECTOR get --fx-x / --fx-y set to the
 *    pointer position so CSS can paint a soft light that follows the cursor.
 *  - Magnetic: elements with [data-magnetic] lean slightly toward the pointer.
 *  - Scroll reveal: elements with [data-reveal] get .is-revealed the first
 *    time they enter the viewport (works for content mounted later, too).
 *  - Cursor ring: on fine pointers, a trailing ring follows the cursor and
 *    grows over interactive elements (only where [data-fx-cursor] is present
 *    on an ancestor, i.e. the landing page).
 *
 * Everything is pointer-driven via one rAF-throttled listener, and nothing
 * runs on coarse (touch) pointers except the scroll reveal.
 */
const SPOT_SELECTOR = [
  ".ig-spot",
  ".apk-native-prompt",
  ".igseek-chat-composer",
  ".ig-page-card",
  ".landing-spec",
].join(",");

const INTERACTIVE = "a, button, [role='button'], input, textarea, select, summary";

export function ImmersiveFx() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const fine = window.matchMedia?.("(pointer: fine)")?.matches ?? false;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

    // ---------- scroll reveal ----------
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
            io.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    const observeAll = (root: ParentNode) => {
      root.querySelectorAll?.("[data-reveal]:not(.is-revealed)").forEach((el) => io.observe(el));
    };
    observeAll(document);
    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach((node) => {
          if (!(node instanceof HTMLElement)) return;
          if (node.matches("[data-reveal]")) io.observe(node);
          observeAll(node);
        });
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });

    if (!fine) {
      return () => {
        io.disconnect();
        mo.disconnect();
      };
    }

    // ---------- cursor ring ----------
    const ring = document.createElement("div");
    ring.className = "fx-cursor";
    ring.setAttribute("aria-hidden", "true");
    document.body.appendChild(ring);
    let ringX = -100;
    let ringY = -100;
    let targetX = -100;
    let targetY = -100;

    // ---------- pointer loop ----------
    let frame = 0;
    let lastEvent: PointerEvent | null = null;
    let magnet: HTMLElement | null = null;

    const releaseMagnet = () => {
      if (magnet) {
        magnet.style.transform = "";
        magnet = null;
      }
    };

    const tick = () => {
      frame = 0;
      const e = lastEvent;
      if (!e) return;
      const target = e.target instanceof Element ? e.target : null;

      const spot = target?.closest<HTMLElement>(SPOT_SELECTOR);
      if (spot) {
        const r = spot.getBoundingClientRect();
        spot.style.setProperty("--fx-x", `${e.clientX - r.left}px`);
        spot.style.setProperty("--fx-y", `${e.clientY - r.top}px`);
      }

      if (!reduce) {
        const mag = target?.closest<HTMLElement>("[data-magnetic]") ?? null;
        if (mag !== magnet) releaseMagnet();
        if (mag) {
          magnet = mag;
          const r = mag.getBoundingClientRect();
          const dx = e.clientX - (r.left + r.width / 2);
          const dy = e.clientY - (r.top + r.height / 2);
          const strength = Number(mag.dataset.magnetic) || 0.18;
          mag.style.transform = `translate3d(${dx * strength}px, ${dy * strength}px, 0)`;
        }
      }

      const cursorZone = target?.closest("[data-fx-cursor]");
      ring.classList.toggle("is-visible", Boolean(cursorZone));
      ring.classList.toggle("is-hover", Boolean(cursorZone && target?.closest(INTERACTIVE)));
      targetX = e.clientX;
      targetY = e.clientY;
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      lastEvent = e;
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const onLeave = () => {
      releaseMagnet();
      ring.classList.remove("is-visible");
    };

    let ringFrame = 0;
    const ringLoop = () => {
      ringX += (targetX - ringX) * 0.2;
      ringY += (targetY - ringY) * 0.2;
      ring.style.transform = `translate3d(${ringX}px, ${ringY}px, 0)`;
      ringFrame = requestAnimationFrame(ringLoop);
    };
    if (!reduce) ringFrame = requestAnimationFrame(ringLoop);

    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);

    return () => {
      io.disconnect();
      mo.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
      if (ringFrame) cancelAnimationFrame(ringFrame);
      releaseMagnet();
      ring.remove();
    };
  }, []);

  return null;
}
