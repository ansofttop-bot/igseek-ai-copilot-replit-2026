// Activity frames are presentation metadata only. Never copy provider arguments,
// mail, attachment contents or access tokens into a progress event.
export const toolNames = [
  "create_artifact", "generate_image", "edit_image", "web_search", "find_web_image",
  "manage_calendar_event", "manage_google_task", "manage_gmail", "send_push_notification",
  "search_and_read_library", "translate_file_with_deepseek", "search_and_read_memory",
  "manage_memory", "refuse_unsupported_request", "suggest_tab_transition", "council", "skill",
] as const;

export type ToolName = (typeof toolNames)[number];
export type ToolActivity = {
  id: number;
  tool: ToolName;
  state: "running" | "complete" | "failed" | "cancelled";
};

export function isToolName(value: unknown): value is ToolName {
  return typeof value === "string" && (toolNames as readonly string[]).includes(value);
}

export function createToolReporter(send: (event: string, data: string) => void, signal: AbortSignal) {
  let sequence = 0;
  return (tool: ToolName) => {
    const id = ++sequence;
    let active = true;
    const emit = (state: ToolActivity["state"]) => {
      if (!signal.aborted) send("tool_activity", JSON.stringify({ id, tool, state }));
    };
    emit("running");
    return (ok: boolean) => {
      if (!active) return;
      active = false;
      emit(ok ? "complete" : "failed");
    };
  };
}
