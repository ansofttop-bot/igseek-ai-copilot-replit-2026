import {useEffect,useRef,useState} from "react";
import {auth,onAuthStateChanged} from "@/lib/firebase";
import {useLang,type LangCode} from "@/lib/i18n";
import {TelegramConnectionStatus} from "./CreatorTelegram";
import {telegramStatusCopy} from "./creator-telegram-state";
import {creatorChatCapability,creatorChatKinds,isCreatorDraftId,type CreatorChatKind,type CreatorPublicationDraft,type CreatorThread} from "@/lib/creator-chat-contract";
import {Lightbulb,FilePenLine,ChartNoAxesColumn,Send,RefreshCw,Plus,Trash2} from "lucide-react";

type Props={initialKind?:CreatorChatKind;ownerId:string;verified:true;capabilities:readonly string[];onReviewTelegram:(draft:{draftId:string;kind:"idea"|"post";expectedText:string})=>void};
const labels={
 ru:{idea:"Личное",post:"Канал",poll:"Опросы",need:"Доступ к кабинету не подтверждён.",load:"Загрузка…",error:"Не удалось выполнить действие. Проверьте подключение и повторите.",refresh:"Обновить",input:"Напишите сообщение…",send:"Отправить",ideaHint:"Подготовьте личное сообщение владельцу IGseek в Telegram. Перед отправкой проверьте текст и получателя.",postHint:"Обсудите новость и подготовьте точный текст поста. Публикация только после проверки.",pollHint:"Подготовьте опрос или уведомление. После публикации пользователи увидят его при следующем входе.",draft:"Черновик",use:"Использовать ответ",saveReview:"Сохранить и проверить",edit:"Редактировать черновик",reviewSaved:"Открыть проверку",newPoll:"Опросы и уведомления",question:"Вопрос",choice:"Выбор варианта",free:"Свободный ответ",option:"Вариант",add:"Добавить вариант",remove:"Удалить",save:"Сохранить черновик",draftStatus:"Черновик",activeStatus:"Опубликован",closedStatus:"Завершён",publish:"Опубликовать",close:"Завершить",confirm:"Подтвердить",cancel:"Отмена",publishCheck:"Проверьте точный вопрос и варианты. Опрос станет доступен пользователям IGseek.",closeCheck:"Завершить этот опрос? Новые ответы больше не будут приниматься.",results:"Результаты",available:"Результаты будут доступны после завершения опроса.",hidden:"Недостаточно данных для безопасного показа результатов.",voted:"Ответили",skipped:"Пропустили",stale:"Чат изменился на другом устройстве. Обновите его, затем повторите.",invalidPoll:"Введите вопрос и от 2 до 8 разных вариантов.",draftHint:"Это пока только черновик. Уточните текст перед проверкой и отправкой."},
 en:{idea:"Private",post:"Channel",poll:"Polls",need:"Cabinet access is not verified.",load:"Loading…",error:"Could not complete the action. Check the connection and retry.",refresh:"Refresh",input:"Write a message…",send:"Send",ideaHint:"Draft a private Telegram message to the owner. Review the recipient and text before sending.",postHint:"Discuss a news item and draft exact copy. Publishing requires review.",pollHint:"Discuss a question and answers. Creating, publishing and closing a poll are separate actions.",draft:"Draft",use:"Use reply",saveReview:"Save and review",edit:"Edit draft",reviewSaved:"Open review",newPoll:"Polls and announcements",question:"Question",choice:"Multiple choice",free:"Free text",option:"Option",add:"Add option",remove:"Remove",save:"Save draft",draftStatus:"Draft",activeStatus:"Published",closedStatus:"Closed",publish:"Publish",close:"Close",confirm:"Confirm",cancel:"Cancel",publishCheck:"Review the exact question and options. The poll will become available to IGseek users.",closeCheck:"Close this poll? New responses will no longer be accepted.",results:"Results",available:"Results will be available after closing the poll.",hidden:"Not enough data to safely display results.",voted:"Voted",skipped:"Skipped",stale:"The chat changed on another device. Refresh it before retrying.",invalidPoll:"Enter a question and 2–8 distinct options.",draftHint:"This is a draft only. Refine the text before reviewing and sending."},
};
type Labels=typeof labels.en;
const laneLabels:Partial<Record<LangCode,Partial<Labels>>>={
 es:{idea:"Privado",post:"Canal",poll:"Encuestas",need:"Acceso al espacio no verificado.",load:"Cargando…",error:"No se pudo completar la acción. Comprueba la conexión e inténtalo de nuevo.",refresh:"Actualizar",input:"Escribe un mensaje…",send:"Enviar",ideaHint:"Prepara un mensaje privado para el propietario. Comprueba el destinatario y el texto antes de enviar.",postHint:"Prepara el texto exacto de una publicación. Se requiere una revisión antes de publicar.",draft:"Borrador",use:"Usar respuesta",saveReview:"Guardar y revisar",reviewSaved:"Abrir revisión",save:"Guardar borrador",stale:"La conversación cambió en otro dispositivo. Actualízala antes de reintentar."},
 fr:{idea:"Privé",post:"Chaîne",poll:"Sondages",need:"Accès à l’espace non vérifié.",load:"Chargement…",error:"Impossible d’effectuer l’action. Vérifiez la connexion et réessayez.",refresh:"Actualiser",input:"Écrire un message…",send:"Envoyer",ideaHint:"Préparez un message privé au propriétaire. Vérifiez le destinataire et le texte avant l’envoi.",postHint:"Préparez le texte exact d’une publication. Une vérification est requise avant la publication.",draft:"Brouillon",use:"Utiliser la réponse",saveReview:"Enregistrer et vérifier",reviewSaved:"Ouvrir la vérification",save:"Enregistrer le brouillon",stale:"La discussion a changé sur un autre appareil. Actualisez-la avant de réessayer."},
 ar:{idea:"خاص",post:"القناة",poll:"استطلاعات",need:"لم يتم التحقق من الوصول إلى المساحة.",load:"جارٍ التحميل…",error:"تعذر إكمال الإجراء. تحقق من الاتصال وحاول مرة أخرى.",refresh:"تحديث",input:"اكتب رسالة…",send:"إرسال",ideaHint:"أعد رسالة خاصة إلى المالك. تحقق من المستلم والنص قبل الإرسال.",postHint:"أعد النص الدقيق للنشر. يلزم مراجعته قبل النشر.",draft:"مسودة",use:"استخدام الرد",saveReview:"حفظ ومراجعة",reviewSaved:"فتح المراجعة",save:"حفظ المسودة",stale:"تغيرت المحادثة على جهاز آخر. حدّثها قبل إعادة المحاولة."},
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
 const lang=useLang(),l={...labels[lang==="ru"?"ru":"en"],...laneLabels[lang]},sc=telegramStatusCopy[lang],[kind,setKind]=useState<CreatorChatKind>(props.initialKind??"post");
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
  {allowed.filter(k=>k===selected||visited.includes(k)).map(k=><div key={props.ownerId+":"+k} role="tabpanel" hidden={selected!==k} id={"creator-panel-"+k} aria-labelledby={"creator-tab-"+k}><CreatorLane owner={props.ownerId} kind={k} l={l} canPublish={props.capabilities.includes("creator:posts")} review={props.onReviewTelegram}/></div>)}
 </section>;
}
function CreatorLane({owner,kind,l,canPublish,review}:{owner:string;kind:CreatorChatKind;l:Labels;canPublish:boolean;review:Props["onReviewTelegram"]}){
 const sc=telegramStatusCopy[useLang()];
 const scope=useRef(new AbortController());
 const [thread,setThread]=useState<CreatorThread|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[locked,setLocked]=useState(false),[text,setText]=useState("");
 const [draft,setDraft]=useState(""),[saved,setSaved]=useState<CreatorPublicationDraft|null>(null);
 const messageList=useRef<HTMLDivElement>(null),pending=useRef(false);
 const handleError=(e:unknown)=>{if(scope.current.signal.aborted)return;if(e instanceof RequestError&&(e.status===401||e.status===403)){setLocked(true);setThread(null);setDraft("");setText("");setSaved(null);setError(l.need);}else setError(e instanceof RequestError&&e.status===409?l.stale:l.error);};
 async function run(fn:()=>Promise<void>){const op=scope.current;if(pending.current||op.signal.aborted||locked)return;pending.current=true;setBusy(true);setError("");try{await fn();}catch(e){if(scope.current===op)handleError(e);}finally{if(scope.current===op){pending.current=false;if(!op.signal.aborted)setBusy(false);}}}
 const load=()=>run(async()=>{const v=await creatorRequest<{thread:CreatorThread}>(owner,"/api/creator/chats?kind="+kind,scope.current.signal);if(v.thread?.kind!==kind)throw new Error();setThread(v.thread);});
 useEffect(()=>{const op=new AbortController();scope.current=op;pending.current=false;void load();return ()=>op.abort();},[]);useEffect(()=>{if(messageList.current)messageList.current.scrollTop=messageList.current.scrollHeight;},[thread?.revision]);
 const send=()=>run(async()=>{if(!thread||!text.trim())return;const v=await creatorRequest<{thread:CreatorThread}>(owner,"/api/creator/chats",scope.current.signal,{action:"send",kind,revision:thread.revision,text});if(v.thread?.kind!==kind)throw new Error();setThread(v.thread);setText("");});
 const openReview=(item:CreatorPublicationDraft)=>{if(canPublish)review({draftId:item.id,kind:item.kind,expectedText:item.text});};
 const saveDraft=()=>run(async()=>{if(kind==="poll"||!draft.trim())return;
   if(saved?.text===draft.trim()&&saved.kind===kind){openReview(saved);return;}
   const v=await creatorRequest<{draft:CreatorPublicationDraft}>(owner,"/api/creator/chats",scope.current.signal,{action:"saveDraft",kind,text:draft});
   if(!isCreatorDraftId(v.draft?.id)||v.draft.kind!==kind||v.draft.text!==draft.trim())throw new Error();
   setSaved(v.draft);openReview(v.draft);
 });
 if(locked)return <p role="status" className="text-sm text-muted-foreground">{l.need}</p>;
 const last=thread?.messages.filter(m=>m.role==="assistant").at(-1);
 return <div className="space-y-4 rounded-2xl border border-border p-3 sm:p-4">
  <header className="flex items-start gap-3 justify-between"><div className="min-w-0"><h2 className="text-base font-semibold">{l[kind]}</h2><p className="mt-1 text-sm text-muted-foreground">{l[kind==="idea"?"ideaHint":kind==="post"?"postHint":"pollHint"]}</p></div><button type="button" className={button+" shrink-0"} disabled={busy} onClick={()=>void load()} aria-label={l.refresh}><RefreshCw size={16}/></button></header>
  {error&&<p role="alert" className="rounded-xl border border-border p-3 text-sm">{error}</p>}
  {kind!=="poll"&&<TelegramConnectionStatus ownerId={owner} kind={kind} canPublish={canPublish}/>}
  {!thread&&busy&&<p role="status" className="text-sm text-muted-foreground">{l.load}</p>}
  {thread&&<><div ref={messageList} className="space-y-3 max-h-[44dvh] min-w-0 overflow-y-auto" aria-live="polite">
   {thread.messages.map(m=><div key={m.id} className={m.role==="user"?"ms-auto w-fit max-w-[94%] rounded-2xl bg-muted px-3 py-2":"me-auto max-w-full px-1 py-2"}><p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{m.content}</p></div>)}</div>
   <form onSubmit={e=>{e.preventDefault();void send();}} className="flex items-end gap-2"><textarea value={text} onChange={e=>setText(e.target.value)} aria-label={l.input} placeholder={l.input} maxLength={4000} rows={2} className={field+" flex-1 resize-y"} disabled={busy}/><button type="submit" className={primary} disabled={busy||!text.trim()} aria-label={l.send}><Send size={17}/></button></form></>}
  {kind!=="poll"&&<section className="space-y-2 border-t border-border pt-3">
   <h3 className="font-semibold text-sm">{l.draft}</h3>
   <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={!last||busy} onClick={()=>setDraft(last!.content)}>{l.use}</button></div>
   <textarea className={field} rows={5} aria-label={l.draft} placeholder={sc.draft} maxLength={4000} value={draft} onChange={e=>setDraft(e.target.value)} disabled={busy}/>
   <p className="text-xs text-muted-foreground">{sc.direct}</p>
   <button type="button" className={primary} disabled={!draft.trim()||busy||(!canPublish&&saved?.text===draft.trim())} onClick={()=>void saveDraft()}>{canPublish?(saved?.text===draft.trim()?l.reviewSaved:l.saveReview):l.save}</button>
   {saved?.text===draft.trim()&&<p role="status" className="text-xs text-muted-foreground">{sc.saved}</p>}
  </section>}
  {kind==="poll"&&thread&&<CreatorPolls owner={owner} l={l}/>}
 </div>;
}

type PollResult={voted:number|null;skipped:number|null;choices:{label:string;count:number|null;percent:number|null}[]|null;summary:string|null;suppressed:boolean};
type Delivery="optional"|"required"|"notice";
type Poll={delivery?:Delivery;id:string;title:string;kind:"choice"|"text";options:string[];status:"draft"|"published"|"closed";result:PollResult|null};
type PollForm={delivery:Delivery;kind:"choice"|"text";title:string;options:string[]};
const fresh=():PollForm=>({delivery:"optional",kind:"choice",title:"",options:["",""]});
function CreatorPolls({owner,l}:{owner:string;l:Labels}){
 const ru=useLang()==="ru";
 const modeName=(mode?:Delivery)=>mode==="notice"?(ru?"Уведомление":"Announcement"):mode==="required"?(ru?"Обязательный опрос":"Required survey"):(ru?"Можно пропустить":"Optional survey");
 const scope=useRef(new AbortController());
 const [polls,setPolls]=useState<Poll[]>([]),[form,setForm]=useState<PollForm>(fresh),[edit,setEdit]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[loaded,setLoaded]=useState(false),[locked,setLocked]=useState(false);
 const [confirm,setConfirm]=useState<{action:"publish"|"close";poll:Poll}|null>(null);const pending=useRef(false);
 const request=(body?:unknown)=>creatorRequest<{poll:Poll;polls:Poll[]}>(owner,"/api/creator/polls",scope.current.signal,body);
 async function execute(fn:()=>Promise<void>){const op=scope.current;if(pending.current||locked||op.signal.aborted)return;pending.current=true;setBusy(true);setError("");try{await fn();}catch(e){if(scope.current===op&&!op.signal.aborted){if(e instanceof RequestError&&(e.status===401||e.status===403)){setLocked(true);setPolls([]);setError(l.need);}else setError(e instanceof RequestError&&e.status===409?(ru?"Проверьте черновик и завершите предыдущий активный опрос.":"Review this draft and close any previous survey."):l.error);}}finally{if(scope.current===op){pending.current=false;if(!op.signal.aborted)setBusy(false);}}}
 const refresh=()=>execute(async()=>{const data=await request();setPolls(Array.isArray(data.polls)?data.polls:[]);setLoaded(true);});
 const resultFor=(id:string)=>execute(async()=>{const value=await creatorRequest<{poll:Poll}>(owner,"/api/creator/polls?id="+encodeURIComponent(id),scope.current.signal);upsert(value.poll);});
 useEffect(()=>{const op=new AbortController();scope.current=op;pending.current=false;void refresh();return ()=>op.abort();},[]);
 const valid=form.title.trim().length>0&&(form.kind==="text"||form.options.length>=2&&form.options.length<=8&&form.options.every(x=>x.trim())&&new Set(form.options.map(x=>x.trim().toLowerCase())).size===form.options.length);
 const upsert=(p:Poll)=>{if(!p||typeof p.id!=="string")throw new Error();setPolls(prev=>[p,...prev.filter(x=>x.id!==p.id)]);};
 const save=()=>execute(async()=>{if(!valid){setError(l.invalidPoll);return;}const payload={delivery:form.delivery,title:form.title.trim(),kind:form.kind,options:form.kind==="choice"?form.options.map(x=>x.trim()):[]};const value=await request(edit?{action:"edit",id:edit,...payload}:{action:"draft",requestId:crypto.randomUUID(),...payload});upsert(value.poll);setEdit(null);setForm(fresh());});
 const finish=()=>execute(async()=>{if(!confirm)return;const value=await request({action:confirm.action,id:confirm.poll.id,confirmed:true,...(confirm.action==="publish"?{expected:{delivery:confirm.poll.delivery??"optional",title:confirm.poll.title,kind:confirm.poll.kind,options:confirm.poll.options||[]}}:{})});upsert(value.poll);setConfirm(null);});
 if(locked)return <p className="text-sm">{l.need}</p>;
 return <section className="min-w-0 space-y-3 border-t border-border pt-3">
 <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{l.newPoll}</h3><button className={button} type="button" aria-label={l.refresh} disabled={busy} onClick={()=>void refresh()}><RefreshCw size={16}/></button></div>
 {error&&<p role="alert" className="text-sm">{error}</p>}
 <label className="block text-sm">{form.delivery==="notice"?(ru?"Текст уведомления":"Announcement text"):l.question}<textarea value={form.title} maxLength={280} onChange={e=>setForm(f=>({...f,title:e.target.value}))} className={field} rows={2} disabled={busy}/></label>
 <select aria-label={l.poll} className={field} value={form.delivery==="notice"?"notice":form.kind} disabled={busy}
   onChange={e=>{const type=e.target.value;setForm(f=>({...f,kind:type==="choice"?"choice":"text",delivery:type==="notice"?"notice":f.delivery==="notice"?"optional":f.delivery}));}}>
   <option value="choice">{l.choice}</option><option value="text">{l.free}</option><option value="notice">{modeName("notice")}</option>
 </select>
 {form.delivery!=="notice"&&<label className="flex items-center gap-2 min-h-11 text-sm">
   <input type="checkbox" checked={form.delivery==="required"} disabled={busy} onChange={e=>setForm(f=>({...f,delivery:e.target.checked?"required":"optional"}))}/>
   {ru?"Обязательный ответ":"Require an answer"}
 </label>}
 <p className="text-xs text-muted-foreground">{form.delivery==="notice"?(ru?"При следующем входе каждый увидит сообщение один раз.":"Shown once to each account at next sign-in."):(ru?"Одновременно доступен один опрос. Уведомления можно отправлять отдельно.":"One survey can be active alongside announcements.")}</p>
 {form.kind==="choice"&&<div className="space-y-2">{form.options.map((o,i)=><div key={i} className="flex gap-2"><input className={field} aria-label={l.option+" "+(i+1)} placeholder={l.option+" "+(i+1)} maxLength={120} value={o} disabled={busy} onChange={e=>setForm(f=>({...f,options:f.options.map((x,j)=>i===j?e.target.value:x)}))}/>{form.options.length>2&&<button type="button" className={button} aria-label={l.remove+" "+(i+1)} disabled={busy} onClick={()=>setForm(f=>({...f,options:f.options.filter((_,j)=>j!==i)}))}><Trash2 size={16}/></button>}</div>)}{form.options.length<8&&<button type="button" className={button+" flex items-center gap-2"} disabled={busy} onClick={()=>setForm(f=>({...f,options:[...f.options,""]}))}><Plus size={16}/>{l.add}</button>}</div>}
 <div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={!valid||busy||!loaded} onClick={()=>void save()}>{l.save}</button>{edit&&<button type="button" className={button} disabled={busy} onClick={()=>{setEdit(null);setForm(fresh());}}>{l.cancel}</button>}</div>
 {polls.map(p=><article key={p.id} className="space-y-2 rounded-xl border border-border p-3">
 <p className="text-xs text-muted-foreground">{p.status==="draft"?l.draftStatus:p.status==="closed"?l.closedStatus:l.activeStatus} · {modeName(p.delivery)}</p><h4 className="break-words font-medium text-sm">{p.title}</h4>
 {p.kind==="choice"&&<ol className="space-y-1 list-decimal ps-5 text-sm">{(p.options||[]).map((o,i)=><li className="break-words" key={i}>{o}</li>)}</ol>}
 <div className="flex flex-wrap gap-2">{p.status==="draft"&&<><button type="button" className={button} disabled={busy||!!confirm} onClick={()=>{setEdit(p.id);setForm({delivery:p.delivery??"optional",title:p.title,kind:p.kind,options:p.kind==="choice"?p.options:["",""]});}}>{l.edit}</button><button type="button" className={button} disabled={busy||!!confirm} onClick={()=>setConfirm({action:"publish",poll:p})}>{l.publish}</button></>}{p.status==="published"&&<button type="button" className={button} disabled={busy||!!confirm} onClick={()=>setConfirm({action:"close",poll:p})}>{l.close}</button>}</div>
 {p.delivery==="notice"?null:p.result&&p.status==="closed"?<div className="space-y-2 text-sm"><h5 className="font-medium">{l.results}</h5>{p.result.suppressed?<p className="text-muted-foreground">{l.hidden}</p>:<><p>{l.voted}: {p.result.voted??"—"} · {l.skipped}: {p.result.skipped??"—"}</p>{p.result.choices?.map((row,i)=><div key={i}><div className="flex justify-between gap-2"><span className="break-words">{row.label}</span><span>{row.percent==null?"—":row.percent+"%"}</span></div>{row.percent!=null&&<div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-foreground/70" style={{width:Math.max(0,Math.min(100,row.percent))+"%"}}/></div>}</div>)}{p.result.summary&&<p className="whitespace-pre-wrap break-words">{p.result.summary}</p>}</>}</div>:p.status==="closed"?<button type="button" className={button} disabled={busy} onClick={()=>void resultFor(p.id)}>{l.results}</button>:p.status==="published"&&<p className="text-xs text-muted-foreground">{l.available}</p>}
 </article>)}
 {confirm&&<section role="alertdialog" aria-modal="false" aria-label={confirm.action==="publish"?l.publish:l.close} className="space-y-3 rounded-xl border border-border p-3"><p className="text-sm">{confirm.poll.delivery==="notice"?(confirm.action==="publish"?(ru?"Показать это уведомление всем при следующем входе?":"Show this announcement to everyone at next sign-in?"):(ru?"Прекратить показ уведомления?":"Stop showing this announcement?")):confirm.action==="publish"?l.publishCheck:l.closeCheck} · {modeName(confirm.poll.delivery)}</p><p className="font-semibold break-words">{confirm.poll.title}</p>{confirm.poll.kind==="choice"&&<ul className="list-disc ps-4 text-sm">{confirm.poll.options.map((o,i)=><li key={i} className="break-words">{o}</li>)}</ul>}<div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={()=>setConfirm(null)}>{l.cancel}</button><button type="button" className={primary} disabled={busy} onClick={()=>void finish()}>{l.confirm}</button></div></section>}
 </section>;
}
