import { readArtifactFrame, type Artifact } from "./artifact-payload";
import { readBrowserPreview, type BrowserPreview } from "./browser-preview";
import { readWebImageFrame, type WebImagePayload } from "./web-image-payload";

export type BackgroundState="running"|"complete"|"failed"|"cancelled";
export type BackgroundMeta={owner:string;id:string;chatId:string;position:number;createdAt:string};
export type RecoveredBackground={
  meta:BackgroundMeta;status:BackgroundState;deadline:string;content:string;reasoning?:string;
  localOnly?:boolean;
  artifacts?:Artifact[];webImages?:WebImagePayload[];browserPreview?:BrowserPreview;
  images?:unknown[];calendarEvents?:unknown[];taskEvents?:unknown[];gmailEvents?:unknown[];
  refusals?:unknown[];tabTransitions?:unknown[];memorySaved?:boolean;
};
type StorageLike=Pick<Storage,"getItem"|"setItem">;
const localKey=(owner:string)=>"igseek:background-result:v1:"+owner;
const UUID=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export const BG_CHANGED="igseek:background-jobs";
export const registryKey=(owner:string)=>"igseek:background-jobs:v1:"+owner;
export function isBackgroundState(v:unknown):v is BackgroundState {
  return v==="running"||v==="complete"||v==="failed"||v==="cancelled";
}

export function readRegisteredJobs(storage:StorageLike,owner:string,chatId?:string,now=Date.now()):BackgroundMeta[]{
  try{
    const rows:unknown=JSON.parse(storage.getItem(registryKey(owner))||"[]");
    if(!Array.isArray(rows))return [];
    return rows.filter((m): m is BackgroundMeta=>Boolean(m&&m.owner===owner&&typeof m.id==="string"&&UUID.test(m.id)&&
      typeof m.chatId==="string"&&m.chatId.length<=128&&(!chatId||m.chatId===chatId)&&Number.isSafeInteger(m.position)&&m.position>=0&&
      typeof m.createdAt==="string"&&Number.isFinite(Date.parse(m.createdAt))&&Date.parse(m.createdAt)>0&&Date.parse(m.createdAt)<now+300000)).slice(-100);
  }catch{return [];}
}
export function registerJob(storage:StorageLike,meta:BackgroundMeta){
  try{
    const clean:BackgroundMeta={owner:meta.owner,id:meta.id,chatId:meta.chatId,position:meta.position,createdAt:meta.createdAt};
    const jobs=readRegisteredJobs(storage,meta.owner).filter(j=>j.id!==meta.id);
    storage.setItem(registryKey(meta.owner),JSON.stringify([...jobs,clean].slice(-100)));
  }catch{/* Firestore still holds accepted jobs; no prompt or credential stored. */}
}
export function forgetJobs(storage:StorageLike,owner:string,selector:{id?:string;chatId?:string}){
  if(!selector.id&&!selector.chatId)return;
  try{storage.setItem(registryKey(owner),JSON.stringify(readRegisteredJobs(storage,owner).filter(j=>!(selector.id?j.id===selector.id:j.chatId===selector.chatId))));}catch{}
}

const arr=(v:unknown)=>Array.isArray(v)?v.slice(0,20):undefined;
export function parseRecoveredBackground(raw:unknown,meta:BackgroundMeta):RecoveredBackground|null{
  if(!raw||typeof raw!=="object")return null;
  const {status,deadline,result}=raw as {status?:unknown;deadline?:unknown;result?:any};
  if(!isBackgroundState(status)||typeof deadline!=="string"||!Number.isFinite(Date.parse(deadline))||
      !result||result.id!==meta.id||result.chatId!==meta.chatId||result.role!=="assistant")return null;
  const effective=status==="running"&&Date.parse(deadline)<=Date.now()?"failed":status;
  const text=typeof result.content==="string"?result.content.slice(0,180000):"";
  const content=text|| (effective==="failed"?"⚠ Фоновая генерация не завершилась. Повторите запрос.":effective==="cancelled"?"⏹ Генерация остановлена пользователем.":"");
  return {meta,status:effective,deadline,content,
    reasoning:typeof result.reasoning==="string"?result.reasoning.slice(0,180000):undefined,
    artifacts:arr(result.artifacts)?.map(a=>readArtifactFrame(JSON.stringify(a))).filter((a):a is Artifact=>!!a),
    webImages:arr(result.web_images)?.map(a=>readWebImageFrame(JSON.stringify(a))).filter((a):a is WebImagePayload=>!!a),
    browserPreview:result.background_preview?readBrowserPreview(JSON.stringify(result.background_preview)):undefined,
    images:arr(result.images)?.filter((a:any)=>a&&typeof a.dataUrl==="string"&&/^data:image\/(?:png|jpeg|webp);base64,/.test(a.dataUrl)),
    calendarEvents:arr(result.calendar_events),taskEvents:arr(result.task_events),gmailEvents:arr(result.gmail_events),
    refusals:arr(result.refusals),tabTransitions:arr(result.tab_transitions),memorySaved:result.memory_saved===true,
  };
}

// A verified live generation whose cloud commit failed can still be recovered
// on this device. Keep only a few bounded answers; never cache prompts/tokens.
export function saveLocalBackground(storage:StorageLike,meta:BackgroundMeta,wire:unknown):boolean{
  const verified=parseRecoveredBackground(wire,meta);
  if(!verified||verified.status==="running")return false;
  try{
    const rows=JSON.parse(storage.getItem(localKey(meta.owner))||"[]");
    const result={meta,wire};
    if(JSON.stringify(result).length>600000)return false;
    const previous=Array.isArray(rows)?rows.filter(r=>r?.meta?.id!==meta.id).slice(-3):[];
    for(let i=0;i<=previous.length;i++){
      try{storage.setItem(localKey(meta.owner),JSON.stringify([...previous.slice(i),result]));return true;}catch{}
    }
    return false;
  }catch{return false;}
}
export function readLocalBackground(storage:StorageLike,meta:BackgroundMeta):RecoveredBackground|null{
  try{
    const rows=JSON.parse(storage.getItem(localKey(meta.owner))||"[]");
    const entry=Array.isArray(rows)?rows.find(r=>r?.meta?.owner===meta.owner&&r?.meta?.id===meta.id&&r?.meta?.chatId===meta.chatId):undefined;
    const result=entry?parseRecoveredBackground(entry.wire,meta):null;
    return result?{...result,localOnly:true}:null;
  }catch{return null;}
}
