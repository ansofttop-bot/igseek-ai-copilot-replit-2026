import { memo } from "react";
import { toolMotionGlyph, type ToolMotionStatus } from "./tool-motion-map";
import "./tool-motion-icon.css";

export type { ToolMotionStatus } from "./tool-motion-map";

export interface ToolMotionIconProps {
  /** A ToolName from the execution receipt, never arguments or filenames. */
  tool: string;
  status: ToolMotionStatus;
  size?: number;
  className?: string;
}
const terminalMark = {
  success: "m21.7 5.2 1.65 1.6 3.3-3.1",
  error: "m22.5 3.6 3.3 3.3m0-3.3-3.3 3.3",
  cancelled: "M22.2 5.3H26",
  unconfirmed: "M22.8 4.4a1.35 1.35 0 0 1 2.7 0c0 .9-1.4 1-1.4 1.9m0 1.5v.1",
} as const;

/** Decorative companion to an independently named action / status. No timers,
 * measured percentages, live regions, or successful-result inference here. */
export const ToolMotionIcon = memo(function ToolMotionIcon({
  tool,
  status,
  size = 24,
  className,
}: ToolMotionIconProps) {
  const { body, detail, movement } = toolMotionGlyph(tool);
  const marker = status === "success" || status === "cancelled" || status === "error" || status === "unconfirmed"
    ? terminalMark[status] : null;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className={className ? "ig-tool-motion-icon " + className : "ig-tool-motion-icon"}
      data-tool={tool}
      data-status={status}
      data-detail-motion={movement}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle
        className="ig-tool-motion-icon__track"
        cx="16" cy="16" r="13.8"
        pathLength="100"
        strokeWidth="1.25"
        strokeDasharray={marker ? "85 15" : status === "pending" ? "1 5" : undefined}
        transform="rotate(-28 16 16)"
      />
      {status === "running" && (
        <g className="ig-tool-motion-icon__rotor">
          <circle className="ig-tool-motion-icon__arc" cx="16" cy="16" r="13.8"
            pathLength="100" strokeDasharray="28 72" strokeWidth="1.9"
            transform="rotate(-138 16 16)" />
        </g>
      )}
      <g transform="translate(5.2 5.2) scale(.9)" strokeWidth="1.72">
        <path d={body} />
        <path className="ig-tool-motion-icon__detail" d={detail} pathLength="1" />
      </g>
      {marker && <path className="ig-tool-motion-icon__result" d={marker} strokeWidth="1.65" />}
    </svg>
  );
});
