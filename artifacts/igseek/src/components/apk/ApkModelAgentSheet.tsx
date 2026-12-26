import { useRef, useState } from "react";
import "@/styles/model-sheet-legacy.css";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, Check, ChevronRight, Lock, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { ULTRA_FLAGSHIP_MODELS } from "@/lib/deepseek-models";

export type EffortLevel = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

type Option = { id: string; name: string; tag: string };
type AgentOption = { id: string; name: string; tag: string; description: string };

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

export function ApkModelAgentSheet({
  open,
  isPro,
  isUltra = false,
  model,
  ultraModel = "",
  effort = "low",
  agent,
  models,
  agents,
  onClose,
  onSelectModel,
  onSelectUltraModel,
  onSelectEffort,
  onSelectAgent,
  onOpenPro,
}: {
  open: boolean;
  isPro: boolean;
  isUltra?: boolean;
  model: string;
  ultraModel?: string;
  effort?: EffortLevel;
  agent: string;
  models: Option[];
  agents: AgentOption[];
  onClose: () => void;
  onSelectModel: (id: string) => void;
  onSelectUltraModel?: (id: string) => void;
  onSelectEffort?: (level: EffortLevel) => void;
  onSelectAgent: (id: string) => void;
  onOpenPro: () => void;
}) {
  const t = useT();
  const [page, setPage] = useState<Page>("main");
  const opener = useRef<HTMLElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const back = () => {
    setPage("main");
    requestAnimationFrame(() => title.current?.focus());
  };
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
  const activeLevel = isPro ? effort : "low";
  const link = (target: Page, detail: string) => (
    <button
      className="seek-choice-link"
      onClick={() => {
        setPage(target);
        requestAnimationFrame(() => title.current?.focus());
      }}
    >
      {t(pages[target])}
      <small>{detail}</small>
      <ChevronRight aria-hidden="true" />
    </button>
  );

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
            title.current?.focus();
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
          <div className="seek-choice-body" key={page} data-level={page === "main" ? "root" : "detail"}>
            {page === "main" && (
              <>
                {models.map((item) => (
                  <button
                    key={item.id}
                    aria-pressed={model === item.id}
                    onClick={() => onSelectModel(item.id)}
                  >
                    <span>
                      {item.name}
                      <small>{t(hints[item.id] ?? item.tag)}</small>
                    </span>
                    {model === item.id && <Check />}
                  </button>
                ))}
                <div className="seek-choice-links">
                  {onSelectUltraModel && link("models", currentModel ? currentModel.name : t("Auto"))}
                  {onSelectEffort && link("effort", t(levels[activeLevel]))}
                  {link("agent", agents.find((item) => item.id === agent)?.name ?? agent)}
                </div>
              </>
            )}
            {page === "models" && onSelectUltraModel && (
              <>
                <button
                  aria-pressed={!currentModel}
                  onClick={() => select(!isUltra, () => onSelectUltraModel(""))}
                >
                  <img src="/fox/fox-logo.png" alt="" />
                  <span>
                    {t("Auto")}
                    <small>IGseek Core</small>
                  </span>
                  {!currentModel && <Check />}
                </button>
                {ULTRA_FLAGSHIP_MODELS.map((item) => (
                  <button
                    key={item.id}
                    aria-pressed={isUltra && item.id === ultraModel}
                    onClick={() => select(!isUltra, () => onSelectUltraModel(item.id))}
                  >
                    <img alt="" src={item.logo} className={item.invertOnDark ? "dark:invert" : ""} />
                    <span>
                      {item.name}
                      <small>{item.provider}</small>
                    </span>
                    {!isUltra ? <Lock aria-label="Ultra" /> : item.id === ultraModel && <Check />}
                  </button>
                ))}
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
