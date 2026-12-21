import { downloadBrowserBlob } from "./download-browser-file";
import { isApkRuntime } from "./app-runtime";

const documentExtensions=new Set(["txt","csv","tsv","md","log","json","jsonl","ndjson","yml","yaml"]);
// Use the actual extension, not a second extension derived from a display title.
export function attachmentName(title:string,extension:string):string {
  const clean=title.trim(), suffix="."+extension.toLowerCase();
  const base=(clean.toLowerCase().endsWith(suffix)?clean.slice(0,-suffix.length):clean)
    .replace(/[^\p{L}\p{M}\p{N}_ -]+/gu,"-").replace(/^[ -]+|[ -]+$/g,"").slice(0,100) || "attachment";
  return (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)?"_"+base:base)+suffix;
}
export function legacyFilename(title:string,langExtension:string):string {
  const supplied=title.trim().split(".").at(-1)?.toLowerCase();
  const ext=langExtension==="txt" && title.includes(".") && supplied && documentExtensions.has(supplied)?supplied:langExtension;
  return attachmentName(title,ext);
}
export function generatedPictureFile(title:string,source:string):File {
  // The generation API only emits PNG/JPEG/WebP, never a remote URL or SVG.
  const comma=source.indexOf(",");
  if(comma<0 || comma>45 || source.length-comma-1>4*Math.ceil(5*1024*1024/3)) throw Error("unavailable");
  const type=source.slice(0,comma).match(/^data:image\/(png|jpeg|webp);base64$/i)?.[1]?.toLowerCase();
  if(!type) throw Error("unavailable");
  const data=atob(source.slice(comma+1));
  if(!data.length || data.length>5*1024*1024) throw Error("unavailable");
  const magic=type==="png"?data.startsWith("\x89PNG\r\n\x1a\n"):type==="jpeg"?data.startsWith("\xff\xd8\xff"):data.startsWith("RIFF") && data.slice(8,12)==="WEBP";
  if(!magic) throw Error("unavailable");
  const bytes=new Uint8Array(data.length);
  for(let i=0;i<bytes.length;i++) bytes[i]=data.charCodeAt(i);
  return new File([bytes],attachmentName(title,type==="jpeg"?"jpg":type),{type:"image/"+type});
}

// Keep the original tap activation: no fetch/async decoding before native share.
// Old Android WebView has no download listener; never silently declare success.
export async function saveChatFile(file:File):Promise<"started"|"cancelled"|"unsupported"> {
  const apk=isApkRuntime();
  const apple=/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1);
  if((apple || apk) && typeof navigator.share==="function" && navigator.canShare?.({files:[file]})) {
    try { await navigator.share({files:[file]});return "started"; }
    catch (e) { if((e as Error)?.name==="AbortError")return "cancelled"; if(apk) return "unsupported"; throw e; }
  }
  if(apk) return "unsupported";
  downloadBrowserBlob(file.name,file);
  return "started";
}
