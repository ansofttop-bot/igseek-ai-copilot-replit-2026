// Owner command center: finite server-defined grammar and real owner handlers.
// Never run code/tools, infer side effects from model text or accept a custom URL.
import {requireOwner,ownerJson,ownerError,OwnerAccessError} from "./owner-access";
import {handleOwnerOperations} from "./owner-operations";
import {handleOwnerAccessManagement} from "./owner-management";
import {handleOwnerCommunity} from "./owner-community";
import {handleOwnerOrigin} from "./owner-origin";
import {handleOwnerCommandTelegram,ownerTelegramText} from "./owner-command-telegram";
import {parseOwnerOperationsSettings,validOwnerOperationsRevision} from "./owner-operations-contract";
import {readJson} from "./isolated-text-http";

type Handler=(request:Request)=>Promise<Response>;
type Section="operations"|"access"|"community"|"origin"|"telegram";
type Command={id:string;section:Section;mode:"read"|"settings"|"broadcast"|"access"|"telegram";uid?:string;change?:Record<string,unknown>;text?:string;audience?:"all"|"free"|"pro"|"ultra"};
const ops=[
 {id:"status",label:"Статус проекта",description:"Фактические данные работающего сервера и деплоя"},
 {id:"analytics",label:"Аналитика",description:"Доступные проверенные агрегаты, без вымышленных показателей"},
 {id:"access",label:"Аккаунты и доступ",description:"Список доступных аккаунтов; access <UID> — точная проверка"},
 {id:"operations",label:"Эксплуатация",description:"Настройки релиза, обслуживания и модели"},
 {id:"decisions",label:"Решения",description:"Реальные предложения, решения и их статусы"},
 {id:"notifications",label:"Уведомления",description:"История подготовленных/подтверждённых уведомлений"},
 {id:"telegram",label:"Статус Telegram",description:"Фактическая проверка доступа бота к Developer Channel"},
 {id:"telegram:post: <текст>",label:"Пост в Telegram",description:"Точный текст в IGseek Developer Channel после подтверждения"},
 {id:"origin",label:"IGseek Origin",description:"Публичный профиль и подтверждённая история релизов"},
 {id:"maintenance:on",label:"Включить техработы",description:"Предпросмотр изменения; нужно подтверждение"},
 {id:"maintenance:off",label:"Выключить техработы",description:"Предпросмотр изменения; нужно подтверждение"},
 {id:"pause:on",label:"Приостановить сервис",description:"Предпросмотр изменения; нужно подтверждение"},
 {id:"pause:off",label:"Возобновить сервис",description:"Предпросмотр изменения; нужно подтверждение"},
 {id:"restore",label:"Восстановить настройки",description:"Предпросмотр сохранённых прежних настроек"},
 {id:"notify:all: <текст>",label:"Уведомить всех",description:"Точный текст и аудитория; обязательно подтвердить"},
 {id:"grant:ultra <UID> <дни>",label:"Выдать Ultra",description:"Указанный зарегистрированный аккаунт и срок; обязательно подтвердить"},
] as const;
const aliases:Record<string,string>={"статус":"status","статус проекта":"status","здоровье":"status","релиз":"operations","release":"operations","release status":"operations","аналитика":"analytics","метрики":"analytics","статистика":"analytics","доступ":"access","доступы":"access","аккаунты":"access","эксплуатация":"operations","настройки":"operations","решения":"decisions","уведомления":"notifications","профиль origin":"origin","включи техработы":"maintenance:on","включить техработы":"maintenance:on","выключи техработы":"maintenance:off","выключить техработы":"maintenance:off","приостанови сервис":"pause:on","возобнови сервис":"pause:off","восстанови настройки":"restore","maintenance on":"maintenance:on","maintenance off":"maintenance:off","pause on":"pause:on","pause off":"pause:off"};
const invalid=()=>new OwnerAccessError(400,"owner_command_invalid");
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const uidPattern=/^[A-Za-z0-9_-]{1,128}$/;
const textSafe=(x:unknown,max:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=max&&!/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(x);
const readMap:Record<string,Section>={telegram:"telegram",status:"operations",operations:"operations",access:"access",analytics:"community",decisions:"community",notifications:"community",origin:"origin"};
const settingsIds=["maintenance:on","maintenance:off","pause:on","pause:off","restore"];
export function parseOwnerCommand(raw:unknown):Command|null{
 if(typeof raw!=="string"||raw.length>4100)return null;
 const literalPost=raw.trim().match(/^(?:telegram:post:|опубликуй\s+в\s+telegram:)\s*([\s\S]+)$/iu);
 if(literalPost){const text=ownerTelegramText(literalPost[1]);return text?{id:"telegram.post",section:"telegram",mode:"telegram",text}:null;}
 if(!textSafe(raw,900))return null;const t=raw.trim(),normalized=t.toLowerCase(),id=aliases[normalized]??normalized;
 if(Object.hasOwn(readMap,id))return {id,section:readMap[id],mode:"read"};
 if(id==="telegram status"||id==="статус telegram")return {id:"telegram",section:"telegram",mode:"read"};
 if(settingsIds.includes(id))return {id,section:"operations",mode:"settings"};
 const account=t.match(/^(?:access|доступ)\s+([A-Za-z0-9_-]{1,128})$/iu);if(account&&uidPattern.test(account[1]))return {id:"access.account",section:"access",mode:"read",uid:account[1]};
 const grant=t.match(/^(?:grant:(pro|ultra)\s+([A-Za-z0-9_-]{1,128})\s+([1-9]\d{0,4})|выдай\s+(pro|ultra)\s+([A-Za-z0-9_-]{1,128})\s+на\s+([1-9]\d{0,4})\s+(?:день|дня|дней))$/iu);
 if(grant){const plan=(grant[1]??grant[4]).toLowerCase(),uid=grant[2]??grant[5],durationDays=Number(grant[3]??grant[6]);if(durationDays>36500)return null;
  return {id:"access.subscription",section:"access",mode:"access",uid,change:{type:"subscription",plan,durationDays}};}
 const revoke=t.match(/^revoke:(cofounder|subscription)\s+([A-Za-z0-9_-]{1,128})$/iu);
 if(revoke)return {id:"access.revoke",section:"access",mode:"access",uid:revoke[2],change:{type:revoke[1].toLowerCase()==="cofounder"?"revoke":"revoke_subscription"}};
 const notify=t.match(/^notify:(all|free|pro|ultra):\s*(.+)$/iu)??t.match(/^уведомление\s+(всем|free|pro|ultra):\s*(.+)$/iu);
 if(notify){const audience=(notify[1].toLowerCase()==="всем"?"all":notify[1].toLowerCase()) as Command["audience"],text=notify[2].trim();if(!textSafe(text,280))return null;
  return {id:"community.broadcast",section:"community",mode:"broadcast",audience,text};}
 return null;
}
function equalJson(a:unknown,b:unknown){return JSON.stringify(a)===JSON.stringify(b);}
// Token read is only for command/payload consistency. The access handler
// independently authenticates its signature, owner, TTL and durable claim.
function tokenMatches(token:unknown,cmd:Command){
 if(typeof token!=="string"||token.length>8192||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(token))return false;
 try{const fields=JSON.parse(Buffer.from(token.split(".")[0],"base64url").toString("utf8"));return fields.uid===cmd.uid&&equalJson(fields.change,cmd.change);}catch{return false;}
}
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
function shapeRead(cmd:Command,body:Record<string,unknown>){
 if(cmd.id==="analytics")return {metrics:body.metrics??null};
 if(cmd.id==="decisions")return {decisions:body.decisions??null};
 if(cmd.id==="notifications")return {broadcasts:body.broadcasts??body.notifications??null};
 return body;
}
export function makeOwnerCommandHandler(handlers:Record<Section,Handler>){
 async function invoke(request:Request,section:Section,body?:Record<string,unknown>,uid?:string){
  const url=new URL("/api/owner",request.url);url.searchParams.set("section",section);if(uid)url.searchParams.set("uid",uid);
  const headers=new Headers({authorization:request.headers.get("authorization")??""});if(body)headers.set("content-type","application/json");
  request.signal.throwIfAborted();
  const response=await handlers[section](new Request(url,{method:body?"POST":"GET",headers,signal:request.signal,...(body?{body:JSON.stringify(body)}:{})}));
  const result=await readJson(response,2_000_000,request.signal);if(!object(result))throw new OwnerAccessError(503,"owner_command_result_unavailable");
  return {status:response.status,body:result};
 }
 return async function handle(request:Request){
  try{
   await requireOwner(request);
   if(request.method==="GET")return ownerJson({ok:true,operations:ops});
   if(request.method!=="POST")return ownerJson({ok:false,code:"method_not_allowed"},405);
   if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||""))throw invalid();
   const input=await readJson(request,16_384,request.signal).catch(()=>null);if(!object(input))throw invalid();
   const cmd=parseOwnerCommand(input.command),run=input.action==="run",confirm=input.action==="confirm";
   if(!cmd||!run&&!confirm||run&&!only(input,["action","command"])||confirm&&input.confirm!==true)throw invalid();
   const wrap=(r:{status:number;body:Record<string,unknown>},kind:"read"|"preview"|"result",confirmation?:Record<string,unknown>)=>{
    // Only actual successful, declared downstream responses are represented as
    // success. Never synthesize a receipt from a requested operation or model.
    if(r.status<200||r.status>=300||r.body.ok!==true)return ownerJson({ok:false,code:typeof r.body.code==="string"?r.body.code:"owner_command_operation_failed",state:r.body.state??null},r.status>=400?r.status:503);
    return ownerJson({ok:true,kind,operation:cmd.id,section:cmd.section,result:kind==="read"?shapeRead(cmd,r.body):r.body,...(confirmation?{confirmation}:{})});
   };
   if(cmd.mode==="read"){
    if(!run)throw invalid();return wrap(await invoke(request,cmd.section,undefined,cmd.uid),"read");
   }
   if(cmd.mode==="telegram"){
    if(run){const r=await invoke(request,"telegram",{action:"preview",text:cmd.text}),p=r.body.preview;
     if(r.status>=200&&r.status<300&&r.body.ok===true&&(!object(p)||p.text!==cmd.text||p.destinationType!=="channel"||!uuid(r.body.actionId)||typeof p.expectedRevision!=="string"||typeof r.body.expiresAt!=="string"))throw new OwnerAccessError(503,"owner_command_preview_unavailable");
     return wrap(r,"preview",object(p)?{actionId:r.body.actionId,expectedRevision:p.expectedRevision,expiresAt:r.body.expiresAt}:undefined);}
    if(!only(input,["action","command","actionId","expectedRevision","confirm"])||!uuid(input.actionId)||typeof input.expectedRevision!=="string")throw invalid();
    return wrap(await invoke(request,"telegram",{action:"confirm",text:cmd.text,actionId:input.actionId,expectedRevision:input.expectedRevision,confirm:true}),"result");
   }
   if(cmd.mode==="access"){
    if(run){const r=await invoke(request,"access",{section:"access",action:"preview",uid:cmd.uid,change:cmd.change});
     if(r.status>=200&&r.status<300&&r.body.ok===true&&(!tokenMatches(r.body.confirmationToken,cmd)||typeof r.body.expiresAt!=="string"))throw new OwnerAccessError(503,"owner_command_preview_unavailable");
     return wrap(r,"preview",{confirmationToken:r.body.confirmationToken,expiresAt:r.body.expiresAt,actionId:r.body.actionId});}
    if(!only(input,["action","command","confirmationToken","confirm"])||!tokenMatches(input.confirmationToken,cmd))throw invalid();
    return wrap(await invoke(request,"access",{section:"access",action:"confirm",confirmationToken:input.confirmationToken}),"result");
   }
   if(cmd.mode==="broadcast"){
    if(run){const r=await invoke(request,"community",{action:"previewBroadcast",audience:cmd.audience,text:cmd.text}),p=r.body.preview;
     if(r.status>=200&&r.status<300&&r.body.ok===true&&(!object(p)||!uuid(p.actionId)||p.audience!==cmd.audience||p.text!==cmd.text||typeof p.revision!=="string"))throw new OwnerAccessError(503,"owner_command_preview_unavailable");
     return wrap(r,"preview",object(p)?{actionId:p.actionId,expectedRevision:p.revision,expiresAt:p.expiresAt,count:p.count}:undefined);}
    if(!only(input,["action","command","actionId","expectedRevision","count","confirm"])||!uuid(input.actionId)||typeof input.expectedRevision!=="string"||!(input.count===null||typeof input.count==="number"&&Number.isSafeInteger(input.count)&&input.count>=0))throw invalid();
    return wrap(await invoke(request,"community",{action:"confirmBroadcast",actionId:input.actionId,revision:input.expectedRevision,audience:cmd.audience,text:cmd.text,count:input.count,confirm:true}),"result");
   }
   // Settings commands are deliberately narrow presets. Resolve current config
   // before preview; confirmation cannot silently apply a stale configuration.
   const current=await invoke(request,"operations");
   if(current.status!==200||current.body.ok!==true||current.body.available!==true||!validOwnerOperationsRevision(current.body.revision))throw new OwnerAccessError(503,"owner_operations_unavailable");
   const revision=current.body.revision,settings=parseOwnerOperationsSettings(current.body.settings);
   if(!settings)throw new OwnerAccessError(503,"owner_operations_unavailable");
   const operation=cmd.id==="restore"?"restore":"configure";
   const desired=operation==="configure"?{...settings,...(cmd.id.startsWith("maintenance:")?{maintenance:cmd.id.endsWith(":on")}:{paused:cmd.id.endsWith(":on")})}:undefined;
   if(run){const r=await invoke(request,"operations",{action:"preview",operation,expectedRevision:revision,...(desired?{settings:desired}:{})});
    const p=r.body.preview;
    if(r.status>=200&&r.status<300&&r.body.ok===true&&(!object(p)||p.operation!==operation||p.expectedRevision!==revision||!uuid(r.body.actionId)||typeof r.body.expiresAt!=="string"))throw new OwnerAccessError(503,"owner_command_preview_unavailable");
    return wrap(r,"preview",{actionId:r.body.actionId,expectedRevision:revision,expiresAt:r.body.expiresAt});}
   if(!only(input,["action","command","actionId","expectedRevision","confirm"])||!uuid(input.actionId)||!validOwnerOperationsRevision(input.expectedRevision))throw invalid();
   if(input.expectedRevision!==revision)throw new OwnerAccessError(409,"owner_revision_conflict");
   return wrap(await invoke(request,"operations",{action:operation,expectedRevision:revision,actionId:input.actionId,confirm:true,...(desired?{settings:desired}:{})}),"result");
  }catch(e){return ownerError(e);}
 };
}
export const handleOwnerCommand=makeOwnerCommandHandler({operations:handleOwnerOperations,access:handleOwnerAccessManagement,community:handleOwnerCommunity,origin:handleOwnerOrigin,telegram:handleOwnerCommandTelegram});
