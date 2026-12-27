/** A small, explicitly selected, owner-bound local-data transfer.
 * The encrypted envelope is data, never a browser profile or authentication backup. */
import { z } from "zod";
import { assistantAppearanceKey } from "./assistant-appearance";
import { assistantNameKey, normalizeAssistantName } from "./assistant-display-name";
import { belongsToAssistant, transcriptKey } from "./assistant-threads";
import { castStorageKey, readCastSession, saveCastSession } from "./cast-client";
import { parseCastProposal } from "./cast-contract";
import { guidedSlot, parseGuidedTree, guidedTreeMemoryState, GUIDED_LOCK_NAME } from "./guided-tree";
import { parseGuidedStep } from "./guided-choices";
import { ownedBy } from "./sync-merge";

export const TRANSFER_MAX_PLAIN = 180 * 1024;
export const TRANSFER_MAX_TEXT = 256 * 1024;
export const TRANSFER_MAX_ITEMS = 48;
const ITERATIONS = 600_000;
const prefix = "IGSEEK1.";
const context = new TextEncoder().encode("IGseek selected local transfer v1");
const encoder = new TextEncoder();
const id = z.string().min(1).max(256).refine(v => !/^(?:__proto__|constructor|prototype)$/.test(v) && !/[\x00-\x1f]/.test(v));
const workspace = z.enum(["chat","assistant"]);
const cardFields = { workspace, scopeId:id, messageId:id, artifactId:id, source:z.string().min(1).max(160_000), value:z.string().min(1).max(300_000) };
const entrySchema = z.discriminatedUnion("type", [
  z.object({type:z.literal("assistant-draft"),threadId:id,value:z.string().min(1).max(80_000)}).strict(),
  z.object({type:z.literal("appearance"),value:z.enum(["classic","kitsun"])}).strict(),
  z.object({type:z.literal("name"),value:z.string().min(1).max(128)}).strict(),
  z.object({type:z.literal("rewind"),...cardFields}).strict(),
  z.object({type:z.literal("cast"),...cardFields}).strict()
]);
export type TransferEntry = z.infer<typeof entrySchema>;
const envelopeSchema=z.object({version:z.literal(1),owner:id,entries:z.array(entrySchema).min(1).max(TRANSFER_MAX_ITEMS)}).strict();
type StorageLike=Pick<Storage,"length"|"key"|"getItem"|"setItem">;
type Card = {workspace:"chat"|"assistant";scopeId:string;messageId:string;artifactId:string;source:string;type:"rewind"|"cast"};
export type TransferContext = {owner:string; storage:StorageLike; isCurrent:()=>boolean; threadIds:ReadonlySet<string>; cards:readonly Card[]};
type RecordData=Record<string,unknown>;
export type TransferPreview={entry:TransferEntry; key:string; status:"ready"|"portable"|"present"|"conflict"|"missing"|"invalid"};
function object(v:unknown): v is RecordData { return !!v && typeof v==="object" && !Array.isArray(v); }
function sameOwner(ctx:TransferContext){return validOwner(ctx.owner) && ctx.isCurrent();}
export function validOwner(owner:string){return id.safeParse(owner).success && owner!=="guest" && !owner.startsWith("local_");}
function checkOwner(ctx:TransferContext){if(!sameOwner(ctx))throw Error("owner");}
function cardValues(rows:unknown, w:"chat"|"assistant", scopeId:string, result:Card[]) {
 if(!Array.isArray(rows))return;
 for(const row of rows) {
  if(!object(row)||row.role!=="assistant"||typeof row.id!=="string"||row.pending||row.stopped||row.error||row.sourceTurn||row.actionTurn||!Array.isArray(row.artifacts))continue;
  if(row.backgroundStatus==="running"||row.background_status==="running")continue;
  for(const a of row.artifacts) {
    if(!object(a)||typeof a.id!=="string"||typeof a.content!=="string")continue;
    const type=a.kind==="guided_choices"&&a.language==="igseek_guided_choices"&&parseGuidedStep(a.content)?"rewind":
      a.kind===undefined&&a.language==="igseek_cast"&&parseCastProposal(a.content)?"cast":null;
    if(type)result.push({type,workspace:w,scopeId,messageId:row.id,artifactId:a.id,source:a.content});
  }
 }
}
/** Accept only explicit, owner-verified ordinary chat rows, and known owner-scoped
 * Assistant transcript keys. No guest-store, browser profile, arbitrary key reads,
 * session credentials, raw tool actions, engineering data or hidden reasoning. */
export function buildTransferContext(owner:string, storage:StorageLike, current:()=>boolean, data:{
 chats:Record<string,unknown>; messages:Record<string,unknown>; deletedChats?:ReadonlySet<string>; deletedMessages?:ReadonlySet<string>; threads:readonly string[];
}):TransferContext{
 const threadIds=new Set(data.threads.filter(t=>validOwner(owner)&&belongsToAssistant(owner,t)));
 const cards:Card[]=[];
 if(!validOwner(owner)||!current())return {owner,storage,isCurrent:()=>false,threadIds:new Set(),cards:[]};
 for(const row of Object.values(data.messages)) {
   if(!object(row)||!ownedBy(row,owner)||typeof row.id!=="string"||data.deletedMessages?.has(row.id))continue;
   const scopeId=row.chat_id||row.chatId;
   if(typeof scopeId!=="string"||[row.chat_id,row.chatId].some(v=>v&&v!==scopeId)||data.deletedChats?.has(scopeId))continue;
   if(threadIds.has(scopeId))continue;
   const c=data.chats[scopeId];if(!object(c)||c.id!==scopeId||!ownedBy(c,owner)||c.chat_type==="assistant")continue;
   cardValues([row],"chat",scopeId,cards);
 }
 for(const thread of threadIds) {
  if(data.deletedChats?.has(thread)){threadIds.delete(thread);continue;}
  try {
   const raw=storage.getItem(transcriptKey(owner,thread));
   if(raw&&raw.length<=5*1024*1024){
     const rows:unknown=JSON.parse(raw);
     if(Array.isArray(rows))cardValues(rows.filter(row=>object(row)&&typeof row.id==="string"&&!data.deletedMessages?.has(row.id)),"assistant",thread,cards);
   }
  }catch{}
 }
 return {owner,storage,isCurrent:current,threadIds,cards};
}
function keyFor(owner:string,e:TransferEntry):string|null {
 if(e.type==="appearance")return assistantAppearanceKey(owner);
 if(e.type==="name")return assistantNameKey(owner);
 if(e.type==="assistant-draft")return belongsToAssistant(owner,e.threadId)?transcriptKey(owner,e.threadId)+":draft":null;
 const scope={ownerId:owner,workspace:e.workspace,scopeId:e.scopeId};
 return e.type==="rewind"?(guidedSlot(scope,e.messageId,e.artifactId)?.key??null):castStorageKey(scope,e.artifactId);
}
// Text is user-authored: reject obvious credential formats rather than exporting
// them by accident. This conservative guard is not a general secret detector.
const resemblesCredential=(text:string)=>/-----BEGIN [A-Z ]*PRIVATE KEY-----|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}|\bsk-[A-Za-z0-9_-]{20,}|\bBearer\s+[A-Za-z0-9_.-]{16,}|\b(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token)\s*[:=]\s*["']?[A-Za-z0-9_.-]{16,}|\bigseek_sess_v1=/iu.test(text);
/** Reuse the product parsers and reserialize ONLY the validated fields. */
function canonical(e:TransferEntry):TransferEntry|null {
 const parsed=entrySchema.safeParse(e);if(!parsed.success)return null;
 e=parsed.data;
 if(resemblesCredential(e.value)||("source" in e&&resemblesCredential(e.source)))return null;
 if(e.type==="name")return normalizeAssistantName(e.value)===e.value?e:null;
 if(e.type==="appearance"||e.type==="assistant-draft")return e;
 if(e.type==="rewind"){
   const root=parseGuidedStep(e.source);if(!root||root.final||root.decisions.length)return null;
   const tree=parseGuidedTree(e.value,root);return tree?{...e,value:JSON.stringify(tree)}:null;
 }
 if(!parseCastProposal(e.source))return null;
 const session=readCastSession({getItem:()=>e.value},"transfer",e.source);if(!session)return null;
 let value="";if(!saveCastSession({setItem:(_key,raw)=>{value=raw;}},"transfer",e.source,session))return null;
 return {...e,value};
}
function sourcePresent(ctx:TransferContext,e:TransferEntry) {
 if(e.type==="assistant-draft")return ctx.threadIds.has(e.threadId);
 if(e.type==="appearance"||e.type==="name")return true;
 const candidates=ctx.cards.filter(c=>c.type===e.type&&c.workspace===e.workspace&&c.scopeId===e.scopeId&&c.artifactId===e.artifactId);
 return candidates.length===1&&candidates[0].messageId===e.messageId&&candidates[0].source===e.source;
}
function readSafe(storage:StorageLike,key:string):string|null {return storage.getItem(key);}
export function collectTransferEntries(ctx:TransferContext):{entries:TransferEntry[];skipped:number;limited:boolean}{
 checkOwner(ctx);const entries:TransferEntry[]=[];let skipped=0,limited=false;const seen=new Set<string>();
 const add=(e:TransferEntry)=>{
   if(entries.length>=TRANSFER_MAX_ITEMS){limited=true;return;}
   const clean=canonical(e),key=clean?keyFor(ctx.owner,clean):null;
   if(!clean||!key||!sourcePresent(ctx,clean)){skipped++;return;}
   if(seen.has(key))return;
   if(encoder.encode(JSON.stringify(clean)).byteLength>TRANSFER_MAX_PLAIN-1024){skipped++;return;}
   seen.add(key);entries.push(clean);
 };
 const pref=readSafe(ctx.storage,assistantAppearanceKey(ctx.owner));if(pref!==null)add({type:"appearance",value:pref as "classic"|"kitsun"});
 const name=readSafe(ctx.storage,assistantNameKey(ctx.owner));if(name!==null)add({type:"name",value:name});
 for(const threadId of ctx.threadIds){
  const value=readSafe(ctx.storage,transcriptKey(ctx.owner,threadId)+":draft");
  if(value)add({type:"assistant-draft",threadId,value});
 }
 for(const c of ctx.cards){
  const scope={ownerId:ctx.owner,workspace:c.workspace,scopeId:c.scopeId};
  const key=c.type==="rewind"?guidedSlot(scope,c.messageId,c.artifactId)?.key:castStorageKey(scope,c.artifactId);
  if(!key)continue;
  const value=readSafe(ctx.storage,key);
  if(value!==null)add({...c,value});
 }
 // Report owner-scoped state whose source card is no longer available, but
 // never read any value by arbitrary key or inspect another account's records.
 for(let i=0;i<Math.min(ctx.storage.length,4096);i++){
   const k=ctx.storage.key(i);
   if(!k||seen.has(k))continue;
   try{
     if(k.startsWith("igseek:rewind:v1:")){
       const v=JSON.parse(k.slice("igseek:rewind:v1:".length));
       if(Array.isArray(v)&&v.length===6&&v[0]==="account"&&v[1]===ctx.owner&&!ctx.cards.some(c=>c.type==="rewind"&&guidedSlot({ownerId:ctx.owner,workspace:c.workspace,scopeId:c.scopeId},c.messageId,c.artifactId)?.key===k))skipped++;
     }else if(k.startsWith("igseek:cast:v1:")){
       const v=JSON.parse(k.slice("igseek:cast:v1:".length));
       if(Array.isArray(v)&&v.length===4&&v[0]===ctx.owner&&!ctx.cards.some(c=>c.type==="cast"&&castStorageKey({ownerId:ctx.owner,workspace:c.workspace,scopeId:c.scopeId},c.artifactId)===k))skipped++;
     }
   }catch{}
 }
 checkOwner(ctx);return {entries,skipped,limited};
}
function b64(arr:Uint8Array):string{
 let s="";for(let i=0;i<arr.length;i+=0x4000)s+=String.fromCharCode(...arr.subarray(i,i+0x4000));
 return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
}
function unb64(s:string,max:number):Uint8Array<ArrayBuffer>{
 if(!/^[A-Za-z0-9_-]+$/.test(s)||s.length>Math.ceil(max*4/3)+2)throw Error("format");
 const raw=atob(s.replace(/-/g,"+").replace(/_/g,"/"));const bytes=new Uint8Array(raw.length);
 if(bytes.length>max)throw Error("size");
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
 if(b64(bytes)!==s)throw Error("format");return bytes;
}
function passwordCheck(pass:string){if(typeof pass!=="string"||pass.length<12||pass.length>128)throw Error("password");}
async function derive(pass:string,salt:Uint8Array<ArrayBuffer>){
 passwordCheck(pass);
 const key=await crypto.subtle.importKey("raw",encoder.encode(pass),"PBKDF2",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:ITERATIONS,hash:"SHA-256"},key,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export async function sealTransfer(ctx:TransferContext,selected:readonly TransferEntry[],pass:string):Promise<string>{
 checkOwner(ctx);
 if(!selected.length||selected.length>TRANSFER_MAX_ITEMS)throw Error("size");
 const current=collectTransferEntries(ctx).entries;
 const entries=selected.map(e=>{const found=current.find(c=>JSON.stringify(c)===JSON.stringify(e));if(!found)throw Error("changed");return found;});
 if(new Set(entries.map(e=>keyFor(ctx.owner,e))).size!==entries.length)throw Error("invalid");
 const plain=encoder.encode(JSON.stringify({version:1,owner:ctx.owner,entries}));
 if(plain.byteLength>TRANSFER_MAX_PLAIN)throw Error("size");
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const key=await derive(pass,salt);checkOwner(ctx);
 const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:context},key,plain);checkOwner(ctx);
 const text=prefix+[b64(salt),b64(iv),b64(new Uint8Array(cipher))].join(".");
 if(text.length>TRANSFER_MAX_TEXT)throw Error("size");return text;
}
export async function openTransfer(ctx:TransferContext,text:string,pass:string):Promise<TransferEntry[]>{
 checkOwner(ctx);text=text.trim();
 if(text.length>TRANSFER_MAX_TEXT||!text.startsWith(prefix))throw Error("format");
 const parts=text.slice(prefix.length).split(".");if(parts.length!==3)throw Error("format");
 const salt=unb64(parts[0],16),iv=unb64(parts[1],12),cipher=unb64(parts[2],TRANSFER_MAX_PLAIN+16);
 if(salt.length!==16||iv.length!==12||cipher.length<17)throw Error("format");
 const key=await derive(pass,salt);checkOwner(ctx);
 let plain:ArrayBuffer;
 try{plain=await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:context},key,cipher);}
 catch{throw Error("decrypt");}
 checkOwner(ctx);
 if(plain.byteLength>TRANSFER_MAX_PLAIN)throw Error("size");
 const payload=envelopeSchema.safeParse(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(plain)));
 if(!payload.success)throw Error("format");if(payload.data.owner!==ctx.owner)throw Error("owner");
 const entries=payload.data.entries.map(e=>{const clean=canonical(e);if(!clean)throw Error("invalid");return clean;});
 const keys=entries.map(e=>keyFor(ctx.owner,e));if(keys.some(k=>!k)||new Set(keys).size!==keys.length)throw Error("invalid");
 return entries;
}
export function previewTransfer(ctx:TransferContext,entries:readonly TransferEntry[]):TransferPreview[]{
 checkOwner(ctx);
 return entries.map(entry=>{
  const e=canonical(entry),key=e?keyFor(ctx.owner,e):null;
  if(!e||!key)return{entry,key:"",status:"invalid"};
  if(!sourcePresent(ctx,e))return{entry:e,key,status:"missing"};
  const existing=ctx.storage.getItem(key);
  if(e.type==="rewind"){
    const state=guidedTreeMemoryState({key,durable:true});
    if(state.unsaved||(state.present&&existing===null))return{entry:e,key,status:"conflict"};
  }
  // Cast, preferences and drafts have independent synchronous live writers.
  // Never write them from the importer, even when presently absent.
  if(existing===null)return{entry:e,key,status:e.type==="rewind"?"ready":"portable"};
  return{entry:e,key,status:existing===e.value?"present":"conflict"};
 });
}
/** Only Rewind participates in the same origin-wide lock as every live Rewind
 * writer/deleter. Other records are read-only copies; no active-store mutation. */
export async function commitTransfer(ctx:TransferContext,entries:readonly TransferEntry[],refresh:()=>TransferContext=()=>ctx):Promise<{added:number;present:number;skipped:number;failed:number}>{
 checkOwner(ctx);
 const run=()=>{
   const fresh=refresh(); if(fresh.owner!==ctx.owner)throw Error("owner");
   checkOwner(fresh);let added=0,present=0,skipped=0,failed=0;
   for(const p of previewTransfer(fresh,entries)){
     if(!sameOwner(fresh))throw Error("owner");
     if(p.status==="present"){present++;continue;}
     if(p.status!=="ready"||p.entry.type!=="rewind"){skipped++;continue;}
     try{
       if(fresh.storage.getItem(p.key)!==null||guidedTreeMemoryState({key:p.key,durable:true}).present){skipped++;continue;}
       fresh.storage.setItem(p.key,p.entry.value);
       if(fresh.storage.getItem(p.key)===p.entry.value)added++;else failed++;
     }catch{failed++;}
   }
   return {added,present,skipped,failed};
 };
 if(typeof navigator==="undefined"||!navigator.locks)throw Error("locks");
 return navigator.locks.request("igseek:local-transfer-v1",{signal:AbortSignal.timeout(2500)},()=>navigator.locks.request(GUIDED_LOCK_NAME,{signal:AbortSignal.timeout(2500)},run));
}
export function transferLabel(e:TransferEntry,ru=true):string{
 const short=(s:string)=>s.slice(-8);
 if(e.type==="appearance")return ru?"Внешность ассистента":"Assistant appearance";
 if(e.type==="name")return ru?"Имя ассистента":"Assistant name";
 if(e.type==="assistant-draft")return (ru?"Черновик ассистента · ":"Assistant draft · ")+short(e.threadId);
 return (e.type==="rewind"?(ru?"Перемотка решения":"Decision rewind"):"Cast")+" · "+(e.workspace==="assistant"?(ru?"Ассистент":"Assistant"):(ru?"Чат":"Chat"))+" · "+short(e.artifactId);
}

/** Plain text of the entire validated record, including each saved choice/history.
 * This is a readable copy, not a restored message or executable card. */
export function transferReadable(entry:TransferEntry):string {
 const e=canonical(entry);if(!e)return "";
 if(e.type==="appearance")return e.value==="classic"?"Classic":"Kitsun";
 if(e.type==="name"||e.type==="assistant-draft")return e.value;
 return JSON.stringify({source:JSON.parse(e.source),savedState:JSON.parse(e.value)},null,2);
}
