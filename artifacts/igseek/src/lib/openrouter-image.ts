import { compactImagePrompt, imageArtDirection } from "./media-art-direction";
import { sanitizeErrorForUser } from "./error-sanitizer";

export interface OpenRouterImageResult {
  dataUrl: string;
  mimeType: string;
  modelUsed: string;
  tier: "free" | "pro";
}

/**
 * 100% keyless, zero-cost image generation:
 *   - Free plan (and Pro fallback when hourly allowance is reached):
 *       Pollinations keyless endpoint (https://image.pollinations.ai/prompt/...)
 *       with keyless FLUX.1-schnell Space fallback if Pollinations is temporarily throttled.
 *   - Pro plan:
 *       Keyless FLUX via public Hugging Face Spaces (FLUX.1-dev -> FLUX.1-schnell -> FLUX.1-merged),
 *       FLUX.1-Kontext Space for reference image editing,
 *       with keyless Pollinations fallback for generation if all Spaces are busy.
 *
 * No paid image API gateways or API keys are ever used.
 */

const MAX_EDIT_FILES = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

type GradioSpace = { host: string; kind: "t2i" | "edit" };

const FLUX_PRO_SPACES: GradioSpace[] = [
  { host: "black-forest-labs-flux-1-dev.hf.space", kind: "t2i" },
  { host: "black-forest-labs-flux-1-schnell.hf.space", kind: "t2i" },
  { host: "multimodalart-flux-1-merged.hf.space", kind: "t2i" },
];

const FLUX_FREE_FALLBACK_SPACES: GradioSpace[] = [
  { host: "black-forest-labs-flux-1-schnell.hf.space", kind: "t2i" },
];

const FLUX_EDIT_SPACES: GradioSpace[] = [
  { host: "black-forest-labs-flux-1-kontext-dev.hf.space", kind: "edit" },
];

function normalizePrompt(prompt: string): string {
  return String(prompt || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
}

const PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const PNG_END = Buffer.from("0000000049454e44ae426082", "hex");

// Check chunk boundaries before reporting success and charging a generation.
function hasCompletePng(buffer: Buffer): boolean {
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return false;
  let hasPixels = false;
  for (let offset = 8; offset + 12 <= buffer.length; ) {
    const size = buffer.readUInt32BE(offset);
    const type = buffer.toString("latin1", offset + 4, offset + 8);
    if (offset === 8 && (type !== "IHDR" || size !== 13)) return false;
    if (type === "IDAT" && size > 0) hasPixels = true;
    if (type === "IEND") return hasPixels && buffer.subarray(offset, offset + 12).equals(PNG_END);
    offset += size + 12;
  }
  return false;
}

// Lightweight structural checks, not full pixel decoding. Keep valid
// progressive JPEGs and WebP variants; reject obvious partial/error payloads
// before reporting a generation as successful.
function hasCompleteJpeg(buffer: Buffer): boolean {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return false;
  let hasFrame = false;
  for (let offset = 2; offset + 3 < buffer.length;) {
    if (buffer[offset++] !== 0xff) return false;
    while (offset < buffer.length && buffer[offset] === 0xff) offset++;
    if (offset >= buffer.length) return false;
    const marker = buffer[offset++];
    if (marker === 0xd9 || marker === 0xd8 || marker === 0x00) return false;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buffer.length) return false;
    const size = buffer.readUInt16BE(offset);
    const end = offset + size;
    if (size < 2 || end > buffer.length) return false;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      // Frame dimensions and component count must exist.
      if (size < 8 || buffer.readUInt16BE(offset + 5) === 0 || buffer[offset + 7] === 0) return false;
      hasFrame = true;
    }
    if (marker === 0xda) {
      // Scan data must be present before the end marker; this works for
      // baseline as well as progressive/multiple-scan JPEGs.
      return hasFrame && size >= 6 && buffer.indexOf(Buffer.from([0xff, 0xd9]), end + 1) !== -1;
    }
    offset = end;
  }
  return false;
}

function hasCompleteWebp(buffer: Buffer): boolean {
  if (buffer.length < 20 || buffer.toString("latin1", 0, 4) !== "RIFF" ||
      buffer.toString("latin1", 8, 12) !== "WEBP") return false;
  const end = buffer.readUInt32LE(4) + 8;
  if (end < 20 || end > buffer.length) return false;
  let hasPixels = false;
  let offset = 12;
  for (; offset + 8 <= end;) {
    const type = buffer.toString("latin1", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const next = start + size + (size % 2);
    if (next > end) return false;
    if (type === "VP8 " && size >= 10 && buffer[start + 3] === 0x9d &&
        buffer[start + 4] === 0x01 && buffer[start + 5] === 0x2a) hasPixels = true;
    if (type === "VP8L" && size >= 5 && buffer[start] === 0x2f) hasPixels = true;
    // Animated WebP is supported too: a frame needs its 16-byte header
    // followed by at least one subchunk header and payload.
    if (type === "ANMF" && size > 24) hasPixels = true;
    offset = next;
  }
  return hasPixels && offset === end;
}

function detectImageFormat(buffer: Buffer): { mimeType: string; ext: string } | null {
  if (hasCompletePng(buffer)) return { mimeType: "image/png", ext: "png" };
  if (hasCompleteJpeg(buffer)) return { mimeType: "image/jpeg", ext: "jpg" };
  if (hasCompleteWebp(buffer)) return { mimeType: "image/webp", ext: "webp" };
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

/**
 * Strip oversized APP11/APP1/COM metadata segments from JPEGs while keeping pixels identical.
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

    if (marker === 0xda || marker === 0xd9) {
      chunks.push(buffer.subarray(offset));
      return strippedAny ? Buffer.concat(chunks) : buffer;
    }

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

    if ((marker === 0xeb || marker === 0xe1 || marker === 0xfe) && segLen > 512) {
      strippedAny = true;
    } else {
      chunks.push(buffer.subarray(offset, segEnd));
    }
    offset = segEnd;
  }

  return strippedAny ? Buffer.concat(chunks) : buffer;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    throw abortErr;
  }
}

function toResult(bytes: Buffer, modelUsed: string, tier: "free" | "pro"): OpenRouterImageResult {
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error("Invalid generated image");
  const detected = detectImageFormat(bytes);
  if (!detected) throw new Error("Invalid generated image");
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

/** Public Hugging Face FLUX Spaces (Gradio 5, keyless): queue a call, read SSE result, download image. */
async function callFluxSpaceKeyless(
  space: GradioSpace,
  prompt: string,
  ref: { buffer: Buffer; mimeType: string; ext: string } | null,
  signal: AbortSignal,
): Promise<Buffer> {
  const base = `https://${space.host}/gradio_api`;
  const headers = { "content-type": "application/json" };
  let data: unknown[];
  if (space.kind === "edit") {
    if (!ref) throw new Error("reference image required");
    const form = new FormData();
    form.append("files", new Blob([new Uint8Array(ref.buffer)], { type: ref.mimeType }), `ref.${ref.ext}`);
    const up = await fetch(`${base}/upload`, { method: "POST", body: form, signal });
    if (!up.ok) throw new Error(`flux space upload HTTP ${up.status}`);
    const paths = (await up.json()) as string[];
    data = [{ path: paths[0], meta: { _type: "gradio.FileData" } }, prompt, 0, true, 2.5, 28];
  } else if (space.host.includes("flux-1-dev") || space.host.includes("merged")) {
    data = [prompt, 0, true, 1024, 1024, 3.5, space.host.includes("merged") ? 8 : 28];
  } else {
    data = [prompt, 0, true, 1024, 1024, 4];
  }
  const start = await fetch(`${base}/call/infer`, {
    method: "POST",
    headers,
    body: JSON.stringify({ data }),
    signal,
  });
  if (!start.ok) throw new Error(`flux space queue HTTP ${start.status}`);
  const { event_id } = (await start.json()) as { event_id?: string };
  if (!event_id) throw new Error("flux space returned no event id");
  const res = await fetch(`${base}/call/infer/${event_id}`, { signal });
  if (!res.ok) throw new Error(`flux space result HTTP ${res.status}`);
  const text = await res.text();
  const complete = text.match(/event: complete\s*\ndata: (.+)/);
  if (!complete) throw new Error(`flux space failed: ${text.slice(0, 160).replace(/\s+/g, " ")}`);
  const out = JSON.parse(complete[1]) as Array<{ url?: string; path?: string } | unknown>;
  const file = out.find(
    (x) => x && typeof x === "object" && ("url" in (x as object) || "path" in (x as object)),
  ) as { url?: string; path?: string } | undefined;
  const url = file?.url || (file?.path ? `${base}/file=${file.path}` : "");
  if (!url || !url.startsWith(`https://${space.host}/`)) throw new Error("flux space returned no image url");
  const img = await fetch(url, { signal });
  if (!img.ok) throw new Error(`flux space image HTTP ${img.status}`);
  return Buffer.from(await img.arrayBuffer());
}

/** Keyless Pollinations endpoint (no API key, no paid query params). */
async function callPollinationsKeyless(
  prompt: string,
  signal: AbortSignal,
  seed: number,
  retry = true,
): Promise<Buffer> {
  const res = await fetch(`https://image.pollinations.ai/prompt/${encodeURIComponent(compactImagePrompt(prompt))}?seed=${seed}`, {
    signal,
  });
  if (res.status === 402 && retry) {
    // Anonymous tier allows one image per ~45 s per network: wait briefly once if the server says so.
    const body = await res.text().catch(() => "");
    const wait = Number(body.match(/Retry after (\d+)s/i)?.[1] ?? NaN);
    if (Number.isFinite(wait) && wait <= 8) {
      await new Promise((r) => setTimeout(r, (wait + 1) * 1000));
      return callPollinationsKeyless(prompt, signal, seed, false);
    }
  }
  if (!res.ok) throw new Error(`Pollinations HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function generateImageInner(params: {
  prompt: string;
  tier: "free" | "pro";
  /** Original human instruction; planner-added adjectives are not style requests. */
  instruction?: string;
  referenceImages?: Array<{ dataUrl: string; mimeType?: string }>;
  mode?: "generate" | "edit";
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Skip Pro FLUX models (e.g. Pro hourly allowance exhausted): use Pollinations keyless directly. */
  forcePollinations?: boolean;
}): Promise<OpenRouterImageResult> {
  const originalPrompt = normalizePrompt(params.prompt);
  if (!originalPrompt) throw new Error("Empty image generation prompt.");

  const isPro = params.tier === "pro" && !params.forcePollinations;
  const decodedRefs =
    params.tier === "pro"
      ? (params.referenceImages || [])
          .map((img) => decodeDataUrlImage(img))
          .filter((item): item is NonNullable<typeof item> => item !== null)
          .slice(0, MAX_EDIT_FILES)
      : [];
  const wantsEdit = params.mode === "edit" || decodedRefs.length > 0;
  const generationSeed = Math.floor(Math.random() * 2147483647);
  const cleanPrompt = wantsEdit ? originalPrompt : imageArtDirection(originalPrompt, normalizePrompt(params.instruction || originalPrompt));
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

  // 1. Reference editing (Pro only): keyless FLUX.1-Kontext Space.
  if (wantsEdit) {
    for (const space of FLUX_EDIT_SPACES) {
      throwIfAborted(params.signal);
      try {
        const bytes = await withTimeout(params.signal, Math.max(timeoutMs, 90_000), (s) =>
          callFluxSpaceKeyless(space, cleanPrompt, decodedRefs[0], s),
        );
        return toResult(bytes, `flux:${space.host.replace(".hf.space", "")}`, params.tier);
      } catch (e) {
        if (params.signal?.aborted) throw e;
        remember(`flux/${space.host}`, e);
      }
    }
    throw new Error(
      sanitizeErrorForUser(
        (lastError as Error | null)?.message,
        "Не удалось отредактировать изображение через FLUX Kontext. Попробуйте ещё раз.",
      ),
    );
  }

  // 2. Pro plan: keyless FLUX Spaces first, keyless Pollinations fallback.
  if (isPro) {
    for (const space of FLUX_PRO_SPACES) {
      throwIfAborted(params.signal);
      try {
        const bytes = await withTimeout(params.signal, Math.max(timeoutMs, 90_000), (s) =>
          callFluxSpaceKeyless(space, cleanPrompt, null, s),
        );
        return toResult(bytes, `flux:${space.host.replace(".hf.space", "")}`, params.tier);
      } catch (e) {
        if (params.signal?.aborted) throw e;
        remember(`flux/${space.host}`, e);
      }
    }

    throwIfAborted(params.signal);
    try {
      const bytes = await withTimeout(params.signal, timeoutMs, (s) =>
        callPollinationsKeyless(cleanPrompt, s, generationSeed),
      );
      return toResult(bytes, "pollinations:keyless", params.tier);
    } catch (e) {
      if (params.signal?.aborted) throw e;
      remember("pollinations/keyless", e);
    }
  } else {
    // 3. Free plan (and Pro overflow): keyless Pollinations first, keyless FLUX.1-schnell fallback.
    throwIfAborted(params.signal);
    try {
      const bytes = await withTimeout(params.signal, timeoutMs, (s) =>
        callPollinationsKeyless(cleanPrompt, s, generationSeed),
      );
      return toResult(bytes, "pollinations:keyless", params.tier);
    } catch (e) {
      if (params.signal?.aborted) throw e;
      remember("pollinations/keyless", e);
    }

    for (const space of FLUX_FREE_FALLBACK_SPACES) {
      throwIfAborted(params.signal);
      try {
        const bytes = await withTimeout(params.signal, Math.max(timeoutMs, 90_000), (s) =>
          callFluxSpaceKeyless(space, cleanPrompt, null, s),
        );
        return toResult(bytes, `flux:${space.host.replace(".hf.space", "")}`, params.tier);
      } catch (e) {
        if (params.signal?.aborted) throw e;
        remember(`flux/${space.host}`, e);
      }
    }
  }

  throw new Error(
    sanitizeErrorForUser(
      (lastError as Error | null)?.message,
      "Не удалось сгенерировать изображение. Попробуйте ещё раз.",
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
    g.__igseekLastImage = {
      at,
      ok: true,
      model: res.modelUsed,
      tier: params.tier,
      edit: params.mode === "edit",
      failedBefore: (globalThis as { __igseekImageAttempts?: string[] }).__igseekImageAttempts ?? [],
    };
    return res;
  } catch (e) {
    g.__igseekLastImage = {
      at,
      ok: false,
      tier: params.tier,
      failedBefore: (globalThis as { __igseekImageAttempts?: string[] }).__igseekImageAttempts ?? [],
      error: String((e as Error)?.message || e).slice(0, 200),
    };
    throw e;
  }
}
