import { Check, ChevronDown, Crown, Flame, Gauge, Lock, X } from "lucide-react";
import { ULTRA_FLAGSHIP_MODELS } from "@/lib/deepseek-models";

export type EffortLevel = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

type Option = { id: string; name: string; tag: string };
type AgentOption = { id: string; name: string; tag: string; description: string };

export const EFFORT_OPTIONS: { id: EffortLevel; labelRu: string; labelEn: string; hintRu: string; hintEn: string }[] = [
  { id: "none", labelRu: "Выкл", labelEn: "None", hintRu: "Мгновенно", hintEn: "Instant" },
  { id: "minimal", labelRu: "Мин.", labelEn: "Minimal", hintRu: "Очень быстро", hintEn: "Fastest" },
  { id: "low", labelRu: "Низкий", labelEn: "Low", hintRu: "По умолчанию", hintEn: "Default" },
  { id: "medium", labelRu: "Средний", labelEn: "Medium", hintRu: "Баланс", hintEn: "Balanced" },
  { id: "high", labelRu: "Высокий", labelEn: "High", hintRu: "Глубоко", hintEn: "Deep" },
  { id: "xhigh", labelRu: "Макс.", labelEn: "Max", hintRu: "Предел", hintEn: "Maximum" },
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

  const modelTierHint = (id: string) => {
    if (id === "instinct") return isEn ? "2-pass deep analysis · Max memory" : "2-этапный анализ · Макс. память";
    if (id === "chat") return isEn ? "Precision balanced · Long context" : "Точный баланс · Длинный контекст";
    return isEn ? "Fast single-pass · Compact" : "Быстрый отклик · Лёгкий режим";
  };

  return (
    <div
      className="apk-model-sheet-layer fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/55 backdrop-blur-sm p-0 md:p-4"
      onClick={onClose}
    >
      <section
        className="apk-model-sheet w-full md:max-w-[460px] rounded-t-[26px] md:rounded-[24px] border border-border bg-background/98 shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? "Model, effort and agent" : "Модель, уровень рассуждения и агент"}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="apk-model-sheet-grabber md:hidden" />
        <header className="apk-model-sheet-header flex items-center gap-3 px-5 py-4 border-b border-border/80">
          <div className="apk-model-sheet-title-mark flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--brand)] text-xs font-extrabold text-white">
            IG
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-foreground">
              {isEn ? "Model & Effort" : "Модель и агент"}
            </h2>
            <p className="text-[11px] text-muted-foreground">
              {isEn ? "Tune intelligence level, flagship model and persona" : "Выберите модель, флагман Ultra, глубину рассуждения и роль"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? "Close" : "Закрыть"}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="apk-model-sheet-scroll max-h-[72vh] overflow-y-auto px-5 py-4 space-y-5">
          {/* IGSEEK CORE MODES */}
          <div className="space-y-2">
            <div className="apk-model-sheet-label text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {isEn ? "IGSEEK ENGINE MODE" : "Режим IGseek"}
            </div>
            <div className="apk-model-sheet-options flex flex-col gap-2">
              {models.map((item) => {
                const selected = model === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectModel(item.id)}
                    className={`apk-model-sheet-option flex w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all cursor-pointer ${
                      selected
                        ? "is-selected border-[var(--brand)] bg-[var(--brand-soft)] shadow-xs"
                        : "border-border/80 bg-surface/60 hover:border-foreground/25"
                    }`}
                    aria-pressed={selected}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="apk-model-sheet-option-name block text-[13px] font-semibold text-foreground">
                        {item.name}
                      </span>
                      <span className="apk-model-sheet-option-meta block text-[11px] text-muted-foreground">
                        {modelTierHint(item.id)}
                      </span>
                    </span>
                    <span className="apk-model-sheet-plan rounded-full border border-border/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {isUltra ? "Ultra" : isPro ? "Pro" : "Free"}
                    </span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-[var(--brand)]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* IGSEEK ULTRA — FLAGSHIP MODEL PICKER */}
          {onSelectUltraModel && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="apk-model-sheet-label inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-violet-400">
                  <Flame className="h-3.5 w-3.5 text-violet-400" />
                  {isEn ? "ULTRA FLAGSHIP MODEL" : "Флагманская модель Ultra"}
                </span>
                <span className="rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-600 px-2 py-0.5 text-[9.5px] font-bold text-white">
                  ULTRA
                </span>
              </div>

              <div className="grid grid-cols-1 gap-1.5">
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
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                    !ultraModel
                      ? "border-violet-500/70 bg-violet-500/12"
                      : "border-border/75 bg-surface/50 hover:border-foreground/25"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] font-semibold text-foreground">
                      {isEn ? "Auto · IGseek Core" : "Авто · Движок IGseek"}
                    </span>
                    <span className="block text-[10.5px] text-muted-foreground">
                      {isEn ? "Default optimized DeepSeek V4 Flash routing" : "Стандартная быстрая маршрутизация IGseek"}
                    </span>
                  </span>
                  {!ultraModel && <Check className="h-3.5 w-3.5 shrink-0 text-violet-400" />}
                </button>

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
                      className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                        selected
                          ? "border-violet-500 bg-violet-500/15 shadow-xs"
                          : locked
                            ? "border-border/60 bg-surface/35 opacity-80 hover:border-violet-500/40"
                            : "border-border/75 bg-surface/55 hover:border-violet-400/50"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-foreground">
                          <span className="truncate">{m.name}</span>
                          <span className="rounded-md bg-muted px-1.5 py-0.2 text-[9.5px] font-medium text-muted-foreground">
                            {m.provider}
                          </span>
                        </span>
                        <span className="block text-[10.5px] text-muted-foreground truncate">
                          {isEn ? m.hintEn : m.hintRu}
                        </span>
                      </span>
                      <span className="rounded-full border border-violet-500/35 bg-violet-500/10 px-2 py-0.5 text-[9.5px] font-semibold text-violet-400 shrink-0">
                        {m.badge}
                      </span>
                      {locked ? (
                        <Lock className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                      ) : (
                        selected && <Check className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                      )}
                    </button>
                  );
                })}
              </div>

              {!isUltra && (
                <p className="text-[11px] text-muted-foreground">
                  {isEn
                    ? "Activate IGseek Ultra to switch between GPT-6.3 Astra, Grok 4.7, DeepSeek V4 Pro, Qwen 3.8 Max, Kimi K3.1 Pro and more."
                    : "Подключите IGseek Ultra, чтобы выбирать GPT-6.3 Astra, Grok 4.7, DeepSeek V4 Pro, Qwen 3.8 Max, Kimi K3.1 Pro и другие флагманы."}
                </p>
              )}
            </div>
          )}

          {/* EFFORT SELECTOR RIGHT NEXT TO MODEL */}
          {onSelectEffort && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="apk-model-sheet-label inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  <Gauge className="h-3.5 w-3.5 text-[var(--brand)]" />
                  {isEn ? "REASONING EFFORT" : "Глубина рассуждения"}
                </span>
                <span className="font-mono text-[10.5px] uppercase text-muted-foreground">
                  {isPro
                    ? (isEn ? (EFFORT_OPTIONS.find(opt => opt.id === effort)?.labelEn ?? "Low") : (EFFORT_OPTIONS.find(opt => opt.id === effort)?.labelRu ?? "Низкий"))
                    : (isEn ? "Low (Free)" : "Низкий (Free)")}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-border/80 bg-surface/60 p-1.5">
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
                      className={`flex flex-col items-center justify-center rounded-xl py-2 px-2 transition-all cursor-pointer ${
                        active
                          ? "bg-[var(--brand)] text-white shadow-sm"
                          : locked
                            ? "text-muted-foreground/60 hover:bg-muted/40 opacity-75"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1 text-[12px] font-semibold leading-tight">
                        <span>{isEn ? opt.labelEn : opt.labelRu}</span>
                        {locked && <Lock className="h-2.5 w-2.5 text-[var(--brand)]" />}
                      </span>
                      <span className={`text-[10px] leading-tight mt-0.5 ${active ? "text-white/80" : "text-muted-foreground/80"}`}>
                        {isEn ? opt.hintEn : opt.hintRu}
                      </span>
                    </button>
                  );
                })}
              </div>
              {!isPro && (
                <p className="text-[11px] text-muted-foreground">
                  {isEn
                    ? "Free plan is fixed at Low effort. Upgrade to Pro or Ultra to choose any level."
                    : "На бесплатном плане зафиксирован уровень «Низкий». В Pro и Ultra доступен любой уровень от «Выкл» до «Макс.»."}
                </p>
              )}
            </div>
          )}

          {/* AGENT PERSONA */}
          <div className="space-y-2">
            <div className="apk-model-sheet-label apk-model-sheet-agent-label text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {isEn ? "AGENT PERSONA" : "Роль агента"}
            </div>
            <div className="apk-model-sheet-agents flex flex-wrap gap-2">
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
                    className={`apk-model-sheet-agent inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                      selected
                        ? "is-selected border-[var(--brand)] bg-[var(--brand-soft)] text-foreground font-semibold"
                        : "border-border/80 bg-surface/60 text-muted-foreground hover:text-foreground"
                    } ${locked ? "is-locked opacity-75" : ""}`}
                    aria-pressed={selected}
                  >
                    <span>{item.name}</span>
                    {locked && <Crown className="h-3 w-3 text-[var(--brand)]" />}
                    {selected && <Check className="h-3 w-3 text-[var(--brand)]" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="apk-model-sheet-footer flex items-center justify-between gap-3 border-t border-border/80 px-5 py-3">
          <span className="text-[11px] text-muted-foreground">
            {isEn ? "Changes apply to new messages" : "Изменения применяются к новым сообщениям"}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--brand)] px-4 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 cursor-pointer"
          >
            {isEn ? "Done" : "Готово"} <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>
    </div>
  );
}
