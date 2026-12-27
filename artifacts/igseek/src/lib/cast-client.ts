import { CAST_LIMITS, castHistoryEntrySchema, castProposalSchema, castReplySchema, castTurnRequestSchema,
  isCastText, parseCastReply, type CastHistoryEntry, type CastPersona, type CastProposal, type CastReply,
  type CastTurnRequest } from "./cast-contract.ts";

/** A Cast card has no access to the surrounding transcript, files, tools or memory.
 * Its caller supplies only the ordinary chat's model selection and verified-account
 * token getter. The card sends its own visible discussion, never hidden context. */
export interface CastCardContext {
  ownerId: string | null;
  scopeId?: string | null;
  /** Optional synchronous owner recheck for private, authenticated inline tools. */
  isCurrentOwner?: () => boolean;
  assistantPresentation?: "kitsun";
  /** Explicit transfer only. Returning false leaves the existing composer untouched. */
  useGuidedDraft?: (text:string) => boolean;
  workspace: "chat" | "assistant";
  model: "instinct" | "chat" | "f1";
  reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh";
  ultraModel?: string;
  freeBasic?: boolean;
  getToken: () => Promise<string | null | undefined>;
  onRequireAuth?: () => void;
}

export type CastVisibleMessage =
  | { round: number; speaker: "user"; content: string }
  | { round: number; speaker: "persona"; name: string; personaId: string; content: string };

export interface CastSession {
  topic: string;
  personas: CastPersona[];
  rounds: number;
  history: CastVisibleMessage[];
  /** Participants explicitly requested in the current round, but not yet shown
   * as a complete reply. A failed/interrupted call is never replayed on mount. */
  pending: string[];
}

const MAX_STORED = 96_000;

export function newCastSession(proposal: CastProposal): CastSession {
  return { topic: proposal.topic, personas: proposal.personas.map(p => ({ ...p })), rounds: 0, history: [], pending: [] };
}

export function castStorageKey(context: Pick<CastCardContext, "ownerId" | "workspace" | "scopeId"> | undefined, artifactId: string): string | null {
  const owner = context?.ownerId;
  if (!context || !owner || owner.length > 256 || !artifactId || artifactId.length > 256) return null;
  return "igseek:cast:v1:" + JSON.stringify([owner, context.workspace, context.scopeId ?? null, artifactId]);
}

export function validCastSetup(session: Pick<CastSession, "topic" | "personas">): boolean {
  return castProposalSchema.safeParse({ version: 1, suggested: false, topic: session.topic, personas: session.personas }).success;
}

/** Validate every local persisted field rather than trusting browser storage or
 * copying untrusted object properties onto the outbound provider request. */
export function readCastSession(storage: Pick<Storage, "getItem"> | null, key: string | null, source: string): CastSession | null {
  if (!storage || !key) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw || raw.length > MAX_STORED) return null;
    const record = JSON.parse(raw);
    if (!record || record.version !== 1 || record.source !== source) return null;
    const parsed = castProposalSchema.safeParse({ version: 1, suggested: false, topic: record.topic, personas: record.personas });
    if (!parsed.success || !Number.isInteger(record.rounds) || record.rounds < 0 || record.rounds > CAST_LIMITS.maxRounds ||
      !Array.isArray(record.history) || record.history.length > CAST_LIMITS.maxRounds * (1 + CAST_LIMITS.maxPersonas) ||
      !Array.isArray(record.pending) || record.pending.length > CAST_LIMITS.maxPersonas) return null;
    const personas = parsed.data.personas, history: CastVisibleMessage[] = [];
    const ids = new Set(personas.map(p => p.id));
    const pending: unknown[] = record.pending;
    if (pending.some(id => typeof id !== "string" || !ids.has(id)) || new Set(pending).size !== pending.length) return null;
    let lastRound = 0;
    const answered = new Set<string>();
    for (const rawEntry of record.history) {
      if (!rawEntry || !Number.isInteger(rawEntry.round) || rawEntry.round < 1 || rawEntry.round > record.rounds) return null;
      if (rawEntry.speaker === "user") {
        if (rawEntry.round !== lastRound + 1 || !isCastText(rawEntry.content, CAST_LIMITS.historyText)) return null;
        lastRound = rawEntry.round; answered.clear();
        history.push({ round: rawEntry.round, speaker: "user", content: rawEntry.content });
      } else if (rawEntry.speaker === "persona") {
        const persona = personas.find(p => p.id === rawEntry.personaId);
        if (!persona || rawEntry.round !== lastRound || rawEntry.name !== persona.name || answered.has(persona.id) ||
            !isCastText(rawEntry.content, CAST_LIMITS.reply)) return null;
        answered.add(persona.id);
        history.push({ round: rawEntry.round, speaker: "persona", name: persona.name, personaId: persona.id, content: rawEntry.content });
      } else return null;
    }
    if (lastRound !== record.rounds || (record.rounds === 0 && pending.length) || pending.some(id => answered.has(id as string))) return null;
    return { topic: parsed.data.topic, personas, rounds: record.rounds, history, pending: pending as string[] };
  } catch { return null; }
}

export function saveCastSession(storage: Pick<Storage, "setItem"> | null, key: string | null, source: string, session: CastSession): boolean {
  if (!storage || !key) return false;
  try {
    if (!validCastSetup(session)) return false;
    const raw = JSON.stringify({ version: 1, source, topic: session.topic, personas: session.personas, rounds: session.rounds,
      history: session.history, pending: session.pending });
    if (raw.length > MAX_STORED) return false;
    storage.setItem(key, raw); return true;
  } catch { return false; }
}

/** Exactly one visible user turn starts a bounded round. No participant should
 * start until the user presses Start/Send, or explicitly retries pending work. */
export function prepareCastRound(session: CastSession, message: string, participantIds: string[]): CastSession | null {
  const content = message.trim();
  if (!validCastSetup(session) || !isCastText(content, CAST_LIMITS.historyText) || session.pending.length ||
      session.rounds >= CAST_LIMITS.maxRounds || participantIds.length === 0 || participantIds.length > CAST_LIMITS.maxPersonas ||
      new Set(participantIds).size !== participantIds.length || participantIds.some(id => !session.personas.some(p => p.id === id))) return null;
  const round = session.rounds + 1;
  return { ...session, rounds: round, history: [...session.history, { round, speaker: "user", content }], pending: [...participantIds] };
}

export function appendCastReply(session: CastSession, reply: CastReply): CastSession | null {
  const checked = castReplySchema.safeParse(reply);
  const persona = session.personas.find(p => p.id === reply.personaId);
  if (!checked.success || !persona || session.pending[0] !== persona.id || persona.name !== reply.name || session.rounds < 1) return null;
  return { ...session, history: [...session.history, { round: session.rounds, speaker: "persona", personaId: persona.id,
    name: persona.name, content: checked.data.content }], pending: session.pending.slice(1) };
}

/** The latest contiguous discussion is strictly bounded; role labels, neither
 * storage IDs nor an arbitrary system role, are the only prior-speaker metadata. */
export function recentCastHistory(history: readonly CastVisibleMessage[]): CastHistoryEntry[] {
  const entries: CastHistoryEntry[] = [];
  let length = 0;
  for (let i = history.length - 1; i >= 0 && entries.length < CAST_LIMITS.historyEntries; i--) {
    const m = history[i];
    const parsed = castHistoryEntrySchema.safeParse(m.speaker === "user" ? { speaker: "user", content: m.content } :
      { speaker: "persona", name: m.name, content: m.content });
    if (!parsed.success) break;
    const entry = parsed.data;
    const next = entry.content.length + (entry.speaker === "persona" ? entry.name.length : 0);
    if (length + next > CAST_LIMITS.historyTotal) break;
    length += next;
    entries.unshift(entry);
  }
  return entries;
}

export class CastRequestError extends Error {
  constructor(public readonly code: "auth" | "quota" | "invalid" | "unavailable" | "timeout" | "scope" | "cancelled") {
    super(code); this.name = "CastRequestError";
  }
}

/** This is only a local scope guard, *not* token verification. The server must
 * verify the signed Bearer JWT before using any account or model quota. */
export function castTokenSubject(token: string): string | null {
  try {
    if (token.length > 24_000) return null;
    const parts = token.split(".");
    if (parts.length !== 3 || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), ch => ch.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    return typeof payload?.sub === "string" && payload.sub.length <= 128 ? payload.sub : null;
  } catch { return null; }
}

export function buildCastTurnRequest(context: CastCardContext, session: CastSession, persona: CastPersona, proof?: string | null): CastTurnRequest {
  const parsed = castTurnRequestSchema.safeParse({
    castTurn: { persona: { id: persona.id, name: persona.name, role: persona.role }, topic: session.topic,
      history: recentCastHistory(session.history), confirmed: true },
    workspace: context.workspace, model: context.model,
    reasoningEffort: context.reasoningEffort ?? "low", ...(context.ultraModel ? { ultraModel: context.ultraModel } : {}),
    ...(context.freeBasic && !proof && !context.ultraModel && (!context.reasoningEffort || context.reasoningEffort === "low") ? { freeBasic: true } : {}),
  });
  if (!parsed.success) throw new CastRequestError("invalid");
  return parsed.data;
}

export async function requestCastPersona({ context, session, persona, proof, signal, inScope, fetcher = fetch }: {
  context: CastCardContext; session: CastSession; persona: CastPersona; proof?: string | null;
  signal: AbortSignal; inScope: () => boolean; fetcher?: typeof fetch;
}): Promise<CastReply> {
  const check = () => {
    if (signal.aborted) throw new CastRequestError("cancelled");
    if (!context.ownerId) throw new CastRequestError("auth");
    if (!inScope()) throw new CastRequestError("scope");
  };
  check();
  // Abort even if auth refresh or network hangs. Never retry automatically.
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, CAST_LIMITS.deadlineMs + 8_000);
  let abortListener: (() => void) | undefined;
  try {
    const token = await Promise.race([context.getToken(), new Promise<never>((_, reject) => {
      abortListener = () => reject(new CastRequestError(timedOut ? "timeout" : "cancelled"));
      if (controller.signal.aborted) abortListener(); else controller.signal.addEventListener("abort", abortListener, { once: true });
    })]);
    check();
    if (!token || castTokenSubject(token) !== context.ownerId) throw new CastRequestError("auth");
    if (controller.signal.aborted) throw new CastRequestError(timedOut ? "timeout" : "cancelled");
    const selectedProof = context.freeBasic && !context.ultraModel && (!context.reasoningEffort || context.reasoningEffort === "low") ? null : proof;
    const body = buildCastTurnRequest(context, session, persona, selectedProof);
    const response = await fetcher("/api/chat?purpose=cast", { method: "POST", cache: "no-store", credentials: "same-origin", redirect: "error",
      signal: controller.signal, headers: { "content-type": "application/json", authorization: `Bearer ${token}`,
        ...(selectedProof ? { "x-igseek-sub-proof": selectedProof } : {}) }, body: JSON.stringify(body) });
    check();
    if (!response.ok) throw new CastRequestError(response.status === 401 || response.status === 403 ? "auth" :
      response.status === 429 || response.status === 402 ? "quota" : response.status === 400 ? "invalid" : response.status === 504 || response.status === 408 ? "timeout" : "unavailable");
    if (Number(response.headers.get("content-length")) > 32_000) throw new CastRequestError("unavailable");
    const raw = await response.text();
    check();
    if (controller.signal.aborted) throw new CastRequestError(timedOut ? "timeout" : "cancelled");
    if (raw.length > 32_000) throw new CastRequestError("unavailable");
    const reply = parseCastReply(JSON.parse(raw));
    if (!reply || reply.personaId !== persona.id || reply.name !== persona.name) throw new CastRequestError("unavailable");
    return reply;
  } catch (error) {
    if (error instanceof CastRequestError) throw error;
    if (timedOut) throw new CastRequestError("timeout");
    if (signal.aborted) throw new CastRequestError("cancelled");
    if (!inScope()) throw new CastRequestError("scope");
    throw new CastRequestError("unavailable");
  } finally {
    clearTimeout(timer); signal.removeEventListener("abort", onAbort);
    if (abortListener) controller.signal.removeEventListener("abort", abortListener);
  }
}
