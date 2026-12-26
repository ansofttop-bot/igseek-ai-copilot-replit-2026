import { extractDocumentTextFromBytes, looksCorruptedBinaryString, sanitizeTextForApi } from "./word-parser";
import { FEATURE_PHOTO_MARKER, FEATURE_IMAGE_BYTES, featureDocumentText, featureImageBytes } from "./feature-source";

export const SOURCE_LIMIT = 3;
export const SOURCE_CHARS = 12_000;
export const SOURCE_NAME = 160;
export const FILE_BYTES = 512 * 1024;
export const LOCAL_FORMATS = ".txt,.md,.markdown,.csv,.tsv,.json,.rtf,.pdf,.srt,.vtt,.png,.jpg,.jpeg,.webp";
const PDF_LIMIT=8*1024*1024;
const PHOTO_LIMIT=12*1024*1024;
export type SourceEvidence = { name: string; text: string };
export type SourceDraft = SourceEvidence & { clipped: boolean; dataUrl?: string };

export function sourceExcerpt(name: string, value: string): SourceDraft | null {
  if (!name.trim() || !value || value.startsWith("data:") || value.includes("\0") || looksCorruptedBinaryString(value)) return null;
  const text = sanitizeTextForApi(value).trim();
  const label = sanitizeTextForApi(name).replace(/[\r\n\t\u202A-\u202E\u2066-\u2069]/g, " ").trim().slice(0, SOURCE_NAME);
  if (!text || !label) return null;
  return {
    name: label,
    text: sanitizeTextForApi(text.slice(0, SOURCE_CHARS)), clipped: text.length > SOURCE_CHARS,
  };
}

export async function readSourceFile(file: File, en: boolean): Promise<SourceDraft> {
  const ext = "." + file.name.split(".").pop()?.toLowerCase();
  if (!LOCAL_FORMATS.split(",").includes(ext)) throw Error(en ? "Choose a PDF, photo, captions or text document." : "Выберите PDF, фото, субтитры или текстовый документ.");
  if ([".png",".jpg",".jpeg",".webp"].includes(ext)) return readSourcePhoto(file,en);
  if (ext===".pdf") {
    if(file.size>PDF_LIMIT)throw Error(en?"PDF is larger than 8 MB. Choose a smaller excerpt.":"PDF больше 8 МБ. Выберите меньший фрагмент.");
    const header=new TextDecoder().decode(await file.slice(0,5).arrayBuffer());
    if(header!=="%PDF-")throw Error(en?"Not a PDF document.":"Это не PDF-документ.");
    const parsed=await (await import("./file-parsers")).parseAttachment(file);
    const text=parsed.kind==="text"?featureDocumentText(parsed.content):null;
    const excerpt=text&&sourceExcerpt(file.name,text);
    if (!excerpt||!text)throw Error(en?"No readable PDF text. For a scan, attach a clear page photo.":"Не удалось прочитать текст PDF. Для скана прикрепите чёткое фото страницы.");
    return {...excerpt,clipped:excerpt.clipped||/more pages omitted|\[truncated \d+ chars\]/i.test(text)};
  }
  if (file.size > FILE_BYTES) throw Error(en ? "The file exceeds 512 KB. Choose a smaller excerpt." : "Файл больше 512 КБ. Выберите меньший фрагмент.");
  const invalid = () => Error(en ? "No readable text found. For plain text, use UTF-8." : "Не удалось прочитать текст. Для обычного текста используйте UTF-8.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let raw: string;
  if (ext === ".rtf") {
    if (!new TextDecoder().decode(bytes.subarray(0, 9)).startsWith("{\\rtf")) throw invalid();
    raw = await extractDocumentTextFromBytes(bytes, file.name, "application/rtf");
  } else {
    try { raw = new TextDecoder("utf-8", {fatal:true}).decode(bytes); } catch { throw invalid(); }
  }
  const result = sourceExcerpt(file.name, raw);
  if (!result) throw invalid();
  return result;
}

// The source picker never persists uploads. Downsample large raster photos
// in the browser so a single provider request fits the server's body budget.
async function readSourcePhoto(file:File,en:boolean):Promise<SourceDraft>{
  const invalid=()=>Error(en?"Could not read the photo. Choose a clear JPEG, PNG or WebP under 12 MB.":"Не удалось прочитать фото. Выберите чёткий JPEG, PNG или WebP до 12 МБ.");
  if(file.size>PHOTO_LIMIT)throw invalid();
  const head=new Uint8Array(await file.slice(0,24).arrayBuffer());
  const mime=file.name.toLowerCase().endsWith(".png")?"image/png":file.name.toLowerCase().endsWith(".webp")?"image/webp":"image/jpeg";
  if(!featureImageBytes("data:"+mime+";base64,"+btoa(String.fromCharCode(...head))))throw invalid();
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();
    await new Promise<void>((resolve,reject)=>{img.onload=()=>resolve();img.onerror=reject;img.src=url;});
    if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>40_000_000)throw invalid();
    const extent=Math.max(img.naturalWidth,img.naturalHeight);
    let scale=Math.min(1,1800/extent);
    const canvas=document.createElement("canvas");
    let dataUrl="";
    for(let i=0;i<4;i++){
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      const ctx=canvas.getContext("2d");if(!ctx)throw invalid();
      ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
      dataUrl=canvas.toDataURL("image/jpeg",.88);
      const bytes=featureImageBytes(dataUrl);if(bytes&&bytes<=FEATURE_IMAGE_BYTES)break;
      dataUrl="";scale*=.80;
    }
    const result=sourceExcerpt(file.name,FEATURE_PHOTO_MARKER);
    if(!result||!dataUrl)throw invalid();
    return {...result,dataUrl};
  }catch{throw invalid()}finally{URL.revokeObjectURL(url)}
}
