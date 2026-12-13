import { isApkRuntime } from "@/lib/app-runtime";
import { useEffect } from "react";

/**
 * Global pointer layer, mounted once. Fine pointers only (nothing runs on touch).
 *
 *  - Spotlight: elements matching SPOT_SELECTOR get --fx-x / --fx-y so CSS can
 *    paint a soft light that follows the cursor (only while hovered).
 *  - Magnetic: [data-magnetic] elements lean toward the pointer.
 *  - Cursor ring: shown inside [data-fx-cursor] (landing); it eases toward the
 *    pointer with a rAF loop that only runs while the pointer is moving.
 *
 * One passive, rAF-throttled listener; no observers, no work while idle.
 */
const SPOT_SELECTOR = [".ig-spot", ".apk-native-prompt", ".igseek-chat-composer", ".fx-composer", ".ig-page-card", ".landing-spec"].join(",");
const INTERACTIVE = "a, button, [role='button'], input, textarea, select, summary";

export function ImmersiveFx() {
  useEffect(() => {
    if (typeof window === "undefined" || isApkRuntime()) return;
    const fine = window.matchMedia?.("(pointer: fine)")?.matches ?? false;
    if (!fine) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
    if (reduce) return;

    const ring = document.createElement("div");
    ring.className = "fx-cursor";
    ring.setAttribute("aria-hidden", "true");
    document.body.appendChild(ring);

    let ringX = -100;
    let ringY = -100;
    let targetX = -100;
    let targetY = -100;
    let ringFrame = 0;
    let frame = 0;
    let lastEvent: PointerEvent | null = null;
    let magnet: HTMLElement | null = null;
    let lastSpot: HTMLElement | null = null;

    const releaseMagnet = () => {
      if (magnet) {
        magnet.style.transform = "";
        magnet = null;
      }
    };

    const ringLoop = () => {
      ringX += (targetX - ringX) * 0.22;
      ringY += (targetY - ringY) * 0.22;
      ring.style.transform = `translate3d(${ringX}px, ${ringY}px, 0)`;
      if (Math.abs(targetX - ringX) > 0.4 || Math.abs(targetY - ringY) > 0.4) {
        ringFrame = requestAnimationFrame(ringLoop);
      } else {
        ringFrame = 0;
      }
    };

    const tick = () => {
      frame = 0;
      const e = lastEvent;
      if (!e) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target?.closest(".igseek-landing")) {
        releaseMagnet();
        ring.classList.remove("is-visible");
        return;
      }

      const spot = target?.closest<HTMLElement>(SPOT_SELECTOR) ?? null;
      if (spot) {
        const r = spot.getBoundingClientRect();
        spot.style.setProperty("--fx-x", `${e.clientX - r.left}px`);
        spot.style.setProperty("--fx-y", `${e.clientY - r.top}px`);
      }
      lastSpot = spot;

      if (!reduce) {
        const mag = target?.closest<HTMLElement>("[data-magnetic]") ?? null;
        if (mag !== magnet) releaseMagnet();
        if (mag) {
          magnet = mag;
          const r = mag.getBoundingClientRect();
          const strength = Number(mag.dataset.magnetic) || 0.18;
          mag.style.transform = `translate3d(${(e.clientX - (r.left + r.width / 2)) * strength}px, ${(e.clientY - (r.top + r.height / 2)) * strength}px, 0)`;
        }
      }

      const zone = target?.closest("[data-fx-cursor]");
      ring.classList.toggle("is-visible", Boolean(zone));
      if (zone) {
        const isText = Boolean(target?.closest("input:not([type=button]):not([type=submit]), textarea, [contenteditable=true]"));
        ring.classList.toggle("is-text", isText);
        ring.classList.toggle("is-hover", !isText && Boolean(target?.closest(INTERACTIVE)));
        targetX = e.clientX;
        targetY = e.clientY;
        if (!ringFrame && !reduce) ringFrame = requestAnimationFrame(ringLoop);
      }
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

    const onDown = () => ring.classList.add("is-pressed");
    const onUp = () => ring.classList.remove("is-pressed");
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
      if (ringFrame) cancelAnimationFrame(ringFrame);
      releaseMagnet();
      void lastSpot;
      ring.remove();
    };
  }, []);

  return null;
}
