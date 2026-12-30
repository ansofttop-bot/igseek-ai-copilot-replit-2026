import {useEffect,useRef,useState} from "react";
import {auth,onAuthStateChanged} from "@/lib/firebase";
import {useLang,type LangCode} from "@/lib/i18n";
import {CreatorTelegram,TelegramConnectionStatus} from "./CreatorTelegram";
import {isCurrentCreatorOwner} from "./creator-request";
import {readWorkflowAction,readWorkflowProposal,workflowCopy,workflowRecord,type WorkflowPollDraft,type WorkflowAction} from "./creator-workflow-ui";
import {telegramStatusCopy} from "./creator-telegram-state";
import {creatorChatCapability,creatorChatKinds,isCreatorDraftId,type CreatorChatKind,type CreatorPublicationDraft,type CreatorThread} from "@/lib/creator-chat-contract";
import {Lightbulb,FilePenLine,ChartNoAxesColumn,Send,RefreshCw,Plus,Trash2} from "lucide-react";

type Props={initialKind?:CreatorChatKind;ownerId:string;verified:true;capabilities:readonly string[];onReviewTelegram?:(draft:{draftId:string;kind:"idea"|"post";expectedText:string})=>void};
const labels={
 ru:{idea:"Личное",post:"Канал",poll:"Опросы",need:"Доступ к кабинету не подтверждён.",load:"Загрузка…",error:"Не удалось выполнить действие. Проверьте подключение и повторите.",refresh:"Обновить",input:"Напишите сообщение…",send:"Отправить",ideaHint:"Подготовьте личное сообщение владельцу IGseek в Telegram. Перед отправкой проверьте текст и получателя.",postHint:"Обсудите новость и подготовьте точный текст поста. Публикация только после проверки.",pollHint:"Подготовьте опрос или уведомление. После публикации пользователи увидят его при следующем входе.",draft:"Черновик",use:"Использовать ответ",saveReview:"Сохранить и проверить",edit:"Редактировать черновик",reviewSaved:"Открыть проверку",newPoll:"Опросы и уведомления",question:"Вопрос",choice:"Выбор варианта",free:"Свободный ответ",option:"Вариант",add:"Добавить вариант",remove:"Удалить",save:"Сохранить черновик",draftStatus:"Черновик",activeStatus:"Опубликован",closedStatus:"Завершён",publish:"Опубликовать",close:"Завершить",confirm:"Подтвердить",cancel:"Отмена",publishCheck:"Проверьте точный вопрос и варианты. Опрос станет доступен пользователям IGseek.",closeCheck:"Завершить этот опрос? Новые ответы больше не будут приниматься.",results:"Результаты",available:"Результаты будут доступны после завершения опроса.",hidden:"Недостаточно данных для безопасного показа результатов.",voted:"Ответили",skipped:"Пропустили",stale:"Чат изменился на другом устройстве. Обновите его, затем повторите.",invalidPoll:"Введите вопрос и от 2 до 8 разных вариантов.",draftHint:"Это пока только черновик. Уточните текст перед проверкой и отправкой."},
 en:{idea:"Private",post:"Channel",poll:"Polls",need:"Cabinet access is not verified.",load:"Loading…",error:"Could not complete the action. Check the connection and retry.",refresh:"Refresh",input:"Write a message…",send:"Send",ideaHint:"Draft a private Telegram message to the owner. Review the recipient and text before sending.",postHint:"Discuss a news item and draft exact copy. Publishing requires review.",pollHint:"Discuss a question and answers. Creating, publishing and closing a poll are separate actions.",draft:"Draft",use:"Use reply",saveReview:"Save and review",edit:"Edit draft",reviewSaved:"Open review",newPoll:"Polls and announcements",question:"Question",choice:"Multiple choice",free:"Free text",option:"Option",add:"Add option",remove:"Remove",save:"Save draft",draftStatus:"Draft",activeStatus:"Published",closedStatus:"Closed",publish:"Publish",close:"Close",confirm:"Confirm",cancel:"Cancel",publishCheck:"Review the exact question and options. The poll will become available to IGseek users.",closeCheck:"Close this poll? New responses will no longer be accepted.",results:"Results",available:"Results will be available after closing the poll.",hidden:"Not enough data to safely display results.",voted:"Voted",skipped:"Skipped",stale:"The chat changed on another device. Refresh it before retrying.",invalidPoll:"Enter a question and 2–8 distinct options.",draftHint:"This is a draft only. Refine the text before reviewing and sending."},
};
type Labels=typeof labels.en;
const laneLabels:Partial<Record<LangCode,Partial<Labels>>>={
 es:{idea:"Privado",post:"Canal",poll:"Encuestas",need:"Acceso al espacio no verificado.",load:"Cargando…",error:"No se pudo completar la acción. Comprueba la conexión e inténtalo de nuevo.",refresh:"Actualizar",input:"Escribe un mensaje…",send:"Enviar",ideaHint:"Prepara un mensaje privado para el propietario. Comprueba el destinatario y el texto antes de enviar.",postHint:"Prepara el texto exacto de una publicación. Se requiere una revisión antes de publicar.",draft:"Borrador",use:"Usar respuesta",saveReview:"Guardar y revisar",reviewSaved:"Abrir revisión",newPoll:"Encuestas y avisos",question:"Pregunta",choice:"Opciones",free:"Respuesta libre",option:"Opción",add:"Añadir opción",remove:"Eliminar",save:"Guardar borrador",edit:"Editar borrador",draftStatus:"Borrador",activeStatus:"Publicado",closedStatus:"Cerrado",publish:"Publicar",close:"Cerrar",confirm:"Confirmar",cancel:"Cancelar",publishCheck:"Comprueba la pregunta y las opciones. La encuesta estará disponible para los usuarios de IGseek.",closeCheck:"¿Cerrar esta encuesta? No se aceptarán más respuestas.",results:"Resultados",available:"Los resultados estarán disponibles al cerrar la encuesta.",hidden:"No hay datos suficientes para mostrar resultados de forma segura.",voted:"Respondieron",skipped:"Omitieron",invalidPoll:"Introduce una pregunta y de 2 a 8 opciones distintas.",stale:"La conversación cambió en otro dispositivo. Actualízala antes de reintentar."},
 fr:{idea:"Privé",post:"Chaîne",poll:"Sondages",need:"Accès à l’espace non vérifié.",load:"Chargement…",error:"Impossible d’effectuer l’action. Vérifiez la connexion et réessayez.",refresh:"Actualiser",input:"Écrire un message…",send:"Envoyer",ideaHint:"Préparez un message privé au propriétaire. Vérifiez le destinataire et le texte avant l’envoi.",postHint:"Préparez le texte exact d’une publication. Une vérification est requise avant la publication.",draft:"Brouillon",use:"Utiliser la réponse",saveReview:"Enregistrer et vérifier",reviewSaved:"Ouvrir la vérification",newPoll:"Sondages et annonces",question:"Question",choice:"Choix multiples",free:"Réponse libre",option:"Option",add:"Ajouter une option",remove:"Supprimer",save:"Enregistrer le brouillon",edit:"Modifier le brouillon",draftStatus:"Brouillon",activeStatus:"Publié",closedStatus:"Fermé",publish:"Publier",close:"Fermer",confirm:"Confirmer",cancel:"Annuler",publishCheck:"Vérifiez la question et les options. Le sondage sera disponible pour les utilisateurs d’IGseek.",closeCheck:"Fermer ce sondage ? Aucune nouvelle réponse ne sera acceptée.",results:"Résultats",available:"Les résultats seront disponibles à la clôture du sondage.",hidden:"Données insuffisantes pour afficher les résultats en toute sécurité.",voted:"Ont répondu",skipped:"Ont passé",invalidPoll:"Saisissez une question et 2 à 8 options distinctes.",stale:"La discussion a changé sur un autre appareil. Actualisez-la avant de réessayer."},
 ar:{idea:"خاص",post:"القناة",poll:"استطلاعات",need:"لم يتم التحقق من الوصول إلى المساحة.",load:"جارٍ التحميل…",error:"تعذر إكمال الإجراء. تحقق من الاتصال وحاول مرة أخرى.",refresh:"تحديث",input:"اكتب رسالة…",send:"إرسال",ideaHint:"أعد رسالة خاصة إلى المالك. تحقق من المستلم والنص قبل الإرسال.",postHint:"أعد النص الدقيق للنشر. يلزم مراجعته قبل النشر.",draft:"مسودة",use:"استخدام الرد",saveReview:"حفظ ومراجعة",reviewSaved:"فتح المراجعة",newPoll:"استطلاعات وإعلانات",question:"السؤال",choice:"اختيار متعدد",free:"إجابة حرة",option:"خيار",add:"إضافة خيار",remove:"إزالة",save:"حفظ المسودة",edit:"تحرير المسودة",draftStatus:"مسودة",activeStatus:"منشور",closedStatus:"مغلق",publish:"نشر",close:"إغلاق",confirm:"تأكيد",cancel:"إلغاء",publishCheck:"راجع السؤال والخيارات. سيصبح الاستطلاع متاحًا لمستخدمي IGseek.",closeCheck:"هل تغلق هذا الاستطلاع؟ لن تُقبل إجابات جديدة.",results:"النتائج",available:"ستتوفر النتائج بعد إغلاق الاستطلاع.",hidden:"لا توجد بيانات كافية لعرض النتائج بأمان.",voted:"أجابوا",skipped:"تخطّوا",invalidPoll:"أدخل سؤالًا ومن خيارين إلى ثمانية خيارات مختلفة.",stale:"تغيرت المحادثة على جهاز آخر. حدّثها قبل إعادة المحاولة."},
};
const button="min-h-11 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium disabled:opacity-45 hover:bg-muted";
const primary=button+" bg-foreground text-background hover:opacity-85 hover:bg-foreground";
const field="w-full min-w-0 rounded-xl border border-border bg-background p-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
class RequestError extends Error{constructor(public status:number){super("Request failed");}}
async function creatorRequest<T>(owner:string,path:string,signal:AbortSignal,body?:unknown):Promise<T>{
 const user=auth.currentUser;if(!user||user.uid!==owner||user.isAnonymous)throw new RequestError(401);
 const token=await user.getIdToken();signal.throwIfAborted();if(auth.currentUser!==user)throw new RequestError(401);
 const response=await fetch(path,{method:body===undefined?"GET":"POST",headers:{authorization:"Bearer "+token,...(body===undefined?{}:{"content-type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",credentials:"same-origin",signal});
 const value=await response.json();signal.throwIfAborted();
 if(auth.currentUser!==user)throw new RequestError(401);
 if(!response.ok||value?.ok!==true)throw new RequestError(response.status||503);return value as T;
}
export function CreatorChats(props:Props){
 const lang=useLang(),l={...labels[lang==="ru"?"ru":"en"],...laneLabels[lang]},sc=telegramStatusCopy[lang],[kind,setKind]=useState<CreatorChatKind>(props.initialKind??"idea");
 const [valid,setValid]=useState(()=>{const user=auth.currentUser;return props.verified&&!!user&&user.uid===props.ownerId&&!user.isAnonymous;});
 useEffect(()=>onAuthStateChanged(auth,user=>setValid(props.verified&&!!user&&!user.isAnonymous&&user.uid===props.ownerId)),[props.ownerId,props.verified]);
 const allowed=creatorChatKinds.filter(k=>props.capabilities.includes(creatorChatCapability[k]));
 const selected=allowed.includes(kind)?kind:allowed[0];
 const [visited,setVisited]=useState<CreatorChatKind[]>([]);
 useEffect(()=>{if(selected)setVisited(previous=>previous.includes(selected)?previous:[...previous,selected]);},[selected]);
 if(!valid||!selected)return <p className="p-3 text-sm text-muted-foreground" role="status">{l.need}</p>;
 const icons={idea:Lightbulb,post:FilePenLine,poll:ChartNoAxesColumn};
 return <section className="min-w-0 space-y-3" aria-label={sc.conversations}>
  <div className="grid grid-cols-3 gap-1 rounded-2xl bg-muted/50 p-1" role="tablist" aria-label={sc.workflows}>{allowed.map(k=>{const Icon=icons[k];return <button key={k} type="button" className="flex min-h-11 min-w-0 flex-wrap items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-xs font-medium aria-selected:bg-background aria-selected:shadow-sm sm:text-sm" role="tab" id={"creator-tab-"+k} aria-controls={"creator-panel-"+k} aria-selected={selected===k} onClick={()=>setKind(k)}><Icon size={16} aria-hidden/><span className="break-words">{l[k]}</span></button>;})}</div>
  {allowed.filter(k=>k===selected||visited.includes(k)).map(k=><div key={props.ownerId+":"+k} role="tabpanel" hidden={selected!==k} id={"creator-panel-"+k} aria-labelledby={"creator-tab-"+k}><CreatorLane owner={props.ownerId} kind={k} l={l} active={k===selected} canPublish={props.capabilities.includes("creator:posts")} review={props.onReviewTelegram}/></div>)}
 </section>;
}
function CreatorLane({owner,kind,l,active,canPublish,review}:{owner:string;kind:CreatorChatKind;l:Labels;active:boolean;canPublish:boolean;review:Props["onReviewTelegram"]}){
 const lang=useLang(),sc=telegramStatusCopy[lang],c=workflowCopy[lang];
 const scope=useRef(new AbortController());
 const [thread,setThread]=useState<CreatorThread|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[locked,setLocked]=useState(false),[text,setText]=useState("");
 const [uncertain,setUncertain]=useState(false),[manual,setManual]=useState(false),[draft,setDraft]=useState(""),[saved,setSaved]=useState<CreatorPublicationDraft|null>(null);
 const [reviewDraft,setReviewDraft]=useState<CreatorPublicationDraft|null>(null),[pollService,setPollService]=useState<"checking"|"ready"|"unavailable">("checking");
 const pending=useRef(false),resultRef=useRef<HTMLDivElement>(null),reveal=useRef(false),lastSeen=useRef(""),uncertainCommand=useRef<{revision:number;text:string}|null>(null),requestIdentity=useRef<{revision:number;text:string;id:string}|null>(null);
 const last=thread?.messages.filter(m=>m.role==="assistant").at(-1),action=readWorkflowAction(last,kind),proposal=readWorkflowProposal(last,kind);
 const usableProposal=action&&(action.state==="pending"||action.state==="sent"||action.state==="published"||action.state==="unconfirmed")?null:proposal;
 const rawAction=workflowRecord(workflowRecord(last).action);
 const blockedCommand=action?.state==="pending"||action?.state==="unconfirmed"?thread?.messages.filter(m=>m.role==="user").at(-1)?.content.trim():undefined;
 const invalidReceipt=action?.state==="unconfirmed"&&(rawAction.state!=="unconfirmed"||rawAction.kind!==kind||!action.operationId);
 useEffect(()=>{
   if(!last||lastSeen.current===last.id)return;
   lastSeen.current=last.id;
   if(action&&(action.state==="pending"||action.state==="sent"||action.state==="published"||action.state==="unconfirmed")){
     setManual(false);setReviewDraft(null);setDraft("");setSaved(null);
   }else if(usableProposal?.type==="telegram"){setDraft(usableProposal.text);setManual(true);setReviewDraft(null);}
   else if(usableProposal?.type==="poll")setManual(true);
   if(active&&reveal.current){reveal.current=false;requestAnimationFrame(()=>resultRef.current?.scrollIntoView({block:"nearest",behavior:"auto"}));}
 },[last?.id,active]);
 const handleError=(e:unknown)=>{if(scope.current.signal.aborted)return;if(e instanceof RequestError&&(e.status===401||e.status===403)){
   setLocked(true);setThread(null);setDraft("");setText("");setSaved(null);setReviewDraft(null);setError(l.need);
 }else setError(e instanceof RequestError&&e.status===409?l.stale:l.error);};
 async function run(fn:()=>Promise<void>){const op=scope.current;if(pending.current||op.signal.aborted||locked)return;pending.current=true;setBusy(true);setError("");try{await fn();}catch(e){if(scope.current===op)handleError(e);}finally{if(scope.current===op){pending.current=false;if(!op.signal.aborted)setBusy(false);}}}
 const readThread=async()=>{const v=await creatorRequest<{thread:CreatorThread}>(owner,"/api/creator/chats?kind="+kind,scope.current.signal);if(v.thread?.kind!==kind||!Array.isArray(v.thread.messages))throw new Error();return v.thread;};
 const load=()=>run(async()=>{
   const latest=await readThread(),pendingCommand=uncertainCommand.current;setThread(latest);
   if(pendingCommand&&latest.revision<pendingCommand.revision)return;
   if(pendingCommand&&latest.revision>pendingCommand.revision){setText(current=>current===pendingCommand.text?"":current);requestIdentity.current=null;}
   uncertainCommand.current=null;setUncertain(false);
 });
 useEffect(()=>{const op=new AbortController();scope.current=op;pending.current=false;void load();return ()=>op.abort();},[]);
 // A pending operation can be checked without repeating the command. The bounded watcher only reads the conversation.
 useEffect(()=>{if(!active||action?.state!=="pending")return;let checks=0;
   const timer=setInterval(()=>{if(!pending.current&&++checks<=4)void load();if(checks>=4)clearInterval(timer);},2500);
   return()=>clearInterval(timer);
 },[active,action?.state,action?.operationId]);
 const send=(command:string)=>run(async()=>{
   if(!thread||!command.trim()||uncertain||command.trim()===blockedCommand)return;
   const revision=thread.revision;
   const previous=requestIdentity.current;
   const requestId=previous?.revision===revision&&previous.text===command?previous.id:crypto.randomUUID();
   requestIdentity.current={revision,text:command,id:requestId};
   reveal.current=true;
   try{
     const v=await creatorRequest<{thread:CreatorThread}>(owner,"/api/creator/chats",scope.current.signal,{action:"send",kind,revision,text:command,requestId});
     if(v.thread?.kind!==kind||!Array.isArray(v.thread.messages))throw new Error();
     setThread(v.thread);requestIdentity.current=null;if(command===text)setText("");
   }catch(e){
     if(!(e instanceof RequestError&&[400,401,403].includes(e.status))&&!scope.current.signal.aborted){
       // A command may have succeeded before its response was lost. Read back the ledger-backed conversation, never auto-retry the command.
       setUncertain(true);uncertainCommand.current={revision,text:command};
       try{const latest=await readThread();setThread(latest);if(latest.revision>revision){setText(current=>current===command?"":current);uncertainCommand.current=null;requestIdentity.current=null;setUncertain(false);return;}}catch{/* keep uncertain and require explicit refresh */}
     }
     throw e;
   }
 });
 const openReview=(item:CreatorPublicationDraft)=>{
   if(!canPublish||!isCurrentCreatorOwner(owner))return;
   if(review)review({draftId:item.id,kind:item.kind,expectedText:item.text});
   else{setReviewDraft(item);requestAnimationFrame(()=>resultRef.current?.scrollIntoView({block:"nearest",behavior:"auto"}));}
 };
 const saveDraft=()=>run(async()=>{if(kind==="poll"||!draft.trim())return;
   if(saved?.text===draft.trim()&&saved.kind===kind){openReview(saved);return;}
   const v=await creatorRequest<{draft:CreatorPublicationDraft}>(owner,"/api/creator/chats",scope.current.signal,{action:"saveDraft",kind,text:draft});
   if(!isCreatorDraftId(v.draft?.id)||v.draft.kind!==kind||v.draft.text!==draft.trim())throw new Error();
   setSaved(v.draft);openReview(v.draft);
 });
 if(locked)return <p role="status" className="text-sm text-muted-foreground">{l.need}</p>;
 const revealEditor=()=>{setManual(v=>!v);if(!manual)requestAnimationFrame(()=>resultRef.current?.scrollIntoView({block:"nearest",behavior:"auto"}));};
 const actionTitle=(item:WorkflowAction)=>item.state==="sent"?c.sent:item.state==="published"?c.published:item.state==="pending"?c.preparing:
   item.state==="rejected"?c.rejected:item.state==="drafted"?(kind==="poll"?c.pollDraft:c.draftOnly):c.uncertain;
 return <div className="space-y-3 rounded-2xl border border-border p-3 sm:p-4" data-creator-workflow={kind}>
  <header className="flex items-start gap-2 justify-between"><div className="min-w-0"><h2 className="text-base font-semibold">{c.title[kind]}</h2></div>
   <button type="button" className={button+" !p-2 shrink-0"} disabled={busy} onClick={()=>void load()} aria-label={l.refresh} title={l.refresh}><RefreshCw size={16} aria-hidden="true"/></button></header>
  {kind!=="poll"?<TelegramConnectionStatus ownerId={owner} kind={kind} canPublish={canPublish}/>:<p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><span aria-hidden="true" className={"size-2 rounded-full "+(pollService==="ready"?"bg-emerald-500":pollService==="checking"?"bg-muted-foreground":"bg-amber-500")}/>{pollService==="ready"?c.pollReady:pollService==="checking"?c.pollChecking:c.pollUnavailable}</p>}
  <form onSubmit={e=>{e.preventDefault();void send(text);}} className="space-y-2" data-creator-command>
   <label className="text-sm font-semibold block" htmlFor={owner+"-creator-input-"+kind}>{c.command}</label>
   <textarea id={owner+"-creator-input-"+kind} value={text} onChange={e=>setText(e.target.value)} aria-label={l.input} placeholder={c.placeholder[kind]} maxLength={4000} rows={2} className={field+" resize-y"} disabled={busy}/>
   <div className="flex flex-wrap gap-2">
    <button type="submit" className={primary+" flex-1 inline-flex items-center gap-2 justify-center"} disabled={busy||!thread||!text.trim()||uncertain||text.trim()===blockedCommand}><Send size={16} aria-hidden="true"/>{c.execute}</button>
    <button type="button" className={button} disabled={busy||!thread||uncertain} onClick={()=>void send(c.statusCommand)}>{c.status}</button>
   </div>
   <button type="button" className={button} disabled={busy||!!reviewDraft} aria-expanded={manual} onClick={revealEditor}>{manual?c.cancelEdit:kind==="poll"?c.manualPoll:c.manual}</button>
   <p className="text-xs text-muted-foreground">{c.hint[kind]}</p>
   <div className="rounded-lg bg-muted/40 px-2.5 py-2 space-y-1 text-xs text-muted-foreground" data-creator-command-examples>
    <p>{c.exampleLabel}: <span className="font-medium text-foreground" dir="auto">{c.placeholder[kind]}</span></p>
    {kind==="poll"&&c.pollExamples.map(example=><p key={example} dir="auto">{example}</p>)}
   </div>
  </form>
  {uncertain&&<p role="alert" className="text-sm text-muted-foreground rounded-xl border border-border p-3">{c.unknownCommand}</p>}
  {!uncertain&&error&&<p role="alert" className="rounded-xl border border-border p-3 text-sm">{error}</p>}
  {busy&&<p role="status" className="text-sm text-muted-foreground">{thread?c.preparing:l.load}</p>}
  <div ref={resultRef} className="space-y-3" data-creator-result>
   {last&&<section className="rounded-xl border border-border p-3 space-y-2" aria-label={c.reply}>
     <h3 className="font-semibold text-sm">{action?c.result:c.reply}</h3>
     {action?<div role={action.state==="rejected"||action.state==="unconfirmed"?"alert":"status"} className="space-y-1" data-creator-action={action.state}>
       <strong className="block text-sm">{actionTitle(action)}</strong>
       {action.messageId&&<p className="text-xs text-muted-foreground">{c.messageId}: <bdi>{action.messageId}</bdi></p>}
       {action.pollId&&<p className="text-xs text-muted-foreground break-all">{c.pollId}: <bdi>{action.pollId}</bdi></p>}
       {(action.state==="pending"||action.state==="unconfirmed")&&<button type="button" className={button} disabled={busy} onClick={()=>void load()}>{l.refresh}</button>}
     </div>:<p className="text-xs text-muted-foreground">{c.guidance}</p>}
     {!invalidReceipt&&<p className="text-sm whitespace-pre-wrap break-words" dir="auto">{last.content}</p>}
   </section>}
   {kind!=="poll"&&manual&&<section className="space-y-2 rounded-xl border border-border p-3" data-creator-draft>
     <h3 className="font-semibold text-sm">{usableProposal?.type==="telegram"?c.draftOnly:l.draft}</h3>
     {reviewDraft?<CreatorTelegram key={reviewDraft.id} ownerId={owner} draft={{kind:reviewDraft.kind,draftId:reviewDraft.id}} expectedText={reviewDraft.text} onBack={()=>setReviewDraft(null)}/>:<>
       <textarea className={field} rows={4} aria-label={l.draft} placeholder={sc.draft} maxLength={4000} value={draft} onChange={e=>setDraft(e.target.value)} disabled={busy}/>
       <p className="text-xs text-muted-foreground">{c.draftFallback}</p>
       <button type="button" className={primary} disabled={!draft.trim()||busy||(!canPublish&&saved?.text===draft.trim())} onClick={()=>void saveDraft()}>{canPublish?(saved?.text===draft.trim()?l.reviewSaved:l.saveReview):l.save}</button>
       {saved?.text===draft.trim()&&<p role="status" className="text-xs text-muted-foreground">{sc.saved}</p>}
     </>}
   </section>}
   {kind==="poll"&&<CreatorPolls owner={owner} l={l} proposal={usableProposal?.type==="poll"?usableProposal:null} proposalId={last?.id??""}
      editorOpen={manual} setEditorOpen={setManual} onService={setPollService} actionRefresh={action?.state==="published"?last?.id??"":""}/>}
  </div>
  {thread?.messages.length? <details className="text-sm border-t border-border pt-3">
    <summary className="cursor-pointer font-medium">{c.history}</summary>
    <div className="space-y-3 mt-2 max-h-[44dvh] min-w-0 overflow-y-auto">
      {thread.messages.filter(m=>m.id!==last?.id).map(m=>{
        const outcome=readWorkflowAction(m,kind),raw=workflowRecord(workflowRecord(m).action);
        const malformed=outcome?.state==="unconfirmed"&&(raw.state!=="unconfirmed"||raw.kind!==kind||!outcome.operationId);
        return <div key={m.id} className={m.role==="user"?"ms-auto w-fit max-w-[94%] rounded-2xl bg-muted px-3 py-2":"me-auto max-w-full px-1 py-2"}>
          {outcome&&<p className="font-medium text-sm">{actionTitle(outcome)} {outcome.messageId&&<small>· {c.messageId}: <bdi>{outcome.messageId}</bdi></small>}{outcome.pollId&&<small className="break-all">· {c.pollId}: <bdi>{outcome.pollId}</bdi></small>}</p>}
          {!malformed&&<p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{m.content}</p>}
        </div>;
      })}
    </div>
  </details>:null}
 </div>;
}

type PollResult={voted:number|null;skipped:number|null;choices:{label:string;count:number|null;percent:number|null}[]|null;summary:string|null;suppressed:boolean};
type Delivery="optional"|"required"|"notice";
type Poll={delivery?:Delivery;id:string;title:string;kind:"choice"|"text";options:string[];status:"draft"|"published"|"closed";result:PollResult|null};
type PollForm={delivery:Delivery;kind:"choice"|"text";title:string;options:string[]};
const fresh=():PollForm=>({delivery:"optional",kind:"choice",title:"",options:["",""]});
function CreatorPolls({owner,l,proposal,proposalId,editorOpen,setEditorOpen,onService,actionRefresh}:{owner:string;l:Labels;proposal:WorkflowPollDraft|null;proposalId:string;editorOpen:boolean;setEditorOpen:(open:boolean)=>void;onService:(state:"checking"|"ready"|"unavailable")=>void;actionRefresh:string}){
 const c=workflowCopy[useLang()];
 const modeName=(mode?:Delivery)=>mode==="notice"?c.pollNotice:mode==="required"?c.pollRequired:c.pollOptional;
 const scope=useRef(new AbortController());
 const [polls,setPolls]=useState<Poll[]>([]),[form,setForm]=useState<PollForm>(fresh),[edit,setEdit]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[loaded,setLoaded]=useState(false),[locked,setLocked]=useState(false);
 const [confirm,setConfirm]=useState<{action:"publish"|"close";poll:Poll}|null>(null);const pending=useRef(false);
 const request=(body?:unknown)=>creatorRequest<{poll:Poll;polls:Poll[]}>(owner,"/api/creator/polls",scope.current.signal,body);
 async function execute(fn:()=>Promise<void>){const op=scope.current;if(pending.current||locked||op.signal.aborted)return;pending.current=true;setBusy(true);setError("");try{await fn();}catch(e){if(scope.current===op&&!op.signal.aborted){if(e instanceof RequestError&&(e.status===401||e.status===403)){setLocked(true);setPolls([]);setError(l.need);}else setError(e instanceof RequestError&&e.status===409?l.stale:l.error);}}finally{if(scope.current===op){pending.current=false;if(!op.signal.aborted)setBusy(false);}}}
 const refresh=()=>execute(async()=>{
   onService("checking");
   try{const data=await request();if(!Array.isArray(data.polls))throw new Error();setPolls(data.polls);setLoaded(true);onService("ready");}
   catch(e){setLoaded(false);onService("unavailable");throw e;}
 });
 const resultFor=(id:string)=>execute(async()=>{const value=await creatorRequest<{poll:Poll}>(owner,"/api/creator/polls?id="+encodeURIComponent(id),scope.current.signal);upsert(value.poll);});
 useEffect(()=>{const op=new AbortController();scope.current=op;pending.current=false;void refresh();return ()=>op.abort();},[]);
 useEffect(()=>{if(proposal){setForm({delivery:proposal.delivery,kind:proposal.kind,title:proposal.title,options:proposal.kind==="choice"?proposal.options:["",""]});setEdit(null);setConfirm(null);setEditorOpen(true);}},[proposalId]);
 useEffect(()=>{if(actionRefresh){void refresh();setEditorOpen(false);setConfirm(null);setForm(fresh());setEdit(null);}},[actionRefresh]);
 const valid=form.title.trim().length>0&&(form.kind==="text"||form.options.length>=2&&form.options.length<=8&&form.options.every(x=>x.trim())&&new Set(form.options.map(x=>x.trim().toLowerCase())).size===form.options.length);
 const upsert=(p:Poll)=>{if(!p||typeof p.id!=="string")throw new Error();setPolls(prev=>[p,...prev.filter(x=>x.id!==p.id)]);};
 const save=()=>execute(async()=>{if(!valid){setError(l.invalidPoll);return;}const payload={delivery:form.delivery,title:form.title.trim(),kind:form.kind,options:form.kind==="choice"?form.options.map(x=>x.trim()):[]};const value=await request(edit?{action:"edit",id:edit,...payload}:{action:"draft",requestId:crypto.randomUUID(),...payload});upsert(value.poll);setEdit(null);setForm(fresh());setEditorOpen(false);setConfirm({action:"publish",poll:value.poll});});
 const finish=()=>execute(async()=>{if(!confirm)return;const value=await request({action:confirm.action,id:confirm.poll.id,confirmed:true,...(confirm.action==="publish"?{expected:{delivery:confirm.poll.delivery??"optional",title:confirm.poll.title,kind:confirm.poll.kind,options:confirm.poll.options||[]}}:{})});upsert(value.poll);setConfirm(null);});
 if(locked)return <p className="text-sm">{l.need}</p>;
 return <section className="min-w-0 space-y-3 border-t border-border pt-3">
 <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{c.pollManagement}</h3><button className={button+" !p-2"} type="button" aria-label={l.refresh} title={l.refresh} disabled={busy} onClick={()=>void refresh()}><RefreshCw size={16} aria-hidden="true"/></button></div>
 {error&&<p role="alert" className="text-sm">{error}</p>}
 {editorOpen&&<section className="space-y-3 rounded-xl border border-border p-3" data-creator-poll-draft><h4 className="text-sm font-semibold">{proposal?c.pollDraft:l.draft}</h4>
 <label className="block text-sm">{form.delivery==="notice"?c.pollNoticeText:l.question}<textarea value={form.title} maxLength={280} onChange={e=>setForm(f=>({...f,title:e.target.value}))} className={field} rows={2} disabled={busy}/></label>
 <select aria-label={l.poll} className={field} value={form.delivery==="notice"?"notice":form.kind} disabled={busy}
   onChange={e=>{const type=e.target.value;setForm(f=>({...f,kind:type==="choice"?"choice":"text",delivery:type==="notice"?"notice":f.delivery==="notice"?"optional":f.delivery}));}}>
   <option value="choice">{l.choice}</option><option value="text">{l.free}</option><option value="notice">{modeName("notice")}</option>
 </select>
 {form.delivery!=="notice"&&<label className="flex items-center gap-2 min-h-11 text-sm">
   <input type="checkbox" checked={form.delivery==="required"} disabled={busy} onChange={e=>setForm(f=>({...f,delivery:e.target.checked?"required":"optional"}))}/>
   {c.pollRequire}
 </label>}
 <p className="text-xs text-muted-foreground">{form.delivery==="notice"?c.pollNoticeHint:c.pollSurveyHint}</p>
 {form.kind==="choice"&&<div className="space-y-2">{form.options.map((o,i)=><div key={i} className="flex gap-2"><input className={field} aria-label={l.option+" "+(i+1)} placeholder={l.option+" "+(i+1)} maxLength={120} value={o} disabled={busy} onChange={e=>setForm(f=>({...f,options:f.options.map((x,j)=>i===j?e.target.value:x)}))}/>{form.options.length>2&&<button type="button" className={button} aria-label={l.remove+" "+(i+1)} disabled={busy} onClick={()=>setForm(f=>({...f,options:f.options.filter((_,j)=>j!==i)}))}><Trash2 size={16}/></button>}</div>)}{form.options.length<8&&<button type="button" className={button+" flex items-center gap-2"} disabled={busy} onClick={()=>setForm(f=>({...f,options:[...f.options,""]}))}><Plus size={16}/>{l.add}</button>}</div>}
 <div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={!valid||busy||!loaded} onClick={()=>void save()}>{l.save}</button>{edit&&<button type="button" className={button} disabled={busy} onClick={()=>{setEdit(null);setForm(fresh());}}>{l.cancel}</button>}</div>
 </section>}
 {confirm&&<section role="alertdialog" aria-modal="false" aria-label={confirm.action==="publish"?l.publish:l.close} className="space-y-3 rounded-xl border border-border p-3"><p className="text-sm">{confirm.poll.delivery==="notice"?(confirm.action==="publish"?c.pollNoticeConfirm:c.pollNoticeClose):confirm.action==="publish"?l.publishCheck:l.closeCheck} · {modeName(confirm.poll.delivery)}</p><p className="font-semibold break-words">{confirm.poll.title}</p>{confirm.poll.kind==="choice"&&<ul className="list-disc ps-4 text-sm">{confirm.poll.options.map((o,i)=><li key={i} className="break-words">{o}</li>)}</ul>}<div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={()=>setConfirm(null)}>{l.cancel}</button><button type="button" className={primary} disabled={busy} onClick={()=>void finish()}>{l.confirm}</button></div></section>}
 {polls.map(p=><article key={p.id} className="space-y-2 rounded-xl border border-border p-3">
 <p className="text-xs text-muted-foreground">{p.status==="draft"?l.draftStatus:p.status==="closed"?l.closedStatus:l.activeStatus} · {modeName(p.delivery)}</p><h4 className="break-words font-medium text-sm">{p.title}</h4>
 {p.kind==="choice"&&<ol className="space-y-1 list-decimal ps-5 text-sm">{(p.options||[]).map((o,i)=><li className="break-words" key={i}>{o}</li>)}</ol>}
 <div className="flex flex-wrap gap-2">{p.status==="draft"&&<><button type="button" className={button} disabled={busy||!!confirm} onClick={()=>{setEditorOpen(true);setEdit(p.id);setForm({delivery:p.delivery??"optional",title:p.title,kind:p.kind,options:p.kind==="choice"?p.options:["",""]});}}>{l.edit}</button><button type="button" className={button} disabled={busy||!!confirm} onClick={()=>setConfirm({action:"publish",poll:p})}>{l.publish}</button></>}{p.status==="published"&&<button type="button" className={button} disabled={busy||!!confirm} onClick={()=>setConfirm({action:"close",poll:p})}>{l.close}</button>}</div>
 {p.delivery==="notice"?null:p.result&&p.status==="closed"?<div className="space-y-2 text-sm"><h5 className="font-medium">{l.results}</h5>{p.result.suppressed?<p className="text-muted-foreground">{l.hidden}</p>:<><p>{l.voted}: {p.result.voted??"—"} · {l.skipped}: {p.result.skipped??"—"}</p>{p.result.choices?.map((row,i)=><div key={i}><div className="flex justify-between gap-2"><span className="break-words">{row.label}</span><span>{row.percent==null?"—":row.percent+"%"}</span></div>{row.percent!=null&&<div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-foreground/70" style={{width:Math.max(0,Math.min(100,row.percent))+"%"}}/></div>}</div>)}{p.result.summary&&<p className="whitespace-pre-wrap break-words">{p.result.summary}</p>}</>}</div>:p.status==="closed"?<button type="button" className={button} disabled={busy} onClick={()=>void resultFor(p.id)}>{l.results}</button>:p.status==="published"&&<p className="text-xs text-muted-foreground">{l.available}</p>}
 </article>)}

 </section>;
}
