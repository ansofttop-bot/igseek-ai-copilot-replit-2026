import { getUserFromToken, type AuthedUser } from "./memory-server";
import { resolveEffectiveUserTier } from "./subscription-server";
import { canUseTierTool, tierError, type ToolPlan } from "./tool-tier-policy";

/** Request JSON and tier headers are never authorities. Only the authenticated
 * account and signed, server-checked subscription proof can grant access. */
export async function resolvedToolPlan(user: AuthedUser | null, request: Request): Promise<ToolPlan> {
  if (!user?.isJwt) return "free";
  return (await resolveEffectiveUserTier(user, request.headers.get("x-igseek-sub-proof"), {readOnly: true})).tier;
}

export function denyTool(feature: string, authenticated: boolean) {
  return Response.json(tierError(feature), {status: authenticated ? 403 : 401, headers: {"cache-control": "private, no-store"}});
}

export async function requireDirectTool(request: Request, feature: string, verified?: AuthedUser | null) {
  const match = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") || "");
  const user = verified === undefined ? match ? await getUserFromToken(match[1]).catch(() => null) : null : verified;
  if (!user?.isJwt) return {plan: "free" as const, denied: denyTool(feature, false)};
  const plan = await resolvedToolPlan(user, request).catch(() => "free" as const);
  return {plan, denied: canUseTierTool(plan, feature) ? null : denyTool(feature, true)};
}

const githubReadActions = new Set(["answer","list_repos","search","inspect_repo","branches","issues","pulls","commits","releases","runs","contents","issue","pull","comments","pull_files","commit","import_file"]);
// Unknown GitHub operations must not silently become free after adding a write.
export function isGitHubWrite(action: string) { return !githubReadActions.has(action); }

export function flowStepFeature(tool: string, action?: unknown): string | null {
  switch (tool.toLowerCase()) {
    case "terminal": return "debian_terminal";
    case "web_monitor": return "debian_browser";
    case "github": return isGitHubWrite(String(action || "inspect_repo").toLowerCase()) ? "github_write" : null;
    default: return null;
  }
}
