// Server-only retrieval of a direct caption link the user supplied.
// There is no general page, watch-video, account, signed-in or scraper access.
import { safeFetchPublicUrl } from "./ssrf-guard.ts";
import { publicUrl } from "./browser-public-network.ts";
import { FEATURE_SOURCE_CHARS, FEATURE_SOURCE_LIMIT, missingVideoMessage, type FeatureSource } from "./feature-source.ts";

const MAX_CAPTION_BYTES=96*1024;
type FetchCaptions=(url:string, init:RequestInit, options:{maxRedirects:number;stripAuthOnCrossOrigin:boolean})=>Promise<Response>;

// Narrowly parse the real timestamped cues; page HTML or generated metadata are not evidence.
export function readCaptionText(raw:string):string|null {
  const clean=raw.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  if(/^\s*</.test(clean)||clean.includes("\0"))return null;
  const cues:string[]=[];
  for(const block of clean.split(/\n\s*\n/)){
    const lines=block.split("\n");
    if(/^(NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0].trim()))continue;
    const timestamp=lines.findIndex(line=>/^\s*(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}\s+-->\s+(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}(?:\s|$)/.test(line));
    if(timestamp<0)continue;
    const cue=lines.slice(timestamp+1).join("\n").replace(/<[^>]*>/g,"").trim();
    if(cue)cues.push(cue);
  }
  const combined=cues.join("\n").trim();
  return cues.length&&combined.length>=20?combined:null;
}
async function readDirectCaptions(rawUrl:string,signal:AbortSignal,fetchCaption:FetchCaptions):Promise<string>{
  const url=publicUrl(rawUrl);
  if(url.protocol!=="https:"||! /\.(?:vtt|srt)$/i.test(url.pathname))throw Error("Non-caption URL");
  // No redirects, no credentials. SSRF guard resolves ALL addresses, then pins the vetted IP.
  const response=await fetchCaption(url.href,{
    signal,method:"GET",headers:{accept:"text/vtt,application/x-subrip,text/plain"},redirect:"error",cache:"no-store",
  },{maxRedirects:0,stripAuthOnCrossOrigin:true});
  if(!response.ok||!response.body)throw Error("Captions unavailable");
  const contentType=(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
  if(!["text/vtt","application/x-subrip","application/srt","text/srt","text/plain","application/octet-stream"].includes(contentType)){
    await response.body.cancel();throw Error("Caption type invalid");
  }
  if(Number(response.headers.get("content-length"))>MAX_CAPTION_BYTES){await response.body.cancel();throw Error("Caption too large");}
  const reader=response.body.getReader();
  const decoder=new TextDecoder("utf-8",{fatal:true});let text="",size=0;
  try{
    while(true){
      signal.throwIfAborted();const {value,done}=await reader.read();if(done)break;
      size+=value.length;if(size>MAX_CAPTION_BYTES)throw Error("Caption too large");
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const caption=readCaptionText(text);
  if(!caption)throw Error("No timed text");
  return caption;
}
/** Only explicit direct captions, bounded to one public resource and one video. */
export async function resolveFeatureVideoSources(source:FeatureSource,signal?:AbortSignal,fetchCaption:FetchCaptions=safeFetchPublicUrl):Promise<FeatureSource>{
  if(!source.captionLinks.length)return source;
  const ru=/[а-яё]/i.test(source.question);
  if(source.error && (!source.videoMissing||![missingVideoMessage(true),missingVideoMessage(false)].includes(source.error)))return source;
  if(source.captionLinks.length!==1||source.videoLinks.length>1||source.sources.length+source.images.length>=FEATURE_SOURCE_LIMIT)
    return {...source,error:ru?"Выберите один ролик и один файл субтитров.":"Choose one video and one caption source."};
  const ac=new AbortController();const timeout=setTimeout(()=>ac.abort(),5000);
  const deadline=signal?AbortSignal.any([signal,ac.signal]):ac.signal;
  let abortHandler:(()=>void)|undefined;
  try {
    deadline.throwIfAborted();
    const text=await Promise.race([
      readDirectCaptions(source.captionLinks[0],deadline,fetchCaption),
      new Promise<never>((_,reject)=>{abortHandler=()=>reject(Error("Caption request cancelled"));deadline.addEventListener("abort",abortHandler,{once:true});}),
    ]);
    deadline.throwIfAborted();
    const entry={name:ru?"Субтитры по предоставленной ссылке":"Captions from supplied link",text:text.slice(0,FEATURE_SOURCE_CHARS),clipped:text.length>FEATURE_SOURCE_CHARS};
    return {...source,sources:[...source.sources,entry],videoMissing:false,error:undefined};
  }catch{
    return {...source,error:ru?"Не удалось прочитать субтитры по ссылке. Прикрепите файл SRT/VTT или вставьте расшифровку.":"Could not read the linked captions. Attach the SRT/VTT file or paste the transcript."};
  }finally{
    clearTimeout(timeout);if(abortHandler)deadline.removeEventListener("abort",abortHandler);
    ac.abort();
  }
}
