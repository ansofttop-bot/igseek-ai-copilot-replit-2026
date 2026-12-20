import { useEffect, useState, type ReactNode } from "react";
import { ListChecks, MessagesSquare } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { AssistantWorkspaceMode } from "@/lib/workspace-navigation";

export function AssistantWorkspace({ mode, changeMode, conversation, plans }: {
  mode: AssistantWorkspaceMode;
  changeMode: (next: AssistantWorkspaceMode) => void;
  conversation: ReactNode;
  plans: ReactNode;
}) {
  const t = useT();
  // Don't mount either tool until opened. Once opened, keep drafts, in-flight
  // work, and step progress when switching modes within this Assistant.
  const [visited, setVisited] = useState(() => new Set([mode]));
  useEffect(() => {
    setVisited(previous => previous.has(mode) ? previous : new Set([...previous, mode]));
  }, [mode]);

  return <>
    <div className="ig-assistant-modes" role="group" aria-label={t("Assistant mode")}>
      {([["conversation", "Conversation", MessagesSquare], ["plans", "Plans", ListChecks]] as const).map(([id, label, Icon]) =>
        <button key={id} type="button" aria-pressed={mode === id} onClick={() => changeMode(id)}>
          <Icon aria-hidden="true" size={16} />{t(label)}
        </button>
      )}
    </div>
    {(mode === "conversation" || visited.has("conversation")) &&
      <div hidden={mode !== "conversation"} className="ig-assistant-pane" data-assistant-mode="conversation">{conversation}</div>}
    {(mode === "plans" || visited.has("plans")) &&
      <div hidden={mode !== "plans"} className="ig-assistant-pane" data-assistant-mode="plans">{plans}</div>}
  </>;
}
