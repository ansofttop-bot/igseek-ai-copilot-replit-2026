import { splitUserContent } from "./drawer-history.ts";
import {
  SPACE_CHAT_BYTES_MAX, SPACE_CHAT_MESSAGES_MAX, SPACE_MESSAGE_MAX,
  SPACE_IMAGE_DATA_URL_MAX, SPACE_MAX_IMAGE_DIMENSION, spaceSnapshotSchema,
  type SpaceSnapshot,
} from "./space-contract.ts";

type SpaceChatMessage = {
  role: "user" | "assistant";
  content: string;
  stopped?: boolean;
  backgroundStatus?: string;
  browserPreview?: unknown;
  calendarEvents?: readonly unknown[];
  taskEvents?: readonly unknown[];
  gmailEvents?: readonly unknown[];
  notifications?: readonly unknown[];
  memorySaved?: boolean;
};

// Copy only the text rendered for this turn. Never spread a private message
// or a nested artifact; in particular never copy reasoning, history, receipts,
// IDs, private attachments, URLs, or linked accounts into the public payload.
export function spaceVisibleText(content: string): string {
  const withoutFiles=content.replace(/<!--\s*IGFILE:[^>]*-->[\s\S]*?(?:<!--\s*\/IGFILE\s*-->|$)/gi,"");
  const text = splitUserContent(withoutFiles).flatMap(part => part.type === "text" ? [part.text] : []).join("\n\n");
  return text
    .replace(/<(?:think|thinking|reasoning|analysis|tool_call|tool_result|script|style)\b[^>]*>[\s\S]*?(?:<\/(?:think|thinking|reasoning|analysis|tool_call|tool_result|script|style)\s*>|$)/gi, "")
    .replace(/^`{3,}igseek_[^\n]*\n[\s\S]*?(?:^`{3,}[ \t]*$(?:\n|$)|(?![\s\S]))/gim, "")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/^\s*\[(?:File|Image|Attachment|Document)\][^\n]*$/gim, "")
    .replace(/^\s*\[[^\]\n]+\]:\s*[^\n]*$/gm, "")
    .replace(/!\[[^\]\n]*\]\([^\n]*?\)/g, "")
    .replace(/\[([^\]\n]*)\]\([^\n]*?\)/g, "$1")
    .replace(/<[^>\n]+>/g, "")
    .replace(/\b(?:https?:\/\/|ftp:\/\/|file:\/\/|blob:|data:|mailto:|www\.)[^\s<>"'\x60]+/gi, "[link omitted]")
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu, "[contact omitted]")
    .replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, "[identifier omitted]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[address omitted]")
    .replace(/(?:\/home\/|\/Users\/|\/workspace\/|\/mnt\/data\/|[A-Za-z]:\\Users\\)[^\s<>]+/g, "[path omitted]")
    .replace(/\bBearer\s+[A-Za-z0-9_/.+=-]{8,}/gi, "[secret omitted]")
    .replace(/(?:-----BEGIN [A-Z ]*PRIVATE KEY-----)[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "[secret omitted]")
    .replace(/\b(?:sk-[a-z0-9_-]{10,}|gh[pousr]_[a-z0-9_]{12,}|github_pat_[a-z0-9_]{12,}|AIza[a-z0-9_-]{30,}|xox[baprs]-[a-z0-9_-]{10,}|(?:AKIA|ASIA)[A-Z0-9]{16}|eyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+)\b/gi, "[secret omitted]")
    .replace(/(?:\b(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|password|passwd|secret|authorization)\b|(?:пароль|токен|секретный ключ))\s*[:=]\s*[^\n]+/gi, "[secret omitted]")
    .replace(/(?:^|[^\p{L}\p{N}])(?:\+\d[\d ()-]{8,18}\d|(?:\d{1,3}[ -])?\(?\d{3}\)?[ -]\d{3}[ -]\d{4}|\b\d{10,15}\b)(?!\d)/gu, " [contact omitted]")
    .trim();
}

export function buildSpaceChatSnapshot(messages: readonly SpaceChatMessage[], owner?:string|null): Extract<SpaceSnapshot, {kind:"chat"}> | null {
  const turns: Array<{role:"user"|"assistant";content:string}> = [];
  let bytes = 0;
  // No hidden truncation: if a full public copy cannot fit, refuse the draft
  // rather than quietly publishing a partial or misrepresented conversation.
  for (const m of messages) {
    if ((m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string" ||
        m.stopped || (m.backgroundStatus && m.backgroundStatus !== "complete") ||
        m.browserPreview || m.memorySaved || m.calendarEvents?.length || m.taskEvents?.length ||
        m.gmailEvents?.length || m.notifications?.length) continue;
    const visible = spaceVisibleText(m.content);
    const content = owner && owner.length>=10 ? visible.split(owner).join("[identifier omitted]") : visible;
    if (!content) continue;
    bytes += new TextEncoder().encode(content).byteLength;
    if (content.length > SPACE_MESSAGE_MAX || bytes > SPACE_CHAT_BYTES_MAX || turns.length >= SPACE_CHAT_MESSAGES_MAX) return null;
    turns.push({ role: m.role, content });
  }
  const parsed = spaceSnapshotSchema.safeParse({kind:"chat", messages:turns});
  return parsed.success && parsed.data.kind === "chat" ? parsed.data : null;
}

export const isSpaceGeneratedRaster = (url: string) =>
  typeof url === "string" && url.length <= SPACE_IMAGE_DATA_URL_MAX &&
  /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url);

// Prepare a bounded raster only from the already-generated image on the
// existing card. Never pass user-uploaded file data, URLs or image metadata.
export async function buildSpaceImageSnapshot(dataUrl: string): Promise<Extract<SpaceSnapshot,{kind:"image"}> | null> {
  if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)) return null;
  try {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) return null;
    if (isSpaceGeneratedRaster(dataUrl) && image.naturalWidth <= SPACE_MAX_IMAGE_DIMENSION &&
        image.naturalHeight <= SPACE_MAX_IMAGE_DIMENSION) return {kind:"image", dataUrl};
    // Larger provider outputs are reduced in the explicit draft. This is
    // displayed before publishing; the original card/download is untouched.
    const factor = Math.min(1, SPACE_MAX_IMAGE_DIMENSION / Math.max(image.naturalWidth,image.naturalHeight));
    const canvas = document.createElement("canvas");
    for (const ratio of [factor, factor*.8, factor*.6]) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const encoded=canvas.toDataURL("image/webp",.9);
      if (isSpaceGeneratedRaster(encoded)) return {kind:"image",dataUrl:encoded};
    }
  } catch { /* Invalid/unsupported image. Never draft a placeholder asset. */ }
  return null;
}

// Browser-side convenience check before creating an app preview. The server
// independently checks every publication, including decoded asset source.
const ENGINE_PREVIEW_CDNS = new Set([
  "https://cdn.tailwindcss.com",
  "https://unpkg.com/react@18/umd/react.development.js",
  "https://unpkg.com/react-dom@18/umd/react-dom.development.js",
  "https://unpkg.com/@babel/standalone/babel.min.js",
]);
export function buildSpaceAppSnapshot(html:string, owner?:string|null): Extract<SpaceSnapshot,{kind:"app"}> | null {
  const shape=spaceSnapshotSchema.safeParse({kind:"app",html});
  if(!shape.success||shape.data.kind!=="app") return null;
  let scan=html.normalize("NFKC");
  for(let i=0;i<2;i++){
    scan=scan.replace(/(?:%[0-9a-f]{2})+/gi,part=>{try{return decodeURIComponent(part);}catch{return part;}})
      .replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));?/gi,(part,x,d)=>{const n=x?parseInt(x,16):Number(d);return n>0&&n<=0x10ffff?String.fromCodePoint(n):part;})
      .replace(/&(colon|sol|commat|period|amp|Tab|NewLine);/gi,(_,name)=>({colon:":",sol:"/",commat:"@",period:".",amp:"&",tab:"\t",newline:"\n"} as Record<string,string>)[name.toLowerCase()]);
  }
  if((owner && owner.length>=10&&scan.includes(owner)) || /(?:<!--\s*\/?IG[A-Z_]+\b|<\/?(?:think|thinking|reasoning|analysis|tool_call|tool_result)>|(?:BEGIN|END) [A-Z ]*PRIVATE KEY|\b(?:tool_calls|assistantSources|browserThreadId|system_prompt)\s*[:=])/i.test(scan) ||
     /(?:\bBearer\s+[A-Za-z0-9_/.+=-]{8,}|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|\b(?:sk-[A-Za-z0-9_-]{16,}|(?:AKIA|ASIA)[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|AIza[A-Za-z0-9_-]{30,}|xox[baprs]-[A-Za-z0-9-]{10,})\b|\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|secret[_-]?key)\s*['"]?\s*[:=]\s*['"]?[^\s'";,<>]{8,}|\b(?:FIREBASE_SERVICE_ACCOUNT|SUPABASE_SERVICE_ROLE_KEY|DATABASE_URL|POSTGRES_URL)\b\s*[:=])/i.test(scan) ||
     /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/u.test(scan) ||
     /(?:^|[^\p{L}\p{N}])(?:\+\d[\d ()-]{8,18}\d|(?:\d{1,3}[ -])?\(?\d{3}\)?[ -]\d{3}[ -]\d{4}|\b\d{10,15}\b)(?!\d)/u.test(scan) ||
     /\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b|\b(?:\d{1,3}\.){3}\d{1,3}\b/i.test(scan) ||
     /(?:\b(?:file|blob|filesystem|s3|gs|ftp):\/\/|(?:^|[\s'"(])(?:\/home\/|\/Users\/|\/workspace\/|\/mnt\/data\/|[A-Za-z]:\\Users\\)|\b(?:localhost|[\w-]+\.local|[\w-]+\.internal)(?::\d+)?\b)/i.test(scan)) return null;
  for(const [url] of scan.matchAll(/(?:https?:\/\/|www\.)[^\s<>"'`]+/gi)){
    if(!ENGINE_PREVIEW_CDNS.has(url))return null;
  }
  return shape.data;
}
