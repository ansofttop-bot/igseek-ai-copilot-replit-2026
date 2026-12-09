import { isSafePublicHttpUrl } from "./deepseek-models";
import { sanitizeErrorForUser } from "./error-sanitizer";

export type SourceImageInput = {
  dataUrl: string;
  mimeType?: string;
};

const DEFAULT_KEYVAULT24_BASE_URL = "https://app.keyvault24.com/v1";
export const GPT_IMAGE_MODEL = "openai/gpt-image-2";
const MAX_EDIT_FILES = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PROMPT_LENGTH = 15_000;
const IMAGE_TIMEOUT_MS = 600_000;
const TRANSIENT_STATUSES = new Set([502, 503, 504]);

function getKeyVault24Config(): { apiKey: string; baseUrl: string } {
  const apiKey = (process.env.KEYVAULT24_API_KEY || process.env.OPENROUTER_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("IGseek image service is temporarily unavailable.");
  }
  const baseUrl = (process.env.KEYVAULT24_BASE_URL?.trim() || DEFAULT_KEYVAULT24_BASE_URL).replace(/\/+$/, "");
  return { apiKey, baseUrl };
}

async function fetchWithTransientRetry(url: string, initFactory: () => RequestInit, maxAttempts = 2): Promise<Response> {
  let lastRes: Response | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const res = await fetch(url, initFactory());
    if (res.ok || !TRANSIENT_STATUSES.has(res.status) || attempt >= maxAttempts) {
      return res;
    }
    lastRes = res;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return lastRes!;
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

function decodeDataUrlImage(input: SourceImageInput): { buffer: Buffer; mimeType: string; ext: string } | null {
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

async function parseKeyVault24Error(res: Response): Promise<string> {
  const raw = await res.text().catch(() => "");
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; code?: string } };
    if (parsed?.error?.message) {
      return `IGseek (${res.status}): ${sanitizeErrorForUser(parsed.error.message)}`;
    }
  } catch {
  }
  return `IGseek (${res.status}): ${sanitizeErrorForUser(raw.slice(0, 240) || res.statusText || "Request failed")}`;
}

async function extractDataUrlFromResponse(res: Response): Promise<string> {
  const json = (await res.json()) as {
    data?: Array<{ b64_json?: string; url?: string }>;
  };
  const first = json?.data?.[0];
  if (first?.b64_json) {
    const cleanB64 = first.b64_json.replace(/\s+/g, "");
    const bytes = Buffer.from(cleanB64, "base64");
    const detected = detectImageFormat(bytes);
    const mimeType = detected?.mimeType || "image/png";
    return `data:${mimeType};base64,${cleanB64}`;
  }
  if (first?.url && isSafePublicHttpUrl(first.url)) {
    const imgRes = await fetch(first.url, { signal: AbortSignal.timeout(60_000) });
    if (imgRes.ok) {
      const bytes = Buffer.from(await imgRes.arrayBuffer());
      const detected = detectImageFormat(bytes);
      const mimeType = detected?.mimeType || "image/png";
      return `data:${mimeType};base64,${bytes.toString("base64")}`;
    }
  }
  throw new Error("IGseek image generator did not return image bytes");
}

function composeSignal(externalSignal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const ac = new AbortController();
  const onAbort = () => ac.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) ac.abort(externalSignal.reason);
    else externalSignal.addEventListener("abort", onAbort, { once: true });
  }
  const timer = setTimeout(() => ac.abort(new Error("gpt_image_timeout")), IMAGE_TIMEOUT_MS);
  return {
    signal: ac.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener("abort", onAbort);
    },
  };
}

export async function generateImageWithGptImage2(
  prompt: string,
  options?: { signal?: AbortSignal },
): Promise<{ dataUrl: string; source: "keyvault24-gpt-image-2" }> {
  const { apiKey, baseUrl } = getKeyVault24Config();
  const cleanPrompt = prompt.trim().slice(0, MAX_PROMPT_LENGTH);
  if (!cleanPrompt) {
    throw new Error("Image generation prompt is empty");
  }

  const payload = JSON.stringify({
    model: GPT_IMAGE_MODEL,
    prompt: cleanPrompt,
    n: 1,
    size: "1024x1024",
  });

  const { signal, cleanup } = composeSignal(options?.signal);
  try {
    const res = await fetchWithTransientRetry(`${baseUrl}/images/generations`, () => ({
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: payload,
      signal,
    }));

    if (!res.ok) {
      throw new Error(await parseKeyVault24Error(res));
    }

    const dataUrl = await extractDataUrlFromResponse(res);
    return {
      dataUrl,
      source: "keyvault24-gpt-image-2",
    };
  } finally {
    cleanup();
  }
}

export async function editImageWithGptImage2(
  prompt: string,
  sourceImages: SourceImageInput[],
  options?: { signal?: AbortSignal },
): Promise<{ dataUrl: string; source: "keyvault24-gpt-image-2" }> {
  const { apiKey, baseUrl } = getKeyVault24Config();
  const cleanPrompt = prompt.trim().slice(0, MAX_PROMPT_LENGTH);
  if (!cleanPrompt) {
    throw new Error("Image edit prompt is empty");
  }

  const decoded = sourceImages
    .map((img) => decodeDataUrlImage(img))
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .slice(0, MAX_EDIT_FILES);

  if (decoded.length === 0) {
    throw new Error("No valid PNG/JPEG/WebP source image (<= 5 MB) found for editing");
  }

  const fieldName = decoded.length === 1 ? "image" : "image[]";
  const files: MultipartFilePart[] = decoded.map((item, idx) => ({
    fieldName,
    fileName: `source_${idx + 1}.${item.ext}`,
    mimeType: item.mimeType,
    buffer: item.buffer,
  }));

  const { body, contentType } = buildMultipartPayload(
    [
      ["model", GPT_IMAGE_MODEL],
      ["prompt", cleanPrompt],
      ["n", "1"],
    ],
    files,
  );

  const { signal, cleanup } = composeSignal(options?.signal);
  try {
    const res = await fetchWithTransientRetry(`${baseUrl}/images/edits`, () => ({
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": contentType,
        "Content-Length": String(body.length),
      },
      body: new Uint8Array(body),
      signal,
    }));

    if (!res.ok) {
      throw new Error(await parseKeyVault24Error(res));
    }

    const dataUrl = await extractDataUrlFromResponse(res);
    return {
      dataUrl,
      source: "keyvault24-gpt-image-2",
    };
  } finally {
    cleanup();
  }
}
