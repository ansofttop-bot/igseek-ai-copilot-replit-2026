import { StartExamples } from "./StartExamples";
import { memo, useRef, useState } from "react";
import { ArrowUpRight, CalendarCheck, Feather, Lightbulb, MessagesSquare } from "lucide-react";
import { useLang, useT } from "@/lib/i18n";
import logo from "@/assets/igseek-logo.png";

// The ribbons taper toward the fox. Keep strokes thin as the canvas grows.
const Signal = memo(function Signal() {
  return (
    <div className="seek-signal" aria-hidden="true">
      <svg viewBox="0 0 1000 200" preserveAspectRatio="none" fill="none" stroke="currentColor">
        {Array.from({ length: 16 }, (_, i) => {
          const t = i / 15;
          return (
            <path
              key={i}
              vectorEffect="non-scaling-stroke"
              opacity={0.15 + 0.6 * t ** 4}
              strokeWidth={i === 15 ? 1.25 : 0.75}
              d={`M0 110
                C126 ${230 - 244 * t} 146 ${146 - 74 * t} 250 ${101 + 52 * t}
                S360 ${98 - 90 * t} 500 100
                C640 ${102 + 90 * t} 646 ${144 - 178 * t} 750 ${99 - 52 * t}
                S874 ${-30 + 244 * t} 1000 90`}
            />
          );
        })}
      </svg>
      <i style={{ maskImage: "url(" + logo + ")" }} />
    </div>
  );
});

export function Welcome({
  onPick,
  show = true,
  demo,
}: {
  onPick: (s: string) => void;
  show?: boolean;
  demo?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const [active, setActive] = useState(0);
  const cards = useRef<HTMLDivElement>(null);
  const greetings = [
    "Хорошего воскресенья!",
    "Хорошего понедельника!",
    "Хорошего вторника!",
    "Хорошей среды!",
    "Хорошего четверга!",
    "Хорошей пятницы!",
    "Хорошей субботы!",
  ];
  const today = new Date();
  const prompts = [
    demo
      ? {
          icon: MessagesSquare,
          title: t("Explore IGseek"),
          detail: t("Try a demo chat and switch agents without signing in"),
          run: demo,
        }
      : {
          icon: CalendarCheck,
          title: t("Plan the week"),
          detail: t("Organize tasks and make time for what matters"),
          run: () => onPick(t("Help me plan my week. Ask about my priorities first.")),
        },
    {
      icon: Feather,
      title: t("Write a first draft"),
      detail: t("Turn a few notes into a post or an email"),
      run: () =>
        onPick(t("Help me turn my notes into a draft. Ask who will read it and what I want to say.")),
    },
    {
      icon: Lightbulb,
      title: t("Learn something new"),
      detail: t("Break down a tricky topic with a simple example"),
      run: () => onPick(t("Ask what I want to learn, then explain it with an everyday example and quiz me.")),
    },
  ];
  if (show && demo && (lang === "ru" || lang === "en")) {
    const ru = lang === "ru";
    return (
      <section className="seek-welcome seek-intro">
        <Signal />
        <h1>{ru ? "От идеи до сайта в IGseek" : "From idea to website with IGseek"}</h1>
        <p>{ru ? "Составьте план в чате, напишите текст и передайте задачу в Engine." : "Plan in chat, draft your copy and build in Engine."}</p>
        <StartExamples ru={ru} pick={onPick} demo={demo} />
        <small>{ru ? "Выберите пример и измените запрос. После входа вы сами решите, когда его отправить." : "Choose an example and edit the prompt. After signing in, you decide when to send it."}</small>
      </section>
    );
  }
  return (
    <section className="seek-welcome">
      <Signal />
      <h1>
        {lang === "ru"
          ? greetings[today.getDay()]
          : lang === "en"
            ? "Happy " + new Intl.DateTimeFormat("en", { weekday: "long" }).format(today) + "!"
            : t("Welcome to IGseek")}
      </h1>
      <p>{t("How can I help today?")}</p>
      {show && (
        <>
          <div
            className="seek-suggestions"
            ref={cards}
            onScroll={({ currentTarget: el }) => {
              const range = el.scrollWidth - el.clientWidth;
              if (range > 0) {
                const progress = Math.min(1, Math.abs(el.scrollLeft) / range);
                setActive(Math.round(progress * (prompts.length - 1)));
              }
            }}
          >
            {prompts.map(({ title, detail, icon: Icon, run }) => (
              <button key={title} className="seek-suggestion" onClick={run}>
                <span className="seek-tile-icon">
                  <Icon />
                </span>
                <span>
                  <strong>{title}</strong>
                  <small>{detail}</small>
                </span>
                <ArrowUpRight aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="seek-pages">
            {prompts.map(({ title }, i) => (
              <button
                key={title}
                aria-label={title}
                aria-current={active === i ? "true" : undefined}
                onClick={() =>
                  cards.current?.children[i].scrollIntoView({ block: "nearest", inline: "center" })
                }
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
