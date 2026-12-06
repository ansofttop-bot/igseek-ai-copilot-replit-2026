import { motion, useReducedMotion } from "motion/react";
import { Fragment, type ReactNode } from "react";

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * Letter-by-letter reveal: each glyph rises out of a blur while the word's
 * wide tracking collapses to normal — the "fog lifting off the headline"
 * entrance from immersive editorial sites.
 */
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
  const reduce = useReducedMotion();
  if (reduce) return <span className={className}>{text}</span>;
  const words = text.split(" ");
  let index = 0;
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <motion.span
        aria-hidden="true"
        className="fx-letters"
        initial={{ letterSpacing: "0.18em" }}
        animate={{ letterSpacing: "0em" }}
        transition={{ duration: 1.1, delay, ease: EASE }}
      >
        {words.map((word, w) => (
          <Fragment key={`${word}-${w}`}>
          <span className="fx-word">
            {Array.from(word).map((ch, c) => {
              const i = index++;
              return (
                <motion.span
                  key={`${ch}-${c}`}
                  className="fx-letter"
                  initial={{ opacity: 0, y: "0.35em", filter: "blur(10px)" }}
                  animate={{ opacity: 1, y: "0em", filter: "blur(0px)" }}
                  transition={{ duration: 0.8, delay: delay + i * stagger, ease: EASE }}
                >
                  {ch}
                </motion.span>
              );
            })}
          </span>
          {w < words.length - 1 && " "}
          </Fragment>
        ))}
      </motion.span>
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
  const reduce = useReducedMotion();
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
