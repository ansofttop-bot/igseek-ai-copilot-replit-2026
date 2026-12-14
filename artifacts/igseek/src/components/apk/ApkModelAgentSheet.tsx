import { Check, ChevronDown, Crown, Gauge, X } from "lucide-react";

export type EffortLevel = "low" | "medium" | "high";

type Option = { id: string; name: string; tag: string };
type AgentOption = { id: string; name: string; tag: string; description: string };

const EFFORT_OPTIONS: { id: EffortLevel; labelRu: string; labelEn: string; hintRu: string; hintEn: string }[] = [
  { id: "low", labelRu: "Низкий", labelEn: "Low", hintRu: "Быстро", hintEn: "Fast" },
  { id: "medium", labelRu: "Средний", labelEn: "Medium", hintRu: "Баланс", hintEn: "Balanced" },
  { id: "high", labelRu: "Высокий", labelEn: "High", hintRu: "Глубоко", hintEn: "Deep" },
];

export function ApkModelAgentSheet({
  open,
  lang,
  isPro,
  model,
  effort = "medium",
  agent,
  models,
  agents,
  onClose,
  onSelectModel,
  onSelectEffort,
  onSelectAgent,
  onOpenPro,
}: {
  open: boolean;
  lang: string;
  isPro: boolean;
  model: string;
  effort?: EffortLevel;
  agent: string;
  models: Option[];
  agents: AgentOption[];
  onClose: () => void;
  onSelectModel: (id: string) => void;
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
              {isEn ? "Tune intelligence level, effort and persona" : "Выберите модель, глубину рассуждения и роль агента"}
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
          {/* MODELS */}
          <div className="space-y-2">
            <div className="apk-model-sheet-label text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {isEn ? "MODEL" : "Модель"}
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
                      {isPro ? "Pro" : "Free"}
                    </span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-[var(--brand)]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* EFFORT SELECTOR RIGHT NEXT TO MODEL */}
          {onSelectEffort && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="apk-model-sheet-label inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  <Gauge className="h-3.5 w-3.5 text-[var(--brand)]" />
                  {isEn ? "REASONING EFFORT" : "Глубина рассуждения"}
                </span>
                <span className="font-mono text-[10.5px] uppercase text-muted-foreground">
                  {isEn ? effort : EFFORT_OPTIONS.find(opt => opt.id === effort)?.labelRu}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 rounded-2xl border border-border/80 bg-surface/60 p-1.5">
                {EFFORT_OPTIONS.map((opt) => {
                  const active = effort === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSelectEffort(opt.id)}
                      aria-pressed={active}
                      className={`flex flex-col items-center justify-center rounded-xl py-2 px-2 transition-all cursor-pointer ${
                        active
                          ? "bg-[var(--brand)] text-white shadow-sm"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      }`}
                    >
                      <span className="text-[12px] font-semibold leading-tight">
                        {isEn ? opt.labelEn : opt.labelRu}
                      </span>
                      <span className={`text-[10px] leading-tight mt-0.5 ${active ? "text-white/80" : "text-muted-foreground/80"}`}>
                        {isEn ? opt.hintEn : opt.hintRu}
                      </span>
                    </button>
                  );
                })}
              </div>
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
