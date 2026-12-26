import { StartExamples } from "./StartExamples";
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, CalendarCheck, Scale, Lightbulb, MessagesSquare, ChevronRight } from "lucide-react";
import { useLang, useT } from "@/lib/i18n";
import { selectWelcomeSuggestions } from "@/lib/welcome-suggestions";
import { WelcomeSuggestionIcon } from "./WelcomeSuggestionIcon";
import { welcomeGreeting } from "@/lib/welcome-greeting";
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
  historyTitles = [],
  historyReady = false,
  ownerId,
}: {
  onPick: (s: string) => void;
  show?: boolean;
  demo?: () => void;
  openWorkspace?: () => void;
  historyTitles?: readonly string[];
  historyReady?: boolean;
  ownerId?: string;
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
  if (!demo) {
    return (
      <section className="seek-welcome">
        <Signal />
        <FriendlyGreeting ownerId={ownerId} />
        {show && <SuggestionStack titles={historyTitles} historyReady={historyReady} ownerId={ownerId} onPick={onPick} />}
      </section>
    );
  }
  return (
    <section className="seek-welcome seek-intro">
      {guestIntro}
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
          </div>
        </>
      )}
      <LandingProductOverview lang={lang} />
    </section>
  );
}

function FriendlyGreeting({ ownerId }: { ownerId?: string }) {
  const lang = useLang();
  const [visit] = useState(() => {
    const key = ownerId ? "igseek:greeting-last:" + ownerId : "";
    let previous: string | undefined;
    try { if (key) previous = sessionStorage.getItem(key) ?? undefined; } catch {}
    return { key, previous, now: new Date(), seed: Math.random() };
  });
  const text = welcomeGreeting(lang, visit.now, visit.seed, visit.previous);
  useEffect(() => {
    try { if (visit.key) sessionStorage.setItem(visit.key, text); } catch {}
  }, [text, visit.key]);
  return <h1>{text}</h1>;
}

const emptyTitles: readonly string[] = [];
function SuggestionStack({ titles = emptyTitles, historyReady, ownerId, onPick }: {
  titles?: readonly string[];
  historyReady: boolean;
  ownerId?: string;
  onPick: (prompt: string) => void;
}) {
  const lang = useLang();
  const nextLabel = ({ru:"Следующая подсказка",en:"Next suggestion",es:"Siguiente sugerencia",fr:"Suggestion suivante",ar:"الاقتراح التالي"})[lang];
  const groupLabel = ({ru:"Идеи для нового чата",en:"New chat suggestions",es:"Ideas para un nuevo chat",fr:"Idées pour un nouveau chat",ar:"أفكار لمحادثة جديدة"})[lang];
  const [seed] = useState(() => Math.random());
  const storageKey = ownerId ? "igseek:welcome-last:" + ownerId : "";
  const [previousFirst] = useState(() => {
    try { return storageKey ? sessionStorage.getItem(storageKey) ?? undefined : undefined; }
    catch { return undefined; }
  });
  const generated = useMemo(() => selectWelcomeSuggestions(titles, lang, seed, previousFirst), [titles,lang,seed,previousFirst]);
  // Once the visitor interacts, do not shuffle under their finger even if
  // cloud history finishes loading later in this visit.
  const [frozen, setFrozen] = useState<{lang: typeof lang; rows: typeof generated}>();
  const stack = frozen?.lang === lang ? frozen.rows : generated;
  const [active, setActive] = useState(0);
  const [direction, setDirection] = useState<"next" | "previous">("next");
  const card = stack[active % stack.length];
  const pointer = useRef<{x: number; y: number} | null>(null);
  const didSwipe = useRef(false);
  useEffect(() => {
    try { if (storageKey) sessionStorage.setItem(storageKey, stack[0].id); } catch {}
  }, [storageKey, stack]);
  const freeze = () => setFrozen({lang,rows:stack});
  const advance = (delta: number) => { setDirection(delta < 0 ? "previous" : "next"); freeze(); setActive(n => (n + delta + stack.length) % stack.length); };
  return (
    <div className="ig-welcome-deck" data-direction={direction} role="group" aria-label={groupLabel} data-history-ready={historyReady ? "true" : "false"}
      onKeyDown={event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        advance((event.key === "ArrowRight" ? 1 : -1) * (lang === "ar" ? -1 : 1));
      }}
      onPointerDown={event => {
        didSwipe.current = false;
        freeze();
        if (event.pointerType === "mouse" || (event.target as Element).closest(".ig-welcome-next")) return;
        pointer.current = {x:event.clientX,y:event.clientY};
      }}
      onPointerCancel={() => { pointer.current = null; }}
      onPointerUp={event => {
        const down = pointer.current;
        pointer.current = null;
        if (!down) return;
        const dx = event.clientX - down.x;
        const dy = event.clientY - down.y;
        if (Math.abs(dx) >= 38 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          didSwipe.current = true;
          advance((dx < 0 ? 1 : -1) * (lang === "ar" ? -1 : 1));
        }
      }}>
      <div className="ig-welcome-underlay" aria-hidden="true" />
      <div className="ig-welcome-card">
        <button type="button" className="ig-welcome-pick" onClick={() => {
          if (didSwipe.current) { didSwipe.current = false; return; }
          freeze();
          onPick(card.prompt);
        }} aria-label={card.title + ". " + card.detail}>
          <span key={card.id} className="ig-welcome-emoji" aria-hidden="true">
            <WelcomeSuggestionIcon id={card.id} topic={card.topic} />
          </span>
          <span className="ig-welcome-copy" aria-live="polite">
            <strong key={card.id + ":title"}>{card.title}</strong>
            <small key={card.id + ":detail"}>{card.detail}</small>
          </span>
        </button>
        <button type="button" className="ig-welcome-next" aria-label={nextLabel} title={nextLabel} onClick={() => advance(1)}>
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
