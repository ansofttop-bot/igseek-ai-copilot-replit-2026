import {useEffect,useRef,useState} from "react";
import {useLang} from "@/lib/i18n";
import {row,rows,strings,string,num,validDate,type Row} from "./owner-client";
import {DateValue,KeyValues,MutationFeedback,ResourceStatus,SectionHead,useOwnerCopy,useOwnerMutation,useOwnerResource,type Review} from "./OwnerShared";
function CommandResult({result}:{result:Row}){
 const c=useOwnerCopy(),lang=useLang(),d=row(result.result),health=row(d.health),settings=row(d.settings),metrics=row(d.metrics??(result.operation==="analytics"?d:null));
 const items:Array<[string,unknown]>=[[c.action,result.operation],[c.status,d.state??result.kind]];
 const account=row(d.account);
 if(string(account.uid))items.push([c.uid,account.uid],[c.role,account.role],[c.plan,row(account.subscription).plan]);
 if(Object.keys(health).length)items.push([c.runtime,row(health.runtime).state],[c.provider,row(health.provider).state],[c.storage,row(health.storage).state],[c.deployment,row(health.deployment).state],[c.commit,row(health.deployment).commit]);
 if(result.section==="telegram")items.push([c.target,d.destinationLabel],[c.status,d.available===true?c.ready:d.available===false?c.unavailable:d.state],[c.id,d.messageId],[c.date,DateValue(d.publishedAt,lang)]);
 if(Object.keys(settings).length)items.push([c.maintenance,settings.maintenance],[c.paused,settings.paused],[c.disabledModels,strings(settings.disabledModels).join(", ")||"—"],[c.disabledFeatures,strings(settings.disabledFeatures).join(", ")||"—"]);
 if(Object.keys(metrics).length)items.push([c.metrics,metrics.registered],[c.status,metrics.active],["Free",metrics.free],["Pro",metrics.pro],["Ultra",metrics.ultra],[c.source,metrics.subscriptionSource]);
 for(const key of ["actionId","broadcastId","revision"] as const)if(string(d[key]))items.push([c.id,d[key]]);
 const accounts=rows(d.accounts),decisions=rows(d.decisions),broadcasts=rows(d.broadcasts);
 return <section className="ig-owner-panel" data-owner-command-result>
  <h4>{c.result}</h4><KeyValues items={items}/>
  {accounts.map((a,i)=><div className="ig-owner-row" key={string(a.uid)||i}><div><strong>{string(a.uid)}</strong><small>{string(a.role)} · {string(row(a.subscription).plan)}</small></div></div>)}
  {decisions.map((a,i)=><div className="ig-owner-row" key={string(a.id)||i}><div><strong dir="auto">{string(a.text)}</strong><small>{string(a.state)} · {DateValue(a.submittedAt,lang)||c.unknown}</small></div></div>)}
  {broadcasts.map((a,i)=><div className="ig-owner-row" key={string(a.id)||i}><div><strong dir="auto">{string(a.text)}</strong><small>{string(a.audience)} · {DateValue(a.publishedAt,lang)||c.unknown}</small></div></div>)}
 </section>;
}
export function OwnerCommand(){
 const c=useOwnerCopy(),lang=useLang(),resource=useOwnerResource("command"),[command,setCommand]=useState(""),[thinking,setThinking]=useState(false),[error,setError]=useState(false),[result,setResult]=useState<Row|null>(null),lock=useRef(false);
 const mutation=useOwnerMutation(resource.call,r=>setResult(r)),uncertainCommand=useRef<string|null>(null);
 useEffect(()=>{if(mutation.blocked)uncertainCommand.current=command.trim();},[mutation.blocked]);
 const repeatBlocked=!!uncertainCommand.current&&uncertainCommand.current===command.trim();
 const duplicateWarning=lang==="ru"?"Предыдущий результат этой команды не подтверждён. Сначала проверьте фактическое состояние или место доставки; не создавайте дубликат.":
 lang==="es"?"El resultado anterior no está confirmado. Comprueba el destino antes de crear un duplicado.":lang==="fr"?"Le résultat précédent n’est pas confirmé. Vérifiez la destination avant toute nouvelle tentative.":lang==="ar"?"النتيجة السابقة غير مؤكدة. تحقق من الوجهة قبل إنشاء نسخة مكررة.":"The previous result of this command is unconfirmed. Verify the actual state or destination before creating a replacement.";
 const busy=thinking||mutation.busy||!!mutation.review||mutation.blocked;
 function parseReview(response:Row,exact:string):Review|null{
   const confirmation=row(response.confirmation),d=row(response.result),preview=row(d.preview),actionId=string(confirmation.actionId),token=string(confirmation.confirmationToken),expires=confirmation.expiresAt,revision=confirmation.expectedRevision;
   if(!validDate(expires)||!string(response.operation))return null;
   const body:Row={action:"confirm",command:exact,confirm:true};
   const summary:Array<[string,unknown]>=[[c.action,response.operation]];
   let extra:string|undefined;
   if(response.section==="access"&&token){
     const a=row(d.account),change=row(d.change);
     if(!string(a.uid)||!string(change.type))return null;
     body.confirmationToken=token;summary.push([c.target,a.uid],[c.role,a.role],[c.action,change.type]);
     if(change.type==="subscription")summary.push([c.plan,change.plan],[c.duration,change.durationDays===36500?c.lifetime:change.durationDays]);
     if(change.type==="grant")summary.push([c.capabilities,strings(change.capabilities).join(", ")]);
     extra=string(d.warning);
   }else if(response.section==="operations"&&actionId&&(typeof revision==="string"||Number.isSafeInteger(revision))){
     const s=row(preview.settings);if(typeof s.maintenance!=="boolean"||typeof s.paused!=="boolean"||!Array.isArray(s.disabledModels)||!Array.isArray(s.disabledFeatures))return null;
     body.actionId=actionId;body.expectedRevision=revision;
     summary.push([c.maintenance,s.maintenance],[c.paused,s.paused],[c.disabledModels,strings(s.disabledModels).join(", ")||"—"],[c.disabledFeatures,strings(s.disabledFeatures).join(", ")||"—"]);extra=c.opsNote;
   }else if(response.section==="telegram"&&actionId&&(typeof revision==="string"||Number.isSafeInteger(revision))){
     if(preview.destinationType!=="channel"||preview.destinationLabel!=="IGseek Developer Channel"||!string(preview.text)||preview.expectedRevision!==revision)return null;
     body.actionId=actionId;body.expectedRevision=revision;
     summary.push([c.target,preview.destinationLabel],[c.message,preview.text]);
   }else if(response.section==="community"&&actionId&&(typeof revision==="string"||Number.isSafeInteger(revision))){
     const p=Object.keys(preview).length?preview:d,count=confirmation.count;
     if(!["all","free","pro","ultra"].includes(string(p.audience))||!string(p.text)||!(count===null||typeof count==="number"&&Number.isSafeInteger(count)&&count>=0)||p.count!==count)return null;
     body.actionId=actionId;body.expectedRevision=revision;body.count=count;
     summary.push([c.target,p.audience],[c.message,p.text],[c.accounts,count]);extra=string(p.countNote);
   }else return null;
   return {summary,body,expiresAt:expires,extra:extra?<p>{extra}</p>:undefined};
 }
 async function run(){
   const exact=command.trim();if(!exact||lock.current||busy||repeatBlocked)return;
   lock.current=true;setThinking(true);setError(false);setResult(null);
   try{const r=await resource.call({body:{action:"run",command:exact}});
     if(r.ok!==true)throw Error();
     if(r.kind==="read"){setResult(r);return;}
     if(r.kind==="preview"){const review=parseReview(r,exact);if(!review)throw Error();mutation.localReview(review);return;}
     throw Error();
   }catch{setError(true);}
   finally{lock.current=false;setThinking(false);}
 }
 const complete=(r:Row)=>{
   const d=row(r.result);if(r.ok!==true||r.kind!=="result")return false;
   if(r.section==="telegram")return d.state==="succeeded"&&d.destinationLabel==="IGseek Developer Channel"&&typeof d.messageId==="number"&&Number.isSafeInteger(d.messageId)&&d.messageId>0;
   return d.state==="succeeded"||r.section==="access"&&d.ok===true&&!!string(d.actionId)&&!!string(row(d.account).uid);
 };
 return <section className="ig-owner-section" data-owner-section="command">
  <SectionHead title={c.command} refresh={async()=>{if(await resource.refresh())mutation.clearBlock();}} loading={resource.status==="loading"||mutation.busy||!!mutation.review}/>
  <ResourceStatus status={resource.status} onRetry={resource.refresh}/>
  {resource.status==="ready"&&<><div className="ig-owner-panel">
    <form className="ig-owner-section" onSubmit={e=>{e.preventDefault();void run();}}>
     <label>{c.writeCommand}<textarea value={command} dir="auto" maxLength={1000} disabled={busy} onChange={e=>setCommand(e.target.value)} placeholder="status / analytics / telegram / maintenance:on"/></label>
     <button type="submit" className="ig-owner-primary" disabled={busy||!command.trim()||repeatBlocked}>{thinking?c.loading:c.send}</button>
    </form>
   </div>
   {error&&<p role="alert">{c.failed}</p>}
   {repeatBlocked&&<p role="alert">{duplicateWarning}</p>}
   <MutationFeedback mutation={mutation} validate={complete}/>
   {result&&<CommandResult result={result}/>}
   <section className="ig-owner-panel"><h4>{c.availableActions}</h4>
    <div className="ig-owner-list">{rows(resource.data?.operations).map((op,i)=><div className="ig-owner-row" key={string(op.id)||i}>
     <div><strong dir="auto">{string(op.label)||string(op.id)}</strong><small dir="auto">{string(op.description)}</small></div>
     <button className="ig-owner-btn" disabled={busy||!string(op.id)} type="button" onClick={()=>setCommand(string(op.id))}>{string(op.id)||c.unknown}</button>
    </div>)}</div>
    {!rows(resource.data?.operations).length&&<p>{c.unavailable}</p>}
   </section>
  </>}
 </section>;
}
