import { Check, ChevronDown, Crown, X } from "lucide-react";

type Option = { id: string; name: string; tag: string };
type AgentOption = { id: string; name: string; tag: string; description: string };

export function ApkModelAgentSheet({
  open,
  lang,
  isPro,
  model,
  agent,
  models,
  agents,
  onClose,
  onSelectModel,
  onSelectAgent,
  onOpenPro,
}: {
  open: boolean;
  lang: string;
  isPro: boolean;
  model: string;
  agent: string;
  models: Option[];
  agents: AgentOption[];
  onClose: () => void;
  onSelectModel: (id: string) => void;
  onSelectAgent: (id: string) => void;
  onOpenPro: () => void;
}) {
  if (!open) return null;
  const isEn = lang === "en";
  const proAgents = new Set(["coder", "hacker", "creative"]);

  return (
    <div className="apk-model-sheet-layer" onClick={onClose}>
      <section
        className="apk-model-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? "Model and agent" : "Модель и агент"}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="apk-model-sheet-grabber" />
        <header className="apk-model-sheet-header">
          <div className="apk-model-sheet-title-mark">IG</div>
          <div className="min-w-0 flex-1">
            <h2>{isEn ? "Model & Agent" : "Модель и агент"}</h2>
            <p>{isEn ? "Tune the assistant for this chat" : "Настройте помощника для диалога"}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={isEn ? "Close" : "Закрыть"}>
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="apk-model-sheet-scroll">
          <div className="apk-model-sheet-label">{isEn ? "MODEL" : "МОДЕЛЬ"}</div>
          <div className="apk-model-sheet-options">
            {models.map((item) => {
              const selected = model === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { onSelectModel(item.id); onClose(); }}
                  className={`apk-model-sheet-option ${selected ? "is-selected" : ""}`}
                  aria-pressed={selected}
                >
                  <span className="min-w-0 flex-1 text-left">
                    <span className="apk-model-sheet-option-name">{item.name}</span>
                    <span className="apk-model-sheet-option-meta">{item.tag}</span>
                  </span>
                  <span className="apk-model-sheet-plan">{isPro ? "Pro" : "Free"}</span>
                  {selected && <Check className="h-4 w-4 shrink-0 text-[var(--brand)]" />}
                </button>
              );
            })}
          </div>

          <div className="apk-model-sheet-label apk-model-sheet-agent-label">
            {isEn ? "AGENT PERSONA" : "РОЛЬ АГЕНТА"}
          </div>
          <div className="apk-model-sheet-agents">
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
                  className={`apk-model-sheet-agent ${selected ? "is-selected" : ""} ${locked ? "is-locked" : ""}`}
                  aria-pressed={selected}
                >
                  <span>{item.name}</span>
                  {locked && <Crown className="h-3 w-3" />}
                  {selected && <Check className="h-3 w-3" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="apk-model-sheet-footer">
          <span>{isEn ? "Changes apply to new messages" : "Изменения применяются к новым сообщениям"}</span>
          <button type="button" onClick={onClose}>
            {isEn ? "Done" : "Готово"} <ChevronDown className="h-4 w-4" />
          </button>
        </div>
      </section>
    </div>
  );
}
