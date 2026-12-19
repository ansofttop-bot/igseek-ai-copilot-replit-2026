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
