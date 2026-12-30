import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {getWritableDataDir} from "./server-data-dir";

export const IMAGE_WINDOW_MS=2*60*60*1000;
export const FREE_IMAGE_LIMIT=5;
export const PRO_ADVANCED_IMAGE_LIMIT=5;
// Compatibility aliases; all windows are rolling two hours.
export const DAILY_PHOTO_LIMIT=FREE_IMAGE_LIMIT;
export const PHOTO_RESET_INTERVAL_MS=IMAGE_WINDOW_MS;
export const PRO_HOURLY_PAID_IMAGE_LIMIT=PRO_ADVANCED_IMAGE_LIMIT;
export const PRO_HOURLY_WINDOW_MS=IMAGE_WINDOW_MS;

export type ImageQuotaSlot={id:string;at:number};
export type ImageQuotaState={slots:ImageQuotaSlot[];resetAt:number};
type Kind="free"|"pro";

export function resolvePhotoQuotaActorKey(
  request:Request,authedUid:string|null|undefined,deviceFp?:string|null,
):string {
  if(authedUid&&authedUid.trim())return `uid:${authedUid.trim()}`;
  // Vercel's edge-provided IP is authoritative in production. Do not accept
  // a caller's fingerprint or a caller-selected forwarding chain as identity.
  if(process.env.VERCEL==="1"){
    const edge=(request.headers.get("x-vercel-forwarded-for")||"").trim().split(",").map(x=>x.trim()).filter(Boolean).at(-1);
    return edge&&edge!=="unknown"?`ip:${edge.slice(0,64)}`:"ip:anon";
  }
  if(process.env.NODE_ENV==="production"||process.env.AWS_LAMBDA_FUNCTION_NAME)return "ip:anon";
  const realIp=(request.headers.get("x-real-ip")||"").trim();
  const forwardedParts=(request.headers.get("x-forwarded-for")||"").split(",").map(s=>s.trim()).filter(Boolean);
  const ip=realIp||(forwardedParts.length>0?forwardedParts[forwardedParts.length-1]:"");
  if(ip&&ip!=="unknown")return `ip:${ip.slice(0,64)}`;
  if(process.env.VERCEL==="1"||process.env.NODE_ENV==="production")return "ip:anon";
  const cleanFp=(deviceFp||request.headers.get("x-device-fp")||"").trim();
  if(cleanFp&&/^[a-zA-Z0-9_-]{16,128}$/.test(cleanFp))return `dev:${cleanFp}`;
  return "ip:anon";
}
// Old v2 rows already carry individual timestamps. Never honor their former
// fixed resetAt when deciding eligibility; derive the next available slot.
export function normalizeImageQuotaState(state:ImageQuotaState,now:number):void{
  if(!state||!Array.isArray(state.slots)||!Number.isFinite(state.resetAt)||
     state.slots.some(s=>!s||typeof s.id!=="string"||!s.id||!Number.isFinite(s.at)||s.at<0)||
     new Set(state.slots.map(s=>s.id)).size!==state.slots.length)
      throw Error("Image quota state invalid");
  state.slots=state.slots.filter(s=>s.at>now-IMAGE_WINDOW_MS).sort((a,b)=>a.at-b.at);
  state.resetAt=state.slots.length?state.slots[0].at+IMAGE_WINDOW_MS:0;
}

// Local single-process development storage. Import earlier local counters
// exactly once. Timestamped Pro rows retain their dates; old aggregated Free
// counts lacking times are conservatively retained for a two-hour window.
const localStores=new Map<string,Map<string,ImageQuotaState>>();
function readJSON(file:string):any{
  try{return JSON.parse(fs.readFileSync(file,"utf8"));}
  catch(e:any){if(e?.code==="ENOENT")return null;throw e;}
}
function localKey(actor:string,kind:Kind):string{return kind+":"+actor;}
function stateFromSlots(slots:ImageQuotaSlot[],now:number):ImageQuotaState{
  const s={slots,resetAt:0};normalizeImageQuotaState(s,now);return s;
}
function localStore(dir:string,now:number):Map<string,ImageQuotaState>{
  const cached=localStores.get(dir);if(cached)return cached;
  const store=new Map<string,ImageQuotaState>(),existing=readJSON(path.join(dir,"image-quota-v2.json"));
  if(existing!==null){
    if(!existing||typeof existing!=="object"||Array.isArray(existing))throw Error("Invalid local image quota");
    for(const [key,value] of Object.entries(existing)){
      const s=value as ImageQuotaState;normalizeImageQuotaState(s,now);
      if(s.slots.length)store.set(key,s);
    }
  }else{
    const oldFree=readJSON(path.join(dir,"photo-limits.json"))||{};
    for(const [actor,value] of Object.entries(oldFree)){
      const raw=value as {used?:number;resetAt?:number};
      if(!Number.isFinite(raw?.used)||raw.used!<=0)continue;
      const used=Math.min(FREE_IMAGE_LIMIT,Math.floor(raw.used!));
      const knownLast=Number(raw.resetAt)>0?Math.min(now,Number(raw.resetAt)-24*60*60*1000):now;
      const s=stateFromSlots(Array.from({length:used},()=>({id:crypto.randomUUID(),at:Math.max(0,knownLast)})),now);
      if(s.slots.length)store.set(localKey(actor,"free"),s);
    }
    const oldPro=readJSON(path.join(dir,"pro-hourly-images.json"))||{};
    for(const [actor,value] of Object.entries(oldPro)){
      if(!Array.isArray(value))continue;
      const s=stateFromSlots(value.filter(at=>typeof at==="number"&&Number.isFinite(at)&&at>=0)
        .map(at=>({id:crypto.randomUUID(),at})),now);
      if(s.slots.length)store.set(localKey(actor,"pro"),s);
    }
  }
  localStores.set(dir,store);return store;
}
export function mutateLocalImageQuota<T>(actor:string,kind:Kind,fn:(state:ImageQuotaState,now:number)=>T):T{
  const dir=getWritableDataDir(),now=Date.now(),store=localStore(dir,now),key=localKey(actor,kind);
  const state=structuredClone(store.get(key)||{slots:[],resetAt:0});
  normalizeImageQuotaState(state,now);
  const result=fn(state,now);
  if(state.slots.length)store.set(key,state);else store.delete(key);
  // Persist the migrated state too, so another process cannot re-import old
  // counters after their normal timestamp expiry.
  const saved:Record<string,ImageQuotaState>={};
  for(const [k,s] of store){
    normalizeImageQuotaState(s,now);if(s.slots.length)saved[k]=s;else store.delete(k);
  }
  try{
    fs.mkdirSync(dir,{recursive:true});
    const target=path.join(dir,"image-quota-v2.json"),tmp=target+"."+process.pid+"."+crypto.randomUUID()+".tmp";
    fs.writeFileSync(tmp,JSON.stringify(saved),"utf8");fs.renameSync(tmp,target);
  }catch{ /* no production fallback to this per-instance local counter */ }
  return result;
}
