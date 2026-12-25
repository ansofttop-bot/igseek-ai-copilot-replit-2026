import { StartExamples } from "./StartExamples";
import { memo, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, CalendarCheck, Scale, Lightbulb, MessagesSquare } from "lucide-react";
import { useLang, useT } from "@/lib/i18n";
import logo from "@/assets/igseek-logo.png";
import { LANDING_COPY } from "@/components/landing/product-copy";
import { LandingProductOverview } from "@/components/landing/LandingProductOverview";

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
  openWorkspace,
}: {
  onPick: (s: string) => void;
  show?: boolean;
  demo?: () => void;
  openWorkspace?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const [active, setActive] = useState(demo ? 0 : 1);
  const cards = useRef<HTMLDivElement>(null);
  const railId = useId();
  const selectSuggestion = (index: number) => {
    const rail = cards.current;
    const item = rail?.children[index];
    if (!rail || !item) return;
    // Scroll the carousel only, not the chat viewport / mobile keyboard.
    const host = rail.getBoundingClientRect();
    const card = item.getBoundingClientRect();
    setActive(index);
    rail.scrollBy({ left: card.left + card.width / 2 - host.left - host.width / 2,
      behavior: "instant" });
  };
  useLayoutEffect(() => {
    const rail = cards.current;
    if (!demo && rail && rail.scrollWidth > rail.clientWidth) {
      // Center the replacement suggestion without scrolling the surrounding chat.
      const distance = (rail.scrollWidth - rail.clientWidth) / 2;
      rail.scrollTo({ left: lang === "ar" ? -distance : distance, behavior: "instant" });
    }
  }, [demo, show, lang]);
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
      icon: Scale,
      title: t("Compare options"),
      detail: t("Weigh the pros and cons"),
      run: () =>
        onPick(t("Ask me which options I am considering and what matters to me, then compare them in a table.")),
    },
    {
      icon: Lightbulb,
      title: t("Learn something new"),
      detail: t("Break down a tricky topic with a simple example"),
      run: () => onPick(t("Ask what I want to learn, then explain it with an everyday example and quiz me.")),
    },
  ];
  const intentOrbit = <div className="seek-signal ig-intent-orbit">
    <i aria-hidden="true" style={{ maskImage: "url(" + logo + ")" }} />
    {show && <>
      <svg className="ig-intent-track" viewBox="0 0 340 176" preserveAspectRatio="none" fill="none" aria-hidden="true">
        <ellipse cx="170" cy="79" rx="137" ry="66" vectorEffect="non-scaling-stroke" />
        <path d="M170 13v6M170 144v6M33 79h6M301 79h6" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="ig-intent-nodes" role="group" aria-label={t("How can I help today?")}>
        {prompts.map(({ title, icon: Icon }, index) => (
          <button type="button" key={title} aria-label={title} title={title}
            aria-pressed={active === index} aria-controls={railId}
            onClick={() => selectSuggestion(index)}
            onKeyDown={event => {
              const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              if (!delta && event.key !== "Home" && event.key !== "End") return;
              event.preventDefault();
              const next = event.key === "Home" ? 0 : event.key === "End" ? prompts.length - 1 : (index + delta * (lang === "ar" ? -1 : 1) + prompts.length) % prompts.length;
              const node = event.currentTarget.parentElement?.children[next];
              if (node instanceof HTMLButtonElement) node.focus({ preventScroll: true });
              selectSuggestion(next);
            }}>
            <Icon aria-hidden="true" />
          </button>
        ))}
      </div>
    </>}
  </div>;
  const guestIntro = demo && <>
    <Signal />
    <h1>{LANDING_COPY[lang].title}</h1>
    <p>{LANDING_COPY[lang].summary}</p>
    <div className="flex flex-wrap items-baseline justify-center gap-x-4">
    <a className="seek-guest-open" href="/app" onClick={e => {
      if (openWorkspace && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        e.preventDefault(); openWorkspace();
      }
    }}>{t("Open IGseek")}<ArrowUpRight size={17} aria-hidden /></a>
    <a href="/animation-demo.html" target="_blank" rel="noopener" title={lang === "ru" ? "Откроется в новой вкладке" : "Opens in a new tab"} className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">{lang === "ru" ? "Попробовать анимацию" : "Try the animation"}</a>
    </div>
  </>;
  if (show && demo && (lang === "ru" || lang === "en")) {
    const ru = lang === "ru";
    return (
      <section className="seek-welcome seek-intro">
        {guestIntro}
        <StartExamples ru={ru} pick={onPick} demo={demo} />
        <small>{ru ? "Выберите пример и измените запрос. После входа вы сами решите, когда его отправить." : "Choose an example and edit the prompt. After signing in, you decide when to send it."}</small>
        <LandingProductOverview lang={lang} />
      </section>
    );
  }
  return (
    <section className={demo ? "seek-welcome seek-intro" : "seek-welcome"}>
      {guestIntro || <>{intentOrbit}<h1>{t("How can I help today?")}</h1></>}
      {show && (
        <>
          <div
            className="seek-suggestions"
            id={railId}
            ref={cards}
            onScroll={({ currentTarget: el }) => {
              const range = el.scrollWidth - el.clientWidth;
              if (range > 0) {
                const progress = Math.min(1, Math.abs(el.scrollLeft) / range);
                setActive(Math.round(progress * (prompts.length - 1)));
              }
            }}
          >
            {prompts.map(({ title, detail, icon: Icon, run }, index) => (
              <button key={title} className="seek-suggestion" data-intent-active={!demo && active === index ? "true" : undefined} onFocus={() => { if (!demo) setActive(index); }} onClick={run}>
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
          {demo && <div className="seek-pages">
            {prompts.map(({ title }, i) => (
              <button
                key={title}
                aria-label={title}
                aria-current={active === i ? "true" : undefined}
                aria-controls={railId}
                onClick={() => selectSuggestion(i)}
                onKeyDown={event => {
                  const delta = (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0) * (lang === "ar" ? -1 : 1);
                  if (!delta && event.key !== "Home" && event.key !== "End") return;
                  event.preventDefault();
                  const next = event.key === "Home" ? 0 : event.key === "End" ? prompts.length - 1 : (i + delta + prompts.length) % prompts.length;
                  const dot = event.currentTarget.parentElement?.children[next];
                  if (dot instanceof HTMLButtonElement) dot.focus({ preventScroll: true });
                  selectSuggestion(next);
                }}
              />
            ))}
          </div>}
        </>
      )}
      {demo && <LandingProductOverview lang={lang} />}
    </section>
  );
}
