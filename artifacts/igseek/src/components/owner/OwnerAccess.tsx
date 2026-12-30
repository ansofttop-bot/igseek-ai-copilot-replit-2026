import {useEffect,useRef,useState} from "react";
import {useLang} from "@/lib/i18n";
import {creatorCapabilities} from "@/components/creator/creator-contract";
import {row,rows,strings,string,validDate,type Row} from "./owner-client";
import {DateValue,KeyValues,MutationFeedback,ResourceStatus,SectionHead,useOwnerCopy,useOwnerMutation,useOwnerResource} from "./OwnerShared";
type Account={uid:string;role:"member"|"cofounder"|"owner";capabilities:string[];consentRequired:boolean;subscription:Row;revision:string;canManage:boolean};
function accountOf(value:unknown):Account|null{
 const a=row(value);if(!string(a.uid)||!["member","cofounder","owner"].includes(string(a.role))||!string(a.revision)||!Array.isArray(a.capabilities))return null;
 return {uid:string(a.uid),role:a.role as Account["role"],capabilities:strings(a.capabilities),consentRequired:a.consentRequired===true,subscription:row(a.subscription),revision:string(a.revision),canManage:a.canManage===true&&a.role!=="owner"};
}
type Change={type:"grant";capabilities:string[]}|{type:"revoke"}|{type:"subscription";plan:"pro"|"ultra";durationDays:number}|{type:"revoke_subscription"};
export function OwnerAccess(){
 const c=useOwnerCopy(),lang=useLang(),[uid,setUid]=useState(""),[query,setQuery]=useState<Record<string,string>>({}),resource=useOwnerResource("access",query);
 const [selected,setSelected]=useState<Account|null>(null),[all,setAll]=useState<Account[]>([]),[next,setNext]=useState<string|null>(null);
 const [operation,setOperation]=useState<Change["type"]>("grant"),[caps,setCaps]=useState<string[]>([]),[plan,setPlan]=useState<"pro"|"ultra">("ultra"),[days,setDays]=useState(36500);
 const lastQuery=useRef(query),[findError,setFindError]=useState(false),[looking,setLooking]=useState(false),lookupSeq=useRef(0);
 useEffect(()=>{
   if(resource.status!=="ready"||!resource.data)return;
   if(query.uid){const a=accountOf(resource.data.account);setSelected(a);setFindError(!a);return;}
   const items=rows(resource.data.accounts).map(accountOf).filter((x):x is Account=>!!x);
   setAll(prev=>query.cursor?[...prev.filter(x=>!items.some(y=>y.uid===x.uid)),...items]:items);
   setNext(string(resource.data.nextCursor)||null);
 },[resource.data,resource.status,query]);
 const lookup=async(exact:string)=>{
   const target=exact.trim();if(!target)return;
   const seq=++lookupSeq.current;setLooking(true);setFindError(false);setSelected(null);
   try{const r=await resource.call({query:{uid:target}}),a=accountOf(r.account);if(seq!==lookupSeq.current)return;
     if(!a||a.uid!==target){setFindError(true);return;}setSelected(a);setCaps(a.capabilities.filter(x=>(creatorCapabilities as readonly string[]).includes(x)));
   }catch{if(seq===lookupSeq.current)setFindError(true);}finally{if(seq===lookupSeq.current)setLooking(false);}
 };
 const independentWarning=lang==="ru"?"Управляемая подписка не изменяет ранее выданные независимые лицензии.":lang==="es"?"La suscripción gestionada no modifica licencias independientes anteriores.":lang==="fr"?"L’abonnement géré ne modifie pas les licences indépendantes antérieures.":lang==="ar"?"لا يغير الاشتراك المدار التراخيص المستقلة السابقة.":"The managed subscription does not alter independent legacy licences.";
 const roleLabel=(r:string)=>r==="owner"?c.ownerRole:r==="cofounder"?c.cofounder:c.member;
 const operationLabel=(o:string)=>o==="grant"?c.grant:o==="revoke"?c.revoke:o==="subscription"?c.assign:c.revokeSubscription;
 const mutation=useOwnerMutation(resource.call,r=>{const a=accountOf(r.account);if(a&&a.uid===selected?.uid){setSelected(a);setCaps(a.capabilities.filter(x=>(creatorCapabilities as readonly string[]).includes(x)));}setQuery({});void resource.refresh();});
 const complete=(r:Row)=>r.ok===true&&!!string(r.actionId)&&!!accountOf(r.account)&&accountOf(r.account)?.uid===selected?.uid;
 const prepare=()=>{
   if(!selected?.canManage)return;
   const change:Change=operation==="grant"?{type:"grant",capabilities:caps}:operation==="subscription"?{type:"subscription",plan,durationDays:days}:{type:operation};
   if(operation==="subscription"&&(!Number.isInteger(days)||days<1||days>36500))return;
   const target=selected.uid;
   void mutation.prepare({action:"preview",uid:target,change},r=>{
     const a=accountOf(r.account),preview=row(r.change),token=string(r.confirmationToken);
     if(!a||a.uid!==target||!a.canManage||!token||!validDate(r.expiresAt)||preview.type!==change.type)return null;
     if(change.type==="grant"&&JSON.stringify(strings(preview.capabilities).sort())!==JSON.stringify([...change.capabilities].sort()))return null;
     if(change.type==="subscription"&&(preview.plan!==change.plan||preview.durationDays!==change.durationDays))return null;
     return {expiresAt:r.expiresAt,body:{action:"confirm",confirmationToken:token},
       summary:[[c.target,a.uid],[c.action,operationLabel(change.type)],...(change.type==="grant"?[[c.capabilities,change.capabilities.join(", ")] as [string,unknown]]:change.type==="subscription"?[[c.plan,change.plan],[c.duration,change.durationDays===36500?c.lifetime:change.durationDays]] as Array<[string,unknown]>:[]),[c.role,roleLabel(a.role)],[c.status,a.subscription.status]],
       extra:string(r.warning)?<p>{r.warning==="owner_subscription_independent_of_legacy"?independentWarning:string(r.warning)}</p>:undefined};
   });
 };
 const busy=mutation.busy||!!mutation.review||mutation.blocked;
 return <section className="ig-owner-section" data-owner-section="access">
  <SectionHead title={c.access} refresh={async()=>{setQuery({});if(await resource.refresh())mutation.clearBlock();if(selected)await lookup(selected.uid);}} loading={resource.status==="loading"||mutation.busy||!!mutation.review}/>
  <div className="ig-owner-panel"><form onSubmit={e=>{e.preventDefault();void lookup(uid);}} className="ig-owner-actions">
    <label style={{flex:1,minWidth:"min(12rem,100%)"}}>{c.uid}<input value={uid} onChange={e=>setUid(e.target.value)} maxLength={128} dir="ltr" disabled={busy}/></label>
    <button className="ig-owner-btn" disabled={!uid.trim()||busy||looking} type="submit">{c.search}</button>
  </form>{findError&&<p role="alert">{c.unavailable} · {c.uid}</p>}{looking&&<p role="status">{c.loading}</p>}</div>
  {selected&&<div className="ig-owner-panel" data-owner-account>
   <h4>{c.target}</h4>
   <KeyValues items={[[c.uid,selected.uid],[c.role,roleLabel(selected.role)],[c.plan,selected.subscription.plan],[c.status,selected.subscription.status],[c.expiry,selected.subscription.durationDays===36500?c.lifetime:DateValue(selected.subscription.expiresAt,lang)],[c.source,selected.subscription.source],[c.managed,selected.subscription.managed===true],[c.consent,selected.consentRequired],[c.capabilities,selected.capabilities.join(", ")]]}/>
   {(Object.keys(row(selected.subscription.legacy)).length>0||Object.keys(row(selected.subscription.ownerGrant)).length>0)&&<KeyValues items={[[c.legacy,row(selected.subscription.legacy).plan],[c.managed,row(selected.subscription.ownerGrant).plan]]}/>}
   {!selected.canManage?<p>{c.ownerProtected}</p>:<>
    <label>{c.action}<select aria-label={c.action} value={operation} disabled={busy} onChange={e=>setOperation(e.target.value as Change["type"])}><option value="grant">{c.grant}</option><option value="revoke">{c.revoke}</option><option value="subscription">{c.assign}</option><option value="revoke_subscription" disabled={selected.subscription.managed!==true}>{c.revokeSubscription}</option></select></label>
    {operation==="grant"&&<fieldset><legend>{c.capabilities}</legend>{creatorCapabilities.map(cap=><label key={cap} className="ig-owner-check"><input type="checkbox" checked={caps.includes(cap)} disabled={busy} onChange={e=>setCaps(prev=>e.target.checked?[...prev,cap]:prev.filter(x=>x!==cap))}/>{cap}</label>)}</fieldset>}
    {operation==="subscription"&&<div className="ig-owner-fields"><label>{c.plan}<select aria-label={c.plan} disabled={busy} value={plan} onChange={e=>setPlan(e.target.value as "pro"|"ultra")}><option value="pro">Pro</option><option value="ultra">Ultra</option></select></label><label>{c.duration}<input type="number" min={1} max={36500} disabled={busy} value={Number.isFinite(days)?days:""} onChange={e=>setDays(e.target.valueAsNumber)}/></label><button className="ig-owner-btn" type="button" disabled={busy} onClick={()=>setDays(36500)}>{c.lifetime}</button></div>}
    <button type="button" className="ig-owner-primary" disabled={busy||operation==="grant"&&caps.length===0||operation==="subscription"&&(!Number.isInteger(days)||days<1||days>36500)||operation==="revoke_subscription"&&selected.subscription.managed!==true} onClick={prepare}>{c.preview}</button>
   </>}
  </div>}
  <MutationFeedback mutation={mutation} validate={complete}/>
  <ResourceStatus status={resource.status} onRetry={resource.refresh}/>
  {resource.status==="ready"&&<div className="ig-owner-panel"><h4>{c.accounts}</h4>
   {all.length===0?<p className="ig-owner-muted">{c.empty}</p>:<div className="ig-owner-list">{all.map(a=><div className="ig-owner-row" key={a.uid}><div><strong dir="ltr">{a.uid}</strong><small>{roleLabel(a.role)} · {string(a.subscription.plan)||c.unknown}</small></div><button className="ig-owner-btn" type="button" disabled={busy||looking} onClick={()=>{setUid(a.uid);void lookup(a.uid);}}>{c.target}</button></div>)}</div>}
   {next&&<button className="ig-owner-btn" disabled={busy} type="button" onClick={()=>setQuery({cursor:next})}>{c.next}</button>}
  </div>}
 </section>;
}
