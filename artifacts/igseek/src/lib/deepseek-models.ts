export type UiModel = "instinct" | "chat" | "f1";
export type AiCreativity = "exact" | "balance" | "vivid" | "chaos";
export type AiLength = "short" | "medium" | "long" | "unlimited";

/**
 * DeepSeek model mapping (capped at V4.0 to keep costs low):
 *   KeyVault24:         deepseek-v4-flash for normal chat; deepseek-v4-pro for reasoning/tools
 *   Direct DeepSeek: deepseek-chat / deepseek-reasoner
 */
export const DEEPSEEK_DIRECT_INSTINCT = "deepseek-chat";
export const DEEPSEEK_DIRECT_CHAT = "deepseek-chat";
export const DEEPSEEK_DIRECT_F1 = "deepseek-chat";
export const DEEPSEEK_DIRECT_REASONER = "deepseek-reasoner";

export const KEYVAULT24_DEEPSEEK_INSTINCT = "deepseek-v4-flash";
export const KEYVAULT24_DEEPSEEK_CHAT = "deepseek-v4-flash";
export const KEYVAULT24_DEEPSEEK_F1 = "deepseek-v4-flash";
export const KEYVAULT24_DEEPSEEK_REASONER = "deepseek-v4-flash";

export const AIKEYS_PROVIDER_ID = "aikeys";
export const AIKEYS_DEFAULT_BASE_URL = "https://api.aikeysforyou.com/v1";
export const AIKEYS_MODEL_ID = "deepseek-v4-flash";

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
  directModel: string;
  keyvault24Model: string;
  temperature: number;
  top_p: number;
}

export const MODEL_PROFILES: Record<UiModel, ModelProfile> = {
  instinct: {
    directModel: DEEPSEEK_DIRECT_INSTINCT,
    keyvault24Model: KEYVAULT24_DEEPSEEK_INSTINCT,
    temperature: 0.5,
    top_p: 0.9,
  },
  chat: {
    directModel: DEEPSEEK_DIRECT_CHAT,
    keyvault24Model: KEYVAULT24_DEEPSEEK_CHAT,
    temperature: 0.55,
    top_p: 0.9,
  },
  f1: {
    directModel: DEEPSEEK_DIRECT_F1,
    keyvault24Model: KEYVAULT24_DEEPSEEK_F1,
    temperature: 0.35,
    top_p: 0.85,
  },
};

export function resolveDirectDeepSeekModel(model: UiModel = "instinct", reasoning = false): string {
  if (reasoning) return DEEPSEEK_DIRECT_REASONER;
  return (MODEL_PROFILES[model] ?? MODEL_PROFILES.instinct).directModel;
}

export function resolveKeyVault24DeepSeekModel(model: UiModel = "instinct", reasoning = false): string {
  if (reasoning) return KEYVAULT24_DEEPSEEK_REASONER;
  return (MODEL_PROFILES[model] ?? MODEL_PROFILES.instinct).keyvault24Model;
}

interface DeepSeekHealthStore {
  keyvault24ShardCooldownUntil: Map<string, number>;
  directBalanceCooldownUntil: number;
  prewarmLastAt: number;
  prewarmInFlight: Promise<void> | null;
}

function getHealthStore(): DeepSeekHealthStore {
  const g = globalThis as typeof globalThis & { __igseekDeepSeekHealth?: DeepSeekHealthStore };
  if (!g.__igseekDeepSeekHealth) {
    g.__igseekDeepSeekHealth = {
      keyvault24ShardCooldownUntil: new Map<string, number>(),
      directBalanceCooldownUntil: 0,
      prewarmLastAt: 0,
      prewarmInFlight: null,
    };
  }
  return g.__igseekDeepSeekHealth;
}

const KEYVAULT24_SHARD_COOLDOWN_MS = 15 * 60_000;

/**
 * Normalize a KeyVault24 credential before adding the Authorization scheme.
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
  // The public catalog marks V4 Pro as supporting reasoning and tools.
  // V4 Flash remains the default chat model and the safe fallback for ordinary chat.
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

const BALANCE_COOLDOWN_MS = 30 * 60_000;

/**
 * Direct DeepSeek aliases such as "deepseek-chat" can move to a newer
 * generation without changing their ID. Keep them disabled so every
 * DeepSeek-backed IGseek model is pinned to a versioned KeyVault24 model
 * that passes the V4.0 budget guard.
 */
export function shouldTryDirectDeepSeek(_deepseekKey: string, _keyvault24Key: string): boolean {
  return false;
}

export function markDirectDeepSeekUnavailable(status: number): void {
  if (status === 401 || status === 402 || status === 403) {
    getHealthStore().directBalanceCooldownUntil = Date.now() + BALANCE_COOLDOWN_MS;
  }
}

export function prewarmDeepSeekProviderHealth(
  deepseekKey: string,
  keyvault24Key: string,
  keyvault24BaseUrl: string,
): Promise<void> {
  const store = getHealthStore();
  const now = Date.now();
  if (store.prewarmInFlight) return store.prewarmInFlight;
  if (now - store.prewarmLastAt < 10 * 60_000) return Promise.resolve();
  store.prewarmLastAt = now;

  const base = keyvault24BaseUrl.trim().replace(/\/+$/, "");
  const tasks: Promise<void>[] = [];

  if (deepseekKey && keyvault24Key && shouldTryDirectDeepSeek(deepseekKey, keyvault24Key)) {
    tasks.push(
      fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${deepseekKey}`,
        },
        body: JSON.stringify({
          model: DEEPSEEK_DIRECT_CHAT,
          max_tokens: 1,
          messages: [{ role: "user", content: "hi" }],
        }),
        signal: AbortSignal.timeout(3500),
      })
        .then(async (res) => {
          if (!res.ok) markDirectDeepSeekUnavailable(res.status);
          try {
            await res.body?.cancel();
          } catch {}
        })
        .catch(() => {}),
    );
  }

  if (keyvault24Key && base) {
    for (const modelId of [KEYVAULT24_DEEPSEEK_INSTINCT, KEYVAULT24_DEEPSEEK_F1]) {
      tasks.push(
        fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${keyvault24Key}`,
          },
          body: JSON.stringify({
            model: modelId,
            max_tokens: 1,
            ...KEYVAULT24_NO_REASONING_PARAMS,
            messages: [{ role: "user", content: "hi" }],
          }),
          signal: AbortSignal.timeout(3500),
        })
          .then(async (res) => {
            if (res.ok) markKeyVault24ModelHealthy(modelId);
            else markKeyVault24ModelUnhealthy(modelId, res.status);
            try {
              await res.body?.cancel();
            } catch {}
          })
          .catch(() => {}),
      );
    }
  }

  store.prewarmInFlight = Promise.allSettled(tasks).then(() => {
    store.prewarmInFlight = null;
  });
  return store.prewarmInFlight;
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

export type ModelTier = "free" | "pro";
export type ReasoningEffort = "low" | "medium" | "high";

export function normalizeReasoningEffort(raw: unknown): ReasoningEffort {
  if (raw === "low" || raw === "medium" || raw === "high") return raw;
  return "medium";
}

/**
 * Model & Tier Intelligence Matrix (all powered by DeepSeek V4 Flash via `aikeys`,
 * WITHOUT modifying system prompts, and keeping `reasoning_effort` strictly user-controlled).
 *
 * Differentiation axes:
 *   1. Cognitive pipeline: Flash (1-pass fast) < Chat (1-pass precision-calibrated) < Instinct (2-pass verify -> refine)
 *   2. Decoding calibration: temperature, top_p, frequency_penalty, presence_penalty
 *   3. Conversation memory window: message count & per-message char depth
 *   4. Output token budget
 */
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

const EXECUTION_MATRIX: Record<UiModel, Record<ModelTier, Omit<ModelExecutionProfile, "uiModel" | "tier" | "reasoningEffort">>> = {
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
  userEffort: ReasoningEffort = "medium",
  explicitReasoning = false,
): ModelExecutionProfile {
  const safeModel: UiModel = uiModel === "chat" || uiModel === "f1" ? uiModel : "instinct";
  const base = EXECUTION_MATRIX[safeModel][tier];
  const effort: ReasoningEffort = explicitReasoning ? "high" : normalizeReasoningEffort(userEffort);

  return {
    uiModel: safeModel,
    tier,
    reasoningEffort: effort,
    ...base,
    maxTokens: explicitReasoning ? Math.max(base.maxTokens, tier === "pro" ? 6144 : 4200) : base.maxTokens,
    headerTimeoutMs: explicitReasoning ? Math.max(base.headerTimeoutMs, 45_000) : base.headerTimeoutMs,
  };
}

/**
 * Applies the model & tier's conversation history budget while preserving all
 * project system messages verbatim without altering any system instructions.
 */
export function applyModelContextBudget<T extends { role?: string; content?: unknown; tool_calls?: unknown }>(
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
  let startIdx = Math.max(0, convoMsgs.length - profile.maxHistoryMessages);
  // Never orphan a role:"tool" message without its preceding assistant tool_calls message
  while (startIdx > 0 && convoMsgs[startIdx]?.role === "tool") {
    startIdx -= 1;
  }
  const kept = convoMsgs.slice(startIdx);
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
