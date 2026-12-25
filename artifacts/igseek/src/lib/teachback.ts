// Local, bounded rule fitting. Labels and predictions never leave the caller.
export type TeachCard = {
  id: string; title: string; values: boolean[]; label: boolean | null; holdout: boolean; skipped?: boolean;
};
export type TeachLiteral = { index: number; negated: boolean };
export type TeachRule = { id: string; op: "literal" | "and" | "or"; literals: TeachLiteral[] };
export type TeachAnalysis = {
  valid: boolean; error: "fields" | "cards" | null;
  rules: TeachRule[]; nextCardId: string | null; split: { yes: TeachRule; no: TeachRule } | null;
  suggestedValues: boolean[] | null; conflictIds: string[]; evidenceCount: number; snapshot: string;
};
export type TeachConfirmation = { ruleId: string; snapshot: string };
export type TeachPrediction = {
  cardId: string; decision: boolean | null; seenCombination: boolean;
  ruleId: string | null; snapshot: string; agreement: boolean;
};
export const TEACH_LIMITS = { minFields: 2, maxFields: 4, maxCards: 32, maxRules: 56 } as const;

function boundedText(x: unknown, length: number): x is string {
  return typeof x === "string" && x.length <= length && x.trim().length > 0;
}
function validInputs(fields: string[], cards: TeachCard[]): TeachAnalysis["error"] {
  if (!Array.isArray(fields) || fields.length < TEACH_LIMITS.minFields || fields.length > TEACH_LIMITS.maxFields) return "fields";
  const names = new Set<string>();
  for (const f of fields) {
    if (!boundedText(f, 80)) return "fields";
    names.add(f.trim().normalize("NFC").toLowerCase());
  }
  if (names.size !== fields.length) return "fields";
  if (!Array.isArray(cards) || cards.length > TEACH_LIMITS.maxCards) return "cards";
  const ids = new Set<string>();
  for (const c of cards) {
    if (!c || !boundedText(c.id, 96) || ids.has(c.id) || !boundedText(c.title, 240) ||
        !Array.isArray(c.values) || c.values.length !== fields.length ||
        (c.label !== null && typeof c.label !== "boolean") || typeof c.holdout !== "boolean" ||
        (c.skipped !== undefined && typeof c.skipped !== "boolean")) return "cards";
    for (const bit of c.values) if (typeof bit !== "boolean") return "cards";
    ids.add(c.id);
  }
  return null;
}
function makeRules(n: number): TeachRule[] {
  const rules: TeachRule[] = [];
  function add(op: TeachRule["op"], literals: TeachLiteral[]) {
    const id = op + ":" + literals.map(l => (l.negated ? "!" : "") + l.index).join(",");
    rules.push({ id, op, literals });
  }
  for (let i = 0; i < n; i++)
    for (const negated of [false, true]) add("literal", [{ index: i, negated }]);
  // Sorted, distinct field pairs give each commutative truth table one representative.
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++)
    for (const op of ["and","or"] as const) for (const a of [false,true]) for (const b of [false,true])
      add(op, [{ index: i, negated: a }, { index: j, negated: b }]);
  return rules;
}
export function evaluateTeachRule(rule: TeachRule, values: readonly boolean[]): boolean {
  const test = (literal: TeachLiteral) => values[literal.index] !== literal.negated;
  return rule.op === "or" ? rule.literals.some(test) : rule.literals.every(test);
}
export function formatTeachRule(rule: TeachRule, fields: string[], lang: "ru" | "en"): string {
  const ru = lang === "ru";
  return rule.literals.map(l => (l.negated ? (ru ? "не " : "not ") : "") +
    (ru ? "«" + fields[l.index] + "»" : "“" + fields[l.index] + "”"))
    .join(rule.op === "or" ? (ru ? " или " : " or ") : (ru ? " и " : " and "));
}
function code(values: boolean[]): number {
  return values.reduce((n, bit) => (n << 1) | Number(bit), 0);
}
export function analyzeTeachback(fields: string[], cards: TeachCard[]): TeachAnalysis {
  const error = validInputs(fields, cards);
  const a: TeachAnalysis = { valid: !error, error, rules: [], nextCardId: null, split: null,
    suggestedValues: null, conflictIds: [], evidenceCount: 0, snapshot: "" };
  if (error) return a;
  // Include all rendered data; any changed input invalidates the previous decision.
  a.snapshot = JSON.stringify([fields, cards.map(c => [c.id,c.title,c.values,c.label,c.holdout,!!c.skipped])]);
  const examples = cards.filter(c => !c.holdout && c.label !== null);
  const outcomes = new Map<number, number>();
  for (const c of examples) {
    const v = code(c.values);
    outcomes.set(v, (outcomes.get(v) ?? 0) | (c.label ? 2 : 1));
  }
  a.evidenceCount = outcomes.size;
  a.conflictIds = examples.filter(c => outcomes.get(code(c.values)) === 3).map(c => c.id);
  if (a.conflictIds.length) return a;
  a.rules = makeRules(fields.length).filter(r => examples.every(c => evaluateTeachRule(r, c.values) === c.label));
  let best = 0;
  for (const c of cards) {
    if (c.holdout || c.skipped || c.label !== null) continue;
    const yes = a.rules.filter(r => evaluateTeachRule(r, c.values));
    const score = Math.min(yes.length, a.rules.length - yes.length);
    // Strict > gives stable input-order tie breaking; score 0 never creates a fake question.
    if (score <= best) continue;
    best = score;
    a.nextCardId = c.id;
    a.split = { yes: yes[0]!, no: a.rules.find(r => !evaluateTeachRule(r, c.values))! };
  }
  // A suggestion is an explicitly hypothetical vector, never a card, input label, or test.
  // Exclude the *entire* pool (also skips and blind tests), so no pending test is disclosed.
  if (!a.nextCardId && a.rules.length > 1 && a.evidenceCount && cards.length < TEACH_LIMITS.maxCards) {
    const taken = new Set(cards.map(c => code(c.values)));
    for (let mask = 0; mask < (1 << fields.length); mask++) {
      if (taken.has(mask)) continue;
      const bits = fields.map((_, i) => !!(mask & (1 << (fields.length - i - 1))));
      const yes = a.rules.filter(rule => evaluateTeachRule(rule, bits)).length;
      const score = Math.min(yes, a.rules.length - yes);
      if (score > best) { best = score; a.suggestedValues = bits; }
    }
  }
  return a;
}
export function confirmTeachRule(analysis: TeachAnalysis, ruleId: string): TeachConfirmation | null {
  return analysis.valid && analysis.evidenceCount > 0 && analysis.rules.some(r => r.id === ruleId)
    ? { ruleId, snapshot: analysis.snapshot } : null;
}
export function predictTeachback(fields: string[], cards: TeachCard[], cardId: string,
  confirmation?: TeachConfirmation | null): TeachPrediction | null {
  const a = analyzeTeachback(fields, cards);
  if (!a.valid || !a.evidenceCount || !a.rules.length) return null;
  const c = cards.find(c => c.id === cardId);
  if (!c || !c.holdout || c.label !== null || c.skipped) return null;
  const chosen = confirmation ? a.rules.find(r => r.id === confirmation.ruleId) : undefined;
  if (confirmation && (!chosen || confirmation.snapshot !== a.snapshot)) return null;
  const first = evaluateTeachRule(a.rules[0]!, c.values);
  const agreement = a.rules.every(r => evaluateTeachRule(r, c.values) === first);
  return { cardId, snapshot: a.snapshot, ruleId: chosen?.id ?? null, agreement,
    decision: chosen ? evaluateTeachRule(chosen, c.values) : agreement ? first : null,
    seenCombination: cards.some(x => !x.holdout && x.label !== null && code(x.values) === code(c.values)) };
}
export function gradeTeachPrediction(fields: string[], cards: TeachCard[], prediction: TeachPrediction,
  expected: boolean): { matches: boolean } | null {
  if (!prediction || typeof prediction.decision !== "boolean" || typeof expected !== "boolean") return null;
  const confirmation = prediction.ruleId === null ? null : { ruleId: prediction.ruleId, snapshot: prediction.snapshot };
  const current = predictTeachback(fields, cards, prediction.cardId, confirmation);
  if (!current || current.snapshot !== prediction.snapshot || current.decision !== prediction.decision ||
      current.agreement !== prediction.agreement || current.seenCombination !== prediction.seenCombination) return null;
  return { matches: current.decision === expected };
}
