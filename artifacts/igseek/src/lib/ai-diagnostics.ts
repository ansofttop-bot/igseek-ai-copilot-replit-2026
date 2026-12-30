import {isHfImageTokenConfigured,isPollinationsImageTokenConfigured,isCloudflareImageConfigured,ADVANCED_IMAGE_MODEL} from "./openrouter-image";
import { AIKEYS_DEFAULT_BASE_URL, getAiKeysApiKey, getAiKeysBaseUrl, resolveKeyVault24DeepSeekModel } from "./deepseek-models";

const IMAGE_ID_RE = /image|imagen|flux|seedream|dall|sdxl|stable-diffusion|midjourney|ideogram|recraft|kontext|nano-banana|grok-imagine|z-image|wan-.*image|qwen-image/i;

/** Public, secret-free description of the live text provider and free image routing. */
export async function handleAiProviderDiagnostics(): Promise<Response> {
  const apiKey = getAiKeysApiKey();
  const lastImage = (globalThis as { __igseekLastImage?: unknown }).__igseekLastImage ?? null;
  const baseUrl = getAiKeysBaseUrl();
  let host = "";
  try { host = new URL(baseUrl).host; } catch { /* ignore */ }
  const out: Record<string, unknown> = {
    text: {
      configured: Boolean(apiKey),
      keyFromEnv: apiKey ? "AIKEYS_API_KEY" : null,
      baseHost: host,
      defaultBaseHost: new URL(AIKEYS_DEFAULT_BASE_URL).host,
      baseOverriddenByEnv: Boolean(process.env.AIKEYS_BASE_URL?.trim()),
      modelByUiMode: {
        instinct: resolveKeyVault24DeepSeekModel("instinct", false),
        chat: resolveKeyVault24DeepSeekModel("chat", false),
        f1: resolveKeyVault24DeepSeekModel("f1", false),
        reasoning: resolveKeyVault24DeepSeekModel("instinct", true),
      },
    },
    lastImageOnThisInstance: lastImage,
    imageProvidersConfigured: {
      mode: "verified-free-providers",
      freePrimary: "pollinations-sana-classic",
      weakConfigured: true,
      optionalWeakTokenConfigured: isPollinationsImageTokenConfigured(),
      proPrimary: ADVANCED_IMAGE_MODEL,
      proEditPrimary: ADVANCED_IMAGE_MODEL,
      advancedConfigured:isCloudflareImageConfigured(),
      explicitlyConfiguredHfBackup:isHfImageTokenConfigured(),
      freeAccountTokenConfigured: isHfImageTokenConfigured(),
      paidImageGatewaysDisabled: true,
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
  return Response.json(out, { headers: { "cache-control": "no-store" } });
}
