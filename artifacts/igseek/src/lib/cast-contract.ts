import { z } from "zod";

/** Cast is an inline, editable group of AI perspectives, not an execution tool
 * and not a claim that different underlying models have been contacted. */
export const CAST_LANGUAGE = "igseek_cast";
export const CAST_LIMITS = {
  minPersonas: 2, maxPersonas: 4, personaId: 32, name: 48, role: 400,
  topic: 2000, historyEntries: 16, historyText: 2000, historyTotal: 12_000,
  reply: 2000, maxRounds: 4, artifact: 8_000, requestBytes: 64 * 1024,
  deadlineMs: 30_000,
} as const;

/** No hidden attachments, binary/image payloads, or control characters belong
 * in a Cast conversation. This does not grant HTML rendering or execution. */
export function isCastText(value: unknown, limit: number, singleLine = false): value is string {
  return typeof value === "string" && value.length <= limit && Boolean(value.trim()) &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(value) &&
    (!singleLine || !/[\r\n\t]/.test(value)) &&
    !/(?:<!--\/?IGFILE\b|\bdata\s*:\s*(?:image|application|audio|video)\/|\[📎|\[file:)/iu.test(value);
}
const text = (max: number, singleLine = false) => z.string().refine(v => isCastText(v, max, singleLine));
export const castPersonaSchema = z.object({
  id: z.string().min(1).max(CAST_LIMITS.personaId).regex(/^[A-Za-z0-9_-]+$/),
  name: text(CAST_LIMITS.name, true),
  role: text(CAST_LIMITS.role),
}).strict();
export type CastPersona = z.infer<typeof castPersonaSchema>;

export const castProposalSchema = z.object({
  version: z.literal(1),
  topic: text(CAST_LIMITS.topic),
  personas: z.array(castPersonaSchema).min(CAST_LIMITS.minPersonas).max(CAST_LIMITS.maxPersonas),
  suggested: z.boolean(),
}).strict().refine(p => {
  const ids = new Set(p.personas.map(x => x.id));
  const names = new Set(p.personas.map(x => x.name.trim().toLocaleLowerCase()));
  return ids.size === p.personas.length && names.size === p.personas.length;
}, { message: "Cast participants must have unique identifiers and names." });
export type CastProposal = z.infer<typeof castProposalSchema>;
export function parseCastProposal(value: string): CastProposal | null {
  if (typeof value !== "string" || value.length > CAST_LIMITS.artifact) return null;
  try { const parsed = castProposalSchema.safeParse(JSON.parse(value)); return parsed.success ? parsed.data : null; }
  catch { return null; }
}

export const castHistoryEntrySchema = z.discriminatedUnion("speaker", [
  z.object({ speaker: z.literal("user"), content: text(CAST_LIMITS.historyText) }).strict(),
  z.object({ speaker: z.literal("persona"), name: text(CAST_LIMITS.name, true), content: text(CAST_LIMITS.historyText) }).strict(),
]);
export type CastHistoryEntry = z.infer<typeof castHistoryEntrySchema>;
const castTurnSchema = z.object({
  persona: castPersonaSchema,
  topic: text(CAST_LIMITS.topic),
  history: z.array(castHistoryEntrySchema).max(CAST_LIMITS.historyEntries),
  confirmed: z.literal(true),
}).strict().refine(t => t.history.reduce((acc, x) => acc + x.content.length + (x.speaker === "persona" ? x.name.length : 0), 0) <= CAST_LIMITS.historyTotal,
  { message: "Cast context is too long." });

// Standalone opt-in request. Deliberately excludes tools, system messages,
// plugins, memory, attachments, search, browser, agents, and account actions.
export const castTurnRequestSchema = z.object({
  castTurn: castTurnSchema,
  workspace: z.enum(["chat", "assistant"]),
  model: z.enum(["instinct", "chat", "f1"]),
  reasoningEffort: z.enum(["none", "minimal", "low", "medium", "high", "xhigh"]).optional(),
  ultraModel: z.string().min(1).max(80).optional(),
  freeBasic: z.literal(true).optional(),
}).strict();
export type CastTurnRequest = z.infer<typeof castTurnRequestSchema>;
export const castReplySchema = z.object({
  personaId: z.string().min(1).max(CAST_LIMITS.personaId).regex(/^[A-Za-z0-9_-]+$/),
  name: text(CAST_LIMITS.name, true), content: text(CAST_LIMITS.reply),
}).strict();
export type CastReply = z.infer<typeof castReplySchema>;
export function parseCastReply(value: unknown): CastReply | null {
  const parsed = z.object({ ok: z.literal(true), reply: castReplySchema }).strict().safeParse(value);
  return parsed.success ? parsed.data.reply : null;
}
