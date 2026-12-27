import { z } from "zod";

export const GUIDED_LANGUAGE = "igseek_guided_choices";
export const GUIDED_LIMITS = {
  goal: 1200, decisions: 10, question: 240, answer: 400, draft: 4000, label: 120, impact: 240,
} as const;

// No incidental mentions, quotation/translation requests or general "compare" intents.
const command = /^(?:(?:включи (?:режим )?|запусти (?:режим )?)?перемотк[ау] решения|(?:start |enable )?decision rewind|веди меня по шагам|помоги выбрать по шагам|запусти развилки|guide me step by step|start guided choices)[ \t]*(?::|[.!]?$)/iu;
const enact = /^(?:(?:давай(?:те)? (?:разыграем|проиграем)|разыграй|проиграй) (?:два варианта|две версии)|(?:let['’]s (?:rehearse|play out)|rehearse|play out) two (?:versions|variants)(?: of)?)(?=[\s:.!]|$)/iu;
export function isGuidedRequest(text: unknown): boolean {
  return typeof text === "string" && (command.test(text.trim()) || enact.test(text.trim()));
}

export function guidedGoal(text: string): string {
  const clean = text.trim();
  if (command.test(clean)) return clean.replace(command, "").trim();
  // Preserve natural-language grammar and intent, not just a genitive fragment.
  return enact.test(clean) ? clean : "";
}

// Use the same routing decision before video detection and before chat's
// normalizer. Even malformed continuations must never fall through to tools.
export function isGuidedChatBody(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (Object.hasOwn(value, "guidedTurn")) return true;
  const { messages, workspace } = value as Record<string, unknown>;
  if (!Array.isArray(messages) || workspace === "engine") return false;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") return isGuidedRequest(messages[i].content);
  }
  return false;
}

const L = GUIDED_LIMITS;
const text = (max: number, singleLine = false) => z.string().max(max).trim().min(1).refine(value =>
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(value) &&
  !/(?:<!--\/?IGFILE\b|\bdata\s*:\s*(?:image|application|audio|video)\/|\[📎|\[file:)/iu.test(value) &&
  (!singleLine || !/[\r\n\t\u2028\u2029]/u.test(value))
);
const key = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").replace(/[?!. ]+$/u, "");
const decision = z.object({ question: text(L.question, true), answer: text(L.answer) }).strict();
const context = {
  goal: text(L.goal),
  decisions: z.array(decision).max(L.decisions).refine(rows =>
    new Set(rows.map(row => key(row.question))).size === rows.length),
};
const turnSchema = z.object({
  ...context, previousDraft: text(L.draft).optional(), finish: z.boolean(),
}).strict().refine(t => (t.finish || t.decisions.length < L.decisions) &&
  ((t.decisions.length > 0 || t.finish) ? t.previousDraft !== undefined : t.previousDraft === undefined));
const option = z.object({ label: text(L.label, true), impact: text(L.impact, true) }).strict();
const stepSchema = z.object({
  version: z.literal(1), ...context, draft: text(L.draft),
  question: z.union([z.literal(""), text(L.question, true)]), options: z.array(option).max(2), final: z.boolean(),
}).strict().refine(s => s.final
  ? s.question === "" && s.options.length === 0
  : s.decisions.length < L.decisions && !!s.question && s.options.length === 2 &&
    key(s.options[0].label) !== key(s.options[1].label) &&
    key(s.options[0].impact) !== key(s.options[1].impact) &&
    !s.decisions.some(d => key(d.question) === key(s.question)));

export type GuidedDecision = z.infer<typeof decision>;
export type GuidedTurn = z.infer<typeof turnSchema>;
export type GuidedStep = z.infer<typeof stepSchema>;

export function parseGuidedTurn(value: unknown): GuidedTurn | null {
  const result = turnSchema.safeParse(value);
  return result.success ? result.data : null;
}

export function parseGuidedStep(content: unknown): GuidedStep | null {
  if (typeof content === "string") {
    if (content.length > 80_000) return null;
    try { content = JSON.parse(content); } catch { return null; }
  }
  const result = stepSchema.safeParse(content);
  return result.success ? result.data : null;
}


// The model may only author the new checkpoint. The server attaches goal,
// selected path, version and terminal status; the model cannot replace them.
export function guidedStepFromCompletion(turn: GuidedTurn, content: unknown): GuidedStep | null {
  if (typeof content !== "string" || content.length > 16000) return null;
  let fields: unknown;
  try { fields = JSON.parse(content); } catch { return null; }
  if (!fields || typeof fields !== "object" || Array.isArray(fields) ||
      Object.keys(fields).sort().join(",") !== "draft,options,question") return null;
  const step = parseGuidedStep({ ...fields, version: 1, goal: turn.goal, decisions: turn.decisions, final: turn.finish });
  // A fork must change the material outcome instead of simply reprinting it.
  if (!step || (!turn.finish && turn.previousDraft && key(turn.previousDraft) === key(step.draft))) return null;
  return step;
}
