import { AIKEYS_PROVIDER_ID, getAiKeysApiKey, type UiModel } from "./deepseek-models";
import {
  callOpenRouterDeepSeekStream,
  callOpenRouterDeepSeekText,
  isOpenRouterConfigured,
} from "./openrouter-deepseek";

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
  if (!g.__igseekAiCircuitBreakers) g.__igseekAiCircuitBreakers = new Map();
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

function resolveUiModel(modelId?: string): UiModel {
  return modelId === "chat" || modelId === "f1" ? modelId : "instinct";
}

export function hasAnyConfiguredAiProvider(): boolean {
  return Boolean(getAiKeysApiKey());
}

/**
 * All text generation and tool-calling requests are routed exclusively through KeyVault24.
 * Provider errors are returned to the caller; no Groq, Gemini, direct DeepSeek, or
 * universal gateway fallback is attempted.
 */
export async function routeChatStream(params: RouteChatStreamParams): Promise<RoutedStreamResult> {
  if (!isOpenRouterConfigured()) {
    throw new Error("KeyVault24 is not configured: KEYVAULT24_API_KEY is missing.");
  }

  const uiModel = resolveUiModel(params.modelId ?? params.model);
  const result = await callOpenRouterDeepSeekStream({
    tier: params.tier,
    uiModel,
    messages: params.messages as Array<{ role: string; content: string }>,
    tools: params.tools as any,
    reasoning: Boolean(params.reasoning),
    temperature: params.temperature ?? 0.65,
    maxTokens: Math.max(2048, params.maxTokens ?? (params.tier === "free" ? 2400 : 4096)),
    signal: params.signal,
  });

  return {
    response: result.response,
    providerId: AIKEYS_PROVIDER_ID,
    modelUsed: result.modelUsed,
    tier: params.tier,
  };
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
  if (!isOpenRouterConfigured()) {
    throw new Error("KeyVault24 is not configured: KEYVAULT24_API_KEY is missing.");
  }

  const text = await callOpenRouterDeepSeekText({
    tier: params.tier,
    uiModel: resolveUiModel(params.modelId),
    messages: params.messages,
    maxTokens: Math.max(2048, params.maxTokens ?? 2400),
    temperature: params.temperature ?? 0.3,
    jsonMode: params.jsonMode,
    timeoutMs: params.timeoutMs,
  });

  if (!text?.trim()) {
    throw new Error("KeyVault24 did not return a text completion.");
  }
  return { text, providerId: AIKEYS_PROVIDER_ID };
}

export function getAiRouterHealthSummary() {
  const now = Date.now();
  const openCircuits: Array<{ providerId: string; retryAfterSec: number; lastError?: string }> = [];
  for (const [providerId, state] of getBreakerRegistry().entries()) {
    if (state.openUntilMs > now) {
      openCircuits.push({
        providerId,
        retryAfterSec: Math.ceil((state.openUntilMs - now) / 1000),
        lastError: state.lastError,
      });
    }
  }

  const configured = hasAnyConfiguredAiProvider();
  return {
    configuredProviders: { aikeys: configured },
    freeProvider: configured ? "aikeys-free" : "unconfigured",
    proProvider: configured ? "aikeys-pro" : "unconfigured",
    openCircuits,
  };
}
