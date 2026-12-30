import { isToolName, type ToolName } from "../lib/tool-activity";

/** Icons describe the action, not whether the claimed business outcome was achieved. */
export type ToolMotionStatus =
  | "idle" | "pending" | "running" | "success" | "error" | "cancelled" | "unconfirmed";

type Movement = "write" | "search" | "slide" | "lift" | "roll" | "ring" | "fold" | "relay" | "cursor" | "press";
type Glyph = { body: string; detail: string; movement: Movement };
const glyph = (body: string, detail: string, movement: Movement): Glyph => ({ body, detail, movement });

// All paths share a 24px optical grid. The fixed silhouette of the tool stays legible
// while only its working part (e.g. nib, lens, caret, envelope fold) moves.
const page = "M6 3.5h8l4.5 4.5v12a.8.8 0 0 1-.8.8H6a.8.8 0 0 1-.8-.8V4.3a.8.8 0 0 1 .8-.8ZM14 3.5v5h4.5";
const panel = "M4.6 4.5h14.8a1.7 1.7 0 0 1 1.7 1.7v11.6a1.7 1.7 0 0 1-1.7 1.7H4.6a1.7 1.7 0 0 1-1.7-1.7V6.2a1.7 1.7 0 0 1 1.7-1.7Z";
const calendar = "M5.2 5.3h13.6A1.7 1.7 0 0 1 20.5 7v11.8a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7V7a1.7 1.7 0 0 1 1.7-1.7ZM7.9 3.5v3.8m8.2-3.8v3.8M4 10h16";
const folder = "M3 8V6.3a1.8 1.8 0 0 1 1.8-1.8h4.1l2.2 2.8h7.8a1.8 1.8 0 0 1 1.8 1.8v8.8a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 17.9V8Z";
const lens = "M14.2 10.1a4.1 4.1 0 1 1-8.2 0 4.1 4.1 0 0 1 8.2 0Zm-1.1 3.1 3.8 3.8";
const dotring = (x: number,y: number,r: number) => `M${x-r} ${y}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 -${2*r} 0Z`;

export const TOOL_MOTION_GLYPHS = {
  // Documents and files
  create_artifact: glyph(page, "M8.6 12.8h6.5m-6.5 3.5h4.4", "write"),
  create_learning_quiz: glyph(panel + "M3.3 8.4h17.4", "m6.8 13.8 1.8 1.8 3.3-3.5m2.8 1.2h2.5", "write"),
  edit_document: glyph("M12.4 4.6H5.7a1 1 0 0 0-1 1v13.8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5.8", "m9.3 16.3.8-3.5 8.1-8.1a1.3 1.3 0 0 1 1.9 0l1 1a1.3 1.3 0 0 1 0 1.9l-8.1 8.1-3.7.6Zm7.4-10.1 2.8 2.8", "slide"),
  audit_document: glyph("M12.7 19.8H5.9a.8.8 0 0 1-.8-.8V4.6a.8.8 0 0 1 .8-.8h9.7a.8.8 0 0 1 .8.8v5M8.3 7.6h5.3m-5.3 3.5h3", dotring(16,14.4,3.8)+"M18.7 17.1l2.8 3.2", "search"),
  create_microtool: glyph("M6.5 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5ZM8.1 7.3h7.7", "M8.8 11.6h1.7m3.3 0h1.7m-6.7 4.2h1.7m3.3 0h1.7", "press"),
  create_vector_animation: glyph(panel + "M3.4 16.5h17.2", "m10.4 8.3 5.2 3.2-5.2 3Z", "slide"),
  share_workspace_zip: glyph(page+"M9.3 4v2m1.7 0v2m-1.7 0v2m1.7 0v2", "M8.3 13.7h3.8v3.6H8.3Z", "lift"),
  share_workspace_file: glyph(page, "m9.1 14.8 3.7-3.7a1.5 1.5 0 0 1 2.1 2.1l-4.1 4.1a2.1 2.1 0 0 1-3-3l4.2-4.2", "lift"),
  // Search and analysis
  generate_image: glyph(panel + dotring(15.9,8.5,1.3), "m4.5 16.8 4.7-4.6 4 3.7 2.5-2.1 3.8 3.3", "write"),
  edit_image: glyph("M3.2 18.7c2.6.1 2.6-3 5.4-3 1.6 0 2.3 1.6 1.5 2.9-1 1.8-4.8 2.1-6.9.1Z", "m9.6 15.1 6.9-10.2a2 2 0 0 1 3.2 2.4l-8.3 9m3.7-9.2 2.7 2.1", "slide"),
  web_search: glyph(dotring(10.5,10.6,6.8)+"M15.5 15.6l4.9 4.9M4.1 10.6h12.8", "M10.5 3.9c3.3 3.5 3.3 10 0 13.3-3.3-3.3-3.3-9.8 0-13.3Z", "roll"),
  deep_research: glyph("M4.1 18.3h6m-4.4 2.8h7.9", "M17 9.3a5.6 5.6 0 1 1-11.2 0 5.6 5.6 0 0 1 11.2 0Zm-1.3 3.8 5 5M9.6 9.4h3.7m-1.9-1.8v3.5", "search"),
  find_web_image: glyph("M3.3 8.2V4.4h4m9.4 0h4v3.8m0 7.7v3.8h-4m-9.4 0h-4v-3.8", dotring(12,12,4.2)+dotring(12,12,1.1), "search"),
  engine_infer_json_type: glyph(panel, "M9 9l-3 3 3 3m6-6 3 3-3 3", "write"),
  engine_check_contrast: glyph("M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 1 0 0-17Z", "M12 6v12m2-10v8m2-6v4", "slide"),
  convert_units: glyph("M4.4 8h14.9m-3.6-3.5L19.3 8l-3.6 3.5", "M19.6 16H4.7l3.6-3.5M4.7 16l3.6 3.5", "slide"),
  analyze_data: glyph("M3.4 4.3v15.3h17", "m6.5 15.4 4.2-5.2 3.7 2.6 5.1-6.4", "write"),
  optimize_schedule: glyph("M4.2 4.6v14.8h16", "M7.1 7.1h5.1m-2.6 4.5h7m-3.9 4.3h6.5", "slide"),
  // Services and memory
  manage_calendar_event: glyph(calendar, "M8.2 13.6h2.9m2.4 0h2.2m-7.5 3.2h4", "press"),
  manage_google_task: glyph("M8.5 5.1H6.1a1.8 1.8 0 0 0-1.8 1.8v11.4a1.8 1.8 0 0 0 1.8 1.8h11.8a1.8 1.8 0 0 0 1.8-1.8V6.9a1.8 1.8 0 0 0-1.8-1.8h-2.4M9 3.8h6v3.3H9Z", "m8.5 13.8 2.3 2.3 4.9-5", "write"),
  manage_gmail: glyph(panel, "m3.7 6.1 7.2 5.9a1.8 1.8 0 0 0 2.2 0l7.2-5.9", "fold"),
  send_push_notification: glyph("M10 19.2a2.2 2.2 0 0 0 4.1 0", "M12 3.3v1.5m-6.1 7.7c0-4.6 2.4-7.4 6.1-7.4s6.1 2.8 6.1 7.4c0 2.4.8 3.4 2 4.8H4c1.2-1.4 1.9-2.4 1.9-4.8Z", "ring"),
  search_and_read_library: glyph("M3 5.5h3.6v13.8H3Zm5.8 0h3.6v13.8H8.8ZM3.2 15.8h3m2.8 0h3", "m14.1 6.4 3.3-.9 3.7 13.2-3.3.9Z", "ring"),
  translate_file_with_deepseek: glyph("M2.4 7.2h12.1M8.6 4.1v3m2.9 1Q10.3 14.6 4 17.7m1.6-7.5q1.6 3.2 5.1 5.2", "m12.2 20.5 4.3-10.3 4.3 10.3m-6.9-3.2h5", "relay"),
  get_my_profile: glyph("M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21c0-5 3.5-8 8-8s8 3 8 8", "", "search"),
  search_and_read_memory: glyph("M3.2 8.7V5.9c0-.9.7-1.6 1.6-1.6h5.7m4.1 1.8h3.5a1.5 1.5 0 0 1 1.5 1.5v3.1", lens+"M8.8 10.1h2.8", "search"),
  manage_memory: glyph("M6.4 3.8h11.2a1.1 1.1 0 0 1 1.1 1.1v15l-6.7-3.7-6.7 3.7v-15a1.1 1.1 0 0 1 1.1-1.1Z", "M9.3 10.3h5.4m-2.7-2.7v5.4", "lift"),
  // Agents and system
  refuse_unsupported_request: glyph("m12 3.3 7.5 2.9v5.3c0 4.6-3.4 7.7-7.5 9.5-4.1-1.8-7.5-4.9-7.5-9.5V6.2Z", "m8.6 11.7 2.1 2.2 4.6-4.6", "write"),
  suggest_tab_transition: glyph("M10.2 5.2H5.5a1.3 1.3 0 0 0-1.3 1.3v11a1.3 1.3 0 0 0 1.3 1.3h4.7", "M8.5 12h11m-4.2-4.2 4.2 4.2-4.2 4.2", "slide"),
  council: glyph(dotring(6.7,12.7,3.3)+dotring(17.3,12.7,3.3)+"M10.3 12.7h3.4", "M6.1 6.8c2.9-2.5 8.8-2.5 11.8 0", "relay"),
  skill: glyph("m3.3 11.8 8.7-5 8.7 5-8.7 5Z", "m4 15.6 8 4.6 8-4.6", "lift"),
  debian_terminal: glyph(panel+"m6.8 9.1 3.5 3.1-3.5 3.1", "M13.5 15.4h3.8", "cursor"),
  debian_files: glyph(folder, "M7 12.6h9.5m-9.5 3.2h6.4", "lift"),
  debian_browser: glyph(panel+"M3.2 9h17.6m-14-2.2h.5m2.3 0h.5", "M7.3 12.5h9.5m-9.5 3.3h6", "write"),
  spawn_subagent: glyph(dotring(6.2,12.1,2.7)+dotring(17.2,6.4,2.5)+dotring(17.2,17.4,2.5), "m8.8 10.9 5.9-3.1m-5.9 5.5 5.9 2.9", "relay"),
} satisfies Record<ToolName, Glyph>;

const unknown: Glyph = glyph("m12 4 7.6 4.1v7.8L12 20l-7.6-4.1V8.1Z", "m4.6 8.4 7.4 4 7.4-4M12 12.4v7.1", "press");

export function toolMotionGlyph(tool: string): Glyph {
  return isToolName(tool) ? TOOL_MOTION_GLYPHS[tool] : unknown;
}
