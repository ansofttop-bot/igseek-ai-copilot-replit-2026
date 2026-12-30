// Fixed-destination, reviewed draft publication. Server-only.
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export type PublicationKind = "idea" | "post";
export type PublicationDraft = { id:string; kind:PublicationKind; text:string; version:1; createdAt:string };
export type TelegramConfig = { botToken:string; destinationId:string; destinationLabel:string; destinationType:"private"|"channel"; secret:string };
export type PublicationKey = { ownerId:string; kind:PublicationKind; draftId:string };
export type PublicationRecord = { state:"sending"|"sent"|"rejected"|"unconfirmed"; attemptId:string; startedAt:number; destinationHash:string; messageId?:number; publishedAt?:string };
export type Delivery = { state:"sent"; messageId:number; publishedAt:string } | {state:"rejected"|"unconfirmed"};
export type TelegramCheckFailure = "telegram_auth_invalid"|"telegram_destination_unavailable"|"telegram_permission_missing"|"telegram_check_unavailable";
export type TelegramVerification = "channel_posting_verified"|"private_chat_verified";
export type TelegramCheck = {ok:true;verification:TelegramVerification} | {ok:false;reason:TelegramCheckFailure};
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
  check(config:TelegramConfig):Promise<TelegramCheck>;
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
const destinationDigest=(c:TelegramConfig)=>digest(JSON.stringify([c.destinationType,c.destinationId,c.destinationLabel,c.botToken.split(":",1)[0]]));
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
function publicPublication(record:PublicationRecord|null,now:number){
  if(!record)return {};
  if(record.state==="sent"){
    const {messageId,publishedAt}=record;
    if(Number.isSafeInteger(messageId)&&Number(messageId)>0&&typeof publishedAt==="string"&&Number.isFinite(Date.parse(publishedAt)))
      return {publication:{state:"sent",messageId,publishedAt}};
    // A corrupted/non-receipted sent row must never allow retransmission.
    return {publication:{state:"unconfirmed"}};
  }
  return {publication:{state:record.state==="sending"&&now-record.startedAt>30_000?"unconfirmed":record.state}};
}
async function safelyCheck(deps:TelegramDependencies,c:TelegramConfig):Promise<TelegramCheck>{
  try{
    const result=await deps.check(c);
    if(result.ok&&result.verification!==(c.destinationType==="channel"?"channel_posting_verified":"private_chat_verified"))
      return {ok:false,reason:"telegram_check_unavailable"};
    return result;
  }catch{return {ok:false,reason:"telegram_check_unavailable"};}
}
function failedCheck(reason:TelegramCheckFailure){return error(reason==="telegram_check_unavailable"?503:422,reason);}

// No external delivery from GET or preview; connectivity probes are read-only. Before any delivery, claim the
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
      const params=new URL(request.url).searchParams,kind=params.get("kind"),draftId=params.get("draftId");
      if((kind!=="idea"&&kind!=="post")||(draftId!==null&&!UUID.test(draftId)))return error(400,"telegram_invalid_request");
      if(kind==="idea"&&!canPublishIdeas)return error(403,"creator_forbidden");
      const c=deps.config(kind);
      const configured=!!c&&c.destinationType===(kind==="idea"?"private":"channel");
      // A receipt remains readable even when the current Bot API configuration
      // or Telegram itself is unavailable. The durable ledger is owner-bound.
      if(!configured&&!draftId)return response(200,{available:false,reason:"telegram_not_configured"});
      let publication={};
      try{
        await deps.ledger.ready();
        if(draftId)publication=publicPublication(await deps.ledger.read({ownerId,kind,draftId}),deps.now());
      }catch{return response(200,{available:false,reason:"telegram_storage_unavailable"});}
      if(!configured||!c)return response(200,{available:false,reason:"telegram_not_configured",...publication});
      const checked=await safelyCheck(deps,c);
      if(!checked.ok)return response(200,{available:false,reason:checked.reason,...publication});
      return response(200,{available:true,destinationLabel:c.destinationLabel,destinationType:c.destinationType,verification:checked.verification,...publication});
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
        const checked=await safelyCheck(deps,c);if(!checked.ok)return failedCheck(checked.reason);
        return response(200,{ok:true,text:draft.text,destinationLabel:c.destinationLabel,destinationType:c.destinationType,...issue(c,key,draft,deps.now(),previous?.state==="rejected"?previous.attemptId:null)});
      }
      const confirmed=verify(b.confirmationToken,c,key,draft,now);
      if(!confirmed)return error(409,"telegram_confirmation_invalid");
      const denied=priorError(previous,now,confirmed.attemptId);if(denied)return denied;
      if(confirmed.retryOf!==(previous?.state==="rejected"?previous.attemptId:null))return error(409,"telegram_confirmation_invalid");
      const checked=await safelyCheck(deps,c);if(!checked.ok)return failedCheck(checked.reason);
      // The confirmation may have expired while Telegram was being checked.
      if(!verify(b.confirmationToken,c,key,draft,deps.now()))return error(409,"telegram_confirmation_invalid");
      // Different requests can observe the same ready draft. Only this atomic
      // storage claim decides which gets the right to transmit.
      if(!await deps.ledger.claim(key,confirmed.attemptId,deps.now(),confirmed.retryOf,confirmed.destinationDigest)){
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

// `getMe`, `getChat` and `getChatMember` have no send/publish side effects.
// IDs and provider descriptions never leave this server-only function.
export async function checkTelegramConnection(c:TelegramConfig,fetcher:typeof fetch=fetch):Promise<TelegramCheck>{
  const failure=(reason:TelegramCheckFailure):TelegramCheck=>({ok:false,reason});
  async function query(method:"getMe"|"getChat"|"getChatMember",body:object,denied:TelegramCheckFailure){
    try{
      const r=await fetcher("https://api.telegram.org/bot"+c.botToken+"/"+method,{
        method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(5_000),
        headers:{"content-type":"application/json"},body:JSON.stringify(body),
      });
      const data=await readBotResponse(r);
      if(r.ok&&data?.ok===true){const result=asObject(data.result);if(result)return {result};}
      if([400,401,403,404].includes(r.status)&&data?.ok===false&&data.error_code===r.status)
        return {reason:(r.status===401?"telegram_auth_invalid":denied) as TelegramCheckFailure};
    }catch{/* No error text or token-bearing URLs are returned or logged. */}
    return {reason:"telegram_check_unavailable" as TelegramCheckFailure};
  }
  const bot=await query("getMe",{},"telegram_auth_invalid");
  if(!bot.result)return failure(bot.reason??"telegram_check_unavailable");
  if(bot.result.is_bot!==true||!Number.isSafeInteger(bot.result.id)||String(bot.result.id)!==c.botToken.split(":",1)[0])return failure("telegram_auth_invalid");
  const chat=await query("getChat",{chat_id:c.destinationId},"telegram_destination_unavailable");
  if(!chat.result)return failure(chat.reason??"telegram_check_unavailable");
  // The numeric -100… ranges overlap channels and supergroups. Never send
  // to a chat whose type/membership only gets checked after delivery.
  if(!Number.isSafeInteger(chat.result.id)||String(chat.result.id)!==c.destinationId||chat.result.type!==c.destinationType)return failure("telegram_destination_unavailable");
  if(c.destinationType==="private")return {ok:true,verification:"private_chat_verified"};
  const membership=await query("getChatMember",{chat_id:c.destinationId,user_id:bot.result.id},"telegram_permission_missing");
  if(!membership.result)return failure(membership.reason??"telegram_check_unavailable");
  const user=asObject(membership.result.user);
  if(!user||user.is_bot!==true||user.id!==bot.result.id)return failure("telegram_check_unavailable");
  if(membership.result.status!=="creator"&&!(membership.result.status==="administrator"&&membership.result.can_post_messages===true))
    return failure("telegram_permission_missing");
  return {ok:true,verification:"channel_posting_verified"};
}
async function readBotResponse(r:Response):Promise<Record<string,unknown>|undefined>{
  if(Number(r.headers.get("content-length"))>64_000||!r.body)return;
  const reader=r.body.getReader(), chunks:Uint8Array[]=[];let total=0;
  try{
    while(true){const next=await reader.read();if(next.done)break;total+=next.value.length;
      if(total>64_000){await reader.cancel().catch(()=>{});return;}chunks.push(next.value);}
    return asObject(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks,total))));
  }catch{return;}finally{reader.releaseLock();}
}

export async function deliverTelegram(c:TelegramConfig,text:string,fetcher:typeof fetch=fetch):Promise<Delivery>{
  // No redirect, parse mode, media, dynamic recipients, auto retries, or paid broadcast.
  try{
    const r=await fetcher("https://api.telegram.org/bot"+c.botToken+"/sendMessage",{
      method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10_000),
      headers:{"content-type":"application/json"},
      body:JSON.stringify({chat_id:c.destinationId,text,link_preview_options:{is_disabled:true},allow_paid_broadcast:false}),
    });
    const data=await readBotResponse(r);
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
