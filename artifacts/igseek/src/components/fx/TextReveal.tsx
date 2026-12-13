import { isApkRuntime } from "@/lib/app-runtime";
import { motion, useReducedMotion } from "motion/react";
import { Fragment, type ReactNode } from "react";

const EASE = [0.16, 1, 0.3, 1] as const;

/** Keep tracking stable and preserve joined scripts. */
export function LetterReveal({
  text,
  className,
  delay = 0,
  stagger = 0.022,
}: {
  text: string;
  className?: string;
  delay?: number;
  stagger?: number;
}) {
  const reduce = useReducedMotion() || isApkRuntime();
  if (reduce || /[\u0600-\u06ff]/.test(text)) return <span className={className}>{text}</span>;
  const words = text.split(" ");
  let index = 0;
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="fx-letters">
        {words.map((word, w) => (
          <Fragment key={`${word}-${w}`}>
          <span className="fx-word">
            {Array.from(word).map((ch, c) => {
              const i = index++;
              return (
                <motion.span
                  key={`${ch}-${c}`}
                  className="fx-letter"
                  initial={{ opacity: 0, y: "0.2em" }}
                  animate={{ opacity: 1, y: "0em" }}
                  transition={{ duration: 0.24, delay: delay + Math.min(i * stagger, 0.14), ease: EASE }}
                >
                  {ch}
                </motion.span>
              );
            })}
          </span>
          {w < words.length - 1 && " "}
          </Fragment>
        ))}
      </span>
    </span>
  );
}

/** Word-level blur rise for mixed content (e.g. a headline with an italic word). */
export function BlurWord({
  children,
  index = 0,
  delay = 0,
  className,
}: {
  children: ReactNode;
  index?: number;
  delay?: number;
  className?: string;
}) {
  const reduce = useReducedMotion() || isApkRuntime();
  if (reduce) return <span className={className}>{children}</span>;
  return (
    <motion.span
      className={`inline-block ${className ?? ""}`}
      initial={{ opacity: 0, y: 18, filter: "blur(14px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.9, delay: delay + index * 0.09, ease: EASE }}
    >
      {children}
    </motion.span>
  );
}
