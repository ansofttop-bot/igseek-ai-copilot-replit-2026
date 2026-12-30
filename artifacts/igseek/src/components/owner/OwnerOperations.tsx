import {useEffect,useState} from "react";
import {useLang} from "@/lib/i18n";
import {row,rows,strings,string,num,validDate,type Row} from "./owner-client";
import {DateValue,KeyValues,MutationFeedback,ResourceStatus,SectionHead,useOwnerCopy,useOwnerMutation,useOwnerResource} from "./OwnerShared";
type Settings={maintenance:boolean;paused:boolean;disabledModels:string[];disabledFeatures:string[]};
function settingsOf(value:unknown):Settings|null{
 const s=row(value);if(typeof s.maintenance!=="boolean"||typeof s.paused!=="boolean"||!Array.isArray(s.disabledModels)||!Array.isArray(s.disabledFeatures))return null;
 return {maintenance:s.maintenance,paused:s.paused,disabledModels:strings(s.disabledModels),disabledFeatures:strings(s.disabledFeatures)};
}
function equal(a:Settings,b:Settings){return a.maintenance===b.maintenance&&a.paused===b.paused&&JSON.stringify([...a.disabledModels].sort())===JSON.stringify([...b.disabledModels].sort())&&JSON.stringify([...a.disabledFeatures].sort())===JSON.stringify([...b.disabledFeatures].sort());}
export function OwnerOperations({mode}:{mode:"monitor"|"emergency"}){
 const c=useOwnerCopy(),lang=useLang(),resource=useOwnerResource("operations"),data=resource.data;
 const actual=settingsOf(data?.settings),previous=settingsOf(data?.previousSettings),revision=string(data?.revision),supportedModels=strings(data?.supportedModels),supportedFeatures=strings(data?.supportedFeatures);
 const [draft,setDraft]=useState<Settings|null>(null);
 useEffect(()=>{if(mode!=="monitor")return;const timer=setInterval(()=>void resource.refresh(),30_000);return()=>clearInterval(timer);},[mode]);
 useEffect(()=>{setDraft(actual);},[data]);
 const mutation=useOwnerMutation(resource.call,()=>void resource.refresh());
 const complete=(r:Row)=>r.state==="succeeded"&&row(r.data).available===true;
 const prepare=(operation:"configure"|"restore")=>{
   const requested=operation==="configure"?draft:previous;
   if(!requested||!revision||data?.available!==true)return;
   void mutation.prepare({action:"preview",operation,expectedRevision:revision,...(operation==="configure"?{settings:requested}:{})},r=>{
     const actionId=string(r.actionId),preview=row(r.preview),next=settingsOf(preview.settings);
     if(!actionId||!validDate(r.expiresAt)||preview.operation!==operation||preview.expectedRevision!==revision||!next||!equal(next,requested))return null;
     return {expiresAt:r.expiresAt,body:{action:operation,expectedRevision:revision,...(operation==="configure"?{settings:requested}:{}),actionId,confirm:true},
       summary:[[c.action,operation==="configure"?c.apply:c.restore],[c.maintenance,next.maintenance],[c.paused,next.paused],[c.disabledModels,next.disabledModels.join(", ")||"—"],[c.disabledFeatures,next.disabledFeatures.join(", ")||"—"]],
       extra:<p className="ig-owner-muted">{c.opsNote}</p>};
   });
 };
 const busy=mutation.busy||!!mutation.review||mutation.blocked;
 const health=row(data?.health),runtime=row(health.runtime),provider=row(health.provider),deployment=row(health.deployment),storage=row(health.storage);
 const rowsOfEvents=rows(data?.recentEvents),controls=row(data?.controls);
 const limitations=lang==="ru"?["Переключение провайдера: недоступно (настроен только один текстовый провайдер).","Откат кода Vercel: недоступен. Восстановление возвращает только предыдущие runtime-параметры."]:
  lang==="es"?["Cambio de proveedor: no disponible (un solo proveedor de texto).","Reversión de código: no disponible; restaurar solo recupera los controles anteriores."]:
  lang==="fr"?["Changement de fournisseur indisponible (un seul fournisseur de texte).","Retour du code indisponible ; restaurer ne récupère que les réglages précédents."]:
  lang==="ar"?["تبديل المزود غير متاح (مزود نصي واحد).","التراجع عن الكود غير متاح؛ الاستعادة تعيد الضوابط السابقة فقط."]:
  ["Provider switching unavailable (only one text provider is configured).","Code rollback unavailable; restore only returns previous runtime controls."];
 return <section className="ig-owner-section" data-owner-section={mode}>
  <SectionHead title={c[mode]} refresh={async()=>{if(await resource.refresh())mutation.clearBlock();}} loading={resource.status==="loading"||mutation.busy||!!mutation.review}/>
  <ResourceStatus status={resource.status} onRetry={resource.refresh}/>
  {resource.status==="ready"&&<p className="ig-owner-muted">{c.opsNote}</p>}
  {resource.status==="ready"&&(row(controls.providerSwitch).available===false||row(controls.deploymentRollback).available===false)&&<div className="ig-owner-panel">
   {row(controls.providerSwitch).available===false&&<p>{limitations[0]}</p>}{row(controls.deploymentRollback).available===false&&<p>{limitations[1]}</p>}
  </div>}
  {resource.status==="ready"&&mode==="monitor"&&<>
   <section className="ig-owner-panel"><h4>{c.health}</h4>
    <KeyValues items={[[c.runtime,runtime.state],[c.uptime,num(runtime.uptimeSeconds)],[c.date,DateValue(runtime.checkedAt,lang)],[c.provider,provider.state],[c.storage,storage.state],[c.deployment,deployment.state],[c.id,deployment.id],[c.commit,deployment.commit],[c.branch,deployment.branch],[c.environment,deployment.environment]]}/>
   </section>
   <div className="ig-owner-panel"><h4>{c.settings}</h4>{actual&&data?.available===true?<KeyValues items={[[c.maintenance,actual.maintenance],[c.paused,actual.paused],[c.disabledModels,actual.disabledModels.join(", ")||"—"],[c.disabledFeatures,actual.disabledFeatures.join(", ")||"—"]]}/>:<p>{c.unavailable}</p>}</div>
  </>}
  {resource.status==="ready"&&mode==="emergency"&&<>
   {draft&&actual&&revision&&data?.available===true?<div className="ig-owner-panel"><h4>{c.settings}</h4>
    <label className="ig-owner-check"><input type="checkbox" checked={draft.maintenance} disabled={busy} onChange={e=>setDraft({...draft,maintenance:e.target.checked})}/>{c.maintenance}</label>
    <label className="ig-owner-check"><input type="checkbox" checked={draft.paused} disabled={busy} onChange={e=>setDraft({...draft,paused:e.target.checked})}/>{c.paused}</label>
    <fieldset><legend>{c.disabledModels}</legend>{supportedModels.length?supportedModels.map(model=><label key={model} className="ig-owner-check"><input type="checkbox" disabled={busy} checked={draft.disabledModels.includes(model)} onChange={e=>setDraft({...draft,disabledModels:e.target.checked?[...draft.disabledModels,model]:draft.disabledModels.filter(x=>x!==model)})}/>{model}</label>):<p>{c.unavailable}</p>}</fieldset>
    <fieldset><legend>{c.disabledFeatures}</legend>{supportedFeatures.length?supportedFeatures.map(feature=><label key={feature} className="ig-owner-check"><input type="checkbox" disabled={busy} checked={draft.disabledFeatures.includes(feature)} onChange={e=>setDraft({...draft,disabledFeatures:e.target.checked?[...draft.disabledFeatures,feature]:draft.disabledFeatures.filter(x=>x!==feature)})}/>{feature}</label>):<p>{c.unavailable}</p>}</fieldset>
    <div className="ig-owner-actions"><button className="ig-owner-primary" disabled={busy||equal(draft,actual)} type="button" onClick={()=>prepare("configure")}>{c.apply}</button><button className="ig-owner-btn" disabled={busy||!previous} type="button" onClick={()=>prepare("restore")}>{c.restore}</button></div>
   </div>:<div className="ig-owner-panel"><p role="alert">{c.unavailable} · {c.storage}</p><p className="ig-owner-muted">{c.opsNote}</p></div>}
   <MutationFeedback mutation={mutation} validate={complete}/>
  </>}
  {resource.status==="ready"&&<section className="ig-owner-panel"><h4>{c.events}</h4>
   {rowsOfEvents.length?rowsOfEvents.map((e,i)=><div className="ig-owner-row" key={string(e.revision)||i}><div><strong>{e.operation==="restore"?c.restore:e.operation==="configure"?c.apply:c.unknown}</strong><small>{DateValue(e.createdAt,lang)||c.unavailable}</small></div></div>):<p>{c.empty}</p>}
  </section>}
 </section>;
}
export function OwnerAudit(){
 const c=useOwnerCopy(),lang=useLang(),resource=useOwnerResource("audit"),items=rows(resource.data?.items);
 return <section className="ig-owner-section" data-owner-section="audit"><SectionHead title={c.audit} refresh={resource.refresh} loading={resource.status==="loading"}/>
 <ResourceStatus status={resource.status} onRetry={resource.refresh}/>
 {resource.status==="ready"&&(items.length?<div className="ig-owner-list">{items.map((e,i)=><article className="ig-owner-panel" key={string(e.id)||i}><KeyValues items={[[c.action,e.action],[c.status,e.outcome],[c.id,e.actionId],[c.date,DateValue(e.createdAt,lang)]]}/></article>)}</div>:<div className="ig-owner-panel"><p>{c.empty}</p></div>)}
 </section>;
}
