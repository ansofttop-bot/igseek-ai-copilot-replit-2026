import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowUp,
  Brain,
  Check,
  Code2,
  FileCode2,
  GraduationCap,
  Heart,
  ShieldAlert,
  Sparkles,
  Wand2,
} from "lucide-react";
import { useT } from "@/lib/i18n";
import { BeamFrame } from "@/components/visuals/BeamFrame";

type Scene = {
  agent: string;
  icon: typeof Sparkles;
  prompt: string;
  steps: string[];
  answer: string;
  artifact?: { file: string; lines: string[] };
};

const SCENES: Scene[] = [
  {
    agent: "Coder",
    icon: Code2,
    prompt: "Build a pricing toggle in React",
    steps: ["Reading project context", "Planning component API", "Writing artifact"],
    answer: "Done — a typed, accessible toggle is ready in the artifact panel.",
    artifact: {
      file: "PricingToggle.tsx",
      lines: [
        "export function PricingToggle() {",
        "  const [yearly, setYearly] = useState(false);",
        "  return <Switch checked={yearly} … />;",
        "}",
      ],
    },
  },
  {
    agent: "Mentor",
    icon: GraduationCap,
    prompt: "Explain transformers like I'm new to ML",
    steps: ["Choosing an analogy", "Checking key terms", "Structuring the lesson"],
    answer: "Think of attention as a reader highlighting the words that matter most for each new word.",
  },
  {
    agent: "Creative",
    icon: Wand2,
    prompt: "Name ideas for a night-time coffee brand",
    steps: ["Exploring the mood", "Generating 24 names", "Keeping the strongest 3"],
    answer: "Moonbrew · Afterglow Roast · Lanternhouse — want taglines for each?",
  },
  {
    agent: "Hacker",
    icon: ShieldAlert,
    prompt: "Review this login endpoint for risks",
    steps: ["Tracing request flow", "Checking rate limits", "Ranking findings"],
    answer: "2 issues found: no rate limiting and verbose auth errors. Fixes attached.",
  },
  {
    agent: "Psy",
    icon: Heart,
    prompt: "I'm overwhelmed before my exam",
    steps: ["Listening carefully", "Finding one next step"],
    answer: "That pressure makes sense. Let's pick one 25-minute topic and start there.",
  },
];

const SCENE_MS = 5200;
const ease = [0.16, 1, 0.3, 1] as const;

/**
 * A live, lightweight product preview: the hero shows IGseek switching minds
 * inside one conversation. Pure DOM + transforms; pauses while the tab is
 * hidden and stays on a single static scene for reduced-motion users.
 */
export function HeroChatPreview() {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [inView, setInView] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") { setInView(true); return; }
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.15 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reduceMotion || paused || !inView) return;
    let timer = 0;
    const schedule = () => {
      window.clearInterval(timer);
      if (document.visibilityState === "visible") {
        timer = window.setInterval(() => setIndex((i) => (i + 1) % SCENES.length), SCENE_MS);
      }
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [reduceMotion, paused, inView]);

  const scene = SCENES[index];
  const SceneIcon = scene.icon;

  return (
    <div ref={previewRef} className="ig-preview-interactive">
    <BeamFrame className="hero-preview">
      <div className="hero-preview__bar">
        <span className="hero-preview__dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="hero-preview__title">igseek.ai / {t("New chat")}</span>
        <span className="hero-preview__status">
          <Brain size={12} aria-hidden="true" /> {t("Reasoner")}
        </span>
      </div>

      <div className="ig-ux-demo-controls"><span>{t("Product demo")}</span>{!reduceMotion && <button type="button" onClick={() => setPaused((v) => !v)}>{t(paused ? "Play" : "Pause")}</button>}<button type="button" onClick={() => { setPaused(true); setIndex((i) => (i + 1) % SCENES.length); }}>{t("Next example")}</button></div>
      <div className="hero-preview__agents" role="group" aria-label={t("Agents")}>
        {SCENES.map((a, i) => {
          const active = i === index;
          return (
            <button key={a.agent} type="button" aria-pressed={active} onClick={() => { setPaused(true); setIndex(i); }} className="hero-preview__agent" data-active={active || undefined}>
              {active && (
                <motion.span
                  layoutId="hero-agent-pill"
                  className="hero-preview__agent-bg"
                  transition={{ duration: reduceMotion ? 0 : 0.45, ease }}
                />
              )}
              <a.icon size={12} aria-hidden="true" />
              <span>{t(a.agent)}</span>
            </button>
          );
        })}
      </div>

      <div className="hero-preview__body" aria-live="off">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={scene.agent}
            className="hero-preview__thread"
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 1 } : { opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.22, ease }}
          >
            <div className="hero-preview__user">{t(scene.prompt)}</div>

            <div className="hero-preview__reply">
              <span className="hero-preview__avatar" aria-hidden="true">
                <SceneIcon size={14} />
              </span>
              <div className="hero-preview__reply-body">
                <span className="hero-preview__agent-label">IGseek · {t(scene.agent)}</span>
                <ul className="hero-preview__steps">
                  {scene.steps.map((step, i) => (
                    <motion.li
                      key={step}
                      initial={reduceMotion ? false : { opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: reduceMotion ? 0 : 0.1 + i * 0.15, duration: reduceMotion ? 0 : 0.22, ease }}
                    >
                      <Check size={11} aria-hidden="true" /> {t(step)}
                    </motion.li>
                  ))}
                </ul>
                <motion.p
                  className="hero-preview__answer"
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: reduceMotion ? 0 : 0.15 + scene.steps.length * 0.15, duration: reduceMotion ? 0 : 0.22 }}
                >
                  {t(scene.answer)}
                </motion.p>
                {scene.artifact && (
                  <motion.div
                    className="hero-preview__artifact"
                    initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: reduceMotion ? 0 : 0.3 + scene.steps.length * 0.15, duration: reduceMotion ? 0 : 0.22, ease }}
                  >
                    <span className="hero-preview__artifact-head">
                      <FileCode2 size={12} aria-hidden="true" /> {scene.artifact.file}
                      <em>{t("Artifact")}</em>
                    </span>
                    <pre>{scene.artifact.lines.join("\n")}</pre>
                  </motion.div>
                )}
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="hero-preview__composer" aria-hidden="true">
        <span className="hero-preview__placeholder">{t("Ask anything…")}<i className="hero-preview__caret" /></span>
        <span className="hero-preview__send"><ArrowUp size={14} /></span>
      </div>

      <div className="hero-preview__progress" aria-hidden="true">
        {SCENES.map((s, i) => (
          <span key={s.agent} data-active={i === index || undefined} />
        ))}
      </div>
    </BeamFrame>
    </div>
  );
}
