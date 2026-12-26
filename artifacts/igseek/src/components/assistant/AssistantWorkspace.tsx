import "./assistant-layout.css";
import { useEffect, useState, type ReactNode } from "react";
import type { AssistantWorkspaceMode } from "@/lib/workspace-navigation";

export function AssistantWorkspace({ mode, prepareConversation, conversation, plans }: {
  mode: AssistantWorkspaceMode;
  /** Navigation is owned by the fox dialog; retained for callers during migration. */
  onModeChange: (mode: AssistantWorkspaceMode) => void;
  prepareConversation: boolean;
  conversation: ReactNode;
  plans: ReactNode;
}) {
  // Don't mount either tool until opened. Once opened, keep drafts, in-flight
  // work, and step progress when switching modes within this Assistant.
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
    {(prepareConversation || mode === "conversation" || visited.has("conversation")) &&
      <div hidden={mode !== "conversation"} className="ig-assistant-pane" data-assistant-mode="conversation">{conversation}</div>}
    {(mode === "plans" || visited.has("plans")) &&
      <div hidden={mode !== "plans"} className="ig-assistant-pane" data-assistant-mode="plans">{plans}</div>}
  </>;
}
