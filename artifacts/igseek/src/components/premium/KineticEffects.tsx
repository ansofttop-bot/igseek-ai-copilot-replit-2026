import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
} from "motion/react";
import { cn } from "@/lib/utils";

/**
 * Dotmira-inspired Volumetric Light Rays.
 * Dark mode: atmospheric obsidian-crimson beams.
 * Light mode: subtle gallery monochrome silver rays.
 * Pure compositor transforms — silky 60fps on desktop and mobile.
 */
export function VolumetricLightRays({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("ig-light-rays pointer-events-none", className)}>
      <span className="ig-light-rays__beam ig-light-rays__beam--1" />
      <span className="ig-light-rays__beam ig-light-rays__beam--2" />
      <span className="ig-light-rays__beam ig-light-rays__beam--3" />
    </div>
  );
}

/**
 * Dotmira-inspired tactile micro-dither / film grain layer.
 */
export function DitherNoiseOverlay({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("ig-dither-noise pointer-events-none", className)} />;
}

/**
 * Motion.dev-inspired scroll-linked spring progress hairline.
 */
export function ScrollProgressBar({
  containerRef,
  className,
}: {
  containerRef?: React.RefObject<HTMLElement | null>;
  className?: string;
}) {
  const { scrollYProgress } = useScroll(containerRef ? { container: containerRef } : undefined);
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 240,
    damping: 32,
    restDelta: 0.001,
  });

  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX }}
      className={cn(
        "ig-scroll-progress pointer-events-none fixed left-0 right-0 top-0 z-50 h-[2px] origin-left",
        className,
      )}
    />
  );
}

/**
 * Dotmira + Motion.dev 3D Perspective Tilt Card with dynamic specular flare.
 * Automatically stays flat on touch/coarse pointers for clean mobile scrolling.
 */
export function Tilt3DCard({
  children,
  className,
  maxTilt = 6,
}: {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
}) {
  const reduceMotion = useReducedMotion();
  const cardRef = useRef<HTMLDivElement>(null);
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const gx = useMotionValue(50);
  const gy = useMotionValue(50);

  const rotateX = useSpring(rx, { stiffness: 260, damping: 24 });
  const rotateY = useSpring(ry, { stiffness: 260, damping: 24 });
  const glare = useMotionTemplate`radial-gradient(320px circle at ${gx}% ${gy}%, var(--ig-flare-color), transparent 65%)`;

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (reduceMotion || e.pointerType === "touch") return;
      const el = cardRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      ry.set((px - 0.5) * maxTilt * 2);
      rx.set((0.5 - py) * maxTilt * 2);
      gx.set(px * 100);
      gy.set(py * 100);
    },
    [gx, gy, maxTilt, reduceMotion, rx, ry],
  );

  const onPointerLeave = useCallback(() => {
    rx.set(0);
    ry.set(0);
    gx.set(50);
    gy.set(50);
  }, [gx, gy, rx, ry]);

  return (
    <div style={{ perspective: 1100 }} className={cn("relative", className)}>
      <motion.div
        ref={cardRef}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        style={reduceMotion ? undefined : { rotateX, rotateY, transformStyle: "preserve-3d" }}
        className="ig-tilt-card relative rounded-[inherit]"
      >
        <motion.div
          aria-hidden="true"
          style={{ background: glare }}
          className="ig-tilt-card__flare pointer-events-none absolute inset-0 z-20 rounded-[inherit] opacity-0 transition-opacity duration-300"
        />
        {children}
      </motion.div>
    </div>
  );
}

/**
 * Motion.dev + Dotmira Elastic Magnetic wrapper for primary CTAs.
 */
export function MagneticWrap({
  children,
  strength = 0.22,
  className,
}: {
  children: React.ReactNode;
  strength?: number;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 320, damping: 20, mass: 0.4 });
  const sy = useSpring(y, { stiffness: 320, damping: 20, mass: 0.4 });

  const onMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (reduceMotion || e.pointerType === "touch") return;
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const dx = e.clientX - (rect.left + rect.width / 2);
      const dy = e.clientY - (rect.top + rect.height / 2);
      x.set(dx * strength);
      y.set(dy * strength);
    },
    [reduceMotion, strength, x, y],
  );

  const onLeave = useCallback(() => {
    x.set(0);
    y.set(0);
  }, [x, y]);

  return (
    <motion.div
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      style={reduceMotion ? undefined : { x: sx, y: sy }}
      className={cn("inline-flex", className)}
    >
      {children}
    </motion.div>
  );
}

/**
 * Skillry CreatorMotion-inspired crosshair corner callout brackets (┌ ┐ └ ┘).
 */
export function CornerBrackets({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("ig-corner-brackets pointer-events-none", className)}>
      <i className="ig-cb ig-cb--tl" />
      <i className="ig-cb ig-cb--tr" />
      <i className="ig-cb ig-cb--bl" />
      <i className="ig-cb ig-cb--br" />
    </span>
  );
}

/**
 * Skillry CreatorMotion-inspired "Decompose & Scan" sweeping laser hairline.
 */
export function ScanlineBeam({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("ig-scanline-beam pointer-events-none", className)} />;
}

/**
 * Skillry LaunchMotion-inspired Polygon Scene Wipe entrance.
 */
export function PolygonWipeReveal({
  children,
  delay = 0.08,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();

  if (reduceMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{
        opacity: 0,
        y: 18,
        clipPath: "polygon(0 12%, 100% 0%, 100% 88%, 0% 100%)",
      }}
      whileInView={{
        opacity: 1,
        y: 0,
        clipPath: "polygon(0 0%, 100% 0%, 100% 100%, 0% 100%)",
      }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.72, delay, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Skillry Chapter Title Stamp — sharp technical monospace badge.
 */
export function ChapterStamp({
  index,
  label,
  className,
}: {
  index: string;
  label: string;
  className?: string;
}) {
  return (
    <div className={cn("ig-chapter-stamp inline-flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.16em]", className)}>
      <span className="ig-chapter-stamp__idx">{index}</span>
      <span className="opacity-40">//</span>
      <span>{label}</span>
    </div>
  );
}

/**
 * Skillry Accumulating Counter — smooth numeric roll-up for spec metrics.
 */
export function AnimatedCounter({
  to,
  pad = 2,
  duration = 900,
}: {
  to: number;
  pad?: number;
  duration?: number;
}) {
  const reduceMotion = useReducedMotion();
  const [val, setVal] = useState(reduceMotion ? to : 0);

  useEffect(() => {
    if (reduceMotion) {
      setVal(to);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setVal(Math.round(eased * to));
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [duration, reduceMotion, to]);

  return <span className="tabular-nums">{String(val).padStart(pad, "0")}</span>;
}

/**
 * Motion.dev Split Text Mask Reveal — words rise cleanly out of an overflow mask.
 */
export function SplitTextMask({
  text,
  delay = 0.08,
  stagger = 0.045,
  className,
}: {
  text: string;
  delay?: number;
  stagger?: number;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const words = text.split(" ");

  if (reduceMotion) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={cn("inline-flex flex-wrap justify-center gap-x-[0.26em]", className)}>
      {words.map((word, idx) => (
        <span key={`${word}-${idx}`} className="inline-block overflow-hidden align-bottom">
          <motion.span
            className="inline-block"
            initial={{ y: "105%", opacity: 0 }}
            animate={{ y: "0%", opacity: 1 }}
            transition={{
              duration: 0.62,
              delay: delay + idx * stagger,
              ease: [0.16, 1, 0.3, 1],
            }}
          >
            {word}
          </motion.span>
        </span>
      ))}
    </span>
  );
}
