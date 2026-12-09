const FLOW_TOOLS = new Set(["web_search", "web_monitor", "terminal", "github", "library", "email", "calendar"]);

function nonEmptyString(params: Record<string, unknown>, key: string): boolean {
  return typeof params[key] === "string" && params[key].trim().length > 0;
}

function hasExecutableParams(tool: string, params: Record<string, unknown>): boolean {
  switch (tool) {
    case "web_search":
      return nonEmptyString(params, "query");
    case "web_monitor":
      if (typeof params.url !== "string" || !params.url.trim()) return false;
      try {
        return new URL(params.url).protocol === "https:";
      } catch {
        return false;
      }
    case "terminal":
      return nonEmptyString(params, "command");
    case "github":
      if (params.action === "list_repos") return true;
      if (params.action === "search") return nonEmptyString(params, "query");
      if (params.action === "inspect_repo") return nonEmptyString(params, "repo");
      if (params.action === "create_issue") {
        return nonEmptyString(params, "repo") && nonEmptyString(params, "title");
      }
      return false;
    case "library":
      return (params.action === "create" || params.action === "check") &&
        nonEmptyString(params, "filename") &&
        (params.action !== "create" || nonEmptyString(params, "title"));
    case "email":
      return nonEmptyString(params, "subject") && nonEmptyString(params, "body");
    case "calendar":
      return typeof params.start_time === "string" &&
        nonEmptyString(params, "title") &&
        !Number.isNaN(Date.parse(params.start_time));
    default:
      return false;
  }
}

export type ValidatedFlowPlan = {
  title: string;
  steps: Array<{
    title: string;
    description: string;
    tool: string;
    toolParams: Record<string, unknown>;
    requiresApproval: boolean;
  }>;
};

export class FlowPlanUnavailableError extends Error {
  readonly status = 503;

  constructor() {
    super("Flow planning is unavailable: the AI provider returned no valid plan.");
    this.name = "FlowPlanUnavailableError";
  }
}

export function getFlowAttemptTimeout(deadlineAt: number, limitMs: number, now = Date.now()): number {
  return Math.max(0, Math.min(limitMs, deadlineAt - now));
}

export function parseGeneratedFlowPlan(raw: string): ValidatedFlowPlan | null {
  const clean = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```json\s*|```/gi, "").trim();
  const jsonMatch = clean.match(/\{[\s\S]*\}/);
  let value: unknown;

  try {
    value = JSON.parse(jsonMatch?.[0] ?? clean);
  } catch {
    return null;
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.title !== "string" || !candidate.title.trim()) return null;
  if (!Array.isArray(candidate.steps) || candidate.steps.length < 1 || candidate.steps.length > 8) return null;

  const steps: ValidatedFlowPlan["steps"] = [];
  for (const rawStep of candidate.steps) {
    if (!rawStep || typeof rawStep !== "object" || Array.isArray(rawStep)) return null;
    const step = rawStep as Record<string, unknown>;
    if (
      typeof step.title !== "string" ||
      !step.title.trim() ||
      typeof step.description !== "string" ||
      typeof step.tool !== "string" ||
      !FLOW_TOOLS.has(step.tool)
    ) {
      return null;
    }

    const toolParams = step.toolParams ?? {};
    if (!toolParams || typeof toolParams !== "object" || Array.isArray(toolParams)) return null;
    if (!hasExecutableParams(step.tool, toolParams as Record<string, unknown>)) return null;
    if (step.requiresApproval !== undefined && typeof step.requiresApproval !== "boolean") return null;

    steps.push({
      title: step.title.trim(),
      description: step.description.trim(),
      tool: step.tool,
      toolParams: toolParams as Record<string, unknown>,
      requiresApproval: step.requiresApproval === true,
    });
  }

  return { title: candidate.title.trim(), steps };
}
