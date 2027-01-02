import { getUltraModelInfo, type UiModel } from "./deepseek-models.ts";
import { defaultAssistantName, type AssistantAppearance } from "./assistant-appearance.ts";
import { FREEDOM_PROFILE } from "./model-choice.ts";

const surfaces = {
  chat: { tab: "Chat", activity: "conversation" },
  assistant: { tab: "Assistant", activity: "personal assistant" },
  engine: { tab: "Engine", activity: "project development" },
  wave: { tab: "Wave", activity: "live voice conversation" },
  home: { tab: "Assistant", activity: "Home Assist / screen overlay" },
  flow: { tab: "Assistant", activity: "Flow / Plans" },
  creator: { tab: "Creator chats", activity: "private team conversation" },
} as const;

const profiles = { instinct: "IGseek Instinct", chat: "IGseek Chat", f1: "IGseek Flash" } as const;

type Selection = {
  workspace: keyof typeof surfaces;
  chatSurface?: "wave" | "home";
  assistantPresentation?: AssistantAppearance;
  model?: UiModel;
  agent?: "universal" | "coder" | "hacker" | "mentor" | "psy" | "creative";
};

/** Display facts only. Workspace permissions and provider selection stay independent.
 * Only pass an Ultra selection after checking the entitlement for this request. */
export function conversationContext(selection: Selection, activeUltraModel?: string | null, freedom = false) {
  const { workspace, model = "instinct", agent = "universal" } = selection;
  const surface = workspace === "chat" && selection.chatSurface ? selection.chatSurface : workspace;
  const kitsun = surface === "assistant" && selection.assistantPresentation === "kitsun";
  const name = freedom && !kitsun ? FREEDOM_PROFILE.name : defaultAssistantName(kitsun ? "kitsun" : "classic");
  return {
    product: "IGseek AI",
    ...surfaces[surface],
    assistantName: name,
    assistantRole: "AI assistant",
    selectedMode: freedom ? FREEDOM_PROFILE.name : getUltraModelInfo(activeUltraModel)?.name ?? profiles[model],
    agent,
  };
}

export type ConversationContext = ReturnType<typeof conversationContext>;

export function contextMessage(context: ConversationContext) {
  return { role: "user" as const, content: JSON.stringify({ igseekContext: context }) };
}

/** Run on the outgoing copy after history budgeting. Never mutate stored turns,
 * multimodal content, system instructions, tool call pairs or the Freedom opening. */
export function withConversationContext<T extends {role?: unknown}>(messages: T[], context?: ConversationContext) {
  if (!context) return messages;
  const current = messages.findLastIndex(message => message.role === "user");
  if (current < 0) return messages;
  return [...messages.slice(0, current), contextMessage(context), ...messages.slice(current)];
}
