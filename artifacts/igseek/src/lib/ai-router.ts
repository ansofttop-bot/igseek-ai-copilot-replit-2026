import { AIKEYS_PROVIDER_ID, getAiKeysApiKey, type UiModel } from "./deepseek-models";
import {
  callOpenRouterDeepSeekText,
  isOpenRouterConfigured,
} from "./openrouter-deepseek";

export type AiTier = "free" | "pro";

function resolveUiModel(modelId?: string): UiModel {
  return modelId === "chat" || modelId === "f1" ? modelId : "instinct";
}

export function hasAnyConfiguredAiProvider(): boolean {
  return Boolean(getAiKeysApiKey());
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
    throw new Error("AIKeys is not configured: AIKEYS_API_KEY is missing.");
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
    throw new Error("AIKeys did not return a text completion.");
  }
  return { text, providerId: AIKEYS_PROVIDER_ID };
}

export function getAiRouterHealthSummary() {
  const configured = hasAnyConfiguredAiProvider();
  return {
    configuredProviders: { aikeys: configured },
    freeProvider: configured ? "aikeys-free" : "unconfigured",
    proProvider: configured ? "aikeys-pro" : "unconfigured",
    openCircuits: [] as Array<{ providerId: string; retryAfterSec: number; lastError?: string }>,
  };
}
