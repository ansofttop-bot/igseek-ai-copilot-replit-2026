const tabs = ["chat", "assistant", "space", "plugins", "library", "saved", "engine", "wave", "local", "docs", "projects", "more"] as const;
export type WorkspaceTab = typeof tabs[number];
export type AssistantWorkspaceMode = "conversation" | "plans";
// "flow" is still a valid input from bookmarks and previously saved chat cards,
// never a top-level page. Do not change server/storage identifiers.
export type WorkspaceTarget = WorkspaceTab | "flow";

export function isWorkspaceTarget(value: unknown): value is WorkspaceTarget {
  return value === "flow" || tabs.some(tab => value === tab);
}

export function validateWorkspaceSearch(search: Record<string, unknown>): {
  plan?: "ultra" | "pro"; tab?: WorkspaceTarget; mode?: "plans"; assistant?: 1;
} {
  return {
    ...(search.plan === "pro" || search.plan === "ultra" ? { plan: search.plan as "pro" | "ultra" } : {}),
    ...(isWorkspaceTarget(search.tab) ? { tab: search.tab } : {}),
    ...(search.mode === "plans" ? { mode: "plans" as const } : {}),
    ...(String(search.assistant) === "1" ? { assistant: 1 as const } : {}),
  };
}

// Work from the actual URL to retain launch parameters and fragments that aren't
// owned by this view. The hash may identify an item in the native wrapper.
export function workspaceHref(href: string, target: WorkspaceTarget, mode: AssistantWorkspaceMode = "conversation") {
  const url = new URL(href);
  url.searchParams.set("tab", target === "flow" ? "assistant" : target);
  if (target === "flow" || (target === "assistant" && mode === "plans")) url.searchParams.set("mode", "plans");
  else url.searchParams.delete("mode");
  url.searchParams.delete("assistant"); // one-shot briefing overlay, not a mode
  return url.pathname + url.search + url.hash;
}
