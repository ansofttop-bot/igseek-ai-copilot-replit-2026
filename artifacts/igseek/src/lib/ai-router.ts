import {
  KEYVAULT24_NO_REASONING_PARAMS,
  DEEPSEEK_DIRECT_CHAT,
  DEEPSEEK_DIRECT_REASONER,
  getKeyVault24FallbackChain,
  markKeyVault24ModelHealthy,
  markKeyVault24ModelUnhealthy,
  markDirectDeepSeekUnavailable,
  shouldTryDirectDeepSeek,
  type UiModel,
} from "./deepseek-models";
import {
  OPENROUTER_FREE_INSTINCT,
  OPENROUTER_PRO_INSTINCT,
  OPENROUTER_PRO_REASONER,
  callOpenRouterDeepSeekStream,
  callOpenRouterDeepSeekText,
  isOpenRouterConfigured,
  isUsingKeyVault24AsOpenRouter,
} from "./openrouter-deepseek";
import {
  GEMINI_TEXT_MODEL,
  callGeminiChatStream,
  callGeminiTextCompletion,
  isGeminiConfigured,
} from "./gemini-server";

export type AiTier = "free" | "pro";

interface CircuitBreakerState {
  failures: number;
  openUntilMs: number;
  lastError?: string;
}

function getBreakerRegistry(): Map<string, CircuitBreakerState> {
  const g = globalThis as typeof globalThis & {
    __igseekAiCircuitBreakers?: Map<string, CircuitBreakerState>;
  };
  if (!g.__igseekAiCircuitBreakers) {
    g.__igseekAiCircuitBreakers = new Map();
  }
  return g.__igseekAiCircuitBreakers;
}

export function isProviderCircuitOpen(providerId: string, now = Date.now()): boolean {
  const state = getBreakerRegistry().get(providerId);
  return Boolean(state && state.openUntilMs > now);
}

export function recordProviderSuccess(providerId: string): void {
  getBreakerRegistry().delete(providerId);
}

export function recordProviderFailure(
  providerId: string,
  statusOrReason: number | string,
  now = Date.now(),
): void {
  const reg = getBreakerRegistry();
  const prev = reg.get(providerId) || { failures: 0, openUntilMs: 0 };
  const failures = prev.failures + 1;

  const isBillingOrAuth = statusOrReason === 401 || statusOrReason === 402 || statusOrReason === 403;
  const threshold = isBillingOrAuth ? 1 : 2;
  const cooldownMs = isBillingOrAuth ? 5 * 60_000 : Math.min(180_000, 30_000 * failures);

  reg.set(providerId, {
    failures,
    openUntilMs: failures >= threshold ? now + cooldownMs : prev.openUntilMs,
    lastError: String(statusOrReason),
  });
}

export function resetAiCircuitBreakers(): void {
  getBreakerRegistry().clear();
}

export interface RouteChatStreamParams {
  tier: AiTier;
  modelId?: string;
  model?: string;
  messages: Array<Record<string, unknown>>;
  tools?: unknown[];
  hasVisionInput?: boolean;
  reasoning?: boolean;
  temperature?: number;
  maxTokens?: number;
  directDeepSeekKey?: string;
  keyvault24Key?: string;
  keyvault24BaseUrl?: string;
  signal?: AbortSignal;
}

export interface RoutedStreamResult {
  response: Response;
  providerId: string;
  modelUsed: string;
  tier: AiTier;
}

const UNIVERSAL_BACKUP_ENDPOINT = "https://text.pollinations.ai/openai";

function sanitizeMessagesForBackupGateway(
  messages: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  return messages.map((m) => {
    const role = String(m.role || "user");
    const out: Record<string, unknown> = { role };
    if (typeof m.content === "string") {
      out.content = m.content;
    } else if (Array.isArray(m.content)) {
      const textParts = (m.content as Array<Record<string, unknown>>)
        .map((p) => (typeof p?.text === "string" ? p.text : ""))
        .filter(Boolean)
        .join("\n");
      out.content = textParts || "";
    } else {
      out.content = m.content ?? "";
    }
    if (m.tool_calls && Array.isArray(m.tool_calls)) {
      out.tool_calls = m.tool_calls;
    }
    if (typeof m.tool_call_id === "string") {
      out.tool_call_id = m.tool_call_id;
    }
    if (typeof m.name === "string") {
      out.name = m.name;
    }
    return out;
  });
}

async function tryGroqStreamFallback(params: {
  messages: Array<Record<string, unknown>>;
  tools?: unknown[];
  temperature: number;
  maxTokens: number;
  signal?: AbortSignal;
}): Promise<{ response: Response; modelUsed: string } | null> {
  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  if (!groqKey || isProviderCircuitOpen("groq-backup")) return null;
  const models = ["openai/gpt-oss-120b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"];
  const cleanMessages = sanitizeMessagesForBackupGateway(params.messages);

  for (const model of models) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model,
          stream: true,
          temperature: params.temperature,
          max_tokens: Math.min(params.maxTokens, 4096),
          ...(params.tools && params.tools.length
            ? { tools: params.tools, tool_choice: "auto" }
            : {}),
          messages: cleanMessages,
        }),
        signal: params.signal ?? AbortSignal.timeout(12_000),
      });
      if (res.ok && res.body) {
        recordProviderSuccess("groq-backup");
        return { response: res, modelUsed: model };
      }
      if (res.status === 401 || res.status === 402 || res.status === 403) {
        recordProviderFailure("groq-backup", res.status);
        return null;
      }
    } catch (err: any) {
      if (params.signal?.aborted || err?.name === "AbortError") throw err;
    }
  }
  return null;
}

async function tryUniversalGatewayStreamFallback(params: {
  messages: Array<Record<string, unknown>>;
  tools?: unknown[];
  reasoning?: boolean;
  temperature: number;
  maxTokens: number;
  signal?: AbortSignal;
}): Promise<{ response: Response; modelUsed: string } | null> {
  const pollinationsKey = (process.env.POLLINATIONS_API_KEY || "").trim();
  // Skip open anonymous Pollinations calls if circuit already tripped (402 FREE_LIMIT)
  if (isProviderCircuitOpen("igseek-universal-gateway")) return null;

  const cleanMessages = sanitizeMessagesForBackupGateway(params.messages);
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (pollinationsKey) {
    headers.authorization = `Bearer ${pollinationsKey}`;
  }

  const attempts: Array<{ model: string; includeTools: boolean }> = [
    { model: params.reasoning ? "deepseek-reasoning" : "openai", includeTools: Boolean(params.tools?.length) },
    ...(params.tools?.length ? [{ model: "openai", includeTools: false }] : []),
  ];

  for (const att of attempts) {
    try {
      const res = await fetch(UNIVERSAL_BACKUP_ENDPOINT, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: att.model,
          stream: true,
          temperature: params.temperature,
          max_tokens: Math.min(params.maxTokens, 4096),
          ...(att.includeTools && params.tools && params.tools.length
            ? { tools: params.tools, tool_choice: "auto" }
            : {}),
          messages: cleanMessages,
        }),
        signal: params.signal ?? AbortSignal.timeout(8_000),
      });
      if (res.ok && res.body) {
        recordProviderSuccess("igseek-universal-gateway");
        return { response: res, modelUsed: att.model };
      }
      if (res.status === 401 || res.status === 402 || res.status === 403) {
        recordProviderFailure("igseek-universal-gateway", res.status);
        return null;
      }
    } catch (err: any) {
      if (params.signal?.aborted || err?.name === "AbortError") throw err;
    }
  }
  return null;
}

export function hasAnyConfiguredAiProvider(): boolean {
  return Boolean(
    isOpenRouterConfigured() ||
      (process.env.DEEPSEEK_API_KEY || "").trim() ||
      (process.env.KEYVAULT24_API_KEY || "").trim() ||
      (process.env.GROQ_API_KEY || "").trim() ||
      (process.env.POLLINATIONS_API_KEY || "").trim() ||
      isGeminiConfigured(),
  );
}

/**
 * Multi-provider AI streaming router with circuit breakers & fast fail-over:
 * OpenRouter / KeyVault24 -> Direct DeepSeek -> Groq -> Gemini (when GEMINI_API_KEY is configured) -> Universal Gateway.
 */
export async function routeChatStream(params: RouteChatStreamParams): Promise<RoutedStreamResult> {
  const temperature = params.temperature ?? 0.65;
  const maxTokens = params.maxTokens ?? (params.tier === "free" ? 1024 : 4096);
  const resolvedModelId = params.modelId ?? params.model ?? "instinct";
  const uiModel: UiModel =
    resolvedModelId === "chat" || resolvedModelId === "f1" ? resolvedModelId : "instinct";

  const providerSlot = params.tier === "free" ? "openrouter-free" : "openrouter-pro";
  const errors: string[] = [];
  let primaryTriedKeyVault24 = false;

  const directKey = (params.directDeepSeekKey ?? process.env.DEEPSEEK_API_KEY ?? "").trim();
  const keyvault24Key = (params.keyvault24Key ?? process.env.KEYVAULT24_API_KEY ?? "").trim();
  const keyvault24Base = (params.keyvault24BaseUrl ?? process.env.KEYVAULT24_BASE_URL ?? "https://app.keyvault24.com/v1")
    .trim()
    .replace(/\/+$/, "");

  // 1. Primary OpenRouter / KeyVault24 DeepSeek
  if (isOpenRouterConfigured() && !isProviderCircuitOpen(providerSlot)) {
    primaryTriedKeyVault24 = isUsingKeyVault24AsOpenRouter(keyvault24Base, keyvault24Key);
    try {
      const res = await callOpenRouterDeepSeekStream({
        tier: params.tier,
        uiModel,
        messages: params.messages,
        tools: params.tools as any,
        reasoning: Boolean(params.reasoning),
        temperature,
        maxTokens,
        signal: params.signal,
      });
      recordProviderSuccess(providerSlot);
      return {
        response: res.response,
        providerId: providerSlot,
        modelUsed: res.modelUsed,
        tier: params.tier,
      };
    } catch (err: any) {
      if (params.signal?.aborted || err?.name === "AbortError") throw err;
      const msg = String(err?.message || "err");
      const statusMatch = msg.match(/\((\d{3})\)/);
      const statusOrMsg = statusMatch ? Number(statusMatch[1]) : msg;
      recordProviderFailure(providerSlot, statusOrMsg);
      errors.push(`${providerSlot}:${msg}`);
    }
  }

  // 2. Direct DeepSeek API
  if (
    directKey &&
    shouldTryDirectDeepSeek(directKey, keyvault24Key) &&
    !isProviderCircuitOpen("deepseek-direct")
  ) {
    const directModel = params.reasoning ? DEEPSEEK_DIRECT_REASONER : DEEPSEEK_DIRECT_CHAT;
    try {
      const res = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${directKey}`,
        },
        body: JSON.stringify({
          model: directModel,
          stream: true,
          ...(!params.reasoning ? { temperature } : {}),
          max_tokens: maxTokens,
          ...(params.tools && params.tools.length ? { tools: params.tools } : {}),
          messages: params.messages,
        }),
        signal: params.signal ?? AbortSignal.timeout(12_000),
      });
      if (res.ok && res.body) {
        recordProviderSuccess("deepseek-direct");
        return { response: res, providerId: "deepseek-direct", modelUsed: directModel, tier: params.tier };
      }
      markDirectDeepSeekUnavailable(res.status);
      recordProviderFailure("deepseek-direct", res.status);
      errors.push(`direct:${res.status}`);
    } catch (err: any) {
      if (params.signal?.aborted || err?.name === "AbortError") throw err;
      recordProviderFailure("deepseek-direct", err?.message || "network");
      errors.push(`direct:${err?.message || "err"}`);
    }
  }

  // 3. KeyVault24 DeepSeek Gateway
  if (keyvault24Key && !primaryTriedKeyVault24) {
    const chain = getKeyVault24FallbackChain(uiModel, Boolean(params.reasoning));
    for (const modelName of chain) {
      const pid = `keyvault24:${modelName}`;
      if (isProviderCircuitOpen(pid)) continue;
      try {
        const res = await fetch(`${keyvault24Base}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${keyvault24Key}`,
          },
          body: JSON.stringify({
            model: modelName,
            stream: true,
            ...(!params.reasoning ? { temperature, ...KEYVAULT24_NO_REASONING_PARAMS } : {}),
            max_tokens: maxTokens,
            ...(params.tools && params.tools.length ? { tools: params.tools } : {}),
            messages: params.messages,
          }),
          signal: params.signal ?? AbortSignal.timeout(12_000),
        });
        if (res.ok && res.body) {
          markKeyVault24ModelHealthy(modelName);
          recordProviderSuccess(pid);
          return { response: res, providerId: pid, modelUsed: modelName, tier: params.tier };
        }
        markKeyVault24ModelUnhealthy(modelName, res.status);
        recordProviderFailure(pid, res.status);
        errors.push(`${pid}:${res.status}`);
        if (res.status === 401 || res.status === 402 || res.status === 403) break;
      } catch (err: any) {
        if (params.signal?.aborted || err?.name === "AbortError") throw err;
        recordProviderFailure(pid, err?.message || "network");
        errors.push(`${pid}:${err?.message || "err"}`);
      }
    }
  }

  // 4. Groq Backup Provider
  const groqFallback = await tryGroqStreamFallback({
    messages: params.messages,
    tools: params.tools,
    temperature,
    maxTokens,
    signal: params.signal,
  });
  if (groqFallback) {
    return {
      response: groqFallback.response,
      providerId: "groq-backup",
      modelUsed: groqFallback.modelUsed,
      tier: params.tier,
    };
  }

  // 5. Gemini API (@google/genai) when GEMINI_API_KEY is configured
  if (isGeminiConfigured() && !isProviderCircuitOpen("gemini")) {
    try {
      const geminiRes = await callGeminiChatStream({
        messages: params.messages,
        reasoning: Boolean(params.reasoning),
        temperature,
        maxTokens: Math.max(maxTokens, 2048),
        signal: params.signal,
      });
      recordProviderSuccess("gemini");
      return {
        response: geminiRes.response,
        providerId: "gemini",
        modelUsed: geminiRes.modelUsed,
        tier: params.tier,
      };
    } catch (err: any) {
      if (params.signal?.aborted || err?.name === "AbortError") throw err;
      const msg = String(err?.message || "gemini error");
      recordProviderFailure("gemini", err?.status || msg);
      errors.push(`gemini:${msg}`);
    }
  }

  // 6. Universal Gateway (only when not tripped)
  const universalFallback = await tryUniversalGatewayStreamFallback({
    messages: params.messages,
    tools: params.tools,
    reasoning: Boolean(params.reasoning),
    temperature,
    maxTokens,
    signal: params.signal,
  });
  if (universalFallback) {
    return {
      response: universalFallback.response,
      providerId: "igseek-universal-gateway",
      modelUsed: universalFallback.modelUsed,
      tier: params.tier,
    };
  }

  if (!hasAnyConfiguredAiProvider()) {
    throw new Error(
      "AI-провайдеры не настроены на сервере: добавьте GEMINI_API_KEY, OPENROUTER_API_KEY, DEEPSEEK_API_KEY, KEYVAULT24_API_KEY или GROQ_API_KEY в переменные окружения.",
    );
  }
  throw new Error(`IGseek AI временно недоступен (${errors.slice(0, 2).join("; ") || "provider error"}).`);
}

export async function routeTextCompletion(params: {
  tier: AiTier;
  modelId?: string;
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  timeoutMs?: number;
}): Promise<{ text: string; providerId: string }> {
  const temperature = params.temperature ?? 0.3;
  const maxTokens = params.maxTokens ?? 1500;
  const timeoutMs = Math.min(params.timeoutMs ?? 12_000, 18_000);
  const uiModel: UiModel =
    params.modelId === "chat" || params.modelId === "f1" ? params.modelId : "instinct";
  const providerSlot = params.tier === "free" ? "openrouter-free" : "openrouter-pro";

  const directKey = (process.env.DEEPSEEK_API_KEY || "").trim();
  const keyvault24Key = (process.env.KEYVAULT24_API_KEY || "").trim();
  const keyvault24Base = (process.env.KEYVAULT24_BASE_URL || "https://app.keyvault24.com/v1").trim().replace(/\/+$/, "");
  let primaryTriedKeyVault24 = false;

  // 1. OpenRouter / KeyVault24 DeepSeek
  if (isOpenRouterConfigured() && !isProviderCircuitOpen(providerSlot)) {
    primaryTriedKeyVault24 = isUsingKeyVault24AsOpenRouter(keyvault24Base, keyvault24Key);
    const text = await callOpenRouterDeepSeekText({
      tier: params.tier,
      uiModel,
      messages: params.messages,
      maxTokens,
      temperature,
      jsonMode: params.jsonMode,
      timeoutMs: Math.min(timeoutMs, 10_000),
    });
    if (text) {
      recordProviderSuccess(providerSlot);
      return { text, providerId: providerSlot };
    }
  }

  // 2. Direct DeepSeek
  if (
    directKey &&
    shouldTryDirectDeepSeek(directKey, keyvault24Key) &&
    !isProviderCircuitOpen("deepseek-direct")
  ) {
    try {
      const res = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${directKey}`,
        },
        body: JSON.stringify({
          model: DEEPSEEK_DIRECT_CHAT,
          temperature,
          max_tokens: maxTokens,
          ...(params.jsonMode ? { response_format: { type: "json_object" } } : {}),
          messages: params.messages,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const text = json.choices?.[0]?.message?.content?.trim() || "";
        if (text) {
          recordProviderSuccess("deepseek-direct");
          return { text, providerId: "deepseek-direct" };
        }
      }
      markDirectDeepSeekUnavailable(res.status);
      recordProviderFailure("deepseek-direct", res.status);
    } catch (err: any) {
      recordProviderFailure("deepseek-direct", err?.message || "network");
    }
  }

  // 3. KeyVault24 DeepSeek
  if (keyvault24Key && !primaryTriedKeyVault24) {
    const keyvault24Model: UiModel =
      params.modelId === "chat" || params.modelId === "instinct" ? params.modelId : "f1";
    for (const modelName of getKeyVault24FallbackChain(keyvault24Model, false)) {
      const pid = `keyvault24:${modelName}`;
      if (isProviderCircuitOpen(pid)) continue;
      try {
        const res = await fetch(`${keyvault24Base}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${keyvault24Key}`,
          },
          body: JSON.stringify({
            model: modelName,
            temperature,
            max_tokens: maxTokens,
            ...KEYVAULT24_NO_REASONING_PARAMS,
            messages: params.messages,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) {
          const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const text = json.choices?.[0]?.message?.content?.trim() || "";
          if (text) {
            markKeyVault24ModelHealthy(modelName);
            recordProviderSuccess(pid);
            return { text, providerId: pid };
          }
        }
        markKeyVault24ModelUnhealthy(modelName, res.status);
        recordProviderFailure(pid, res.status);
        if (res.status === 401 || res.status === 402 || res.status === 403) break;
      } catch (err: any) {
        recordProviderFailure(pid, err?.message || "network");
      }
    }
  }

  // 4. Groq Backup
  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  if (groqKey && !isProviderCircuitOpen("groq-backup")) {
    for (const model of ["openai/gpt-oss-120b", "llama-3.3-70b-versatile"]) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${groqKey}`,
          },
          body: JSON.stringify({
            model,
            temperature,
            max_tokens: Math.min(maxTokens, 4096),
            ...(params.jsonMode ? { response_format: { type: "json_object" } } : {}),
            messages: params.messages,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) {
          const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const text = json.choices?.[0]?.message?.content?.trim() || "";
          if (text) {
            recordProviderSuccess("groq-backup");
            return { text, providerId: "groq-backup" };
          }
        } else if (res.status === 401 || res.status === 402 || res.status === 403) {
          recordProviderFailure("groq-backup", res.status);
          break;
        }
      } catch {
      }
    }
  }

  // 5. Gemini API (@google/genai)
  if (isGeminiConfigured() && !isProviderCircuitOpen("gemini")) {
    try {
      const text = await callGeminiTextCompletion({
        messages: params.messages,
        temperature,
        maxTokens,
        jsonMode: params.jsonMode,
        timeoutMs,
      });
      if (text) {
        recordProviderSuccess("gemini");
        return { text, providerId: `gemini (${GEMINI_TEXT_MODEL})` };
      }
    } catch (err: any) {
      recordProviderFailure("gemini", err?.status || err?.message || "gemini_err");
    }
  }

  // 6. Universal OpenAI-compatible Backup Gateway (fail-fast & circuit-protected)
  if (!isProviderCircuitOpen("igseek-universal-gateway")) {
    try {
      const pollinationsKey = (process.env.POLLINATIONS_API_KEY || "").trim();
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (pollinationsKey) headers.authorization = `Bearer ${pollinationsKey}`;
      const res = await fetch(UNIVERSAL_BACKUP_ENDPOINT, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: "openai",
          stream: false,
          temperature,
          max_tokens: Math.min(maxTokens, 4096),
          ...(params.jsonMode ? { response_format: { type: "json_object" } } : {}),
          messages: params.messages,
        }),
        signal: AbortSignal.timeout(Math.min(timeoutMs, 8_000)),
      });
      if (res.ok) {
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const text = json.choices?.[0]?.message?.content?.trim() || "";
        if (text) {
          recordProviderSuccess("igseek-universal-gateway");
          return { text, providerId: "igseek-universal-gateway" };
        }
      } else if (res.status === 401 || res.status === 402 || res.status === 403) {
        recordProviderFailure("igseek-universal-gateway", res.status);
      }
    } catch {
    }
  }

  throw new Error(
    hasAnyConfiguredAiProvider()
      ? "IGseek AI providers temporarily unavailable."
      : "No AI API keys configured (GEMINI_API_KEY / OPENROUTER_API_KEY / DEEPSEEK_API_KEY / KEYVAULT24_API_KEY / GROQ_API_KEY).",
  );
}

export function getAiRouterHealthSummary() {
  const now = Date.now();
  const openCircuits: Array<{ providerId: string; retryAfterSec: number; lastError?: string }> = [];
  for (const [providerId, st] of getBreakerRegistry().entries()) {
    if (st.openUntilMs > now) {
      openCircuits.push({
        providerId,
        retryAfterSec: Math.ceil((st.openUntilMs - now) / 1000),
        lastError: st.lastError,
      });
    }
  }
  return {
    configuredProviders: {
      gemini: isGeminiConfigured(),
      openrouter: isOpenRouterConfigured(),
      deepseek: Boolean((process.env.DEEPSEEK_API_KEY || "").trim()),
      keyvault24: Boolean((process.env.KEYVAULT24_API_KEY || "").trim()),
      groq: Boolean((process.env.GROQ_API_KEY || "").trim()),
    },
    freeProvider: isGeminiConfigured()
      ? `gemini (${GEMINI_TEXT_MODEL})`
      : isOpenRouterConfigured()
        ? `openrouter-free (${OPENROUTER_FREE_INSTINCT})`
        : "unconfigured",
    proProvider: isOpenRouterConfigured()
      ? `openrouter-pro (${OPENROUTER_PRO_INSTINCT}, ${OPENROUTER_PRO_REASONER})`
      : isGeminiConfigured()
        ? `gemini (${GEMINI_TEXT_MODEL})`
        : "deepseek / keyvault24",
    openCircuits,
  };
}
