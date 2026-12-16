import { isSafePublicHttpUrl } from "./deepseek-models";
import { getOpenRouterApiKey, getOpenRouterBaseUrl } from "./openrouter-deepseek";
import { sanitizeErrorForUser } from "./error-sanitizer";

export interface OpenRouterImageResult {
  dataUrl: string;
  mimeType: string;
  modelUsed: string;
  tier: "free" | "pro";
}

/**
 * Tiered image generation. Providers are tried in order until one returns image bytes:
 *   1. IMAGE_API_*        - any OpenAI-compatible gateway (/images/generations, /images/edits)
 *   2. AIKEYS / KEYVAULT24 - the main text gateway (if it exposes image models)
 *   3. APIMIRA            - APIMIRA_API_KEY (public catalog has FLUX, Seedream, GPT-Image, Gemini image ...)
 *   4. Gemini direct      - GEMINI_API_KEY (generateContent with IMAGE modality, also does reference edits)
 *   5. Pollinations       - works WITHOUT a key (keyless last resort, generation only)
 *
 * Free = fast/cheap models, Pro = highest quality models + reference editing.
 * Every list can be overridden with a comma separated env var (see .env.example).
 */
export const OPENROUTER_FREE_IMAGE_MODELS = [
  "google/gemini-3.1-flash-image-preview",
  "tongyi-mai/z-image-base",
  "bytedance/seedream-5.0-lite",
  "openai/gpt-image-2",
] as const;

export const OPENROUTER_PRO_IMAGE_MODELS = [
  "bfl/flux-2-pro",
  "google/gemini-3-pro-image",
  "openai/gpt-image-2",
  "bytedance/seedream-5.0-pro",
  "google/gemini-3.1-flash-image-preview",
] as const;

export const OPENROUTER_PRO_REFERENCE_IMAGE_MODELS = [
  "openai/gpt-image-2",
  "bfl/flux-kontext-pro",
] as const;

const GEMINI_FREE_IMAGE_MODELS = ["gemini-2.5-flash-image"];
const GEMINI_PRO_IMAGE_MODELS = ["gemini-3-pro-image-preview", "gemini-2.5-flash-image"];
// Keyless endpoint only serves its anonymous-tier models and rejects size/logo params (HTTP 402).
const POLLINATIONS_KEYLESS_MODELS = [""]; // "" = anonymous default model, no query params
const POLLINATIONS_KEY_FREE_MODELS = ["zimage", "flux"];
const POLLINATIONS_KEY_PRO_MODELS = ["flux", "gptimage", "zimage"];

function envList(name: string): string[] {
  return (process.env[name] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const MAX_EDIT_FILES = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function normalizePrompt(prompt: string): string {
  return String(prompt || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
}

function detectImageFormat(buffer: Buffer): { mimeType: string; ext: string } | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { mimeType: "image/png", ext: "png" };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: "jpg" };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mimeType: "image/webp", ext: "webp" };
  }
  return null;
}

function decodeDataUrlImage(input: { dataUrl: string; mimeType?: string }): {
  buffer: Buffer;
  mimeType: string;
  ext: string;
} | null {
  const match = input.dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) return null;

  const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) return null;

  const detected = detectImageFormat(buffer);
  if (!detected) return null;

  return {
    buffer,
    mimeType: detected.mimeType,
    ext: detected.ext,
  };
}

type MultipartFilePart = {
  fieldName: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
};

function buildMultipartPayload(
  fields: Array<[string, string]>,
  files: MultipartFilePart[],
): { body: Buffer; contentType: string } {
  const boundary = `----KeyVault24Form${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  const chunks: Buffer[] = [];

  for (const [name, value] of fields) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        "utf8",
      ),
    );
  }

  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldName}"; filename="${file.fileName}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
        "utf8",
      ),
    );
    chunks.push(file.buffer);
    chunks.push(Buffer.from("\r\n", "utf8"));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));

  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

/**
 * Gemini image models embed a large (400-600 KB) C2PA/JUMBF APP11 (0xFFEB) metadata manifest inside JPEGs.
 * Stripping APP11 (0xFFEB), APP1 (0xFFE1), and COM (0xFFFE) segments before SOS (0xFFDA) keeps the JPEG
 * 100% pixel-identical while shrinking the base64 dataUrl by ~60-75% so it easily fits inside Firestore.
 */
function stripJpegBloatSegments(buffer: Buffer): Buffer {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return buffer;
  }
  const chunks: Buffer[] = [buffer.subarray(0, 2)];
  let offset = 2;
  let strippedAny = false;

  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) {
      chunks.push(buffer.subarray(offset));
      return strippedAny ? Buffer.concat(chunks) : buffer;
    }
    let markerOffset = offset + 1;
    while (markerOffset < buffer.length && buffer[markerOffset] === 0xff) {
      markerOffset += 1;
    }
    if (markerOffset >= buffer.length) break;
    const marker = buffer[markerOffset];

    // SOS (Start of Scan) or EOI: copy the rest of the image bitstream verbatim
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(buffer.subarray(offset));
      return strippedAny ? Buffer.concat(chunks) : buffer;
    }

    // Standalone markers without length
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      chunks.push(buffer.subarray(offset, markerOffset + 1));
      offset = markerOffset + 1;
      continue;
    }

    if (markerOffset + 2 >= buffer.length) {
      chunks.push(buffer.subarray(offset));
      return strippedAny ? Buffer.concat(chunks) : buffer;
    }

    const segLen = (buffer[markerOffset + 1] << 8) | buffer[markerOffset + 2];
    const segEnd = markerOffset + 1 + segLen;
    if (segLen < 2 || segEnd > buffer.length) {
      chunks.push(buffer.subarray(offset));
      return strippedAny ? Buffer.concat(chunks) : buffer;
    }

    // Strip APP11 (0xEB - C2PA/SynthID JUMBF), APP1 (0xE1 - EXIF/XMP), and COM (0xFE) if > 512 bytes
    if ((marker === 0xeb || marker === 0xe1 || marker === 0xfe) && segLen > 512) {
      strippedAny = true;
    } else {
      chunks.push(buffer.subarray(offset, segEnd));
    }
    offset = segEnd;
  }

  return strippedAny ? Buffer.concat(chunks) : buffer;
}

async function extractDataUrlFromKeyVault24ImageResponse(
  res: Response,
  signal?: AbortSignal,
): Promise<{ dataUrl: string; mimeType: string }> {
  const json = (await res.json()) as {
    data?: Array<{ b64_json?: string; url?: string }>;
  };
  const first = json?.data?.[0];
  if (first?.b64_json) {
    const cleanB64 = first.b64_json.replace(/\s+/g, "");
    const rawBytes = Buffer.from(cleanB64, "base64");
    const detected = detectImageFormat(rawBytes);
    if (!detected || rawBytes.length > MAX_IMAGE_BYTES) throw new Error("Invalid generated image");
    const mimeType = detected.mimeType;
    const optimizedBytes = mimeType === "image/jpeg" ? stripJpegBloatSegments(rawBytes) : rawBytes;
    return { dataUrl: `data:${mimeType};base64,${optimizedBytes.toString("base64")}`, mimeType };
  }
  if (first?.url && isSafePublicHttpUrl(first.url)) {
    const imgRes = await fetch(first.url, { signal: signal ?? AbortSignal.timeout(45_000) });
    if (imgRes.ok) {
      const rawBytes = Buffer.from(await imgRes.arrayBuffer());
      const detected = detectImageFormat(rawBytes);
      if (!detected || rawBytes.length > MAX_IMAGE_BYTES) throw new Error("Invalid generated image");
      const mimeType = detected.mimeType;
      const optimizedBytes = mimeType === "image/jpeg" ? stripJpegBloatSegments(rawBytes) : rawBytes;
      return {
        dataUrl: `data:${mimeType};base64,${optimizedBytes.toString("base64")}`,
        mimeType,
      };
    }
  }
  throw new Error("IGseek image generator did not return image bytes");
}

type GatewayProvider = { id: string; baseUrl: string; apiKey: string; free: string[]; pro: string[]; edit: string[] };

const providerCooldown = new Map<string, number>();
const PROVIDER_COOLDOWN_MS = 10 * 60_000;
function providerCoolingDown(id: string): boolean {
  return (providerCooldown.get(id) ?? 0) > Date.now();
}

function getGatewayProviders(): GatewayProvider[] {
  const out: GatewayProvider[] = [];
  const customKey = (process.env.IMAGE_API_KEY || "").trim();
  const customBase = (process.env.IMAGE_API_BASE_URL || "").trim().replace(/\/+$/, "");
  if (customKey && customBase) {
    out.push({
      id: "custom",
      baseUrl: customBase,
      apiKey: customKey,
      free: envList("IMAGE_FREE_MODELS"),
      pro: envList("IMAGE_PRO_MODELS"),
      edit: envList("IMAGE_EDIT_MODELS"),
    });
  }
  const mainKey = getOpenRouterApiKey();
  if (mainKey) {
    out.push({
      id: "gateway",
      baseUrl: getOpenRouterBaseUrl(),
      apiKey: mainKey,
      free: [...envList("KEYVAULT24_FREE_IMAGE_MODEL"), ...OPENROUTER_FREE_IMAGE_MODELS],
      pro: [...envList("KEYVAULT24_PRO_IMAGE_MODEL"), ...OPENROUTER_PRO_IMAGE_MODELS],
      edit: [...envList("KEYVAULT24_EDIT_IMAGE_MODEL"), ...OPENROUTER_PRO_REFERENCE_IMAGE_MODELS],
    });
  }
  const miraKey = (process.env.APIMIRA_API_KEY || "").trim();
  if (miraKey) {
    out.push({
      id: "apimira",
      baseUrl: (process.env.APIMIRA_BASE_URL || "https://apimira.com/v1").trim().replace(/\/+$/, ""),
      apiKey: miraKey,
      free: [...envList("APIMIRA_FREE_IMAGE_MODEL"), ...OPENROUTER_FREE_IMAGE_MODELS],
      pro: [...envList("APIMIRA_PRO_IMAGE_MODEL"), ...OPENROUTER_PRO_IMAGE_MODELS],
      edit: [...envList("APIMIRA_EDIT_IMAGE_MODEL"), ...OPENROUTER_PRO_REFERENCE_IMAGE_MODELS],
    });
  }
  // Drop providers that point at the same endpoint+key twice.
  const seen = new Set<string>();
  return out.filter((p) => {
    if (providerCoolingDown(p.id)) return false;
    const k = `${p.baseUrl}|${p.apiKey}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    throw abortErr;
  }
}

function toResult(bytes: Buffer, modelUsed: string, tier: "free" | "pro"): OpenRouterImageResult {
  const detected = detectImageFormat(bytes);
  if (!detected || bytes.length > MAX_IMAGE_BYTES) throw new Error("Invalid generated image");
  const optimized = detected.mimeType === "image/jpeg" ? stripJpegBloatSegments(bytes) : bytes;
  return {
    dataUrl: `data:${detected.mimeType};base64,${optimized.toString("base64")}`,
    mimeType: detected.mimeType,
    modelUsed,
    tier,
  };
}

async function withTimeout<T>(
  signal: AbortSignal | undefined,
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("image_timeout")), timeoutMs);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

async function callGateway(
  provider: GatewayProvider,
  modelId: string,
  prompt: string,
  refs: Array<{ buffer: Buffer; mimeType: string; ext: string }>,
  signal: AbortSignal,
): Promise<{ dataUrl: string; mimeType: string }> {
  let res: Response;
  if (refs.length > 0) {
    const fieldName = refs.length === 1 ? "image" : "image[]";
    const { body, contentType } = buildMultipartPayload(
      [
        ["model", modelId],
        ["prompt", prompt],
        ["n", "1"],
      ],
      refs.map((item, idx) => ({
        fieldName,
        fileName: `reference_${idx + 1}.${item.ext}`,
        mimeType: item.mimeType,
        buffer: item.buffer,
      })),
    );
    res = await fetch(`${provider.baseUrl}/images/edits`, {
      method: "POST",
      headers: { Authorization: `Bearer ${provider.apiKey}`, "Content-Type": contentType },
      body: new Uint8Array(body),
      signal,
    });
  } else {
    res = await fetch(`${provider.baseUrl}/images/generations`, {
      method: "POST",
      headers: { Authorization: `Bearer ${provider.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: modelId, prompt, n: 1 }),
      signal,
    });
  }
  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    let msg = `image generation failed (HTTP ${res.status})`;
    try {
      const j = JSON.parse(errBody);
      if (typeof j?.error?.message === "string") msg = `${msg}: ${j.error.message}`.slice(0, 300);
    } catch {
      // keep default
    }
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return extractDataUrlFromKeyVault24ImageResponse(res, signal);
}

async function callGeminiDirect(
  modelId: string,
  prompt: string,
  refs: Array<{ buffer: Buffer; mimeType: string }>,
  signal: AbortSignal,
): Promise<Buffer> {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  for (const r of refs) parts.push({ inlineData: { mimeType: r.mimeType, data: r.buffer.toString("base64") } });
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`,
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
      }),
      signal,
    },
  );
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Gemini image HTTP ${res.status} ${t.slice(0, 160)}`);
  }
  const json = (await res.json()) as any;
  for (const cand of json?.candidates ?? []) {
    for (const p of cand?.content?.parts ?? []) {
      const data = p?.inlineData?.data ?? p?.inline_data?.data;
      if (typeof data === "string" && data.length > 100) return Buffer.from(data, "base64");
    }
  }
  throw new Error("Gemini returned no image");
}

async function callHuggingFace(model: string, prompt: string, signal: AbortSignal): Promise<Buffer> {
  const token = (process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY || "").trim();
  if (!token) throw new Error("HF_TOKEN is not set");
  const res = await fetch(`https://router.huggingface.co/hf-inference/models/${model}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json", accept: "image/png" },
    body: JSON.stringify({ inputs: prompt }),
    signal,
  });
  if (!res.ok) throw new Error(`HuggingFace image HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

type GradioSpace = { host: string; kind: "t2i" | "t2i-qwen" | "edit" };
const GRADIO_FREE_SPACES: GradioSpace[] = [
  { host: "black-forest-labs-flux-1-schnell.hf.space", kind: "t2i" },
  { host: "multimodalart-flux-1-merged.hf.space", kind: "t2i" },
];
const GRADIO_PRO_SPACES: GradioSpace[] = [
  { host: "black-forest-labs-flux-1-dev.hf.space", kind: "t2i" },
  { host: "qwen-qwen-image.hf.space", kind: "t2i-qwen" },
  { host: "black-forest-labs-flux-1-schnell.hf.space", kind: "t2i" },
];
const GRADIO_EDIT_SPACES: GradioSpace[] = [{ host: "black-forest-labs-flux-1-kontext-dev.hf.space", kind: "edit" }];

/** Public Hugging Face Spaces (Gradio 5) need no key: queue a call, read the SSE result, download the file. */
async function callGradioSpace(
  space: GradioSpace,
  prompt: string,
  ref: { buffer: Buffer; mimeType: string; ext: string } | null,
  signal: AbortSignal,
): Promise<Buffer> {
  const base = `https://${space.host}/gradio_api`;
  const headers = { "content-type": "application/json" };
  const hfToken = (process.env.HF_TOKEN || "").trim();
  const auth: Record<string, string> = hfToken ? { Authorization: `Bearer ${hfToken}` } : {};
  let data: unknown[];
  if (space.kind === "edit") {
    if (!ref) throw new Error("reference image required");
    const form = new FormData();
    form.append("files", new Blob([new Uint8Array(ref.buffer)], { type: ref.mimeType }), `ref.${ref.ext}`);
    const up = await fetch(`${base}/upload`, { method: "POST", body: form, headers: auth, signal });
    if (!up.ok) throw new Error(`space upload HTTP ${up.status}`);
    const paths = (await up.json()) as string[];
    data = [{ path: paths[0], meta: { _type: "gradio.FileData" } }, prompt, 0, true, 2.5, 28];
  } else if (space.kind === "t2i-qwen") {
    data = [prompt, 0, true, "1:1", 4, 28, true];
  } else if (space.host.includes("flux-1-dev") || space.host.includes("merged")) {
    data = [prompt, 0, true, 1024, 1024, 3.5, space.host.includes("merged") ? 8 : 28];
  } else {
    data = [prompt, 0, true, 1024, 1024, 4];
  }
  const start = await fetch(`${base}/call/infer`, { method: "POST", headers: { ...headers, ...auth }, body: JSON.stringify({ data }), signal });
  if (!start.ok) throw new Error(`space queue HTTP ${start.status}`);
  const { event_id } = (await start.json()) as { event_id?: string };
  if (!event_id) throw new Error("space returned no event id");
  const res = await fetch(`${base}/call/infer/${event_id}`, { headers: auth, signal });
  if (!res.ok) throw new Error(`space result HTTP ${res.status}`);
  const text = await res.text();
  const complete = text.match(/event: complete\s*\ndata: (.+)/);
  if (!complete) throw new Error(`space failed: ${text.slice(0, 160).replace(/\s+/g, " ")}`);
  const out = JSON.parse(complete[1]) as Array<{ url?: string; path?: string } | unknown>;
  const file = out.find((x) => x && typeof x === "object" && ("url" in (x as object) || "path" in (x as object))) as { url?: string; path?: string } | undefined;
  const url = file?.url || (file?.path ? `${base}/file=${file.path}` : "");
  if (!url || !url.startsWith(`https://${space.host}/`)) throw new Error("space returned no image url");
  const img = await fetch(url, { headers: auth, signal });
  if (!img.ok) throw new Error(`space image HTTP ${img.status}`);
  return Buffer.from(await img.arrayBuffer());
}

async function webpToPngIfNeeded(bytes: Buffer): Promise<Buffer> {
  return bytes; // WEBP is accepted by detectImageFormat and by browsers.
}

async function callPollinationsKeyless(
  prompt: string,
  model: string,
  signal: AbortSignal,
  retry = true,
): Promise<Buffer> {
  const key = (process.env.POLLINATIONS_API_KEY || "").trim();
  const params = new URLSearchParams();
  if (model) params.set("model", model);
  if (key) {
    params.set("seed", String(Math.floor(Math.random() * 1_000_000)));
    params.set("width", "1024");
    params.set("height", "1024");
    params.set("nologo", "true");
  }
  const base = key ? "https://gen.pollinations.ai/image/" : "https://image.pollinations.ai/prompt/";
  const res = await fetch(`${base}${encodeURIComponent(prompt.slice(0, 1500))}${params.toString() ? `?${params}` : ""}`, {
    headers: key ? { Authorization: `Bearer ${key}` } : {},
    signal,
  });
  if (res.status === 402 && !key && retry) {
    // Anonymous tier allows one image per ~45 s per network: wait briefly once if the server says so.
    const body = await res.text().catch(() => "");
    const wait = Number(body.match(/Retry after (\d+)s/i)?.[1] ?? NaN);
    if (Number.isFinite(wait) && wait <= 8) {
      await new Promise((r) => setTimeout(r, (wait + 1) * 1000));
      return callPollinationsKeyless(prompt, model, signal, false);
    }
  }
  if (!res.ok) throw new Error(`Pollinations HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function generateImageInner(params: {
  prompt: string;
  tier: "free" | "pro";
  referenceImages?: Array<{ dataUrl: string; mimeType?: string }>;
  mode?: "generate" | "edit";
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Skip premium studio models (e.g. Pro hourly allowance exhausted): use fast models only. */
  forcePollinations?: boolean;
}): Promise<OpenRouterImageResult> {
  const cleanPrompt = normalizePrompt(params.prompt);
  if (!cleanPrompt) throw new Error("Empty image generation prompt.");

  const isPro = params.tier === "pro" && !params.forcePollinations;
  const decodedRefs =
    params.tier === "pro"
      ? (params.referenceImages || [])
          .map((img) => decodeDataUrlImage(img))
          .filter((item): item is NonNullable<typeof item> => item !== null)
          .slice(0, MAX_EDIT_FILES)
      : [];
  const wantsEdit = params.mode === "edit" || decodedRefs.length > 0;
  const timeoutMs = params.timeoutMs ?? 75_000;
  let lastError: Error | null = null;
  const attempts: string[] = [];
  (globalThis as { __igseekImageAttempts?: string[] }).__igseekImageAttempts = attempts;
  const remember = (where: string, e: unknown) => {
    lastError = e instanceof Error ? e : new Error(String(e));
    attempts.push(`${where}: ${lastError.message.slice(0, 140)}`);
    console.warn(`[image] ${where} failed:`, lastError.message);
  };

  if (wantsEdit && decodedRefs.length === 0) {
    throw new Error("Для редактирования нужно прикрепить изображение.");
  }

  // 1-3. OpenAI-compatible gateways.
  for (const provider of getGatewayProviders()) {
    const models = wantsEdit ? provider.edit : isPro ? provider.pro : provider.free;
    let providerAuthFailed = false;
    let providerFailures = 0;
    for (const modelId of Array.from(new Set(models))) {
      if (providerAuthFailed) break;
      throwIfAborted(params.signal);
      try {
        const out = await withTimeout(params.signal, timeoutMs, (s) =>
          callGateway(provider, modelId, cleanPrompt, wantsEdit ? decodedRefs : [], s),
        );
        return { ...out, modelUsed: `${provider.id}:${modelId}`, tier: params.tier };
      } catch (e) {
        if (params.signal?.aborted) throw e;
        remember(`${provider.id}/${modelId}`, e);
        const status = (e as { status?: number }).status;
        providerFailures += 1;
        if (status === 401 || status === 402 || status === 403) providerAuthFailed = true;
        // A gateway without image models answers 400/404 for every id: stop asking it for a while.
        if (status === 404 || status === 400) {
          if (providerFailures >= 2) providerAuthFailed = true;
        }
      }
    }
    if (providerAuthFailed) providerCooldown.set(provider.id, Date.now() + PROVIDER_COOLDOWN_MS);
  }

  // 4. Gemini direct (supports reference edits too).
  if ((process.env.GEMINI_API_KEY || "").trim()) {
    const models = [
      ...envList(isPro ? "GEMINI_PRO_IMAGE_MODEL" : "GEMINI_FREE_IMAGE_MODEL"),
      ...(isPro ? GEMINI_PRO_IMAGE_MODELS : GEMINI_FREE_IMAGE_MODELS),
    ];
    for (const modelId of Array.from(new Set(models))) {
      throwIfAborted(params.signal);
      try {
        const bytes = await withTimeout(params.signal, timeoutMs, (s) =>
          callGeminiDirect(modelId, cleanPrompt, wantsEdit ? decodedRefs : [], s),
        );
        return toResult(bytes, `gemini:${modelId}`, params.tier);
      } catch (e) {
        if (params.signal?.aborted) throw e;
        remember(`gemini/${modelId}`, e);
      }
    }
  }

  // 4b. Hugging Face Inference (free token works): FLUX.1-schnell (fast) / FLUX.1-dev (quality).
  if (!wantsEdit && (process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY || "").trim()) {
    const hfModels = [
      ...envList(isPro ? "HF_PRO_IMAGE_MODEL" : "HF_FREE_IMAGE_MODEL"),
      ...(isPro ? ["black-forest-labs/FLUX.1-dev", "black-forest-labs/FLUX.1-schnell"] : ["black-forest-labs/FLUX.1-schnell"]),
    ];
    for (const modelId of Array.from(new Set(hfModels))) {
      throwIfAborted(params.signal);
      try {
        const bytes = await withTimeout(params.signal, timeoutMs, (s) => callHuggingFace(modelId, cleanPrompt, s));
        return toResult(bytes, `hf:${modelId}`, params.tier);
      } catch (e) {
        if (params.signal?.aborted) throw e;
        remember(`hf/${modelId}`, e);
      }
    }
  }

  // 4c. Public Hugging Face Spaces: free, no key (FLUX.1-schnell / FLUX.1-dev / Qwen-Image / FLUX Kontext edit).
  {
    const spaces = wantsEdit ? GRADIO_EDIT_SPACES : isPro ? GRADIO_PRO_SPACES : GRADIO_FREE_SPACES;
    for (const space of spaces) {
      throwIfAborted(params.signal);
      try {
        const bytes = await withTimeout(params.signal, Math.max(timeoutMs, 90_000), (s) =>
          callGradioSpace(space, cleanPrompt, wantsEdit ? decodedRefs[0] : null, s),
        );
        return toResult(await webpToPngIfNeeded(bytes), `space:${space.host.replace(".hf.space", "")}`, params.tier);
      } catch (e) {
        if (params.signal?.aborted) throw e;
        remember(`space/${space.host}`, e);
      }
    }
  }

  // 5. Keyless Pollinations (generation only; a text-to-image model cannot honour a reference edit).
  if (!wantsEdit) {
    const hasPollKey = Boolean((process.env.POLLINATIONS_API_KEY || "").trim());
    const pollModels = hasPollKey
      ? isPro ? POLLINATIONS_KEY_PRO_MODELS : POLLINATIONS_KEY_FREE_MODELS
      : POLLINATIONS_KEYLESS_MODELS;
    for (const model of [...pollModels, ...(hasPollKey ? POLLINATIONS_KEYLESS_MODELS : [])]) {
      throwIfAborted(params.signal);
      try {
        const bytes = await withTimeout(params.signal, timeoutMs, (s) =>
          callPollinationsKeyless(cleanPrompt, model, s),
        );
        return toResult(bytes, `pollinations:${model || "default"}`, params.tier);
      } catch (e) {
        if (params.signal?.aborted) throw e;
        remember(`pollinations/${model}`, e);
      }
    }
  }

  throw new Error(
    sanitizeErrorForUser(
      (lastError as Error | null)?.message,
      wantsEdit
        ? "Редактирование изображений недоступно: на сервере не настроен провайдер с поддержкой редактирования."
        : "Не удалось сгенерировать изображение. Попробуйте ещё раз.",
    ),
  );
}

export async function generateImageWithOpenRouter(
  params: Parameters<typeof generateImageInner>[0],
): Promise<OpenRouterImageResult> {
  const g = globalThis as typeof globalThis & { __igseekLastImage?: Record<string, unknown> };
  const at = new Date().toISOString();
  try {
    const res = await generateImageInner(params);
    g.__igseekLastImage = { at, ok: true, model: res.modelUsed, tier: params.tier, edit: params.mode === "edit", failedBefore: (globalThis as { __igseekImageAttempts?: string[] }).__igseekImageAttempts ?? [] };
    return res;
  } catch (e) {
    g.__igseekLastImage = { at, ok: false, tier: params.tier, failedBefore: (globalThis as { __igseekImageAttempts?: string[] }).__igseekImageAttempts ?? [], error: String((e as Error)?.message || e).slice(0, 200) };
    throw e;
  }
}
