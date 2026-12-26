import type { ToolActivity } from "../../lib/tool-activity";
import type { FoxActivityState } from "./AssistantFoxMascot";

// Unknown tool categories show generic request processing, not a fictional
// terminal, browser, or claim that the system can observe model thoughts.
export function foxToolFrame(receipts: readonly ToolActivity[]): {state: FoxActivityState; detail: string} {
  const running = receipts.find(receipt => receipt.state === "running");
  if (!running) return {state: "thinking", detail: ""};
  const known: Partial<Record<ToolActivity["tool"], FoxActivityState>> = {
    spawn_subagent: "subagent", debian_terminal: "terminal", debian_browser: "browser",
    create_learning_quiz: "files", edit_document: "files", audit_document: "files", create_microtool: "files",
    debian_files: "files", create_artifact: "files", share_workspace_file: "files",
    share_workspace_zip: "files", create_vector_animation: "files", search_and_read_library: "files",
    analyze_data: "thinking", deep_research: "search", web_search: "search", find_web_image: "search", manage_gmail: "workspace",
    manage_calendar_event: "workspace", manage_google_task: "workspace", send_push_notification: "workspace",
  };
  return {state: known[running.tool] ?? "thinking", detail: running.detail || ""};
}
