import {useState} from "react";
import {useLang,localeFor} from "@/lib/i18n";
import {row,rows,string,num,validDate,type Row} from "./owner-client";
import {DateValue,KeyValues,MutationFeedback,ResourceStatus,SectionHead,useOwnerCopy,useOwnerMutation,useOwnerResource} from "./OwnerShared";
const audiences=["all","free","pro","ultra"] as const;
type Audience=typeof audiences[number];
const labels={
 en:{registered:"Registered accounts",active:"Active accounts",modelUsage:"Model usage",errorRate:"Error rate",apiSpend:"API spend",all:"All eligible accounts",count:"Current audience count",dynamic:"Eligibility is checked at the next sign-in; the final audience can change.",broadcasts:"Sent notifications",acknowledged:"Acknowledged",pending:"Pending",accepted:"Accepted",rejected:"Rejected",assigned:"Assigned",assignee:"Assigned to",owner:"Owner",submitter:"Submitter",polls:"Published polls",choices:"Aggregate choices",voted:"Voted",skipped:"Skipped",delivered:"Verified delivered idea"},
 ru:{registered:"Зарегистрированные",active:"Активные",modelUsage:"Использование моделей",errorRate:"Доля ошибок",apiSpend:"Расходы API",all:"Все подходящие аккаунты",count:"Текущий размер аудитории",dynamic:"Критерии проверяются при следующем входе; итоговая аудитория может измениться.",broadcasts:"Отправленные уведомления",acknowledged:"Ознакомились",pending:"Ожидает решения",accepted:"Принято",rejected:"Отклонено",assigned:"Назначено",assignee:"Ответственный",owner:"Владелец",submitter:"Автор идеи",polls:"Опубликованные опросы",choices:"Обобщённые варианты",voted:"Ответили",skipped:"Пропустили",delivered:"Идея с подтверждённой доставкой"},
 es:{registered:"Cuentas registradas",active:"Cuentas activas",modelUsage:"Uso de modelos",errorRate:"Tasa de errores",apiSpend:"Gasto API",all:"Todas las cuentas elegibles",count:"Audiencia actual",dynamic:"La elegibilidad se comprueba al iniciar sesión y puede cambiar.",broadcasts:"Notificaciones enviadas",acknowledged:"Confirmaron",pending:"Pendiente",accepted:"Aceptado",rejected:"Rechazado",assigned:"Asignado",assignee:"Responsable",owner:"Propietario",submitter:"Autor",polls:"Encuestas publicadas",choices:"Opciones agregadas",voted:"Votaron",skipped:"Omitieron",delivered:"Idea con entrega verificada"},
 fr:{registered:"Comptes inscrits",active:"Comptes actifs",modelUsage:"Usage des modèles",errorRate:"Taux d’erreur",apiSpend:"Dépenses API",all:"Tous les comptes éligibles",count:"Audience actuelle",dynamic:"L’éligibilité est vérifiée à la prochaine connexion et peut changer.",broadcasts:"Notifications envoyées",acknowledged:"Pris connaissance",pending:"En attente",accepted:"Accepté",rejected:"Rejeté",assigned:"Attribué",assignee:"Responsable",owner:"Propriétaire",submitter:"Auteur",polls:"Sondages publiés",choices:"Choix agrégés",voted:"Ont voté",skipped:"Ont passé",delivered:"Idée à livraison vérifiée"},
 ar:{registered:"الحسابات المسجلة",active:"الحسابات النشطة",modelUsage:"استخدام النماذج",errorRate:"معدل الأخطاء",apiSpend:"إنفاق API",all:"كل الحسابات المؤهلة",count:"حجم الجمهور الحالي",dynamic:"تُتحقق الأهلية عند تسجيل الدخول التالي وقد تتغير.",broadcasts:"الإشعارات المرسلة",acknowledged:"أقروا بالاطلاع",pending:"قيد المراجعة",accepted:"مقبول",rejected:"مرفوض",assigned:"مسند",assignee:"المسؤول",owner:"المالك",submitter:"مقدم الفكرة",polls:"الاستطلاعات المنشورة",choices:"الخيارات المجمعة",voted:"صوّتوا",skipped:"تخطّوا",delivered:"فكرة بتسليم موثّق"},
};
type Mode="analytics"|"notifications"|"decisions";
export function OwnerCommunity({mode}:{mode:Mode}){
 const c=useOwnerCopy(),lang=useLang(),l=labels[lang],resource=useOwnerResource("community"),d=resource.data,availability=row(d?.availability);
 const [audience,setAudience]=useState<Audience>("all"),[text,setText]=useState(""),[receipt,setReceipt]=useState(""),[decisionChoice,setDecisionChoice]=useState<Record<string,{state:"accepted"|"rejected"|"assigned";assignee:"owner"|"submitter"}>>({});
 const mutation=useOwnerMutation(resource.call,r=>{setReceipt(string(r.broadcastId)||string(row(r.decision).id));if(mode==="notifications")setText("");void resource.refresh();});
 const busy=mutation.busy||!!mutation.review||mutation.blocked;
 const audienceLabel=(v:unknown)=>v==="all"?l.all:v==="free"?"Free":v==="pro"?"Pro":v==="ultra"?"Ultra":c.unknown;
 const stateLabel=(v:unknown)=>v==="pending"?l.pending:v==="accepted"?l.accepted:v==="rejected"?l.rejected:v==="assigned"?l.assigned:c.unknown;
 const complete=(r:Row,review:import("./OwnerShared").Review)=>mode==="notifications"?r.ok===true&&r.state==="succeeded"&&r.broadcastId===review.body.actionId:r.ok===true&&row(r.decision).id===review.body.id&&row(r.decision).state===review.body.state&&row(r.decision).assignee===review.body.assignee;
 const previewBroadcast=()=>{
   if(!text.trim()||availability.broadcasts!==true)return;
   const exact=text.trim(),target=audience;
   void mutation.prepare({action:"previewBroadcast",audience:target,text:exact},r=>{
     const p=row(r.preview),actionId=string(p.actionId),revision=p.revision,count=p.count;
     if(!actionId||!validDate(p.expiresAt)||p.audience!==target||p.text!==exact||!(typeof revision==="string"||Number.isSafeInteger(revision))||!(count===null||typeof count==="number"&&Number.isSafeInteger(count)&&count>=0))return null;
     return {expiresAt:p.expiresAt,body:{action:"confirmBroadcast",actionId,revision,audience:target,text:exact,count,confirm:true},
       summary:[[c.target,audienceLabel(target)],[c.message,exact],[l.count,count]],extra:<p className="ig-owner-muted">{string(p.countNote)||l.dynamic}</p>};
   });
 };
 const reviewDecision=(item:Row)=>{
   const id=string(item.id),revision=num(item.revision);if(!id||revision===null||!Number.isSafeInteger(revision)||availability.decisions!==true)return;
   const requested=decisionChoice[id]??{state:"accepted",assignee:"owner"},assignee=requested.state==="assigned"?requested.assignee:null;
   mutation.localReview({body:{action:"reviewDecision",id,revision,state:requested.state,assignee,confirm:true},
     summary:[[c.target,id],[l.delivered,item.text],[c.status,stateLabel(requested.state)],[l.assignee,assignee==="owner"?l.owner:assignee==="submitter"?l.submitter:"—"]]});
 };
 const metric=row(d?.metrics),format=new Intl.NumberFormat(localeFor(lang));
 const metrics:Array<[string,unknown]>=[[l.registered,metric.registered],[l.active,metric.active],["Free",metric.free],["Pro",metric.pro],["Ultra",metric.ultra],[l.modelUsage,metric.modelUsage],[l.errorRate,metric.errorRate],[l.apiSpend,metric.apiSpend]];
 return <section className="ig-owner-section" data-owner-section={mode}>
  <SectionHead title={c[mode]} refresh={async()=>{if(await resource.refresh())mutation.clearBlock();}} loading={resource.status==="loading"||mutation.busy||!!mutation.review}/>
  <ResourceStatus status={resource.status} onRetry={resource.refresh}/>
  {resource.status==="ready"&&mode==="analytics"&&<>
   <h4>{c.metrics}</h4>
   <div className="ig-owner-metric-grid">{metrics.map(([label,value])=><div className="ig-owner-panel" key={label}><p className="ig-owner-muted">{label}</p><strong data-unavailable={num(value)===null}>{num(value)===null?c.unavailable:format.format(num(value)!)}</strong></div>)}</div>
   <KeyValues items={[[c.source,metric.subscriptionSource],[c.date,DateValue(metric.updatedAt,lang)]]}/>
   <div className="ig-owner-panel"><h4>{l.polls}</h4>
    {availability.polls!==true?<p>{c.unavailable}</p>:rows(d?.polls).length?rows(d?.polls).map((poll,i)=>{
      const result=row(poll.result);return <article className="ig-owner-row" key={string(poll.id)||i}><div><strong>{string(poll.title)||c.unknown}</strong><small>{string(poll.status)||c.unknown}</small><KeyValues items={[[l.voted,result.voted],[l.skipped,result.skipped]]}/>
      {!result.suppressed&&rows(result.choices).map((o,j)=><p key={j}>{string(o.label)}: {num(o.percent)!==null?format.format(num(o.percent)!)+"%":c.unavailable}</p>)}</div></article>;
    }):<p>{c.empty}</p>}
   </div>
  </>}
  {resource.status==="ready"&&mode==="notifications"&&<>
   {availability.broadcasts===true?<div className="ig-owner-panel">
    <label>{c.segments}<select aria-label={c.segments} value={audience} disabled={busy} onChange={e=>setAudience(e.target.value as Audience)}>{audiences.map(a=><option key={a} value={a}>{audienceLabel(a)}</option>)}</select></label>
    <label>{c.message}<textarea value={text} maxLength={280} disabled={busy} dir="auto" onChange={e=>setText(e.target.value)}/></label>
    <p className="ig-owner-muted">{l.dynamic}</p>
    <button className="ig-owner-primary" disabled={busy||!text.trim()} type="button" onClick={previewBroadcast}>{c.sendNotification}</button>
   </div>:<p role="alert">{c.unavailable} · {c.notifications}</p>}
   <MutationFeedback mutation={mutation} validate={complete}/>
   {receipt&&<p role="status">{c.id}: <bdi>{receipt}</bdi></p>}
   <div className="ig-owner-panel"><h4>{l.broadcasts}</h4>
    {availability.broadcasts!==true?<p>{c.unavailable}</p>:rows(d?.broadcasts).length?rows(d?.broadcasts).map((b,i)=><article className="ig-owner-panel" key={string(b.id)||i}><p dir="auto">{string(b.text)}</p><KeyValues items={[[c.segments,audienceLabel(b.audience)],[l.count,b.count],[l.acknowledged,b.acknowledged],[c.date,DateValue(b.publishedAt,lang)],[c.id,b.id]]}/></article>):<p>{c.empty}</p>}
   </div>
  </>}
  {resource.status==="ready"&&mode==="decisions"&&<>
   <MutationFeedback mutation={mutation} validate={complete}/>
   {receipt&&<p role="status">{c.id}: <bdi>{receipt}</bdi></p>}
   {availability.decisions!==true?<p role="alert">{c.unavailable} · {c.decisions}</p>:rows(d?.decisions).length?rows(d?.decisions).map((idea,i)=>{
     const id=string(idea.id),choice=decisionChoice[id]??{state:"accepted" as const,assignee:"owner" as const};
     return <article className="ig-owner-panel" key={id||i}>
      <h4>{l.delivered}</h4><p dir="auto" style={{whiteSpace:"pre-wrap"}}>{string(idea.text)||c.unavailable}</p>
      <KeyValues items={[[c.id,id],[c.status,stateLabel(idea.state)],[l.assignee,idea.assignee==="owner"?l.owner:idea.assignee==="submitter"?l.submitter:"—"],[c.date,DateValue(idea.submittedAt,lang)]]}/>
      <div className="ig-owner-fields"><label>{c.action}<select aria-label={c.action} value={choice.state} disabled={busy} onChange={e=>setDecisionChoice(prev=>({...prev,[id]:{...choice,state:e.target.value as typeof choice.state}}))}><option value="accepted">{l.accepted}</option><option value="rejected">{l.rejected}</option><option value="assigned">{l.assigned}</option></select></label>
      {choice.state==="assigned"&&<label>{l.assignee}<select aria-label={l.assignee} value={choice.assignee} disabled={busy} onChange={e=>setDecisionChoice(prev=>({...prev,[id]:{...choice,assignee:e.target.value as typeof choice.assignee}}))}><option value="owner">{l.owner}</option><option value="submitter">{l.submitter}</option></select></label>}</div>
      <button className="ig-owner-primary" disabled={busy||!id||num(idea.revision)===null} type="button" onClick={()=>reviewDecision(idea)}>{c.preview}</button>
     </article>;
   }):<div className="ig-owner-panel"><p>{c.empty}</p></div>}
  </>}
 </section>;
}
