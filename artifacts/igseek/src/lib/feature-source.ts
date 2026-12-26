/**
 * Isolated study/artifact source ingestion. No tools, account state, network,
 * history, or provider calls: only explicitly supplied material for this turn.
 */
import { looksCorruptedBinaryString, sanitizeTextForApi } from "./word-parser.ts";
import { splitExplicitQuizMaterial } from "./interactive-feature-intent.ts";

export const FEATURE_SOURCE_CHARS = 12_000;
export const FEATURE_SOURCE_LIMIT = 3;
export const FEATURE_IMAGE_BYTES = 1_250_000;
export const FEATURE_TOTAL_IMAGE_BYTES = 2_000_000;
export const FEATURE_PHOTO_MARKER = "[IGseek: selected photo source]";
type Upload = {name:string; dataUrl:string; type?:string};
type Selected = {name:string; text:string};
export type FeatureSource = {
  question:string;
  questionClipped:boolean;
  sources:{name:string;text:string;clipped:boolean}[];
  images:{name:string;dataUrl:string}[];
  /** A link isn't evidence. Only a supplied transcript can support video claims. */
  videoLinks:string[];
  captionLinks:string[];
  videoMissing?:boolean;
  error?:string;
};

function label(name:string):string {
  return sanitizeTextForApi(name).replace(/[\r\n\t\u202A-\u202E\u2066-\u2069]/g," ").trim().slice(0,160);
}
function decodeBase64(value:string, max:number): {mime:string;bytes:number;head:string;payload:string}|null {
  if(typeof value !== "string" || value.length > Math.ceil(max/3)*4+120) return null;
  const match=value.match(/^data:([\w.+/-]{1,60});base64,([A-Za-z0-9+/]+={0,2})$/);
  if(!match || match[2].length%4!==0) return null;
  const payload=match[2];
  const bytes=payload.length / 4 * 3 - (payload.endsWith("==")?2:payload.endsWith("=")?1:0);
  if(!bytes || bytes>max) return null;
  try {
    const head=atob(payload.slice(0,Math.min(24,payload.length)));
    // Validate trailing padding too rather than accepting a truncated payload.
    if(btoa(atob(payload.slice(-4)))!==payload.slice(-4))return null;
    return {mime:match[1].toLowerCase(),bytes,head,payload};
  } catch{return null}
}
export function featureImageBytes(dataUrl:string, claimedMime?:string):number|null {
  const d=decodeBase64(dataUrl,FEATURE_IMAGE_BYTES);
  if(!d || (claimedMime && claimedMime.toLowerCase()!==d.mime && !(claimedMime==="image/jpg" && d.mime==="image/jpeg")))return null;
  // Raster signatures only, never remote URLs, SVG, HTML, or executable formats.
  const signature=d.mime==="image/png"? d.head.startsWith("\x89PNG\r\n\x1a\n"):
    d.mime==="image/jpeg"||d.mime==="image/jpg"?d.head.startsWith("\xff\xd8\xff"):
    d.mime==="image/gif"?/^(GIF87a|GIF89a)/.test(d.head):
    d.mime==="image/webp"?d.head.startsWith("RIFF")&&d.head.slice(8,12)==="WEBP":false;
  return signature&&d.bytes>=24?d.bytes:null;
}

/** Extract exactly the parser result, discarding the synthetic header/fence. */
export function featureDocumentText(value:string):string|null {
  if(typeof value!=="string"||!value.trim()||value.includes("\0")||looksCorruptedBinaryString(value))return null;
  let text=value.trim();
  // The parser exposes failed reads and scans as prose; they are not document evidence.
  if(/^\[(?:Attachment|Document|Spreadsheet|Archive|Notebook)\]\s+\*\*/.test(text)){
    const end=text.indexOf("\n");
    if(end<0)return null;
    text=text.slice(end+1).trim();
    const fence=text.match(/^```[^\n]*\n([\s\S]*)\n```$/);
    if(fence)text=fence[1].trim();
  }
  if(!text||text.startsWith("data:")||/failed to (?:read|parse)|attached \(binary|не содержит встроенного текстового слоя|Текстовых блоков <a:t> на слайдах не обнаружено/i.test(text))return null;
  if(/^\[(?:PDF|File|Файл)[^\n]*\]\s*$/.test(text))return null;
  return sanitizeTextForApi(text)
    .replace(/data:[\w.+/-]+;base64,[A-Za-z0-9+/=]+/gi,"[embedded data omitted]")
    .replace(/<!--\/?IGFILE(?::[^>]*)?-->/gi,"[file marker omitted]").trim()||null;
}
function inlineText(dataUrl:string):string|null {
  const d=decodeBase64(dataUrl,FEATURE_SOURCE_CHARS*4);
  if(!d || !/^(?:text\/(?:plain|markdown|csv|tab-separated-values|vtt)|application\/(?:json|x-subrip))$/.test(d.mime))return null;
  try {
    return featureDocumentText(new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(atob(d.payload),v=>v.charCodeAt(0))));
  }catch{return null}
}
const captionName=(s:string)=>/\.(?:vtt|srt)$/i.test(s)||/(?:transcript|captions|subtitles|расшифров|субтитр|транскрипт)/iu.test(s);
function videoURLs(text:string):string[]{
  const results=new Set<string>();
  const explicitVideo=/\b(?:video|lecture recording|video clip)\b|видео|видеоурок|ролик|запис[ьи] лекци/iu.test(text);
  for(const match of text.matchAll(/(?:https?:\/\/|\b(?:www\.)?(?:youtube\.com|youtu\.be|vimeo\.com|rutube\.ru|vkvideo\.ru)\/)[^\s<>\[\]()"']{1,2048}/gi)){
    try{
      const address=match[0].replace(/[,.!?;:]+$/,"");
      const url=new URL(/^https?:\/\//i.test(address)?address:"https://"+address);
      const host=url.hostname.toLowerCase().replace(/^www\./,"");
      if(/^(?:(?:m\.|music\.)?youtube\.com|youtu\.be|vimeo\.com|player\.vimeo\.com|rutube\.ru|vkvideo\.ru|vk\.com|dailymotion\.com|dai\.ly|tiktok\.com|vm\.tiktok\.com|bilibili\.com|b23\.tv)$/.test(host)||/\.(?:mp4|mov|webm|mkv|m4v|avi|m3u8)(?:$|\/)/i.test(url.pathname)||(explicitVideo&&!/\.(?:vtt|srt)$/i.test(url.pathname)))
        results.add(url.href);
    }catch{}
    if(results.size>=5)break;
  }
  return [...results];
}
export function buildFeatureSource(rawLatestUserTurn:string, userAttachments:readonly Upload[]=[], assistantSources:readonly Selected[]=[]):FeatureSource {
  const result:FeatureSource={question:"",questionClipped:false,sources:[],images:[],videoLinks:[],captionLinks:[]};
  const ru=/[а-яё]/i.test(rawLatestUserTurn);
  const errors:string[]=[];
  const unreadable=()=>errors.push(ru?"Не удалось прочитать один из источников. Прикрепите текстовый PDF, текст или чёткое фото.":"Could not read one of the selected sources. Attach readable PDF text, text, or a clear photo.");
  const large=()=>errors.push(ru?"Слишком много материала. Выберите до трёх небольших источников.":"Too much material. Select up to three small sources.");
  let imageBytes=0;
  let hasTranscript=false;
  const requiredPhotos=new Set<string>();
  const addText=(name:string,text:string)=>{
    const safeName=label(name);
    if(!safeName || !text){unreadable();return}
    const prior=result.sources.find(s=>s.name===safeName);
    // Deduplicate only identical evidence. Never silently replace different
    // selected documents by a matching name.
    if(prior?.text===text.slice(0,FEATURE_SOURCE_CHARS))return;
    if(result.images.length+result.sources.length>=FEATURE_SOURCE_LIMIT){large();return}
    if(captionName(safeName)&&text.trim().length>=20)hasTranscript=true;
    result.sources.push({name:safeName,text:sanitizeTextForApi(text.slice(0,FEATURE_SOURCE_CHARS)),clipped:text.length>=FEATURE_SOURCE_CHARS||/\[truncated \d+ chars\]|more pages omitted/i.test(text)});
  };
  const addImage=(name:string,dataUrl:string,claimedMime?:string)=>{
    const count=featureImageBytes(dataUrl,claimedMime);
    if(!count){unreadable();return}
    if(result.images.some(a=>a.dataUrl===dataUrl))return;
    if(imageBytes+count>FEATURE_TOTAL_IMAGE_BYTES || result.images.length+result.sources.length>=FEATURE_SOURCE_LIMIT){large();return}
    imageBytes+=count;
    result.images.push({name:label(name)||"Photo",dataUrl});
  };

  // Remove only complete, explicit upload wrappers from the user's latest turn.
  // Never look for images in a previous turn or fetch Markdown destinations.
  let question=rawLatestUserTurn.replace(/<!--IGFILE:([^>]+)-->([\s\S]*?)<!--\/IGFILE-->/g,(_full,metadata,body)=>{
    let name="";
    try {const parsed=JSON.parse(decodeURIComponent(metadata));if(typeof parsed?.name==="string")name=parsed.name;}catch{}
    const text=featureDocumentText(body);
    if(!name||!text)unreadable();else addText(name,text);
    return "\n";
  });
  if(/<!--\/?IGFILE/i.test(question)){unreadable();question=question.split(/<!--\/?IGFILE/i)[0];}
  question=question.replace(/!\[([^\]]*)\]\((data:[^\s)]+)\)/g,(_full,name,dataUrl)=>{
    addImage(name,dataUrl);
    return "\n";
  });
  // Unrecognized file wrappers or raw data URIs must not enter text prompts.
  if(/data:[\w.+/-]+;base64,/i.test(question)){unreadable();question=question.replace(/data:[\w.+/-]+;base64,[A-Za-z0-9+/=]+/gi,"");}
  if(assistantSources.length>FEATURE_SOURCE_LIMIT||userAttachments.length>8)large();
  for(const a of assistantSources.slice(0,FEATURE_SOURCE_LIMIT)){
    if(a.text===FEATURE_PHOTO_MARKER){requiredPhotos.add(label(a.name));continue;}
    const v=featureDocumentText(a.text);
    if(v)addText(a.name,v);else unreadable();
  }
  for(const a of userAttachments.slice(0,8)){
    if(a.dataUrl.startsWith("data:image/")){
      addImage(a.name,a.dataUrl,a.type);
    }else if(!result.sources.some(s=>s.name===label(a.name))){
      const v=inlineText(a.dataUrl);
      if(v)addText(a.name,v);else unreadable();
    }
  }
  if([...requiredPhotos].some(name=>!result.images.some(img=>img.name===name)))unreadable();

  const pasted=splitExplicitQuizMaterial(question);
  if(pasted.material!==null){
    const excerpt=featureDocumentText(pasted.material);
    if(excerpt)addText(ru?"Текст от пользователя":"User-provided text",excerpt);
    else unreadable();
    question=pasted.prompt;
  }
  // Pasted transcript must be explicitly labelled; an arbitrary topical
  // paragraph or a video URL/description is not a transcript.
  const transcript=question.match(/(?:^|\n)\s*(?:transcript|captions|subtitles|расшифровка|транскрипт|субтитры)\s*:\s*([\s\S]+)$/iu);
  if(transcript && transcript[1].trim().length>=20) {
    const excerpt=featureDocumentText(transcript[1]);
    if(excerpt){addText(ru?"Расшифровка от пользователя":"User-provided transcript",excerpt);hasTranscript=true;}
    else unreadable();
    question=question.slice(0,transcript.index).trim();
  }
  result.videoLinks=videoURLs(question);
  result.captionLinks=captionURLs(question);
  if(result.videoLinks.length && (!hasTranscript || result.videoLinks.length>1))result.videoMissing=true;
  const safeQuestion=sanitizeTextForApi(question).trim();
  result.questionClipped=safeQuestion.length>FEATURE_SOURCE_CHARS;
  result.question=sanitizeTextForApi(safeQuestion.slice(0,FEATURE_SOURCE_CHARS));
  if(errors.length)result.error=errors[0];
  else if(result.videoMissing)result.error=missingVideoMessage(ru);
  return result;
}

export function missingVideoMessage(ru:boolean):string {
  return ru?"Я не получил содержание видео. Вставьте расшифровку после «Расшифровка:» на новой строке или прикрепите субтитры SRT/VTT. По одной ссылке не буду выдумывать материал.":"I don't have the video's contents. Paste a transcript after “Transcript:” on a new line, or attach SRT/VTT captions. A link alone is not evidence.";
}
export function captionURLs(text:string):string[]{
  const results=new Set<string>();
  for(const match of text.matchAll(/https?:\/\/[^\s<>\[\]()"']{1,2048}/gi)){
    try{
      const url=new URL(match[0].replace(/[,.!?;:]+$/,""));
      if(/\.(?:vtt|srt)$/i.test(url.pathname))results.add(url.href);
    }catch{}
    if(results.size>=3)break;
  }
  return [...results];
}
