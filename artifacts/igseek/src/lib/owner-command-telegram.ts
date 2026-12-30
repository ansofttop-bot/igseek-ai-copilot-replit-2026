// Server-only owner Telegram workflow. Owner authority is separate from
// cofounder membership; recipient and transport remain the configured bot.
import {createHash,randomUUID} from "node:crypto";
import {requireOwner,ownerJson,ownerError,OwnerAccessError} from "./owner-access";
import {prepareOwnerAction,claimOwnerAction,finishOwnerAction} from "./owner-store";
import {telegramConfig,checkTelegramConnection,deliverTelegram,type Delivery,type TelegramConfig,type PublicationKey} from "./creator-telegram-core";
import {creatorTelegramLedger} from "./creator-telegram-ledger";
import {readJson} from "./isolated-text-http";
const label="IGseek Developer Channel",kind="command.telegram.post";
const invalid=()=>new OwnerAccessError(400,"owner_telegram_invalid");
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
export function ownerTelegramText(x:unknown):string|null{
 return typeof x==="string"&&x.trim().length>0&&x.length<=4000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x)?x.trim():null;
}
function configuration(){const c=telegramConfig("post");return c?.destinationType==="channel"&&c.destinationId==="-1004077721895"?c:null;}
function destinationHash(c:TelegramConfig){return createHash("sha256").update(JSON.stringify([c.destinationType,c.destinationId,c.destinationLabel,c.botToken.split(":",1)[0]])).digest("hex");}
function publicReceipt(record:Awaited<ReturnType<typeof creatorTelegramLedger.read>>,hash:string){
 if(!record||record.destinationHash!==hash)return null;
 if(record.state==="sent"&&Number.isSafeInteger(record.messageId)&&Number(record.messageId)>0&&typeof record.publishedAt==="string"&&Number.isFinite(Date.parse(record.publishedAt)))return {messageId:record.messageId,publishedAt:record.publishedAt};
 return null;
}
export async function handleOwnerCommandTelegram(request:Request){
 try{
  const {uid}=await requireOwner(request);
  const config=configuration();
  if(request.method==="GET"){
   if(!config)return ownerJson({ok:true,available:false,reason:"telegram_not_configured",destinationLabel:label});
   try{await creatorTelegramLedger.ready();}catch{return ownerJson({ok:true,available:false,reason:"telegram_storage_unavailable",destinationLabel:label});}
   const check=await checkTelegramConnection(config);
   return ownerJson({ok:true,available:check.ok,destinationLabel:label,...(check.ok?{verification:check.verification}:{reason:check.reason})});
  }
  if(request.method!=="POST"||!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))throw invalid();
  const input=await readJson(request,12_000,request.signal).catch(()=>null);if(!object(input))throw invalid();
  const preview=input.action==="preview",confirm=input.action==="confirm",text=ownerTelegramText(input.text);
  if(!text||!preview&&!confirm||Object.keys(input).some(k=>!(preview?["action","text"]:["action","text","expectedRevision","actionId","confirm"]).includes(k)))throw invalid();
  if(!config)throw new OwnerAccessError(503,"telegram_not_configured");
  const hash=destinationHash(config),payload={text,destinationHash:hash};
  await creatorTelegramLedger.ready();
  if(preview){const checked=await checkTelegramConnection(config);if(!checked.ok)throw new OwnerAccessError(503,checked.reason);
   const review=await prepareOwnerAction(uid,{kind,revision:hash,payload});return ownerJson({ok:true,...review,preview:{text,destinationLabel:label,destinationType:"channel",expectedRevision:hash}});}
  if(input.expectedRevision!==hash||!uuid(input.actionId)||input.confirm!==true)throw invalid();
  const actionId=input.actionId,key:PublicationKey={ownerId:uid,kind:"post",draftId:actionId};
  request.signal.throwIfAborted();
  const action=await claimOwnerAction(uid,{actionId,kind,revision:hash,payload});
  if(action.state!=="claimed"){
   const receipt=action.state!=="rejected"?publicReceipt(await creatorTelegramLedger.read(key),hash):null;if(receipt)return ownerJson({ok:true,state:"succeeded",destinationLabel:label,...receipt});
   return ownerJson({ok:false,state:action.state,code:"owner_telegram_prior_outcome"},409);
  }
  let outcome:"succeeded"|"rejected"|"unconfirmed"="unconfirmed";
  try{
   const prior=await creatorTelegramLedger.read(key);
   if(prior){const receipt=publicReceipt(prior,hash);if(receipt){outcome="succeeded";return ownerJson({ok:true,state:outcome,destinationLabel:label,...receipt});}return ownerJson({ok:false,state:outcome,code:"owner_telegram_prior_outcome"},409);}
   // Recheck exact live destination/type and permission only after a real
   // owner confirmation. No claim may send to a mismatched group or bot.
   const checked=await checkTelegramConnection(config);if(!checked.ok){outcome="rejected";return ownerJson({ok:false,state:outcome,code:checked.reason},503);}
   request.signal.throwIfAborted();await requireOwner(request);
   const attempt=randomUUID();if(!await creatorTelegramLedger.claim(key,attempt,Date.now(),null,hash))return ownerJson({ok:false,state:outcome,code:"owner_telegram_prior_outcome"},409);
   let delivery:Delivery={state:"unconfirmed"};try{delivery=await deliverTelegram(config,text);}catch{/* unknown; never retry */}
   try{await creatorTelegramLedger.finish(key,attempt,delivery,hash);}catch{return ownerJson({ok:false,state:outcome,code:"telegram_outcome_unconfirmed"},502);}
   if(delivery.state==="sent"){outcome="succeeded";return ownerJson({ok:true,state:outcome,destinationLabel:label,messageId:delivery.messageId,publishedAt:delivery.publishedAt});}
   outcome=delivery.state;return ownerJson({ok:false,state:outcome,code:outcome==="rejected"?"telegram_rejected":"telegram_outcome_unconfirmed"},outcome==="rejected"?422:502);
  }finally{try{await finishOwnerAction(uid,actionId,outcome);}catch{/* Receipt ledger is authoritative and retries never send again. */}}
 }catch(e){return ownerError(e);}
}
