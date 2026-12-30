import { imageArtDirection } from "./media-art-direction";

export interface OpenRouterImageResult {
  dataUrl: string;
  mimeType: string;
  modelUsed: string;
  tier: "free" | "pro";
}

/**
 * Verified Gradio FLUX output only. The retired image.pollinations.ai host
 * can return unrelated cached images with a 200 response; never use it.
 * Anonymous ZeroGPU is best effort. A server-only HF token may use a verified
 * free personal account quota; paid accounts/paid fallback are not enabled.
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
  throwIfAborted(signal);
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

type ImageProviderErrorKind = "quota" | "auth" | "unavailable";
class ImageProviderError extends Error {
  constructor(readonly kind: ImageProviderErrorKind, message: string,readonly retryable=false) { super(message); this.name="ImageProviderError"; }
}
const providerError=(status:number)=>new ImageProviderError(status===429||status===402?"quota":status===401||status===403?"auth":"unavailable",`Image provider HTTP ${status}`, status===502||status===503||status===504);
export function isHfImageTokenConfigured():boolean{return /^hf_[A-Za-z0-9_-]+$/.test((process.env.IGSEEK_HF_IMAGE_TOKEN||"").trim());}
async function verifiedFreeHfToken(signal:AbortSignal|undefined):Promise<string|undefined>{
  const token=(process.env.IGSEEK_HF_IMAGE_TOKEN||"").trim();
  if(!token)return undefined;
  if(!isHfImageTokenConfigured())throw new ImageProviderError("auth","Image provider credentials are invalid.");
  // Free-account-only path. An upgraded account could have billable prepaid GPU
  // credits, so explicitly verify the account type before any generation.
  const res=await withTimeout(signal,8000,s=>fetch("https://huggingface.co/api/whoami-v2",{headers:{Authorization:`Bearer ${token}`},redirect:"error",signal:s}));
  if(!res.ok)throw providerError(res.status);
  const identity=await res.json() as {type?:string;isPro?:boolean};
  if(identity.type!=="user"||identity.isPro!==false)throw new ImageProviderError("auth","Free Hugging Face account could not be verified.");
  return token;
}
function hfError(text:string):ImageProviderError{
  if(/zero.?gpu|quota|rate.?limit|too many|gpu.+limit/i.test(text))return new ImageProviderError("quota","Free image provider quota is exhausted.");
  if(/unauthorized|authentication|authenticate|sign.?in|token required|forbidden/i.test(text))return new ImageProviderError("auth","Image provider requires authorization.");
  return new ImageProviderError("unavailable","Image provider did not return a completed image.");
}
function readGradioCompletion(text:string):unknown[]{
  // Parse SSE event blocks. Only an explicit complete event with a genuine
  // FileData payload is success; queue errors and HTML never count.
  for(const block of text.split(/\r?\n\r?\n/)){
    const event=block.match(/^event:\s*(\S+)\s*$/m)?.[1];
    const payload=block.split(/\r?\n/).filter(l=>l.startsWith("data:")).map(l=>l.slice(5).trimStart()).join("\n");
    if(event==="error")throw hfError(payload);
    if(event==="complete"){
      try{const value=JSON.parse(payload);if(Array.isArray(value))return value;}catch{/* invalid event */}
      throw hfError("");
    }
  }
  throw hfError("");
}
/** Official public Gradio queue API (HF token optional). */
async function callFluxSpace(
  space: GradioSpace,
  prompt: string,
  ref: { buffer: Buffer; mimeType: string; ext: string } | null,
  signal: AbortSignal,
  token?:string,
): Promise<Buffer> {
  const origin=`https://${space.host}`;
  const base = `${origin}/gradio_api`;
  const auth=token?{Authorization:`Bearer ${token}`}:{ };
  const headers = { ...auth,"content-type": "application/json" };
  let data: unknown[];
  if (space.kind === "edit") {
    if (!ref) throw new Error("reference image required");
    const form = new FormData();
    form.append("files", new Blob([new Uint8Array(ref.buffer)], { type: ref.mimeType }), `ref.${ref.ext}`);
    const up = await fetch(`${base}/upload`, { method: "POST", body: form, headers:auth,redirect:"error",signal });
    if (!up.ok) throw providerError(up.status);
    const paths = (await up.json()) as string[];
    if(!Array.isArray(paths)||typeof paths[0]!=="string"||!paths[0])throw hfError("");
    data = [{ path: paths[0], meta: { _type: "gradio.FileData" } }, prompt, 0, true, 2.5, 28];
  } else if (space.host.includes("flux-1-dev") || space.host.includes("merged")) {
    data = [prompt, 0, true, 1024, 1024, 3.5, space.host.includes("merged") ? 8 : 28];
  } else {
    data = [prompt, 0, true, 768, 768, 4];
  }
  const start = await fetch(`${base}/call/infer`, { method: "POST", headers, body: JSON.stringify({ data }),redirect:"error",signal });
  if (!start.ok) throw providerError(start.status);
  const { event_id } = (await start.json()) as { event_id?: string };
  if (typeof event_id!=="string"||!/^[-_a-zA-Z0-9]{1,128}$/.test(event_id)) throw hfError("");
  const res = await fetch(`${base}/call/infer/${encodeURIComponent(event_id)}`, { headers:auth,redirect:"error",signal });
  if (!res.ok) throw providerError(res.status);
  const out=readGradioCompletion(await res.text());
  const file=out.find(x=>x&&typeof x==="object"&&("url" in x||"path" in x)) as {url?:unknown;path?:unknown}|undefined;
  const rawUrl=typeof file?.url==="string"?file.url:typeof file?.path==="string"?`${base}/file=${encodeURIComponent(file.path)}`:"";
  let url:URL;try{url=new URL(rawUrl);}catch{throw hfError("");}
  if(url.origin!==origin||url.username||url.password)throw hfError("");
  // Never send the account credential to another host or follow an arbitrary redirect.
  const img = await fetch(url.toString(), { headers:auth,redirect:"error",signal });
  if (!img.ok) throw providerError(img.status);
  const size=Number(img.headers.get("content-length"));
  if(Number.isFinite(size)&&size>MAX_IMAGE_BYTES)throw new Error("Invalid generated image");
  return Buffer.from(await img.arrayBuffer());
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
  /** Legacy option name: skip studio models and select the fast FLUX model. */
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
  const cleanPrompt = wantsEdit ? originalPrompt : imageArtDirection(originalPrompt, normalizePrompt(params.instruction || originalPrompt));
  const timeoutMs=Math.min(110_000,Math.max(1000,params.timeoutMs??80_000));
  const attempts:string[]=[];
  (globalThis as {__igseekImageAttempts?:string[]}).__igseekImageAttempts=attempts;
  if(wantsEdit&&decodedRefs.length===0)throw new Error("Для редактирования нужно прикрепить изображение.");
  const token=await verifiedFreeHfToken(params.signal);
  const started=Date.now();
  const spaces=wantsEdit?FLUX_EDIT_SPACES:isPro?FLUX_PRO_SPACES:FLUX_FREE_FALLBACK_SPACES;
  let lastError:unknown;
  for(const space of spaces){
    throwIfAborted(params.signal);
    const remaining=timeoutMs-(Date.now()-started);
    if(remaining<=0)break;
    try{
      const bytes=await withTimeout(params.signal,remaining,s=>callFluxSpace(space,cleanPrompt,wantsEdit?decodedRefs[0]:null,s,token));
      return toResult(bytes,`flux:${space.host.replace(".hf.space","")}`,params.tier);
    }catch(error){
      if(params.signal?.aborted)throw error;
      lastError=error;
      const reason=error instanceof ImageProviderError?error.kind:"unavailable";
      attempts.push(`${space.host}: ${reason}`);
      console.warn(`[image] ${space.host} failed: ${reason}`);
      // Shared ZeroGPU quota must not be bypassed by switching Spaces. A
      // terminal error with no provider detail is not authorization to retry.
      if(error instanceof ImageProviderError&&!error.retryable)break;
    }
  }
  if(lastError instanceof ImageProviderError&&lastError.kind==="quota")throw new Error("Бесплатная квота генератора временно исчерпана. Попробуйте позже.");
  if(lastError instanceof ImageProviderError&&lastError.kind==="auth")throw new Error("Генератор изображений требует авторизации. Обратитесь к администратору IGseek.");
  throw new Error(wantsEdit?"Сервис редактирования фотографий временно недоступен. Попробуйте позже.":"Бесплатный генератор изображений временно недоступен. Попробуйте позже.");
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
