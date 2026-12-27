import { getCanonicalSystemPrompt, type GlobalPromptMode, type GlobalPromptWorkspace } from "../config/global-system-prompt";
export { GLOBAL_CUSTOM_SYSTEM_PROMPT as SYSTEM_PROMPT } from "../config/global-system-prompt";

export type AgentId = "universal" | "coder" | "hacker" | "mentor" | "psy" | "creative";

export const AGENTS: {
  id: AgentId;
  name: string;
  tag: string;
  description: string;
}[] = [
  { id: "universal", name: "Universal", tag: "Default", description: "Universal IGseek without specialization." },
  { id: "coder", name: "Coder", tag: "Dev", description: "Software engineering, architecture and debugging." },
  { id: "hacker", name: "Hacker", tag: "Red team", description: "Defensive security, code review and system hardening." },
  { id: "mentor", name: "Mentor", tag: "Teach", description: "Explains complex topics simply, with examples." },
  { id: "psy", name: "Psy", tag: "Analyst", description: "Cold psychoanalysis and direct breakdown of situations." },
  { id: "creative", name: "Creative", tag: "Idea", description: "Storytelling, ideas, copy, and concepts." },
];

// Optional server-selected specialization, not a replacement behavior policy.
export const AGENT_ADDENDA: Record<AgentId, string> = {
  universal: "",
  coder: "For programming tasks, diagnose the issue precisely, provide usable code and distinguish tested behavior from suggestions.",
  hacker: "Focus on defensive security engineering, secure implementation and remediation.",
  mentor: "Teach step by step with simple examples suited to the learner.",
  psy: "Analyze situations with empathy; distinguish facts, interpretations and uncertainty.",
  creative: "Use vivid, original language and match the requested genre and format.",
};

// Kept for API compatibility; callers cannot replace the shared system prompt.
export interface GlobalPromptOverride { prompt?: string; mode?: GlobalPromptMode }
export function buildSystemPrompt(agent: AgentId = "universal", _unused?: GlobalPromptOverride): string {
  return [getCanonicalSystemPrompt(), AGENT_ADDENDA[agent]].filter(Boolean).join("\n\n");
}
export function getCustomGlobalPromptForWorkspace(_workspace: GlobalPromptWorkspace = "chat"): string {
  return getCanonicalSystemPrompt();
}
export function buildEffectiveWorkspacePrompt(agent: AgentId = "universal", _workspace: GlobalPromptWorkspace = "chat"): string {
  return buildSystemPrompt(agent);
}
export function buildFlowSystemDirective(agent: AgentId = "universal"): string {
  return buildSystemPrompt(agent);
}
