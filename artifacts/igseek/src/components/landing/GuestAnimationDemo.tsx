import { useEffect, useRef } from "react";
import { ArrowLeft } from "lucide-react";
import { VectorAnimationCard } from "@/components/workspace/VectorAnimationCard";
import type { VectorScene } from "@/lib/vector-animation";
import { IgseekMark } from "@/components/auth/IgseekMark";
import "@/styles/linear-landing.css";

// The geometry and the height readout share the same samples and interpolation.
const ground = 162, radius = 13;
const bounces = [
  [0, 0], [.05, 78], [.10, 112], [.15, 120], [.20, 112], [.25, 78], [.30, 0],
  [.35, 54], [.40, 76], [.45, 54], [.50, 0],
  [.55, 33], [.60, 42], [.65, 33], [.70, 0],
  [.75, 20], [.80, 0], [.85, 8], [.90, 0], [1, 0],
] as const;

function fixture(ru: boolean): string {
  const day = ru ? "День" : "Day", night = ru ? "Ночь" : "Night";
  const values = bounces.map(([at, value]) => ({ at, value }));
  const scene: VectorScene = {
    version: 1, duration: 6, loop: false, width: 480, height: 190,
    background: "#f7e8d9", variants: [day, night], variantLabel: ru ? "Освещение" : "Lighting", variantCycles: 1,
    timeline: { label: ru ? "Время" : "Time", min: 0, max: 6, decimals: 1, unit: ru ? "с" : "s" },
    metrics: [{ label: ru ? "Высота над полом" : "Height above floor", values, unit: ru ? "ед." : "units", decimals: 0 }],
    layers: [
      { variants: [day], shapes: [
        { type: "circle", cx: 409, cy: 42, r: 23, fill: "#f4b65f" },
        { type: "path", d: "M0 141 Q95 70 200 138 T480 106 V190 H0 Z", fill: "#dfc8b3" },
      ] },
      { variants: [night], shapes: [
        { type: "rect", width: 480, height: 190, fill: "#252c46" },
        { type: "circle", cx: 407, cy: 43, r: 22, fill: "#f4debd" },
        { type: "circle", cx: 397, cy: 37, r: 19, fill: "#252c46" },
        { type: "circle", cx: 339, cy: 39, r: 2, fill: "#fff" },
        { type: "circle", cx: 266, cy: 24, r: 1.5, fill: "#fff" },
        { type: "circle", cx: 448, cy: 71, r: 2, fill: "#fff" },
        { type: "path", d: "M0 141 Q95 70 200 138 T480 106 V190 H0 Z", fill: "#424962" },
      ] },
      { shapes: [
        { type: "rect", x: 0, y: ground, width: 480, height: 28, fill: "#554852" },
        { type: "line", x1: 0, y1: ground, x2: 480, y2: ground, stroke: "#d9b8ab", strokeWidth: 2 },
        { type: "circle", r: radius, fill: "#e84343", stroke: "#71283a", strokeWidth: 2,
          keyframes: values.map(({ at, value }) => ({ at, cx: 26 + 428 * at, cy: ground - radius - value })) },
      ] },
    ],
  };
  return JSON.stringify(scene);
}
const scenes = { en: fixture(false), ru: fixture(true) };

export function GuestAnimationDemo({ ru }: { ru: boolean }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, []);
  return <main className="seek-root ig-public-scene" aria-labelledby="guest-animation-heading">
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-xl px-4 pb-8" style={{paddingTop: "max(1rem,env(safe-area-inset-top))"}}>
        <a href="/" className="inline-flex min-h-11 items-center gap-2 text-sm underline underline-offset-4"><ArrowLeft size={16} aria-hidden />{ru ? "На главную" : "Back to home"}</a>
        <header className="my-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wide"><IgseekMark />IGseek · {ru ? "Готовый пример" : "Prepared example"}</div>
          <h1 id="guest-animation-heading" ref={title} tabIndex={-1} className="text-2xl font-semibold outline-none">{ru ? "Попробовать анимацию" : "Try the animation"}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">{ru ? "Запустите прыжок или передвиньте ползунок. Это готовая сцена на 6 секунд: вход не нужен, запрос в ИИ не отправляется." : "Play the bounce or scrub the timeline. This six-second scene is prebuilt: no sign-in or AI request."}</p>
        </header>
        <VectorAnimationCard title={ru ? "Прыжок мяча" : "Bouncing ball"} content={ru ? scenes.ru : scenes.en} ru={ru} startPaused />
      </div>
    </div>
  </main>;
}
