import {randomUUID,createHash} from "node:crypto";
import type {AuthedUser} from "./memory-server";
import {appendCreatorTurn,creatorChatCapability,creatorMessageLimit,isCreatorChatKind,type CreatorChatKind,type CreatorPublicationDraft,type CreatorThread,type CreatorMessage,type CreatorProposal,type CreatorActionResult,isCreatorDraftId} from "./creator-chat-contract.ts";
import {creatorDirectCommand,creatorGeneratedSendIntent,creatorStatusQuestion,decodeCreatorResponse} from "./creator-chat-intent.ts";
export class CreatorChatError extends Error{constructor(public status:number,message:string){super(message);}}
type LaneCapability=typeof creatorChatCapability[CreatorChatKind];
type Access={owner:string;user:AuthedUser;capabilities:readonly string[]};
export type CreatorChatDependencies={
 authorize:(request:Request,capability:LaneCapability)=>Promise<Access>;
 thread:(owner:string,kind:CreatorChatKind,capabilities:readonly string[])=>Promise<CreatorThread>;
 commit:(owner:string,previous:CreatorThread,next:CreatorThread)=>Promise<boolean>;
 saveDraft:(owner:string,kind:"idea"|"post",text:string)=>Promise<CreatorPublicationDraft>;
 generate:(kind:CreatorChatKind,user:AuthedUser,history:CreatorMessage[],request:Request)=>Promise<string>;
 execute?:(owner:string,kind:CreatorChatKind,proposal:CreatorProposal,request:Request,operationId:string)=>Promise<CreatorActionResult>;
 status?:(kind:CreatorChatKind,request:Request,source:string)=>Promise<string>;
 validate?:(kind:CreatorChatKind,proposal:CreatorProposal)=>boolean;
 recover?:(kind:CreatorChatKind,request:Request,operationId:string)=>Promise<CreatorActionResult|null>;

};
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"cache-control":"private,no-store","vary":"Authorization"}});
const validText=(v:unknown):v is string=>typeof v==="string"&&v.trim().length>0&&v.length<=creatorMessageLimit&&!/\x00/u.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const ru=(s:string)=>/[а-яё]/iu.test(s);
function laneHelp(kind:CreatorChatKind,text:string){
 return ru(text)?kind==="idea"?"Это чат личных сообщений владельцу IGseek. Напишите «Отправь: текст», чтобы отправить точное сообщение, или «Подготовь сообщение о…» для черновика.":kind==="post"?"Это чат публикаций в IGseek Developer Channel. Напишите «Опубликуй: текст» или «Опубликуй пост о…». Для черновика попросите подготовить пост.":"Это чат опросов и уведомлений при следующем входе. Укажите «Создай опрос: вопрос | вариант 1 | вариант 2» или «Опубликуй уведомление: текст».":kind==="idea"?"This workspace sends private messages to the verified IGseek owner. Use ‘Send: exact text’ to send, or ask to prepare a draft.":kind==="post"?"This workspace publishes to the IGseek Developer Channel. Use ‘Publish: exact text’ or ask to prepare a draft.":"This workspace publishes login surveys and notices. Use ‘Create poll: question | option 1 | option 2’ or ‘Publish notice: text’.";
}
function actionText(kind:CreatorChatKind,result:CreatorActionResult,source:string){
 const russian=ru(source);
 if(result.state==="sent")return russian?(kind==="idea"?"Личное сообщение отправлено владельцу IGseek в Telegram.":"Пост опубликован в IGseek Developer Channel."):kind==="idea"?"Private message sent to the IGseek owner.":"Post published to the IGseek Developer Channel.";
 if(result.state==="published")return russian?"Опубликовано. Пользователи увидят это при следующем входе.":"Published. Users will see it on their next sign-in.";
 if(result.state==="drafted")return russian?"Черновик сохранён, но публикация не подтверждена. Проверьте раздел опросов.":"Draft saved, but publication was not confirmed. Check the polls section.";
 if(result.state==="rejected")return russian?"Действие не выполнено. Проверьте доступ, подключение и фактический статус.":"The action did not complete. Check access, connection and actual status.";
 if(result.state==="pending")return russian?"Проверяю разрешения и выполнение команды. Повторно её не отправляйте.":"Checking access and executing the command. Do not retry it.";
 return russian?"Результат не подтверждён. Не повторяйте команду, пока не проверите фактическую доставку или публикацию.":"Outcome unconfirmed. Do not retry until you verify actual delivery or publication.";
}
// The operation remains bound to the authenticated owner, lane and client
// turn ID even after the bounded conversation history drops that turn.
function stableOperationId(owner:string,kind:CreatorChatKind,userId:string){
 const bytes=createHash("sha256").update(JSON.stringify(["igseek-creator-turn-v1",owner,kind,userId])).digest().subarray(0,16);
 bytes[6]=(bytes[6]&15)|80;bytes[8]=(bytes[8]&63)|128;
 const hex=bytes.toString("hex");return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
const onlyKeys=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(key=>keys.includes(key));
export function createCreatorChatHandler(deps:CreatorChatDependencies){
 return async function handler(request:Request):Promise<Response>{
  try{
   const method=request.method.toUpperCase();let body:Record<string,unknown>={};
   if(method==="GET"){const q=new URL(request.url).searchParams;if([...q.keys()].some(k=>k!=="kind")||q.getAll("kind").length!==1)throw new CreatorChatError(400,"Invalid conversation");body={kind:q.get("kind")};}
   else if(method==="POST"){
    if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json"||Number(request.headers.get("content-length")||0)>24000)throw new CreatorChatError(400,"Invalid request");
    const text=await request.text();if(text.length>24000)throw new CreatorChatError(400,"Invalid request");
    try{const parsed=JSON.parse(text);if(!object(parsed))throw Error();body=parsed;}catch{throw new CreatorChatError(400,"Invalid request");}
   }else return json({ok:false,error:"Method not allowed"},405);
   if(!isCreatorChatKind(body.kind))throw new CreatorChatError(400,"Invalid conversation");
   const kind=body.kind,capability=creatorChatCapability[kind],access=await deps.authorize(request,capability);
   if(method==="GET"){
    const thread=await deps.thread(access.owner,kind,access.capabilities);
    // Recover at most the latest uncertain operation on refresh. This is a
    // read of the existing durable receipt only; it never re-executes.
    const pending=thread.messages.findLast(m=>m.role==="assistant"&&m.action&&(m.action.state==="pending"||m.action.state==="unconfirmed"));
    if(pending?.action&&deps.recover){
     const result=await deps.recover(kind,request,pending.action.operationId).catch(()=>null);
     if(result){const source=thread.messages[thread.messages.indexOf(pending)-1]?.content??"";
      const final={...pending,content:actionText(kind,result,source),action:{kind,operationId:pending.action.operationId,...result}};
      // Do not change the stored revision if this request still sees the same uncertain state.
      if(final.content!==pending.content||final.action.state!==pending.action.state){
       const updated={...thread,revision:thread.revision+1,messages:thread.messages.map(m=>m.id===pending.id?final:m)};
       if(await deps.commit(access.owner,thread,updated))return json({ok:true,thread:updated});
      }
     }
    }
    return json({ok:true,thread});
   }
   if(body.action==="saveDraft"){
    if((kind!=="idea"&&kind!=="post")||!onlyKeys(body,["action","kind","text"])||!validText(body.text))throw new CreatorChatError(400,"Invalid draft");
    return json({ok:true,draft:await deps.saveDraft(access.owner,kind,body.text.trim())});
   }
   if(body.action!=="send"||!onlyKeys(body,["action","kind","revision","text","requestId"])||!validText(body.text)||typeof body.revision!=="number"||!Number.isSafeInteger(body.revision)||body.revision<0||(body.requestId!==undefined&&!isCreatorDraftId(body.requestId)))throw new CreatorChatError(400,"Invalid message");
   const previous=await deps.thread(access.owner,kind,access.capabilities),source=body.text.trim();
   const existing=body.requestId?previous.messages.find(m=>m.id===body.requestId&&m.role==="user"):undefined;
   if(existing){if(existing.content!==source)throw new CreatorChatError(409,"Refresh conversation");return json({ok:true,thread:previous});}
   if(previous.revision!==body.revision)throw new CreatorChatError(409,"Refresh conversation");
   const user:CreatorMessage={id:typeof body.requestId==="string"?body.requestId:randomUUID(),role:"user",content:source};
   const literal=creatorDirectCommand(kind,source),generateAndSend=!literal&&creatorGeneratedSendIntent(kind,source);
   let proposal:CreatorProposal|null=literal,reply="";
   if(!literal){
    if(creatorStatusQuestion(source))reply=deps.status?await deps.status(kind,request,source).catch(()=>laneHelp(kind,source)):laneHelp(kind,source);
    else{const answer=await deps.generate(kind,access.user,[...previous.messages.slice(-12),user],request);const decoded=decodeCreatorResponse(kind,answer);proposal=decoded?.proposal??null;reply=proposal?(ru(source)?"Черновик готов. Ничего ещё не отправлено.":"Draft ready. Nothing has been sent yet."):decoded?.reply??laneHelp(kind,source);}
   }
   if(proposal&&deps.validate&&!deps.validate(kind,proposal)){proposal=null;reply=laneHelp(kind,source);}
   // The original current user's exact command (never the model or history)
   // is the only direct-action authority. Proposal-only turns only edit text.
   const direct=!!proposal&&!!deps.execute&&(!!literal||generateAndSend);
   request.signal.throwIfAborted();
   const current=await deps.authorize(request,capability);
   if(current.owner!==access.owner)throw new CreatorChatError(403,"Unavailable");
   const operationId=stableOperationId(access.owner,kind,user.id);
   const assistant:CreatorMessage=direct?{id:operationId,role:"assistant",content:actionText(kind,{state:"pending"},source),action:{kind,operationId,state:"pending"}}:
    {id:operationId,role:"assistant",content:reply||laneHelp(kind,source),...(proposal?{proposal}:{})};
   const next=appendCreatorTurn(previous,user,assistant);
   // Reserve the user's command durably before any external effect. If a
   // concurrent request already advanced the revision, it alone can execute.
   if(!await deps.commit(access.owner,previous,next))throw new CreatorChatError(409,"Refresh conversation");
   if(!direct||!proposal||!deps.execute)return json({ok:true,thread:next});
   let result:CreatorActionResult={state:"unconfirmed"};
   try{
    request.signal.throwIfAborted();const authorized=await deps.authorize(request,capability);
    if(authorized.owner!==access.owner||(kind==="idea"&&!authorized.capabilities.includes("creator:posts")))result={state:"rejected"};
    else result=await deps.execute(access.owner,kind,proposal,request,operationId);
   }catch{/* A lost receipt or aborted connection after execution must never trigger a retry. */}
   const final:CreatorMessage={...assistant,content:actionText(kind,result,source),action:{kind,operationId,...result}};
   // Other devices can append a turn. Retry only persisting the receipt, never
   // executing the action again. If storage is unavailable, the pending turn
   // remains as a durable no-retry marker.
   let latest=next;
   for(let i=0;i<3;i++){
    const updated={...latest,revision:latest.revision+1,messages:latest.messages.map(m=>m.id===operationId?final:m)};
    try{if(await deps.commit(access.owner,latest,updated))return json({ok:true,thread:updated});latest=await deps.thread(access.owner,kind,access.capabilities);}catch{break;}
    if(!latest.messages.some(m=>m.id===operationId))break;
   }
   return json({ok:true,thread:next});
  }catch(error){const status=error instanceof CreatorChatError?error.status:503;return json({ok:false,error:status===409?"Refresh conversation":status===400?"Invalid request":status===401?"Sign in required":status===403?"Unavailable":status===502?"Draft response unavailable":"Service temporarily unavailable"},status);}
 };
}
