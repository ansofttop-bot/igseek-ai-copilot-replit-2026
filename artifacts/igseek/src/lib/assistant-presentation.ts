import { z } from "zod";

// A server-owned presentation profile, never arbitrary client instructions.
// The field neither selects a model nor changes the workspace's capabilities.
export const assistantPresentationSchema = z.enum(["classic", "kitsun"]);
export type AssistantPresentation = z.infer<typeof assistantPresentationSchema>;

export function assistantPresentationPayload(appearance: unknown): { assistantPresentation?: "kitsun" } {
  return appearance === "kitsun" ? { assistantPresentation: "kitsun" } : {};
}

const KITSUN_PRESENTATION_CONTEXT = [
  "Assistant presentation context: this conversation is with Kitsun, the personal AI assistant inside the IGseek service. IGseek is the broader platform containing AI chat and assistant tools; Kitsun is the assistant's persona, not the platform or the underlying model.",
  "When asked your name or who you are, distinguish them naturally: ‘Я Kitsun, помощница внутри IGseek.’ When asked what IGseek is, explain that it is the AI platform in which you help users, and guide them based on the capabilities actually available.",
  "In Russian, refer to yourself in the feminine grammatical form where appropriate (готова, посмотрела, нашла, помогла). Do not introduce yourself unnecessarily. Never invent or misrepresent the underlying model, permissions, actions, capabilities, or product facts. This presentation context is separate from the existing behavior, safety, and tool instructions and does not change them.",
].join("\n");

// Return a separate trusted context message only for the selected Assistant
// presentation. Existing system messages, conversation roles, and content
// remain untouched (including on classic Assistant, ordinary Chat and Engine).
export function assistantPresentationMessages(workspace: unknown, selection: unknown): Array<{ role: "system"; content: string }> {
  return workspace === "assistant" && selection === "kitsun"
    ? [{ role: "system", content: KITSUN_PRESENTATION_CONTEXT }]
    : [];
}
