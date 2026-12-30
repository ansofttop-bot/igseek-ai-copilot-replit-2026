// Reuse existing authenticated server endpoints. The only caller is the
// creator chat handler after a verified user command wins its durable CAS.
import type {CreatorChatKind,CreatorProposal,CreatorActionResult} from "./creator-chat-contract";
import {saveDraft} from "./creator-chats-server";
import {handleCreatorTelegram} from "./creator-telegram-server";
import {handleCreatorPollRequest} from "./creator-polls-server";
import {checkContent} from "./content-filters";
import {isChinaSensitive} from "./sensitive-topics";
type Handler=(request:Request)=>Promise<Response>;
const call=async(handler:Handler,request:Request,path:string,body?:object)=>{
 const headers=new Headers({authorization:request.headers.get("authorization")??""});if(body)headers.set("content-type","application/json");
 const response=await handler(new Request(new URL(path,request.url),{method:body?"POST":"GET",headers,signal:request.signal,...(body?{body:JSON.stringify(body)}:{})}));
 return {status:response.status,body:await response.json() as Record<string,any>};
};
function readTelegramReceipt(result:{status:number;body:Record<string,any>}):CreatorActionResult|null{
 if(result.status!==200)return null;
 const p=result.body.publication;
 if(!p)return null;
 if(p.state==="sent"&&Number.isSafeInteger(p.messageId)&&p.messageId>0&&typeof p.publishedAt==="string"&&Number.isFinite(Date.parse(p.publishedAt)))return {state:"sent",messageId:p.messageId};
 if(p.state==="rejected")return {state:"rejected"};
 return {state:"unconfirmed"};
}
export const makeCreatorChatActions=(deps:{telegram:Handler;polls:Handler;draft:typeof saveDraft})=>({
 validate(_kind:CreatorChatKind,proposal:CreatorProposal){return !(proposal.type==="telegram"?[proposal.text]:[proposal.title,...proposal.options]).some(x=>checkContent(x).blocked||isChinaSensitive(x));},
 async status(kind:CreatorChatKind,request:Request,source=""){
  const ru=/[а-яё]/iu.test(source);
  if(kind==="poll"){
   const result=await call(deps.polls,request,"/api/creator/polls");const ok=result.status===200&&result.body.ok===true;
   return ru?ok?"Работает. Могу создать опрос или уведомление для пользователей при следующем входе. Укажите вопрос и варианты (через |), или точный текст уведомления.":"Чат доступен, но сохранение и публикация опросов сейчас недоступны.":ok?"Working. I can publish a login survey (question and choices separated by |) or an exact announcement.":"The chat is available, but polling storage is currently unavailable.";
  }
  const result=await call(deps.telegram,request,"/api/creator/telegram?kind="+kind);
  const verified=result.status===200&&result.body.available===true&&result.body.verification===(kind==="post"?"channel_posting_verified":"private_chat_verified");
  if(kind==="post")return ru?verified?"Работает. Бот может публиковать в IGseek Developer Channel. Напишите «Опубликуй: текст» или явно попросите написать и опубликовать пост.":"Чат работает, но подключение или право публикации в канале сейчас не подтверждено.":verified?"Working. The bot has verified posting permission in the Developer Channel.":"The chat works, but channel publishing has not been verified.";
  return ru?verified?"Работает. Доступ к личному чату владельца подтверждён; фактическая доставка подтверждается после отправки. Напишите «Отправь: текст».":"Чат работает, но отправка владельцу сейчас недоступна.":verified?"Working. The owner's private chat is verified; delivery is confirmed only after sending.":"The chat works, but private delivery is currently unavailable.";
 },
 async recover(kind:CreatorChatKind,request:Request,operationId:string):Promise<CreatorActionResult|null>{
  if(kind!=="poll")return readTelegramReceipt(await call(deps.telegram,request,"/api/creator/telegram?kind="+kind+"&draftId="+operationId));
  const result=await call(deps.polls,request,"/api/creator/polls?id="+operationId);
  if(result.status!==200||result.body.ok!==true||result.body.poll?.id!==operationId)return null;
  if(result.body.poll.status==="published")return {state:"published",pollId:operationId};
  if(result.body.poll.status==="draft")return {state:"drafted",pollId:operationId};
  return {state:"unconfirmed",pollId:operationId};
 },
 async execute(owner:string,kind:CreatorChatKind,proposal:CreatorProposal,request:Request,operationId:string):Promise<CreatorActionResult>{
  request.signal.throwIfAborted();
  if(proposal.type==="telegram"&&kind!=="poll"&&kind===proposal.kind){
   const draft=await deps.draft(owner,kind,proposal.text,operationId);
   if(draft.id!==operationId||draft.kind!==kind||draft.text!==proposal.text)return {state:"rejected"};
   // An action can age out of the thread; the durable Telegram receipt cannot.
   // Even a rejected prior attempt is not automatically repeated by chat replay.
   const prior=await call(deps.telegram,request,"/api/creator/telegram?kind="+kind+"&draftId="+draft.id);
   const receipt=readTelegramReceipt(prior);if(receipt)return receipt;
   if(draft.existing)return {state:"unconfirmed"};
   if(prior.status!==200||prior.body.available!==true)return {state:"rejected"};
   const preview=await call(deps.telegram,request,"/api/creator/telegram",{action:"preview",kind,draftId:draft.id});
   if(["telegram_already_published","telegram_publication_busy","telegram_outcome_unconfirmed"].includes(preview.body.code))return readTelegramReceipt(await call(deps.telegram,request,"/api/creator/telegram?kind="+kind+"&draftId="+draft.id))??{state:"unconfirmed"};
   if(preview.status!==200||preview.body.ok!==true||preview.body.text!==proposal.text||preview.body.destinationType!==(kind==="idea"?"private":"channel")||(typeof preview.body.confirmationToken!=="string"||!preview.body.confirmationToken.trim())||typeof preview.body.destinationLabel!=="string"||!preview.body.destinationLabel.trim()||typeof preview.body.expiresAt!=="string"||!(Date.parse(preview.body.expiresAt)>Date.now()))return {state:"rejected"};
   request.signal.throwIfAborted();
   const sent=await call(deps.telegram,request,"/api/creator/telegram",{action:"publish",kind,draftId:draft.id,confirm:true,confirmationToken:preview.body.confirmationToken});
   if(sent.status===200&&sent.body.ok===true&&sent.body.destinationType===preview.body.destinationType&&sent.body.destinationLabel===preview.body.destinationLabel&&Number.isSafeInteger(sent.body.messageId)&&sent.body.messageId>0&&typeof sent.body.publishedAt==="string"&&Number.isFinite(Date.parse(sent.body.publishedAt)))return {state:"sent",messageId:sent.body.messageId};
   const code=sent.body.code;
   if(["telegram_rejected","telegram_auth_invalid","telegram_destination_unavailable","telegram_permission_missing","telegram_check_unavailable","telegram_confirmation_invalid","creator_forbidden","creator_auth_required","telegram_not_configured"].includes(code))return {state:"rejected"};
   return {state:"unconfirmed"};
  }
  if(proposal.type==="poll"&&kind==="poll"){
   const expected={title:proposal.title,options:proposal.options,kind:proposal.kind,delivery:proposal.delivery};
   const matches=(p:any)=>p?.id===operationId&&p.title===expected.title&&p.kind===expected.kind&&(p.delivery??"optional")===expected.delivery&&JSON.stringify(p.options)===JSON.stringify(expected.options);
   const prior=await call(deps.polls,request,"/api/creator/polls?id="+operationId);
   if(prior.status===200&&prior.body.ok===true){
    if(!matches(prior.body.poll))return {state:"unconfirmed"};
    return prior.body.poll.status==="published"?{state:"published",pollId:operationId}:prior.body.poll.status==="draft"?{state:"drafted",pollId:operationId}:{state:"unconfirmed",pollId:operationId};
   }
   if(prior.status!==404||prior.body.code!=="poll_not_found")return {state:"rejected"};
   const result=await call(deps.polls,request,"/api/creator/polls",{action:"draft",requestId:operationId,...expected});
   if(result.status!==200||result.body.ok!==true||!matches(result.body.poll)||result.body.poll?.status!=="draft")return {state:"rejected"};
   request.signal.throwIfAborted();
   const publish=await call(deps.polls,request,"/api/creator/polls",{action:"publish",id:operationId,confirmed:true,expected});
   if(publish.status===200&&publish.body.ok===true&&matches(publish.body.poll)&&publish.body.poll?.status==="published")return {state:"published",pollId:operationId};
   return publish.status>=500?{state:"unconfirmed",pollId:operationId}:{state:"drafted",pollId:operationId};
  }
  return {state:"rejected"};
 }
});
export const creatorChatActions=makeCreatorChatActions({telegram:handleCreatorTelegram,polls:handleCreatorPollRequest,draft:saveDraft});
