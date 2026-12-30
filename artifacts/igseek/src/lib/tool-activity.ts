// Activity frames are presentation metadata only. Never copy provider arguments,
// mail, attachment contents or access tokens into a progress event.
export const toolNames = [
  "create_artifact",
  "create_learning_quiz",
  "edit_document",
  "audit_document",
  "create_microtool",
  "create_vector_animation",
  "share_workspace_zip",
  "share_workspace_file",
  "generate_image",
  "edit_image",
  "web_search",
  "deep_research",
  "find_web_image",
  "engine_infer_json_type",
  "engine_check_contrast",
  "convert_units",
  "analyze_data",
  "optimize_schedule",
  "manage_calendar_event",
  "manage_google_task",
  "manage_gmail",
  "send_push_notification",
  "search_and_read_library",
  "translate_file_with_deepseek",
  "search_and_read_memory",
  "manage_memory",
  "get_my_profile",
  "refuse_unsupported_request",
  "suggest_tab_transition",
  "council",
  "skill",
  "debian_terminal",
  "debian_files",
  "debian_browser",
  "spawn_subagent",
] as const;

export type ToolName = (typeof toolNames)[number];
export type ToolActivity = {
  id: number;
  tool: ToolName;
  state: "running" | "complete" | "failed" | "cancelled";
  detail?: string;
  /** Local request settlement without a terminal receipt; not an explicit tool failure. */
  unconfirmed?: true;
};

export function isToolName(value: unknown): value is ToolName {
  return typeof value === "string" && (toolNames as readonly string[]).includes(value);
}

function sanitizeDetail(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const clean = raw.replace(/[\r\n\t]+/g, " ").trim().slice(0, 44);
  return clean || undefined;
}

export function createToolReporter(send: (event: string, data: string) => void, signal: AbortSignal) {
  let sequence = 0;
  return (tool: ToolName, detail?: string) => {
    const id = ++sequence;
    const safeDetail = sanitizeDetail(detail);
    let active = true;
    const emit = (state: ToolActivity["state"]) => {
      if (!signal.aborted) {
        send("tool_activity", JSON.stringify(safeDetail ? { id, tool, state, detail: safeDetail } : { id, tool, state }));
      }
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
  const { id, tool, state, detail } = payload ?? {};
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1 || !isToolName(tool)) return items;
  const safeDetail = sanitizeDetail(detail);
  const previous = items.find((item) => item.id === id);
  if (state === "running") {
    if (previous || id <= (items.at(-1)?.id ?? 0)) return items;
    // Keep multi-round runs (up to eight rounds, fifteen tools per round) bounded.
    return [...items.slice(-95), safeDetail ? { id, tool, state, detail: safeDetail } : { id, tool, state }];
  }
  if (!previous || previous.tool !== tool || previous.state !== "running") return items;
  if (state !== "complete" && state !== "failed" && state !== "cancelled") return items;
  return items.map((item) => (item.id === id ? { ...item, state, ...(safeDetail ? { detail: safeDetail } : {}) } : item));
}

export function settleActivities(items: ToolActivity[] | undefined, aborted: boolean) {
  if (!items?.some((item) => item.state === "running")) return items;
  const state: ToolActivity["state"] = aborted ? "cancelled" : "failed";
  return items.map((item) => (item.state === "running"
    ? { ...item, state, ...(!aborted ? { unconfirmed: true as const } : {}) } : item));
}
