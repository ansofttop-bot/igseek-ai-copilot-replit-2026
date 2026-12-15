// Activity frames are presentation metadata only. Never copy provider arguments,
// mail, attachment contents or access tokens into a progress event.
export const toolNames = [
  "create_artifact",
  "generate_image",
  "edit_image",
  "web_search",
  "find_web_image",
  "manage_calendar_event",
  "manage_google_task",
  "manage_gmail",
  "send_push_notification",
  "search_and_read_library",
  "translate_file_with_deepseek",
  "search_and_read_memory",
  "manage_memory",
  "refuse_unsupported_request",
  "suggest_tab_transition",
  "council",
  "skill",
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

/** One request owns its own sequence. A terminal frame can't be reopened. */
export function applyActivityFrame(items: ToolActivity[] = [], raw: string): ToolActivity[] {
  let payload: Partial<ToolActivity>;
  try {
    payload = JSON.parse(raw);
  } catch {
    return items;
  }
  const { id, tool, state } = payload ?? {};
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1 || !isToolName(tool)) return items;
  const previous = items.find((item) => item.id === id);
  if (state === "running") {
    if (previous || id <= (items.at(-1)?.id ?? 0)) return items;
    // Keep multi-round runs (up to six rounds, fifteen tools per round) bounded.
    return [...items.slice(-95), { id, tool, state }];
  }
  if (!previous || previous.tool !== tool || previous.state !== "running") return items;
  if (state !== "complete" && state !== "failed" && state !== "cancelled") return items;
  return items.map((item) => (item.id === id ? { ...item, state } : item));
}

export function settleActivities(items: ToolActivity[] | undefined, aborted: boolean) {
  if (!items?.some((item) => item.state === "running")) return items;
  const state: ToolActivity["state"] = aborted ? "cancelled" : "failed";
  return items.map((item) => (item.state === "running" ? { ...item, state } : item));
}
