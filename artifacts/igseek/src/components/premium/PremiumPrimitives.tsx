import React, { useCallback, useRef } from "react";
import { motion, type HTMLMotionProps } from "motion/react";
import { cn } from "@/lib/utils";

/**
 * MagicUI-inspired animated border light beam.
 * Dark mode: crimson ember beam on obsidian hairline.
 * Light mode: crisp obsidian-silver beam on alabaster hairline.
 */
export function BorderBeam({
  className,
  size = 200,
  duration = 9,
  delay = 0,
}: {
  className?: string;
  size?: number;
  duration?: number;
  delay?: number;
}) {
  return (
    <div
      aria-hidden="true"
      style={
        {
          "--beam-size": `${size}px`,
          "--beam-duration": `${duration}s`,
          "--beam-delay": `${delay}s`,
        } as React.CSSProperties
      }
      className={cn(
        "ig-border-beam pointer-events-none absolute inset-0 rounded-[inherit]",
        className,
      )}
    />
  );
}

/**
 * React Bits-inspired cursor-tracking spotlight card with hairline border highlight.
 */
export function SpotlightCard({
  children,
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);

  const handleMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
    el.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
  }, []);

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      className={cn("ig-spotlight-card relative overflow-hidden", className)}
      {...props}
    >
      {children}
    </div>
  );
}

/**
 * MagicUI-inspired Shimmer CTA Button with sweeping specular highlight.
 */
export function ShimmerButton({
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        "ig-shimmer-btn group relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-full font-semibold transition-all duration-300 active:scale-[0.98] cursor-pointer",
        className,
      )}
    >
      <span className="ig-shimmer-btn__sweep pointer-events-none" aria-hidden="true" />
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </button>
  );
}

/**
 * Subtle architectural dot grid with radial vignette mask.
 */
export function DotPattern({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("ig-dot-pattern pointer-events-none absolute inset-0", className)}
    />
  );
}

/**
 * React Bits-inspired metallic / crimson-lit shiny label for badges & eyebrows.
 */
export function ShinyText({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <span className={cn("ig-shiny-text", className)}>{children}</span>;
}

/**
 * Motion Primitives-inspired spring reveal block for smooth section choreography.
 */
export function MotionReveal({
  children,
  delay = 0,
  y = 14,
  className,
  ...props
}: HTMLMotionProps<"div"> & { delay?: number; y?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.52, delay, ease: [0.16, 1, 0.3, 1] }}
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  );
}
