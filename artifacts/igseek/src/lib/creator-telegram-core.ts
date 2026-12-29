// Fixed-destination, reviewed draft publication. Server-only.
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export type PublicationKind = "idea" | "post";
export type PublicationDraft = { id:string; kind:PublicationKind; text:string; version:1; createdAt:string };
export type TelegramConfig = { botToken:string; destinationId:string; destinationLabel:string; destinationType:"private"|"channel"; secret:string };
export type PublicationKey = { ownerId:string; kind:PublicationKind; draftId:string };
export type PublicationRecord = { state:"sending"|"sent"|"rejected"|"unconfirmed"; attemptId:string; startedAt:number; destinationHash:string; messageId?:number; publishedAt?:string };
export type Delivery = { state:"sent"; messageId:number; publishedAt:string } | {state:"rejected"|"unconfirmed"};
export interface TelegramLedger {
  ready():Promise<void>;
  read(key:PublicationKey):Promise<PublicationRecord|null>;
  claim(key:PublicationKey,attemptId:string,now:number,retryOf:string|null,destinationHash:string):Promise<boolean>;
  finish(key:PublicationKey,attemptId:string,delivery:Delivery,destinationHash:string):Promise<void>;
}
export type TelegramDependencies = {
  authorize(request:Request):Promise<{ownerId:string;canPublishIdeas:boolean}>;
  readDraft(ownerId:string,kind:PublicationKind,draftId:string):Promise<PublicationDraft|null>;
  config(kind:PublicationKind):TelegramConfig|undefined;
  ledger:TelegramLedger;
  deliver(config:TelegramConfig,text:string):Promise<Delivery>;
  now():number;
};
const TTL=5*60_000, MAX_BODY=16_384;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const blocked=/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u;
const digest=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
const response=(status:number,value:object)=>Response.json(value,{status,headers:{
  "cache-control":"private, no-store","x-content-type-options":"nosniff"
}});
const error=(status:number,code:string)=>response(status,{ok:false,code});
const asObject=(x:unknown):Record<string,unknown>|undefined=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:undefined;

export function telegramConfig(kind:PublicationKind,env:NodeJS.ProcessEnv=process.env):TelegramConfig|undefined{
  // Strictly separate private recipient for Ideas and official channel for
  // Posts. A missing/malformed destination never falls back to the other.
  if(kind!=="idea"&&kind!=="post")return;
  const botToken=env.IGSEEK_CREATOR_TELEGRAM_BOT_TOKEN||"";
  const privateIdea=kind==="idea";
  const destinationId=(privateIdea?env.IGSEEK_CREATOR_IDEA_CHAT_ID:env.IGSEEK_CREATOR_TELEGRAM_CHAT_ID)||"";
  const destinationLabel=((privateIdea?env.IGSEEK_CREATOR_IDEA_LABEL:env.IGSEEK_CREATOR_TELEGRAM_LABEL)||"").trim();
  const destinationType=privateIdea?"private":"channel";
  const secret=env.IGSEEK_CREATOR_TELEGRAM_CONFIRM_SECRET||"";
  const validId=privateIdea?/^[1-9]\d{0,15}$/.test(destinationId):/^-100\d{7,15}$/.test(destinationId);
  if(!/^\d{5,16}:[A-Za-z0-9_-]{20,100}$/.test(botToken) ||
    !validId || !Number.isSafeInteger(Number(destinationId)) ||
    !destinationLabel||destinationLabel.length>120||blocked.test(destinationLabel)||/[\r\n]/.test(destinationLabel) ||
    secret.length<32||secret.length>512||secret===botToken)return;
  return {botToken,destinationId,destinationLabel,destinationType,secret};
}

type Confirmation = {
  v:1, actor:string, kind:PublicationKind, draftId:string, draftVersion:1,
  textDigest:string, destinationDigest:string, attemptId:string, retryOf:string|null, issued:number, expires:number,
};
const destinationDigest=(c:TelegramConfig)=>digest(JSON.stringify([c.destinationType,c.destinationId,c.destinationLabel]));
const signature=(part:string,c:TelegramConfig)=>createHmac("sha256",c.secret).update("igseek-creator-telegram-v1:"+part).digest();
function issue(c:TelegramConfig,key:PublicationKey,draft:PublicationDraft,now:number,retryOf:string|null){
  const payload:Confirmation={v:1,actor:key.ownerId,kind:key.kind,draftId:key.draftId,draftVersion:draft.version,
    textDigest:digest(draft.text),destinationDigest:destinationDigest(c),attemptId:randomUUID(),retryOf,issued:now,expires:now+TTL};
  const part=Buffer.from(JSON.stringify(payload)).toString("base64url");
  return {confirmationToken:part+"."+signature(part,c).toString("base64url"),expiresAt:new Date(payload.expires).toISOString()};
}
function verify(token:unknown,c:TelegramConfig,key:PublicationKey,draft:PublicationDraft,now:number):Confirmation|undefined{
  if(typeof token!=="string"||token.length>2048||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token))return;
  try{
    const [part,sig]=token.split(".");
    const supplied=Buffer.from(sig,"base64url"),expected=signature(part,c);
    if(supplied.length!==expected.length||supplied.toString("base64url")!==sig||!timingSafeEqual(supplied,expected))return;
    const raw=Buffer.from(part,"base64url");
    if(raw.toString("base64url")!==part)return;
    const p=asObject(JSON.parse(raw.toString("utf8")));
    if(!p||p.v!==1||p.actor!==key.ownerId||p.kind!==key.kind||p.draftId!==key.draftId||
      p.draftVersion!==draft.version||p.textDigest!==digest(draft.text)||p.destinationDigest!==destinationDigest(c)||
      typeof p.attemptId!=="string"||!UUID.test(p.attemptId)||
      !(p.retryOf===null||(typeof p.retryOf==="string"&&UUID.test(p.retryOf)))||
      typeof p.issued!=="number"||typeof p.expires!=="number"||!Number.isSafeInteger(p.issued)||!Number.isSafeInteger(p.expires)||
      p.issued>now||p.expires!==p.issued+TTL||p.expires<=now)return;
    return p as Confirmation;
  }catch{return;}
}
async function boundedJSON(request:Request):Promise<Record<string,unknown>|undefined>{
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||"")||
      Number(request.headers.get("content-length"))>MAX_BODY||!request.body)return;
  const stream=request.body.getReader(), chunks:Uint8Array[]=[];let total=0;
  try{
    while(true){
      const next=await stream.read();if(next.done)break;
      total+=next.value.length;if(total>MAX_BODY){await stream.cancel().catch(()=>{});return;}
      chunks.push(next.value);
    }
    const text=new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks,total));
    return asObject(JSON.parse(text));
  }catch{return;}finally{stream.releaseLock();}
}
function validDraft(d:PublicationDraft|null,key:PublicationKey):d is PublicationDraft{
  return Boolean(d && d.id===key.draftId && d.kind===key.kind && d.version===1 &&
    typeof d.text==="string" && d.text.length<=4096 && d.text.trim().length>0 && !blocked.test(d.text));
}
function priorError(record:PublicationRecord|null,now:number,attempt?:string){
  if(!record)return;
  if(record.state==="sent")return error(409,"telegram_already_published");
  if(record.state==="unconfirmed"||(record.state==="sending"&&now-record.startedAt>30_000))return error(409,"telegram_outcome_unconfirmed");
  if(record.state==="sending")return error(409,"telegram_publication_busy");
  if(record.state==="rejected"&&record.attemptId===attempt)return error(409,"telegram_confirmation_invalid");
  return undefined;
}

// No external delivery from GET or preview. Before any delivery, claim the
// immutable draft in durable storage. A provider/network ambiguity never
// clears the claim, even after process crash or expired confirmation.
export function createCreatorTelegramHandler(deps:TelegramDependencies){
  return async function handle(request:Request):Promise<Response>{
    if(request.method!=="GET"&&request.method!=="POST")return error(405,"telegram_invalid_request");
    let ownerId:string,canPublishIdeas=false;
    try{const actor=await deps.authorize(request);ownerId=actor.ownerId;canPublishIdeas=actor.canPublishIdeas===true;if(typeof ownerId!=="string"||!ownerId||ownerId.length>256)throw Error();}
    catch(e){const status=(e as {status?:unknown})?.status;return status===401?error(401,"creator_auth_required"):
      status===403?error(403,"creator_forbidden"):error(503,"creator_access_unavailable");}
    if(request.method==="GET"){
      const kind=new URL(request.url).searchParams.get("kind");
      if(kind!=="idea"&&kind!=="post")return error(400,"telegram_invalid_request");
      if(kind==="idea"&&!canPublishIdeas)return error(403,"creator_forbidden");
      const c=deps.config(kind);
      if(!c||c.destinationType!==(kind==="idea"?"private":"channel"))return response(200,{available:false,reason:"telegram_not_configured"});
      try{await deps.ledger.ready();}catch{return response(200,{available:false,reason:"telegram_storage_unavailable"});}
      return response(200,{available:true,destinationLabel:c.destinationLabel,destinationType:c.destinationType});
    }
    const b=await boundedJSON(request);
    if(!b||(b.action!=="preview"&&b.action!=="publish")||(b.kind!=="idea"&&b.kind!=="post")||
      typeof b.draftId!=="string"||!UUID.test(b.draftId))return error(400,"telegram_invalid_request");
    const allowed=b.action==="preview"?["action","kind","draftId"]:["action","kind","draftId","confirmationToken","confirm"];
    if(Object.keys(b).some(k=>!allowed.includes(k)))return error(400,"telegram_invalid_request");
    if(b.action==="publish"&&(b.confirm!==true||typeof b.confirmationToken!=="string"))return error(400,"telegram_confirmation_required");
    if(b.kind==="idea"&&!canPublishIdeas)return error(403,"creator_forbidden");
    const c=deps.config(b.kind);if(!c||c.destinationType!==(b.kind==="idea"?"private":"channel"))return error(503,"telegram_not_configured");
    const key:PublicationKey={ownerId,kind:b.kind,draftId:b.draftId};
    try{
      await deps.ledger.ready();
      const draft=await deps.readDraft(ownerId,key.kind,key.draftId);
      if(!draft)return error(404,"telegram_draft_not_found");
      if(!validDraft(draft,key))return error(422,"telegram_draft_invalid");
      const now=deps.now(),previous=await deps.ledger.read(key);
      if(b.action==="preview"){
        const denied=priorError(previous,now);if(denied)return denied;
        return response(200,{ok:true,text:draft.text,destinationLabel:c.destinationLabel,destinationType:c.destinationType,...issue(c,key,draft,now,previous?.state==="rejected"?previous.attemptId:null)});
      }
      const confirmed=verify(b.confirmationToken,c,key,draft,now);
      if(!confirmed)return error(409,"telegram_confirmation_invalid");
      const denied=priorError(previous,now,confirmed.attemptId);if(denied)return denied;
      if(confirmed.retryOf!==(previous?.state==="rejected"?previous.attemptId:null))return error(409,"telegram_confirmation_invalid");
      // Different requests can observe the same ready draft. Only this atomic
      // storage claim decides which gets the right to transmit.
      if(!await deps.ledger.claim(key,confirmed.attemptId,now,confirmed.retryOf,confirmed.destinationDigest)){
        return priorError(await deps.ledger.read(key),deps.now(),confirmed.attemptId)||error(409,"telegram_publication_busy");
      }
      let delivered:Delivery={state:"unconfirmed"};
      try{delivered=await deps.deliver(c,draft.text);}catch{/* unknown external outcome; never retry */}
      try{await deps.ledger.finish(key,confirmed.attemptId,delivered,confirmed.destinationDigest);}
      catch{return error(502,"telegram_outcome_unconfirmed");}
      if(delivered.state==="sent")return response(200,{ok:true,messageId:delivered.messageId,publishedAt:delivered.publishedAt,destinationLabel:c.destinationLabel,destinationType:c.destinationType});
      return delivered.state==="rejected"?error(422,"telegram_rejected"):error(502,"telegram_outcome_unconfirmed");
    }catch{return error(503,"telegram_storage_unavailable");}
  };
}

export async function deliverTelegram(c:TelegramConfig,text:string,fetcher:typeof fetch=fetch):Promise<Delivery>{
  // No redirect, parse mode, media, dynamic recipients, auto retries, or paid broadcast.
  try{
    const r=await fetcher("https://api.telegram.org/bot"+c.botToken+"/sendMessage",{
      method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10_000),
      headers:{"content-type":"application/json"},
      body:JSON.stringify({chat_id:c.destinationId,text,link_preview_options:{is_disabled:true},allow_paid_broadcast:false}),
    });
    if(Number(r.headers.get("content-length"))>64_000)return {state:"unconfirmed"};
    if(!r.body)return {state:"unconfirmed"};
    const reader=r.body.getReader(), chunks:Uint8Array[]=[];let total=0;
    try{while(true){const next=await reader.read();if(next.done)break;total+=next.value.length;
      if(total>64_000){await reader.cancel().catch(()=>{});return {state:"unconfirmed"};}chunks.push(next.value);}}
    finally{reader.releaseLock();}
    const data=asObject(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks,total))));
    const result=asObject(data?.result),chat=asObject(result?.chat);
    if(r.ok&&data?.ok===true&&result&&chat&&String(chat.id)===c.destinationId&&
      chat.type===c.destinationType&&result.text===text&&
      Number.isSafeInteger(result.message_id)&&Number(result.message_id)>0&&Number.isSafeInteger(result.date)&&Number(result.date)>0&&Number(result.date)<4_102_444_800){
      return {state:"sent",messageId:Number(result.message_id),publishedAt:new Date(Number(result.date)*1000).toISOString()};
    }
    // A definite Bot API rejection can be retried only after a new review.
    // 5xx, proxy error, malformed/mismatched receipts are always uncertain.
    if([400,401,403,404,429].includes(r.status)&&data?.ok===false&&data.error_code===r.status)return {state:"rejected"};
    return {state:"unconfirmed"};
  }catch{return {state:"unconfirmed"};}
}
