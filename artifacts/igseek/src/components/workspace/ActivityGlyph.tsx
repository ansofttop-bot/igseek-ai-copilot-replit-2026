import { memo, type ReactNode } from "react";
import type { ToolName } from "@/lib/tool-activity";

export type MotionKind =
  | ToolName
  | "thinking"
  | "reasoning"
  | "research"
  | "voice"
  | "enhance"
  | "video"
  | "flow"
  | "engine"
  | "local"
  | "assistant"
  | "read_file";

// The paths stay fixed in the viewBox. Only the small working parts move.
const glyphs = {
  thinking: (
    <>
      {[0, 1, 2].map((n) => (
        <path key={n} className="ig-tide" d="M1 13C5 13 5 5 9 5S14 21 18 21S21 13 25 13" />
      ))}
    </>
  ),
  reasoning: (
    <>
      <path opacity=".45" d="M5 13 13 4l8 9-8 9zM5 13h16M13 4v18" />
      <circle className="ig-orbit" cx="13" cy="4" r="2.4" fill="currentColor" />
      <circle cx="13" cy="13" r="2" />
    </>
  ),
  share_workspace_file: (
    <>
      <path d="M5 22V4h10l5 5v13zM15 4v6h5" />
      <path className="ig-attach" d="M12 12v6m-3-3 3 3 3-3" />
    </>
  ),
  share_workspace_zip: (
    <>
      <rect x="4" y="4" width="18" height="18" rx="3" />
      <path d="M8 20h10" />
      <path className="ig-attach" d="M13 5v9m-3 0 3 3 3-3" />
    </>
  ),
  create_vector_animation: (
    <>
      <rect x="3" y="5" width="20" height="16" rx="3" />
      <path d="m11 9 6 4-6 4z" />
      <path className="ig-scrub" d="M5 18h16" />
    </>
  ),
  create_learning_quiz: (
    <>
      <rect x="4" y="4" width="18" height="18" rx="3" />
      <path className="ig-write" pathLength="1" d="m7 10 2 2 4-5m1 4h5M7 17h12" />
    </>
  ),
  edit_document: (
    <>
      <path d="M5 22V4h10l5 5v13zM15 4v6h5" />
      <path className="ig-write" pathLength="1" d="m9 17 7-7m-2 0 2 2" />
    </>
  ),
  audit_document: (
    <>
      <path d="M4 20V4h14v8M7 8h8M7 12h5" />
      <g className="ig-inspect">
        <circle cx="17" cy="17" r="5" />
        <path d="m21 21 3 3" />
      </g>
    </>
  ),
  create_microtool: (
    <>
      <rect x="5" y="3" width="16" height="20" rx="3" />
      <path d="M8 7h10" />
      {[9, 15, 9, 15].map((x, i) => (
        <path
          key={i}
          className="ig-keytap"
          style={{ animationDelay: i * 0.16 + "s" }}
          d={`M${x} ${i < 2 ? 12 : 17}h2`}
        />
      ))}
    </>
  ),
  create_artifact: (
    <>
      <path d="M5 22V4h10l5 5v13zM15 4v6h5" />
      <path className="ig-write" pathLength="1" d="M9 14h7m-7 4h4" />
    </>
  ),
  generate_image: (
    <>
      <rect x="3" y="4" width="20" height="18" rx="4" />
      <circle cx="16" cy="9" r="1.5" />
      <path d="m4 18 5-6 6 6 3-3 4 4" />
      <path className="ig-film" d="M2 5h22" strokeWidth="2.6" />
    </>
  ),
  edit_image: (
    <>
      <path opacity=".6" d="M3 19q5 4 10 1t9 1" />
      <path className="ig-brush" d="m7 17 1-4L18 3q2-1 4 3L12 16zM16 5l4 4" />
    </>
  ),
  web_search: (
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="M3 11h16m-2 6 6 6" />
      <ellipse className="ig-meridian" cx="11" cy="11" rx="4" ry="8" />
    </>
  ),
  find_web_image: (
    <>
      <path d="M3 9V4h5m10 0h5v5M3 17v5h5m10 0h5v-5" />
      <g className="ig-focus">
        <circle cx="13" cy="13" r="5" />
        <path d="M13 12v2m-1-1h2" />
      </g>
    </>
  ),
  deep_research: (
    <>
      <circle cx="10" cy="10" r="6" />
      <path className="ig-write" pathLength="1" d="m14 14 7 7M7 10h6m-3-3v6" />
    </>
  ),
  analyze_data: (
    <>
      <path d="M4 3v18h18" />
      <path className="ig-write" pathLength="1" d="m7 16 4-5 4 2 6-7" />
      <circle cx="11" cy="11" r="1" />
      <circle cx="15" cy="13" r="1" />
    </>
  ),
  convert_units: (
    <>
      <path className="ig-exchange" d="M4 8h17m-4-4 4 4-4 4" />
      <path className="ig-exchange" d="M22 18H5m4-4-4 4 4 4" />
    </>
  ),
  optimize_schedule: (
    <>
      <path d="M4 3v19h19" />
      {["M7 7h5", "M10 12h8", "M15 17h7"].map((d, i) => (
        <path
          key={d}
          d={d}
          strokeWidth="2.6"
          className="ig-slot"
          style={{ animationDelay: i * 0.16 + "s" }}
        />
      ))}
    </>
  ),
  manage_calendar_event: (
    <>
      <rect x="3" y="5" width="20" height="17" rx="4" />
      <path d="M8 3v4m10-4v4M3 10h20" />
      <path className="ig-date" d="M10 15h6m-6 3h3" />
    </>
  ),
  manage_google_task: (
    <>
      <rect x="4" y="4" width="18" height="18" rx="5" />
      <path className="ig-check" d="m8 13 3 3 7-7" pathLength="1" strokeWidth="2.3" />
    </>
  ),
  manage_gmail: (
    <>
      <rect x="2.5" y="6" width="21" height="15" rx="3" />
      <path className="ig-envelope" d="m3.5 7 9.5 7 9.5-7" />
    </>
  ),
  send_push_notification: (
    <g className="ig-bell">
      <path d="M7 11a6 6 0 0 1 12 0q0 5 3 7H4q3-2 3-7M13 3v2m-2 16q2 3 4 0" />
    </g>
  ),
  search_and_read_library: (
    <>
      <path d="M4 5v16m5-16v16m-5-4h5" />
      <path className="ig-book" d="m13 7 4-1 5 14-4 1z" />
    </>
  ),
  translate_file_with_deepseek: (
    <>
      <path className="ig-language-a" d="M2 6h13M8 3v3m4 1Q11 14 3 18m2-9q2 4 6 6" />
      <path className="ig-language-b" d="m13 22 5-12 5 12m-8-4h6" />
    </>
  ),
  search_and_read_memory: (
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="m17 17 6 6" />
      <g className="ig-recall">
        <path d="M8 11h6m-3-3v6" />
      </g>
    </>
  ),
  manage_memory: (
    <>
      <path d="M6 22V5q0-2 2-2h10q2 0 2 2v17l-7-5z" />
      <path className="ig-save" d="M10 10h6m-3-3v6" />
    </>
  ),
  refuse_unsupported_request: (
    <>
      <path d="m13 3 8 3v6q0 7-8 11-8-4-8-11V6Z" />
      <path className="ig-limit" d="M9 12h8" />
    </>
  ),
  suggest_tab_transition: (
    <>
      <path d="M12 5H5v16h7" />
      <path className="ig-arrow" d="M10 13h12m-5-5 5 5-5 5" />
    </>
  ),
  council: (
    <>
      <g className="ig-council">
        <circle cx="6" cy="13" r="4" />
        <circle cx="20" cy="13" r="4" />
        <path d="M10 13h6" />
      </g>
      <path opacity=".55" d="M6 6q7-6 14 0M6 20q7 6 14 0" />
    </>
  ),
  skill: (
    <>
      <path d="m3 13 10-6 10 6-10 6z" />
      <path className="ig-stack" d="m4 17 9 6 9-6M4 9l9-6 9 6" />
    </>
  ),
  research: (
    <>
      <circle cx="13" cy="13" r="10" />
      <circle opacity=".5" cx="13" cy="13" r="5" />
      <path className="ig-radar" d="M13 13 20 6" />
    </>
  ),
  voice: (
    <>
      {[6, 14, 20, 12, 6].map((h, i) => (
        <path
          className="ig-voice-bar"
          key={i}
          style={{ animationDelay: i * -0.12 + "s" }}
          d={"M" + (3 + i * 5) + " " + (13 - h / 2) + "v" + h}
        />
      ))}
    </>
  ),
  enhance: (
    <>
      <path className="ig-spark" d="M10 5q0 8 8 9-8 1-8 9-1-8-8-9 7-1 8-9Z" />
      <path d="M20 3v6m-3-3h6" />
    </>
  ),
  video: (
    <>
      <rect x="3" y="4" width="20" height="18" rx="4" />
      <path className="ig-play" d="M10 9v8l7-4z" />
    </>
  ),
  flow: (
    <>
      <circle cx="5" cy="5" r="2" />
      <circle cx="21" cy="21" r="2" />
      <path className="ig-pipeline" pathLength="1" d="M5 7v5h16v7" />
    </>
  ),
  engine: (
    <>
      <path d="m8 7-5 6 5 6m10-12 5 6-5 6" />
      <path className="ig-slash" d="m15 4-4 18" />
    </>
  ),
  local: (
    <>
      <path d="M4 17v5h18v-5" />
      <path className="ig-download" d="M13 3v13m-5-5 5 5 5-5" />
    </>
  ),
  assistant: (
    <>
      <path d="M4 5h18v14h-9l-5 4v-4H4z" />
      <path className="ig-eyes" d="M10 11v2m6-2v2" />
    </>
  ),
  read_file: (
    <>
      <path d="M6 22V4h10l4 4v14z" />
      <path className="ig-read" d="M3 10h20" />
    </>
  ),
  spawn_subagent: (
    <>
      <circle cx="8" cy="13" r="3.2" />
      <circle cx="18" cy="8" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="M11 11.5 15.6 9.1M11 14.5l4.6 2.4" opacity=".65" />
      <circle className="ig-delegate" cx="8" cy="13" r="1.4" fill="currentColor" />
    </>
  ),
  debian_terminal: (
    <>
      <rect x="3" y="4.5" width="20" height="17" rx="3.5" />
      <path className="ig-term-chevron" d="m7.5 10 3.5 3-3.5 3" />
      <path className="ig-term-cursor" d="M13 16h5.5" />
    </>
  ),
  debian_files: (
    <>
      <path d="M3 8.5V19a2.5 2.5 0 0 0 2.5 2.5h15A2.5 2.5 0 0 0 23 19v-8.5a2 2 0 0 0-2-2h-8l-2-2.5H5.5A2.5 2.5 0 0 0 3 8.5Z" />
      <path className="ig-folder-sheet" d="M8 14h10m-10 3.5h6.5" />
    </>
  ),
  debian_browser: (
    <>
      <rect x="3" y="4.5" width="20" height="17" rx="3.5" />
      <path d="M3 9.5h20" />
      <circle className="ig-browser-scan" cx="7.5" cy="7" r="1.1" fill="currentColor" stroke="none" />
      <path className="ig-browser-line" pathLength="1" d="M7.5 13.5h11m-11 3.5h7" />
    </>
  ),
} satisfies Record<MotionKind, ReactNode>;

export const ActivityGlyph = memo(function ActivityGlyph({
  kind,
  active = true,
}: {
  kind: MotionKind;
  active?: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      className="ig-activity-mark"
      data-motion={kind}
      data-active={active}
      viewBox="0 0 26 26"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.75}
    >
      {glyphs[kind]}
    </svg>
  );
});
