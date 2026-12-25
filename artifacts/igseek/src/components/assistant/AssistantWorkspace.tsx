import { ListChecks, MessagesSquare } from "lucide-react";
import { useT } from "@/lib/i18n";
import "./assistant-layout.css";
import { useEffect, useState, type ReactNode } from "react";
import type { AssistantWorkspaceMode } from "@/lib/workspace-navigation";

export function AssistantWorkspace({ mode, onModeChange, prepareConversation, conversation, plans }: {
  mode: AssistantWorkspaceMode;
  onModeChange: (mode: AssistantWorkspaceMode) => void;
  prepareConversation: boolean;
  conversation: ReactNode;
  plans: ReactNode;
}) {
  // Don't mount either tool until opened. Once opened, keep drafts, in-flight
  // work, and step progress when switching modes within this Assistant.
  const t = useT();
  const [visited, setVisited] = useState(() => new Set([mode]));
  useEffect(() => {
    setVisited(previous => {
      if (previous.has(mode) && (!prepareConversation || previous.has("conversation"))) return previous;
      const next = new Set(previous).add(mode);
      if (prepareConversation) next.add("conversation");
      return next;
    });
  }, [mode, prepareConversation]);

  return <>
    <div className="ig-a-modes" role="group" aria-label={t("Assistant mode")}>
      {([["conversation", "Conversation", MessagesSquare], ["plans", "Plans", ListChecks]] as const).map(([id, label, Icon]) =>
        <button key={id} type="button" aria-pressed={mode === id} onClick={() => { if (mode !== id) onModeChange(id); }}>
          <Icon aria-hidden="true" size={16} /><span>{t(label)}</span>
        </button>
      )}
    </div>
    {(prepareConversation || mode === "conversation" || visited.has("conversation")) &&
      <div hidden={mode !== "conversation"} className="ig-assistant-pane" data-assistant-mode="conversation">{conversation}</div>}
    {(mode === "plans" || visited.has("plans")) &&
      <div hidden={mode !== "plans"} className="ig-assistant-pane" data-assistant-mode="plans">{plans}</div>}
  </>;
}
