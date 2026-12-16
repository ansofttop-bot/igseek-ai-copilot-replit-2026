import { AIKEYS_DEFAULT_BASE_URL, getAiKeysApiKey, getAiKeysBaseUrl, normalizeKeyVault24ApiKey, resolveKeyVault24DeepSeekModel } from "./deepseek-models";

const IMAGE_ID_RE = /image|imagen|flux|seedream|dall|sdxl|stable-diffusion|midjourney|ideogram|recraft|kontext|nano-banana|grok-imagine|z-image|wan-.*image|qwen-image/i;

function keySource(): string | null {
  if (normalizeKeyVault24ApiKey(process.env.AIKEYS_API_KEY)) return "AIKEYS_API_KEY";
  if (normalizeKeyVault24ApiKey(process.env.KEYVAULT24_API_KEY)) return "KEYVAULT24_API_KEY";
  return null;
}

/** Public, secret-free description of the live text provider and which image providers are configured. */
export async function handleAiProviderDiagnostics(): Promise<Response> {
  const apiKey = getAiKeysApiKey();
  const lastImage = (globalThis as { __igseekLastImage?: unknown }).__igseekLastImage ?? null;
  const baseUrl = getAiKeysBaseUrl();
  let host = "";
  try { host = new URL(baseUrl).host; } catch { /* ignore */ }
  const out: Record<string, unknown> = {
    text: {
      configured: Boolean(apiKey),
      keyFromEnv: keySource(),
      baseHost: host,
      defaultBaseHost: new URL(AIKEYS_DEFAULT_BASE_URL).host,
      baseOverriddenByEnv: Boolean(process.env.AIKEYS_BASE_URL?.trim() || process.env.KEYVAULT24_BASE_URL?.trim()),
      modelByUiMode: {
        instinct: resolveKeyVault24DeepSeekModel("instinct", false),
        chat: resolveKeyVault24DeepSeekModel("chat", false),
        f1: resolveKeyVault24DeepSeekModel("f1", false),
        reasoning: resolveKeyVault24DeepSeekModel("instinct", true),
      },
    },
    lastImageOnThisInstance: lastImage,
    imageProvidersConfigured: {
      customGateway: Boolean(process.env.IMAGE_API_KEY?.trim() && process.env.IMAGE_API_BASE_URL?.trim()),
      mainTextGateway: Boolean(apiKey),
      apimira: Boolean(process.env.APIMIRA_API_KEY?.trim()),
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      huggingFaceToken: Boolean((process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY || "").trim()),
      pollinationsKey: Boolean(process.env.POLLINATIONS_API_KEY?.trim()),
      keylessSpaces: true,
    },
  };
  if (apiKey) {
    const started = Date.now();
    try {
      const res = await fetch(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      const live: Record<string, unknown> = { status: res.status, latencyMs: Date.now() - started };
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ id?: string }> };
        const ids = (json.data ?? []).map((m) => String(m.id || "")).filter(Boolean);
        live.modelCount = ids.length;
        live.imageCapableModelIds = ids.filter((id) => IMAGE_ID_RE.test(id));
        live.textModelIds = ids.filter((id) => !IMAGE_ID_RE.test(id)).slice(0, 80);
      }
      out.liveModelsCheck = live;
    } catch (e) {
      out.liveModelsCheck = { error: (e as Error).message };
    }
  }
  const miraKey = (process.env.APIMIRA_API_KEY || "").trim();
  if (miraKey) {
    const base = (process.env.APIMIRA_BASE_URL || "https://apimira.com/v1").trim().replace(/\/+$/, "");
    try {
      const res = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${miraKey}` }, signal: AbortSignal.timeout(8000) });
      const live: Record<string, unknown> = { status: res.status };
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ id?: string }> };
        const ids = (json.data ?? []).map((m) => String(m.id || "")).filter(Boolean);
        live.modelCount = ids.length;
        live.imageCapableModelIds = ids.filter((id) => IMAGE_ID_RE.test(id));
      }
      out.apimiraModelsCheck = live;
    } catch (e) {
      out.apimiraModelsCheck = { error: (e as Error).message };
    }
  }
  return Response.json(out, { headers: { "cache-control": "no-store" } });
}
