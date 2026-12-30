/** Shared display and dispatch catalogue. Workspace, account ownership, resource
 * quotas, consent and tool argument validation are separate, additive checks. */
export type ToolPlan = "free" | "pro" | "ultra";
const tools = {
  free: [
    "create_artifact", "create_learning_quiz", "edit_document", "create_microtool",
    "generate_image", "edit_image", "web_search", "find_web_image", "engine_infer_json_type",
    "engine_check_contrast", "convert_units", "analyze_data", "optimize_schedule",
    "manage_calendar_event", "manage_google_task", "manage_gmail", "send_push_notification",
    "search_and_read_library", "translate_file_with_deepseek", "search_and_read_memory",
    "manage_memory", "get_my_profile", "refuse_unsupported_request", "suggest_tab_transition",
    "skill", "engine", "plan", "phone_action", "download_file", "github_read",
  ],
  pro: [
    "deep_research", "audit_document", "create_vector_animation", "video", "presentation",
    "canon", "twin", "playbook", "cast", "guided", "revision", "advanced_assistant",
    "debian_browser", "debian_terminal", "debian_files", "share_workspace_file",
    "share_workspace_zip", "github_write", "spawn_subagent", "council", "voice", "enhance_prompt",
  ],
  ultra: ["flagship_model", "super_council"],
} as const;
const rank = { free: 0, pro: 1, ultra: 2 } as const;
const minimum = new Map<string, ToolPlan>();
for (const plan of ["free","pro","ultra"] as const) {
  for (const feature of tools[plan]) minimum.set(feature, plan);
}
export function minimumToolPlan(feature: string): ToolPlan | null { return minimum.get(feature) ?? null; }
export function canUseTierTool(plan: ToolPlan, feature: string): boolean {
  const required = minimumToolPlan(feature);
  return required !== null && rank[plan] >= rank[required];
}
export function subagentConcurrency(plan: ToolPlan): 0 | 2 | 6 {
  return plan === "ultra" ? 6 : plan === "pro" ? 2 : 0;
}
export function tierError(feature: string, ru = true) {
  const requiredTier = minimumToolPlan(feature);
  const name = requiredTier === "ultra" ? "IGseek Ultra" : "IGseek Pro";
  const error = requiredTier === "pro" || requiredTier === "ultra"
    ? ru ? `Для этого инструмента нужна подписка ${name}.` : `This tool requires ${name}.`
    : ru ? "Инструмент недоступен." : "Tool unavailable.";
  return { error, code: "tool_tier_required" as const, requiredTier, feature };
}
// Only deterministic cleanup actions are exempt; never offer the full browser
// to the model on the strength of a cleanup request.
export const isBrowserCleanup = (action: string | undefined) =>
  action === "close" || action === "close_tab" || action === "watch_stop" || action === "watch_long_stop";
