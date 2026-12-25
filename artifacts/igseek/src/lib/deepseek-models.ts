export type UiModel = "instinct" | "chat" | "f1";

export const KEYVAULT24_DEEPSEEK_INSTINCT = "deepseek-v4-flash-0731";
export const KEYVAULT24_DEEPSEEK_CHAT = "deepseek-v4-flash-0731";
export const KEYVAULT24_DEEPSEEK_F1 = "deepseek-v4-flash-0731";
export const KEYVAULT24_DEEPSEEK_REASONER = "deepseek-v4-flash-0731";

export const AIKEYS_PROVIDER_ID = "aikeys";
export const AIKEYS_DEFAULT_BASE_URL = "https://api.aikeysforyou.com/v1";
export const AIKEYS_MODEL_ID = "deepseek-v4-flash-0731";

export function getAiKeysBaseUrl(): string {
  const legacyUrl = !normalizeKeyVault24ApiKey(process.env.AIKEYS_API_KEY) &&
    normalizeKeyVault24ApiKey(process.env.KEYVAULT24_API_KEY) && process.env.KEYVAULT24_BASE_URL?.trim();
  return (process.env.AIKEYS_BASE_URL?.trim() || legacyUrl || AIKEYS_DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export function getAiKeysApiKey(): string {
  return (
    normalizeKeyVault24ApiKey(process.env.AIKEYS_API_KEY) ||
    normalizeKeyVault24ApiKey(process.env.KEYVAULT24_API_KEY) ||
    ""
  );
}

export interface ModelProfile {
  keyvault24Model: string;
  temperature: number;
  top_p: number;
}

export const MODEL_PROFILES: Record<UiModel, ModelProfile> = {
  instinct: {
    keyvault24Model: KEYVAULT24_DEEPSEEK_INSTINCT,
    temperature: 0.5,
    top_p: 0.9,
  },
  chat: {
    keyvault24Model: KEYVAULT24_DEEPSEEK_CHAT,
    temperature: 0.55,
    top_p: 0.9,
  },
  f1: {
    keyvault24Model: KEYVAULT24_DEEPSEEK_F1,
    temperature: 0.35,
    top_p: 0.85,
  },
};

export function resolveKeyVault24DeepSeekModel(model: UiModel = "instinct", reasoning = false): string {
  if (reasoning) return KEYVAULT24_DEEPSEEK_REASONER;
  return (MODEL_PROFILES[model] ?? MODEL_PROFILES.instinct).keyvault24Model;
}

interface DeepSeekHealthStore {
  keyvault24ShardCooldownUntil: Map<string, number>;
}

function getHealthStore(): DeepSeekHealthStore {
  const g = globalThis as typeof globalThis & { __igseekDeepSeekHealth?: DeepSeekHealthStore };
  if (!g.__igseekDeepSeekHealth) {
    g.__igseekDeepSeekHealth = {
      keyvault24ShardCooldownUntil: new Map<string, number>(),
    };
  }
  return g.__igseekDeepSeekHealth;
}

const KEYVAULT24_SHARD_COOLDOWN_MS = 15 * 60_000;

/**
 * Normalize a provider credential before adding the Authorization scheme.
 * Accepts either a raw key or a copied "Bearer <key>" value.
 */
export function normalizeKeyVault24ApiKey(value: unknown): string {
  let key = String(value ?? "").trim();
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1).trim();
  }
  return key.replace(/^Bearer\s+/i, "").trim();
}

export const KEYVAULT24_NO_REASONING_PARAMS = {
  enable_thinking: false,
  thinking: { type: "disabled", budget_tokens: 0 },
  reasoning: { enabled: false, max_tokens: 0 },
} as const;

export function markKeyVault24ModelUnhealthy(modelId: string, status: number): void {
  if (status === 502 || status === 503 || status === 504 || status === 429) {
    getHealthStore().keyvault24ShardCooldownUntil.set(modelId, Date.now() + KEYVAULT24_SHARD_COOLDOWN_MS);
  }
}

export function markKeyVault24ModelHealthy(modelId: string): void {
  getHealthStore().keyvault24ShardCooldownUntil.delete(modelId);
}

export function getKeyVault24FallbackChain(
  model: UiModel = "instinct",
  reasoning = false,
  requiresTools = false,
): string[] {
  if (reasoning || requiresTools) {
    return [KEYVAULT24_DEEPSEEK_REASONER];
  }

  const primary = resolveKeyVault24DeepSeekModel(model, false);
  const all = Array.from(
    new Set([
      primary,
      KEYVAULT24_DEEPSEEK_INSTINCT,
      KEYVAULT24_DEEPSEEK_REASONER,
    ]),
  );
  const now = Date.now();
  const cooldowns = getHealthStore().keyvault24ShardCooldownUntil;
  const healthy: string[] = [];
  const cooling: string[] = [];
  for (const m of all) {
    const until = cooldowns.get(m) ?? 0;
    if (until > now) cooling.push(m);
    else healthy.push(m);
  }
  return [...healthy, ...cooling];
}

export function resolveEffectiveTemperature(model: UiModel = "instinct", creativity?: string): number {
  const base = (MODEL_PROFILES[model] ?? MODEL_PROFILES.instinct).temperature;
  switch (creativity) {
    case "exact":
      return 0.25;
    case "vivid":
      return Math.min(0.7, Number((base + 0.15).toFixed(2)));
    case "chaos":
      return 0.75;
    case "balance":
    default:
      return base;
  }
}

export function buildPersonalizationDirective(opts: {
  aiStyle?: string;
  aiLength?: string;
}): string {
  const blocks: string[] = [];
  const style = (opts.aiStyle || "").trim().slice(0, 1200);
  if (style) {
    blocks.push(`USER COMMUNICATION STYLE PREFERENCE:\n${style}`);
  }
  switch (opts.aiLength) {
    case "short":
      blocks.push("USER RESPONSE LENGTH PREFERENCE: Keep answers concise and direct (~1-3 sentences unless code or detailed breakdown is explicitly required).");
      break;
    case "medium":
      blocks.push("USER RESPONSE LENGTH PREFERENCE: Balanced medium length (~1 focused paragraph or compact structured answer).");
      break;
    case "long":
      blocks.push("USER RESPONSE LENGTH PREFERENCE: Provide thorough, detailed explanations with context and examples.");
      break;
    case "unlimited":
      blocks.push("USER RESPONSE LENGTH PREFERENCE: Full comprehensive longform depth without cutting short.");
      break;
    default:
      break;
  }
  return blocks.length > 0 ? `\n\n${blocks.join("\n\n")}` : "";
}

export function isSafePublicHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
    if (!host) return false;
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::" ||
      host === "::1" ||
      host === "metadata" ||
      host === "metadata.google.internal" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    if (
      /^0\./.test(host) ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
      /^198\.(18|19)\./.test(host) ||
      /^(22[4-9]|23\d|24\d|25[0-5])\./.test(host)
    ) {
      return false;
    }
    const m172 = host.match(/^172\.(\d{1,3})\./);
    if (m172) {
      const second = Number(m172[1]);
      if (second >= 16 && second <= 31) return false;
    }
    if (/^(fc|fd|fe[89ab]|ff)/i.test(host) || /^(?:0*:){0,5}ffff:/i.test(host) || host.startsWith("64:ff9b::")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export type ModelTier = "free" | "pro" | "ultra";
export interface UltraModelOption {
  id: string;
  name: string;
  provider: string;
  logo: string;
  invertOnDark?: boolean;
  badge: string;
  hintRu: string;
  hintEn: string;
}

/**
 * Curated live flagship models available exclusively on IGseek Ultra via api.aikeysforyou.com.
 */
export const ULTRA_FLAGSHIP_MODELS: readonly UltraModelOption[] = [
  {
    id: "gpt-6.3-astra",
    name: "GPT-6.3 Astra",
    provider: "OpenAI",
    logo: "/logos/openai.svg",
    invertOnDark: true,
    badge: "Flagship",
    hintRu: "Код, логика и точность",
    hintEn: "Coding, reasoning & precision",
  },
  {
    id: "grok-4.7",
    name: "Grok 4.7",
    provider: "xAI",
    logo: "/logos/xai.svg",
    invertOnDark: true,
    badge: "Fast IQ",
    hintRu: "Острый анализ и скорость",
    hintEn: "Sharp analysis & speed",
  },
  {
    id: "deepseek-v4-pro-0813",
    name: "DeepSeek V4 Pro",
    provider: "DeepSeek",
    logo: "/logos/deepseek.svg",
    badge: "Architect",
    hintRu: "Архитектура и математика",
    hintEn: "Architecture & math",
  },
  {
    id: "qwen3.8-max",
    name: "Qwen 3.8 Max",
    provider: "Alibaba",
    logo: "/logos/qwen.svg",
    badge: "Max",
    hintRu: "Сильный русский и код",
    hintEn: "Multilingual & code",
  },
  {
    id: "kimi-k3.1-pro",
    name: "Kimi K3.1 Pro",
    provider: "Moonshot",
    logo: "/logos/kimi.svg",
    badge: "LongCtx",
    hintRu: "Длинный контекст",
    hintEn: "Ultra-long context",
  },
  {
    id: "glm-5.4",
    name: "GLM 5.4",
    provider: "Zhipu",
    logo: "/logos/zhipu.svg",
    badge: "Agent",
    hintRu: "Агент и инструменты",
    hintEn: "Agent & tools",
  },
  {
    id: "nemotron-3-ultra",
    name: "Nemotron 3 Ultra",
    provider: "NVIDIA",
    logo: "/logos/nvidia.svg",
    badge: "Systems",
    hintRu: "Инженерия и DevOps",
    hintEn: "Engineering & DevOps",
  },
  {
    id: "minimax-m4",
    name: "MiniMax M4",
    provider: "MiniMax",
    logo: "/logos/minimax.svg",
    badge: "Creative",
    hintRu: "Тексты и сценарии",
    hintEn: "Writing & creative",
  },
  {
    id: "deepseek-v4.1-flash-1017-abliterated",
    name: "DeepSeek V4.1 Direct",
    provider: "DeepSeek",
    logo: "/logos/deepseek.svg",
    badge: "Direct",
    hintRu: "Прямой режим",
    hintEn: "Direct mode",
  },
] as const;

export const ULTRA_COUNCIL_MODELS = [
  "gpt-6.3-astra",
  "grok-4.7",
  "deepseek-v4-pro-0813",
] as const;

const ULTRA_MODEL_ID_SET = new Set<string>(ULTRA_FLAGSHIP_MODELS.map((m) => m.id));

export function isValidUltraModelId(id: string | null | undefined): id is string {
  return typeof id === "string" && ULTRA_MODEL_ID_SET.has(id.trim());
}

export function getUltraModelInfo(id: string | null | undefined): UltraModelOption | null {
  if (!id) return null;
  return ULTRA_FLAGSHIP_MODELS.find((m) => m.id === id.trim()) ?? null;
}

export const SUPPORTED_REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh"] as const;
export type ReasoningEffort = (typeof SUPPORTED_REASONING_EFFORTS)[number];

export function normalizeReasoningEffort(raw: unknown): ReasoningEffort {
  if (
    raw === "none" ||
    raw === "minimal" ||
    raw === "low" ||
    raw === "medium" ||
    raw === "high" ||
    raw === "xhigh"
  ) {
    return raw;
  }
  return "low";
}

export interface ModelExecutionProfile {
  uiModel: UiModel;
  tier: ModelTier;
  reasoningEffort: ReasoningEffort;
  useVerificationPass: boolean;
  verificationMaxTokens: number;
  verificationTimeoutMs: number;
  temperature: number;
  top_p: number;
  frequency_penalty?: number;
  presence_penalty?: number;
  maxTokens: number;
  maxHistoryMessages: number;
  maxHistoryMsgChars: number | null; // null = unlimited
  headerTimeoutMs: number;
}

const EXECUTION_MATRIX: Record<UiModel, Record<"free" | "pro", Omit<ModelExecutionProfile, "uiModel" | "tier" | "reasoningEffort">>> = {
  // Level 1: IGseek Flash — Fast, single-pass, lightweight context
  f1: {
    free: {
      useVerificationPass: false,
      verificationMaxTokens: 0,
      verificationTimeoutMs: 0,
      temperature: 0.72,
      top_p: 0.94,
      maxTokens: 2048,
      maxHistoryMessages: 4,
      maxHistoryMsgChars: 1200,
      headerTimeoutMs: 30_000,
    },
    pro: {
      useVerificationPass: false,
      verificationMaxTokens: 0,
      verificationTimeoutMs: 0,
      temperature: 0.62,
      top_p: 0.91,
      maxTokens: 2800,
      maxHistoryMessages: 10,
      maxHistoryMsgChars: 2800,
      headerTimeoutMs: 30_000,
    },
  },
  // Level 2: IGseek Chat — Precision-calibrated decoding + extended dialogue memory
  chat: {
    free: {
      useVerificationPass: false,
      verificationMaxTokens: 0,
      verificationTimeoutMs: 0,
      temperature: 0.48,
      top_p: 0.88,
      frequency_penalty: 0.08,
      presence_penalty: 0.05,
      maxTokens: 3200,
      maxHistoryMessages: 10,
      maxHistoryMsgChars: 2400,
      headerTimeoutMs: 30_000,
    },
    pro: {
      useVerificationPass: false,
      verificationMaxTokens: 0,
      verificationTimeoutMs: 0,
      temperature: 0.38,
      top_p: 0.85,
      frequency_penalty: 0.1,
      presence_penalty: 0.07,
      maxTokens: 4600,
      maxHistoryMessages: 20,
      maxHistoryMsgChars: 5200,
      headerTimeoutMs: 30_000,
    },
  },
  // Level 3: IGseek Instinct — 2-stage Cognitive Verification Pipeline + sharpest analytical decoding + deepest memory
  instinct: {
    free: {
      useVerificationPass: true,
      verificationMaxTokens: 380,
      verificationTimeoutMs: 2800,
      temperature: 0.30,
      top_p: 0.82,
      frequency_penalty: 0.06,
      presence_penalty: 0.08,
      maxTokens: 4200,
      maxHistoryMessages: 14,
      maxHistoryMsgChars: 3800,
      headerTimeoutMs: 30_000,
    },
    pro: {
      useVerificationPass: true,
      verificationMaxTokens: 700,
      verificationTimeoutMs: 4200,
      temperature: 0.20,
      top_p: 0.78,
      frequency_penalty: 0.08,
      presence_penalty: 0.11,
      maxTokens: 6144,
      maxHistoryMessages: 28,
      maxHistoryMsgChars: null,
      headerTimeoutMs: 45_000,
    },
  },
};

export function getModelExecutionProfile(
  uiModel: UiModel = "instinct",
  tier: ModelTier = "free",
  userEffort: ReasoningEffort = "low",
  explicitReasoning = false,
): ModelExecutionProfile {
  const safeModel: UiModel = uiModel === "chat" || uiModel === "f1" ? uiModel : "instinct";
  // Ultra shares the paid decoding and context settings. Providers cap output separately.
  const base = EXECUTION_MATRIX[safeModel][tier === "ultra" ? "pro" : tier];
  // Free plan is strictly locked to "low" effort.
  // Pro plan defaults to "low" and allows any supported effort level (none..xhigh).
  const normalized = normalizeReasoningEffort(userEffort);
  const effort: ReasoningEffort =
    tier === "free"
      ? "low"
      : explicitReasoning
        ? normalized === "xhigh"
          ? "xhigh"
          : "high"
        : normalized;

  return {
    uiModel: safeModel,
    tier,
    reasoningEffort: effort,
    ...base,
    // AIR fast path: low effort must not incur a mandatory second model
    // request. Higher effective reasoning retains the bounded prepass.
    useVerificationPass: base.useVerificationPass &&
      (effort === "medium" || effort === "high" || effort === "xhigh"),
    maxTokens:
      explicitReasoning || effort === "high" || effort === "xhigh"
        ? Math.max(base.maxTokens, tier === "free" ? 4200 : 6144)
        : base.maxTokens,
    headerTimeoutMs:
      explicitReasoning || effort === "high" || effort === "xhigh"
        ? Math.max(base.headerTimeoutMs, 45_000)
        : base.headerTimeoutMs,
  };
}

type BudgetMessage = { role?: string; content?: unknown; tool_calls?: unknown; tool_call_id?: unknown; reasoning_content?: unknown };

// A bounded supplement for *this request's* small, deterministic calculations.
// Never reintroduce old browsing, account, file, terminal, or other action data.
const REPLAYABLE_CALCULATIONS = new Set(["convert_units", "optimize_schedule"]);
const MAX_EXTRA_BYTES = 16_384;
const utf8 = new TextEncoder();
const extraBytes = (s: string) => s.length > MAX_EXTRA_BYTES ? MAX_EXTRA_BYTES + 1 : utf8.encode(s).byteLength;
const MAX_EXTRA_ROUNDS = 8;
const MAX_EXTRA_CALLS_PER_ROUND = 16;

/** Return the extra size when a whole compact calculation batch correlates, or -1. */
function calculationGroupSize<T extends BudgetMessage>(rows: T[], from: number, end: number, keptIds: ReadonlySet<unknown>): number {
  const assistant = rows[from];
  const calls = assistant?.tool_calls;
  if (assistant?.role !== "assistant" || !Array.isArray(calls) || !calls.length ||
      calls.length > MAX_EXTRA_CALLS_PER_ROUND || end - from !== calls.length + 1) return -1;
  let size = 0;
  // Include all unconstrained text fields before admitting a previously omitted group.
  for (const field of [assistant.content, assistant.reasoning_content]) {
    if (field != null && typeof field !== "string") return -1;
    // A previous model preamble/reasoning can repeat unrelated file or account data.
    // It is not a pure numeric receipt; do not extend the window for such a batch.
    if (typeof field === "string" && field.length > 0) return -1;
  }
  const ids = new Set<string>();
  for (const call of calls) {
    if (call?.type !== "function" || typeof call.id !== "string" || !call.id || call.id.length > 256 ||
        ids.has(call.id) || keptIds.has(call.id) || !REPLAYABLE_CALCULATIONS.has(call.function?.name) ||
        typeof call.function?.arguments !== "string") return -1;
    ids.add(call.id);
    size += 80 + extraBytes(call.id) + call.function.name.length + extraBytes(call.function.arguments);
    if (size > MAX_EXTRA_BYTES) return -1;
  }
  for (let i = from + 1; i < end; i++) {
    const row = rows[i];
    if (row.role !== "tool" || typeof row.tool_call_id !== "string" || !ids.delete(row.tool_call_id) ||
        typeof row.content !== "string") return -1;
    size += 32 + extraBytes(row.content) + extraBytes(row.tool_call_id);
    if (size > MAX_EXTRA_BYTES) return -1;
  }
  if (ids.size) return -1;
  // Account for escaped quotes/control characters and exact protocol overhead, not just
  // raw string lengths. Only known internal protocol records may be reintroduced.
  if (Object.keys(assistant).some(k => !["role","content","tool_calls","reasoning_content"].includes(k)) ||
      calls.some(call => Object.keys(call).some(k => !["id","type","function"].includes(k)) ||
        Object.keys(call.function).some(k => !["name","arguments"].includes(k))) ||
      rows.slice(from + 1, end).some(row => Object.keys(row).some(k => !["role","content","tool_call_id"].includes(k)))) return -1;
  return extraBytes(JSON.stringify(rows.slice(from, end)));
}

const ATTACHMENT_MARKER = /<!--\/?IGFILE|!\[[^\]\n]{0,256}\]\(data:|data:[a-z][a-z0-9.+-]*\/|data:;base64,/i;
const MAX_ACTIVE_BYTES = 65_536;
function safePlainText(text: unknown): text is string {
  return typeof text === "string" && text.length <= MAX_ACTIVE_BYTES &&
    (text.length <= 16_384 || utf8.encode(text).byteLength <= MAX_ACTIVE_BYTES) &&
    !ATTACHMENT_MARKER.test(text);
}

function boundedAnchor<T extends BudgetMessage>(user: T): T {
  const text = user.content;
  if (typeof text !== "string") return { ...user, content: "[Attachment omitted from tool follow-up.]" };
  const marker = text.search(ATTACHMENT_MARKER);
  // Only prefix preceding a known attachment marker can safely be reintroduced.
  // Never send binary/embedded file data or a suffix of an unclosed attachment.
  const source = marker < 0 ? text : text.slice(0, marker);
  const excerpt = source.length > 4_096 ? source.slice(0, 2048) + " […] " + source.slice(-2048) : source;
  return { ...user, content: excerpt + (marker >= 0 ? " [Attachment omitted from tool follow-up.]" : "") };
}

/** Keep the original turn's user role and text, not an instruction synthesized from a tool. */
export function selectToolContextWindow<T extends BudgetMessage>(rows: T[], count: number): { kept: T[]; activeUser?: T } {
  let start = Math.max(0, rows.length - count);
  // Existing window may start inside a multi-call batch; keep its call and receipts together.
  while (start > 0 && rows[start]?.role === "tool") start--;
  let user = rows.length - 1;
  while (user >= 0 && rows[user]?.role !== "user") user--;
  if (user < 0 || !rows.slice(user + 1).some(m => m.role === "tool"))
    return { kept: rows.slice(start) };
  // No expansion of historical user/assistant turns. Select additional complete groups only
  // from the active turn, newest first. Stop at an untrusted, incomplete or oversized batch.
  const keptIds = new Set(rows.slice(Math.max(start, user + 1)).filter(m => m.role === "tool").map(m => m.tool_call_id));
  const originalStart = start;
  let extra = 0;
  for (let rounds = 0; start > user + 1 && rounds < MAX_EXTRA_ROUNDS; rounds++) {
    let caller = start - 1;
    if (rows[caller]?.role !== "tool") break;
    while (caller > user && rows[caller]?.role === "tool") caller--;
    const cost = calculationGroupSize(rows, caller, start, keptIds);
    if (cost < 0 || extra + cost > MAX_EXTRA_BYTES) break;
    for (let i = caller + 1; i < start; i++) keptIds.add(rows[i].tool_call_id);
    start = caller;
    extra += cost;
  }
  const kept = rows.slice(start);
  const source = rows[user];
  const exact = safePlainText(source.content);
  if (!exact && originalStart <= user) {
    // Attachment/oversized current turn already included by the pre-existing window:
    // keep the original per-profile shaping instead of resending it untruncated.
    return { kept };
  }
  const activeUser = exact ? source : boundedAnchor(source);
  if (start > user) kept.unshift(activeUser);
  return { kept, activeUser };
}

/**
 * Applies the model & tier's conversation history budget while preserving all
 * project system messages verbatim without altering any system instructions.
 */
export function applyModelContextBudget<T extends BudgetMessage>(
  messages: T[],
  profile: ModelExecutionProfile,
  options?: { preserveRecentChars?: number },
): T[] {
  if (!Array.isArray(messages) || messages.length === 0) return messages;
  const systemMsgs: T[] = [];
  const convoMsgs: T[] = [];
  for (const m of messages) {
    if (m?.role === "system") systemMsgs.push(m);
    else convoMsgs.push(m);
  }
  const { kept, activeUser } = selectToolContextWindow(convoMsgs, profile.maxHistoryMessages);
  const limit = profile.maxHistoryMsgChars;
  const recentFloor = options?.preserveRecentChars ?? 0;
  const shaped = kept.map((m, idx) => {
    const isLast = idx === kept.length - 1;
    const isRecent = idx >= kept.length - 3;
    const isToolOrCall = m?.role === "tool" || Boolean(m?.tool_calls);
    const effectiveLimit =
      limit == null
        ? null
        : isRecent && recentFloor > limit
          ? recentFloor
          : limit;
    if (
      effectiveLimit == null ||
      isLast ||
      m === activeUser ||
      isToolOrCall ||
      typeof m.content !== "string" ||
      m.content.length <= effectiveLimit
    ) {
      return m;
    }
    return { ...m, content: `${m.content.slice(0, effectiveLimit)}…` };
  });
  return [...systemMsgs, ...shaped];
}
