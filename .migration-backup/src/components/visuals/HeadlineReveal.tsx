import { motion, useReducedMotion } from "motion/react";

/**
 * Word-based wrapper inspired by Motion Primitives TextEffect; the restrained
 * two-step blur keyframes adapt React Bits BlurText's default effect.
 * React Bits: Copyright (c) 2026 David Haz, MIT + Commons Clause.
 * See docs/THIRD_PARTY_NOTICES.md. This is app UI, not a redistributed UI kit.
 */
export function HeadlineReveal({ text }: { text: string }) {
  const reduceMotion = useReducedMotion();
  const words = text.split(/(\s+)/);
  if (reduceMotion) return <span className="igseek-headline-reveal">{text}</span>;
  return (
    <motion.span
      className="igseek-headline-reveal"
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: { transition: { staggerChildren: 0.055, delayChildren: 0.08 } },
      }}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((word, index) =>
          /^\s+$/.test(word) ? (
            <span key={`space-${index}`}>{word}</span>
          ) : (
            <motion.span
              key={`${word}-${index}`}
              className="igseek-headline-reveal__word"
              variants={{
                hidden: { opacity: 0, y: 10 },
                visible: {
                                    opacity: [0, 0.5, 1],
                  y: [8, -0.8, 0],
                  transition: { duration: 0.45, times: [0, 0.5, 1], ease: [0.2, 0.8, 0.2, 1] },
                },
              }}
            >
              {word}
            </motion.span>
          ),
        )}
      </span>
    </motion.span>
  );
}
