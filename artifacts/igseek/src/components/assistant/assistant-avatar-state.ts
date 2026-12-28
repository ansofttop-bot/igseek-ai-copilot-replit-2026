import type { ToolActivity } from "../../lib/tool-activity";
import type { BrowserPreview } from "../../lib/browser-preview";
import type { FoxActivityState } from "./AssistantFoxMascot";

// Only validated running receipts select a tool. Never infer a particular tool
// from text. Narration during parallel work must not mask a running receipt.
export function foxToolFrame(receipts: readonly ToolActivity[], writing = false): {state: FoxActivityState; detail: string} {
  const running = receipts.find(receipt => receipt.state === "running");
  if (!running) return {state: writing ? "speaking" : "thinking", detail: ""};
  const known: Partial<Record<ToolActivity["tool"], FoxActivityState>> = {
    spawn_subagent: "subagent", debian_terminal: "terminal", debian_browser: "browser",
    create_learning_quiz: "files", edit_document: "files", audit_document: "files", create_microtool: "files",
    debian_files: "files", create_artifact: "files", share_workspace_file: "files",
    share_workspace_zip: "files", create_vector_animation: "files", search_and_read_library: "files",
    generate_image: "workspace", edit_image: "workspace", translate_file_with_deepseek: "files",
    manage_memory: "workspace", search_and_read_memory: "search", council: "workspace",
    analyze_data: "workspace", deep_research: "search", web_search: "search", find_web_image: "search", manage_gmail: "workspace",
    manage_calendar_event: "workspace", manage_google_task: "workspace", send_push_notification: "workspace",
  };
  return {state: known[running.tool] ?? "workspace", detail: running.detail || ""};
}

/** A response can contain useful text even when an action failed. Acknowledge
 * that text in the transcript, but never perform the happy completion gesture
 * for a failed or unconfirmed receipt. A cancellation is not a failure. */
export function foxOutcome(receipts: readonly ToolActivity[], preview?: BrowserPreview["status"]): FoxActivityState {
  if (preview==="error" || preview==="unavailable" || preview==="expired" ||
      receipts.some(r=>r.state==="failed" || r.state==="running" || r.unconfirmed)) return "error";
  if (receipts.some(r=>r.state==="cancelled")) return "idle";
  return "success";
}
