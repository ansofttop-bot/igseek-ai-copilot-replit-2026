import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, Bot, Check, ChevronRight, Clock3, FlaskConical, Layers, Lock, MessageCircle, Orbit, SlidersHorizontal, X, Zap } from "lucide-react";
import { useT, useLang } from "@/lib/i18n";
import { FREEDOM_PROFILE } from "@/lib/model-choice";
import { ULTRA_FLAGSHIP_MODELS } from "@/lib/deepseek-models";

export type EffortLevel = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

type Option = { id: string; name: string; tag: string };
type AgentOption = { id: string; name: string; tag: string; description: string };

// Display only. These rows must never enter the server's model allowlist.
const unavailableModels = [
  { name: "GPT-6.3 Astra", logo: "openai", invert: true },
  { name: "Grok 4.7", logo: "xai", invert: true },
  { name: "DeepSeek V4 Flash", logo: "deepseek" },
  { name: "DeepSeek V4.1 Direct", logo: "deepseek" },
  { name: "Qwen 3.8 Max", logo: "qwen" },
  { name: "Kimi K3.1 Pro", logo: "kimi" },
  { name: "Nemotron 3 Ultra", logo: "nvidia" },
  { name: "MiniMax M4", logo: "minimax" },
];

const levels: Record<EffortLevel, string> = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Max",
};
const hints: Record<string, string> = {
  instinct: "Complex tasks and detailed analysis",
  chat: "Everyday questions and writing",
  f1: "Short answers with minimal delay",
};
const pages = { main: "AI Model", models: "More models", effort: "Reasoning level", agent: "Agent" };
type Page = keyof typeof pages;
const modelIcons: Record<string, typeof Orbit> = { instinct: Orbit, chat: MessageCircle, f1: Zap };
const linkIcons = { models: Layers, effort: SlidersHorizontal, agent: Bot };

export function ApkModelAgentSheet({
  open,
  isPro,
  isUltra = false,
  model,
  ultraModel = "",
  freedomSelected = false,
  originAvailable = false,
  originSelected = false,
  onSelectOrigin,
  origin14Authorized=false,
  origin14Available=false,
  origin14Selected=false,
  onSelectOrigin14,
  origin9MilanAuthorized=false,
  origin9MilanAvailable=false,
  origin9MilanSelected=false,
  onSelectOrigin9Milan,
  effort = "low",
  agent,
  models,
  agents,
  onClose,
  onSelectModel,
  onSelectModelChoice,
  onSelectEffort,
  onSelectAgent,
  onOpenPro,
}: {
  open: boolean;
  isPro: boolean;
  isUltra?: boolean;
  model: string;
  ultraModel?: string;
  freedomSelected?: boolean;
  originAvailable?: boolean;
  originSelected?: boolean;
  onSelectOrigin?: () => void;
  origin14Authorized?: boolean;
  origin14Available?: boolean;
  origin14Selected?: boolean;
  onSelectOrigin14?: () => void;
  origin9MilanAuthorized?: boolean;
  origin9MilanAvailable?: boolean;
  origin9MilanSelected?: boolean;
  onSelectOrigin9Milan?: () => void;
  effort?: EffortLevel;
  agent: string;
  models: Option[];
  agents: AgentOption[];
  onClose: () => void;
  onSelectModel: (id: string) => void;
  onSelectModelChoice?: (id: string) => void;
  onSelectEffort?: (level: EffortLevel) => void;
  onSelectAgent: (id: string) => void;
  onOpenPro: () => void;
}) {
  const t = useT();
  const originLang=useLang();

  const [page, setPage] = useState<Page>("main");
  const opener = useRef<HTMLElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const oldHeight = useRef<number | null>(null);
  const changePage = (next: Page) => {
    if (page === next) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // offsetHeight is the actual current size even halfway through a previous
    // resize, and (unlike getBoundingClientRect) ignores the portal's scale.
    oldHeight.current = !reduced && bodyRef.current ? bodyRef.current.offsetHeight : null;
    setPage(next);
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
  };
  useLayoutEffect(() => {
    const body = bodyRef.current, from = oldHeight.current;
    oldHeight.current = null;
    if (!open || !body || from === null || typeof body.animate !== "function") return;
    const to = body.offsetHeight;
    if (!from || !to || Math.abs(from - to) < 2) return;
    // Only the small, scrollable menu body changes height; the heading, origin
    // and max-height relative to the native viewport stay fixed. No timers,
    // React updates or JS layout reads per frame, and no permanent inline size.
    const transition = body.animate([{ height: from + "px" }, { height: to + "px" }], {
      duration: 190, easing: "cubic-bezier(.2,.75,.22,1)",
    });
    return () => transition.cancel();
  }, [page, open]);
  const back = () => changePage("main");
  const close = onClose;
  const select = (locked: boolean, action: () => void) => {
    if (locked) {
      close();
      onOpenPro();
      return;
    }
    action();
    back();
  };
  const currentModel = isUltra && ULTRA_FLAGSHIP_MODELS.find((item) => item.id === ultraModel);
  const autoSelected = !currentModel && !freedomSelected && !originSelected&&!origin14Selected&&!origin9MilanSelected;
  const choiceName = freedomSelected ? FREEDOM_PROFILE.name : currentModel ? currentModel.name : t("Auto");
  const chooseProfile = (id: "" | typeof FREEDOM_PROFILE.id) => {
    onSelectModelChoice?.(id);
    back();
  };
  const profileChoices = (
    <>
      <button
        aria-pressed={autoSelected}
        onClick={() => chooseProfile("")}
      >
        <img src="/fox/fox-logo.png" alt="" />
        <span>
          {t("Auto")}
          <small>IGseek Core</small>
        </span>
        {autoSelected && <Check />}
      </button>
      <button
        aria-pressed={freedomSelected}
        onClick={() => chooseProfile(FREEDOM_PROFILE.id)}
      >
        <span className="ig-freedom-logo" aria-hidden="true" />
        <span>
          {FREEDOM_PROFILE.name}
          <small>{t("Same routing as Auto")}</small>
        </span>
        {freedomSelected && <Check />}
      </button>
    </>
  );
  const unavailableLabel = t("Temporarily unavailable");
  const activeLevel = isPro ? effort : "low";
  const link = (target: keyof typeof linkIcons, detail: string) => {
    const Icon = linkIcons[target];
    return (
      <button className="seek-choice-link" onClick={() => changePage(target)}>
        <Icon className="seek-choice-icon" aria-hidden="true" />
        <span>{t(pages[target])}</span>
        <small>{detail}</small>
        <ChevronRight aria-hidden="true" />
      </button>
    );
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="seek-choice-shade ig-model-shade" />
        <Dialog.Content
          className="seek-choice ig-model-sheet"
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            setPage("main");
            opener.current = document.activeElement as HTMLElement | null;
            title.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (document.activeElement === document.body) opener.current?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(event) => {
            if (page !== "main") {
              event.preventDefault();
              back();
            }
          }}
        >
          <header>
            {page !== "main" && (
              <button aria-label={t("Back")} onClick={back}>
                <ArrowLeft />
              </button>
            )}
            <Dialog.Title ref={title} tabIndex={-1}>
              {t(pages[page])}
            </Dialog.Title>
            <small>{isUltra ? "Ultra" : isPro ? "Pro" : "Free"}</small>
            <Dialog.Close aria-label={t("Close")}>
              <X />
            </Dialog.Close>
          </header>
          <div className="seek-choice-body" ref={bodyRef} key={page} data-level={page === "main" ? "root" : "detail"}>
            {page === "main" && (
              <>
                {models.map((item) => {
                  const Icon = modelIcons[item.id] ?? Layers;
                  return (
                    <button key={item.id} aria-pressed={!originSelected&&!origin14Selected&&!origin9MilanSelected && model === item.id} onClick={() => onSelectModel(item.id)}>
                      <Icon className="seek-choice-icon" aria-hidden="true" />
                      <span>
                        {item.name}
                        <small>{t(hints[item.id] ?? item.tag)}</small>
                      </span>
                      {!originSelected&&!origin14Selected&&!origin9MilanSelected && model === item.id && <Check aria-hidden="true" />}
                    </button>
                  );
                })}
                {originAvailable && onSelectOrigin && <button type="button" aria-pressed={originSelected} data-testid="origin-model-choice" onClick={()=>{onSelectOrigin();close();}}>
                  <FlaskConical className="seek-choice-icon" aria-hidden="true" />
                  <span>IGseek Origin 9B<small>{originLang==="ru"?"Собственная модель · тест команды":"Our model · team preview"}</small></span>
                  {originSelected && <Check aria-hidden="true" />}
                </button>}
                {(origin14Authorized||origin14Selected) && onSelectOrigin14 && <button type="button" disabled={!origin14Available} aria-pressed={origin14Selected} data-testid="origin14-model-choice" onClick={()=>{onSelectOrigin14();close();}}>
                  <FlaskConical className="seek-choice-icon" aria-hidden="true" />
                  <span>IGseek Origin 14B · V1<small>{origin14Available?(originLang==="ru"?"Дообученная V1 · тест команды":"Fine-tuned V1 · team preview"):(originLang==="ru"?"Сервер недоступен":"Server unavailable")}</small></span>
                  {origin14Selected && <Check aria-hidden="true" />}
                </button>}
                {(origin9MilanAuthorized||origin9MilanSelected) && onSelectOrigin9Milan && <button type="button" disabled={!origin9MilanAvailable} aria-pressed={origin9MilanSelected} data-testid="origin9-milan-model-choice" onClick={()=>{onSelectOrigin9Milan();close();}}>
                  <FlaskConical className="seek-choice-icon" aria-hidden="true" />
                  <span>IGseek Origin 9B · V5<small>{origin9MilanAvailable?(originLang==="ru"?"Milan · закрытый тест команды":"Milan · private team preview"):(originLang==="ru"?"Недоступна":"Unavailable")}</small></span>
                  {origin9MilanSelected && <Check aria-hidden="true" />}
                </button>}
                {!isUltra && onSelectModelChoice && (
                  <div className="seek-choice-links" role="group" aria-label={t("Model profile")}>
                    <small className="ig-profile-heading">{t("Model profile")}</small>
                    {profileChoices}
                  </div>
                )}
                <div className="seek-choice-links">
                  {onSelectModelChoice && link("models", isUltra ? choiceName : "")}
                  {!origin14Selected&&!origin9MilanSelected&&onSelectEffort && link("effort", t(levels[activeLevel]))}
                  {!origin14Selected&&!origin9MilanSelected&&link("agent", agents.find((item) => item.id === agent)?.name ?? agent)}
                </div>
              </>
            )}
            {page === "models" && onSelectModelChoice && (
              <>
                {profileChoices}
                {ULTRA_FLAGSHIP_MODELS.map((item) => (
                  <button
                    key={item.id}
                    aria-pressed={isUltra && item.id === ultraModel}
                    onClick={() => select(!isUltra, () => onSelectModelChoice(item.id))}
                  >
                    <img alt="" src={item.logo} className={item.invertOnDark ? "dark:invert" : ""} />
                    <span>
                      {item.name}
                      <small>{item.provider}</small>
                    </span>
                    {!isUltra ? <Lock aria-label="Ultra" /> : item.id === ultraModel && <Check />}
                  </button>
                ))}
                <div className="seek-choice-links seek-unavailable-models">
                  {unavailableModels.map((item) => (
                    <button key={item.name} type="button" disabled title={unavailableLabel}>
                      <img alt="" src={`/logos/${item.logo}.svg`} className={item.invert ? "dark:invert" : ""} />
                      <span>
                        {item.name}
                        <small>{unavailableLabel}</small>
                      </span>
                      <Clock3 aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </>
            )}
            {page === "effort" &&
              onSelectEffort &&
              (Object.keys(levels) as EffortLevel[]).map((id) => {
                const locked = !isPro && id !== "low";
                return (
                  <button
                    key={id}
                    aria-pressed={activeLevel === id}
                    onClick={() => select(locked, () => onSelectEffort(id))}
                  >
                    {t(levels[id])}
                    {locked ? <Lock aria-label="Pro" /> : id === activeLevel && <Check />}
                  </button>
                );
              })}
            {page === "agent" &&
              agents.map((item) => {
                const locked = !isPro && ["coder", "hacker", "creative"].includes(item.id);
                return (
                  <button
                    key={item.id}
                    title={item.description}
                    aria-pressed={agent === item.id}
                    onClick={() => select(locked, () => onSelectAgent(item.id))}
                  >
                    {item.name}
                    {locked ? <Lock aria-label="Pro" /> : item.id === agent && <Check />}
                  </button>
                );
              })}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
