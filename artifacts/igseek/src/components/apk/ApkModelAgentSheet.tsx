import { Check, Lock, X } from "lucide-react";
import { ULTRA_FLAGSHIP_MODELS } from "@/lib/deepseek-models";

export type EffortLevel = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

type Option = { id: string; name: string; tag: string };
type AgentOption = { id: string; name: string; tag: string; description: string };

export const EFFORT_OPTIONS: { id: EffortLevel; labelRu: string; labelEn: string; hintRu: string; hintEn: string }[] = [
  { id: "none", labelRu: "Выкл", labelEn: "None", hintRu: "Мгновенно", hintEn: "Instant" },
  { id: "minimal", labelRu: "Мин.", labelEn: "Min", hintRu: "Быстро", hintEn: "Fast" },
  { id: "low", labelRu: "Низк.", labelEn: "Low", hintRu: "Стандарт", hintEn: "Default" },
  { id: "medium", labelRu: "Сред.", labelEn: "Med", hintRu: "Баланс", hintEn: "Balanced" },
  { id: "high", labelRu: "Выс.", labelEn: "High", hintRu: "Глубоко", hintEn: "Deep" },
  { id: "xhigh", labelRu: "Макс.", labelEn: "Max", hintRu: "Предел", hintEn: "Max" },
];

export function ApkModelAgentSheet({
  open,
  lang,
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
  lang: string;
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
  if (!open) return null;
  const isEn = lang === "en";
  const proAgents = new Set(["coder", "hacker", "creative"]);

  const modeShortHint = (id: string) => {
    if (id === "instinct") return isEn ? "Deep" : "Глубокий";
    if (id === "chat") return isEn ? "Balanced" : "Баланс";
    return isEn ? "Fast" : "Быстрый";
  };

  return (
    <div
      className="apk-model-sheet-layer fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 backdrop-blur-md p-0 md:p-4"
      onClick={onClose}
    >
      <section
        className="apk-model-sheet w-full md:max-w-[520px] rounded-t-[24px] md:rounded-[20px] border border-border/80 bg-background text-foreground shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? "Model and agent" : "Модель и агент"}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="apk-model-sheet-grabber md:hidden" />

        {/* Minimalist monochrome header */}
        <header className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-border/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/fox/fox-logo.png"
              alt="IGseek"
              className="h-6 w-6 rounded-md object-contain shrink-0"
            />
            <h2 className="text-[14px] font-semibold tracking-tight text-foreground truncate">
              {isEn ? "Model & Agent" : "Модель и агент"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? "Close" : "Закрыть"}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="max-h-[76vh] overflow-y-auto px-5 py-4 space-y-5">
          {/* 1. IGSEEK CORE MODES — SINGLE CLEAN ROW */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                {isEn ? "Mode" : "Режим"}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {isUltra ? "Ultra" : isPro ? "Pro" : "Free"}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {models.map((item) => {
                const selected = model === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectModel(item.id)}
                    aria-pressed={selected}
                    className={`flex flex-col items-start justify-between rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
                      selected
                        ? "border-foreground/60 bg-foreground/[0.07] text-foreground"
                        : "border-border/70 bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="text-[12.5px] font-semibold text-foreground truncate">
                        {item.name.replace(/^IGseek\s+/i, "")}
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-foreground" />}
                    </div>
                    <span className="mt-0.5 text-[10.5px] text-muted-foreground truncate">
                      {modeShortHint(item.id)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. MODELS WITH REAL COMPANY LOGOS — CLEAN 2-COLUMN MONOCHROME GRID */}
          {onSelectUltraModel && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                  {isEn ? "Models" : "Модели"}
                </span>
                <span className="text-[10.5px] font-medium text-muted-foreground">
                  {isUltra ? "IGseek Ultra" : isEn ? "Ultra required" : "Доступно в Ultra"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {/* Auto / IGseek Core */}
                <button
                  type="button"
                  onClick={() => {
                    if (!isUltra) {
                      onClose();
                      onOpenPro();
                    } else {
                      onSelectUltraModel("");
                    }
                  }}
                  aria-pressed={!ultraModel}
                  className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-all cursor-pointer ${
                    !ultraModel
                      ? "border-foreground/60 bg-foreground/[0.07]"
                      : "border-border/70 bg-transparent hover:border-foreground/30"
                  }`}
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40 p-1">
                    <img
                      src="/fox/fox-logo.png"
                      alt="IGseek"
                      className="h-4.5 w-4.5 object-contain"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold text-foreground leading-tight">
                      {isEn ? "Auto" : "Авто"}
                    </div>
                    <div className="truncate text-[10px] text-muted-foreground leading-tight mt-0.5">
                      IGseek Core
                    </div>
                  </div>
                  {!ultraModel && <Check className="h-3.5 w-3.5 shrink-0 text-foreground" />}
                </button>

                {/* 9 Flagship Models with official company logos */}
                {ULTRA_FLAGSHIP_MODELS.map((m) => {
                  const selected = isUltra && ultraModel === m.id;
                  const locked = !isUltra;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (locked) {
                          onClose();
                          onOpenPro();
                        } else {
                          onSelectUltraModel(m.id);
                        }
                      }}
                      aria-pressed={selected}
                      className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-all cursor-pointer ${
                        selected
                          ? "border-foreground/60 bg-foreground/[0.07]"
                          : locked
                            ? "border-border/60 bg-transparent opacity-65 hover:opacity-100 hover:border-foreground/30"
                            : "border-border/70 bg-transparent hover:border-foreground/30"
                      }`}
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40 p-1.5">
                        <img
                          src={m.logo}
                          alt={m.provider}
                          className={`h-4 w-4 object-contain ${m.invertOnDark ? "dark:invert" : ""}`}
                          loading="lazy"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-semibold text-foreground leading-tight">
                          {m.name}
                        </div>
                        <div className="truncate text-[10px] text-muted-foreground leading-tight mt-0.5">
                          {m.provider}
                        </div>
                      </div>
                      {locked ? (
                        <Lock className="h-3 w-3 shrink-0 text-muted-foreground" />
                      ) : (
                        selected && <Check className="h-3.5 w-3.5 shrink-0 text-foreground" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. REASONING EFFORT — COMPACT SINGLE-ROW BAR */}
          {onSelectEffort && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                  {isEn ? "Reasoning" : "Рассуждение"}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {isPro
                    ? (isEn
                        ? (EFFORT_OPTIONS.find((opt) => opt.id === effort)?.labelEn ?? "Low")
                        : (EFFORT_OPTIONS.find((opt) => opt.id === effort)?.labelRu ?? "Низк."))
                    : (isEn ? "Low (Free)" : "Низк. (Free)")}
                </span>
              </div>
              <div className="grid grid-cols-6 gap-1 rounded-xl border border-border/70 bg-muted/30 p-1">
                {EFFORT_OPTIONS.map((opt) => {
                  const effectiveEffort: EffortLevel = isPro ? effort : "low";
                  const active = effectiveEffort === opt.id;
                  const locked = !isPro && opt.id !== "low";
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (locked) {
                          onClose();
                          onOpenPro();
                        } else {
                          onSelectEffort(opt.id);
                        }
                      }}
                      aria-pressed={active}
                      aria-disabled={locked}
                      className={`flex items-center justify-center gap-0.5 rounded-lg py-1.5 px-1 text-[11px] font-medium transition-all cursor-pointer ${
                        active
                          ? "bg-foreground text-background shadow-xs"
                          : locked
                            ? "text-muted-foreground/50 hover:text-muted-foreground"
                            : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span className="truncate">{isEn ? opt.labelEn : opt.labelRu}</span>
                      {locked && <Lock className="h-2.5 w-2.5 shrink-0 opacity-70" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. AGENT PERSONA — CLEAN MONOCHROME ROW */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
              {isEn ? "Agent" : "Роль агента"}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {agents.map((item) => {
                const selected = agent === item.id;
                const locked = proAgents.has(item.id) && !isPro;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.description}
                    onClick={() => {
                      if (locked) {
                        onClose();
                        onOpenPro();
                      } else {
                        onSelectAgent(item.id);
                      }
                    }}
                    aria-pressed={selected}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-all cursor-pointer ${
                      selected
                        ? "border-foreground/60 bg-foreground/[0.08] text-foreground"
                        : "border-border/70 bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                    } ${locked ? "opacity-65" : ""}`}
                  >
                    <span>{item.name}</span>
                    {locked && <Lock className="h-3 w-3 text-muted-foreground" />}
                    {selected && <Check className="h-3 w-3 text-foreground" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Clean footer */}
        <div className="flex items-center justify-between gap-3 border-t border-border/70 px-5 py-3">
          <span className="text-[11px] text-muted-foreground truncate">
            {isEn ? "Applied to new messages" : "Применяется к новым сообщениям"}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-foreground px-4 py-1.5 text-[12px] font-semibold text-background transition-opacity hover:opacity-90 cursor-pointer"
          >
            {isEn ? "Done" : "Готово"}
          </button>
        </div>
      </section>
    </div>
  );
}
