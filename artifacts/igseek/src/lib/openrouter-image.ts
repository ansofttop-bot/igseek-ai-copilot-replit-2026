import sharp from "sharp";
import { compactImagePrompt, imageArtDirection } from "./media-art-direction";

export interface OpenRouterImageResult {
  dataUrl: string;
  mimeType: string;
  modelUsed: string;
  tier: "free" | "pro";
}

/** Verified image bytes only. Weak: Pollinations Free Classic SANA or an
 * explicitly configured zero-price model. Advanced: Cloudflare FLUX.2 Klein;
 * optional verified free HF account, never paid or anonymous GPU fallback. */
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

export function isPollinationsImageTokenConfigured():boolean{return /^sk_[A-Za-z0-9_-]+$/.test((process.env.IGSEEK_POLLINATIONS_IMAGE_TOKEN||"").trim());}
/** Pollinations Free API Classic is the no-key SANA route. Its official
 * 45-second per-IP limit remains in effect; never work around it. The optional
 * account path may use only an officially listed zero-price model. */
async function callPollinationsWeak(prompt:string,signal:AbortSignal,seed:number):Promise<OpenRouterImageResult>{
  const key=(process.env.IGSEEK_POLLINATIONS_IMAGE_TOKEN||"").trim();
  if(!isPollinationsImageTokenConfigured()){
    const classic=new URL(`https://image.pollinations.ai/prompt/${encodeURIComponent(compactImagePrompt(prompt))}`);
    classic.searchParams.set("width","768");classic.searchParams.set("height","768");classic.searchParams.set("seed",String(seed));
    const image=await fetch(classic.toString(),{redirect:"error",signal});
    if(!image.ok)throw providerError(image.status);
    // The documented free route must return actual SANA generation, not a
    // placeholder from a legacy model or an accidental payment response.
    if(image.headers.get("x-model-used")?.toLowerCase()!=="sana")throw new ImageProviderError("unavailable","Unverified Pollinations Classic result.");
    return toResult(Buffer.from(await image.arrayBuffer()),"pollinations:sana","free");
  }
  const headers={Authorization:`Bearer ${key}`};
  const cat=await fetch("https://gen.pollinations.ai/image/models?free=true&source=official",{headers,redirect:"error",signal});
  if(!cat.ok)throw providerError(cat.status);
  const models:unknown=await cat.json();
  if(!Array.isArray(models))throw hfError("");
  const valid=models.filter((value)=>{
    if(!value||typeof value!=="object")return false;
    const m=value as Record<string,unknown>,p=m.pricing;
    return typeof m.name==="string"&&/^[a-zA-Z0-9_./-]{1,160}$/.test(m.name)&&
      Array.isArray(m.input_modalities)&&m.input_modalities.includes("text")&&
      Array.isArray(m.output_modalities)&&m.output_modalities.includes("image")&&
      !!p&&typeof p==="object"&&!Array.isArray(p)&&Object.keys(p).some(k=>k!=="currency")&&Object.entries(p).every(([k,v])=>k==="currency"||(((typeof v==="string"&&v.trim()!=="")||typeof v==="number")&&Number.isFinite(Number(v))&&Number(v)===0));
  }) as Array<{name:string;input_modalities:string[];output_modalities:string[]}>;
  const configured=process.env.IGSEEK_POLLINATIONS_FREE_MODEL?.trim();
  const chosen=(configured?valid.find(m=>m.name===configured):valid.find(m=>/flux.*schnell/i.test(m.name))??valid[0]);
  if(!chosen)throw new ImageProviderError("unavailable","Pollinations currently has no verified zero-price image model.");
  const url=new URL(`https://gen.pollinations.ai/image/${encodeURIComponent(compactImagePrompt(prompt))}`);
  url.searchParams.set("model",chosen.name);url.searchParams.set("seed",String(seed));
  const image=await fetch(url.toString(),{headers,redirect:"error",signal});
  if(!image.ok)throw providerError(image.status);
  return toResult(Buffer.from(await image.arrayBuffer()),`pollinations:${chosen.name}`,"free");
}

export const ADVANCED_IMAGE_MODEL="@cf/black-forest-labs/flux-2-klein-4b";
function cloudflareImageConfig(){
 const account=(process.env.IGSEEK_CF_IMAGE_ACCOUNT_ID||"").trim();
 const token=(process.env.IGSEEK_CF_IMAGE_TOKEN||"").trim();
 // This explicit deployment setting is written only after verifying Workers
 // Free in the account dashboard. Never opt a user into paid Workers usage.
 return /^[a-f0-9]{32}$/i.test(account)&&/^[A-Za-z0-9_-]{20,256}$/.test(token)&&process.env.IGSEEK_CF_IMAGE_FREE_PLAN==="1"?{account,token}:null;
}
export function isCloudflareImageConfigured(){return !!cloudflareImageConfig();}
async function callCloudflareAdvanced(prompt:string,refs:NonNullable<ReturnType<typeof decodeDataUrlImage>>[],signal:AbortSignal):Promise<OpenRouterImageResult>{
 const cfg=cloudflareImageConfig();if(!cfg)throw new ImageProviderError("auth","Продвинутая модель требует подключения бесплатного аккаунта Cloudflare.");
 const form=new FormData();form.append("prompt",prompt);form.append("width","1024");form.append("height","1024");form.append("seed",String(Math.floor(Math.random()*2147483647)));
 // The official Klein API accepts up to four reference files smaller than
 // 512x512. Preserve aspect ratio/orientation and every reference; no silent drop.
 for(let i=0;i<refs.length;i++){
   throwIfAborted(signal);
   const png=await sharp(refs[i].buffer,{limitInputPixels:24_000_000,failOn:"error"}).rotate().resize({width:504,height:504,fit:"inside",withoutEnlargement:true}).png().toBuffer();
   form.append(`input_image_${i}`,new Blob([new Uint8Array(png)],{type:"image/png"}),`reference-${i}.png`);
 }
 const url=`https://api.cloudflare.com/client/v4/accounts/${cfg.account}/ai/run/${ADVANCED_IMAGE_MODEL}`;
 const response=await fetch(url,{method:"POST",headers:{Authorization:`Bearer ${cfg.token}`},body:form,redirect:"error",signal});
 if(!response.ok)throw providerError(response.status);
 // Cloudflare returns {success:true,result:{image:"<base64>"}} for this
 // model. Reject non-image data and oversized responses even if HTTP is 200.
 const data=await response.json() as {success?:boolean;result?:{image?:unknown};errors?:Array<{code?:number;message?:string}>};
 if(data.success!==true){const error=(data.errors||[]).map(x=>String(x.message||"")).join(" ");if(/quota|neurons|rate limit|free allocation/i.test(error))throw new ImageProviderError("quota","Внешняя бесплатная квота продвинутого генератора исчерпана.");throw hfError("");}
 const encoded=data.result?.image;
 if(typeof encoded!=="string"||encoded.length>Math.ceil(MAX_IMAGE_BYTES*4/3)+1024||!/^data:image\/[^;]+;base64,|^[A-Za-z0-9+/=\s]+$/.test(encoded))throw hfError("");
 const compact=encoded.replace(/^data:image\/[^;]+;base64,/,"").replace(/\s+/g,"");
 if(!compact||!/^[A-Za-z0-9+/]+={0,2}$/.test(compact))throw hfError("");
 return toResult(Buffer.from(compact,"base64"),`cloudflare:${ADVANCED_IMAGE_MODEL}`,"pro");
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
  /** Pro overflow: use the weak Pollinations model without an IGseek quota. */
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
  const declaredRefs=params.referenceImages?.length??0;
  if(declaredRefs>MAX_EDIT_FILES)throw new Error("Можно прикрепить не более четырёх изображений.");
  if(isPro&&decodedRefs.length!==declaredRefs)throw new Error("Не удалось прочитать одно из прикреплённых изображений.");
  const wantsEdit = params.mode === "edit" || declaredRefs > 0;
  const instruction=normalizePrompt(params.instruction||originalPrompt);
  // SANA follows English descriptions substantially better than Cyrillic.
  // Keep the already prepared English translation rather than replacing it
  // with the untranslated user instruction. No additional stylistic invention.
  const preparedEnglish=/[а-яё]/iu.test(instruction)&&!/[а-яё]/iu.test(originalPrompt)&&originalPrompt!==instruction;
  const cleanPrompt = wantsEdit||preparedEnglish ? originalPrompt : imageArtDirection(originalPrompt,instruction);
  const weak=params.tier==="free"||params.forcePollinations===true;
  if(weak){
    if(wantsEdit)throw new Error("Слабая модель не редактирует изображения. Повторите после восстановления лимита продвинутой модели.");
    try{const result=await withTimeout(params.signal,params.timeoutMs??80_000,s=>callPollinationsWeak(cleanPrompt,s,Math.floor(Math.random()*2147483647)));return result;}
    catch(e){if(params.signal?.aborted)throw e;if(e instanceof ImageProviderError&&e.kind==="auth")throw new Error("Слабый генератор требует авторизации. Обратитесь к администратору IGseek.");if(e instanceof ImageProviderError&&e.kind==="quota")throw new Error("Внешняя квота слабого генератора временно исчерпана. Попробуйте позже.");throw new Error("Бесплатная слабая модель временно недоступна.");}
  }
  const timeoutMs=Math.min(110_000,Math.max(1000,params.timeoutMs??80_000));
  const attempts:string[]=[];
  (globalThis as {__igseekImageAttempts?:string[]}).__igseekImageAttempts=attempts;
  if(wantsEdit&&decodedRefs.length===0)throw new Error("Для редактирования нужно прикрепить изображение.");
  if(isCloudflareImageConfigured()){
    try{return await withTimeout(params.signal,timeoutMs,s=>callCloudflareAdvanced(cleanPrompt,decodedRefs,s));}
    catch(e){if(params.signal?.aborted)throw e;const reason=e instanceof ImageProviderError?e.kind:"unavailable";attempts.push(`cloudflare: ${reason}`);if(reason==="quota")throw new Error("Внешняя бесплатная квота продвинутого генератора исчерпана. Попробуйте позже.");if(reason==="auth")throw new Error("Продвинутый генератор требует авторизации. Обратитесь к администратору IGseek.");throw new Error("Продвинутая модель временно недоступна.");}
  }
  // Retain the former advanced HF provider only when a free HF account was
  // explicitly provisioned. Do not silently downgrade an already configured CF route.
  if(!isHfImageTokenConfigured())throw new Error("Продвинутая модель требует подключения бесплатного генератора Cloudflare.");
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
