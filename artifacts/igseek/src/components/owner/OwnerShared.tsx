import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {useLang,localeFor} from "@/lib/i18n";
import {RefreshCw} from "lucide-react";
import {ownerCopy} from "./owner-copy";
import {ownerRequest,OwnerRequestError,dateText,validDate,type OwnerSection,type Row} from "./owner-client";

export function OriginMark(){return <svg className="ig-origin-mark" data-origin-mark="verified-check" viewBox="0 0 32 32" fill="none" aria-hidden="true">
 <path d="M16 1.8C18.1 1.8 19 4.2 21 5C23 5.8 25.3 4.8 26.8 6.3C28.3 7.8 27.3 10.1 28.1 12.1C28.9 14.1 31.2 15 31.2 17.1C31.2 19.2 28.9 20.1 28.1 22.1C27.3 24.1 28.3 26.4 26.8 27.9C25.3 29.4 23 28.4 21 29.2C19 30 18.1 32 16 32C13.9 32 13 30 11 29.2C9 28.4 6.7 29.4 5.2 27.9C3.7 26.4 4.7 24.1 3.9 22.1C3.1 20.1 .8 19.2 .8 17.1C.8 15 3.1 14.1 3.9 12.1C4.7 10.1 3.7 7.8 5.2 6.3C6.7 4.8 9 5.8 11 5C13 4.2 13.9 1.8 16 1.8Z" fill="#a74c50" transform="translate(0 -1) scale(1 .97)"/>
 <path d="m9.7 16 4.1 4.1 8.3-8.8" stroke="#fff" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round"/>
 </svg>;}

export const useOwnerCopy=()=>ownerCopy[useLang()];
const Context=createContext<{uid:string;onRevoked:()=>void}|null>(null);
export function OwnerProvider({uid,onRevoked,children}:{uid:string;onRevoked:()=>void;children:ReactNode}){return <Context.Provider value={{uid,onRevoked}}>{children}</Context.Provider>;}
export function useOwnerApi(section:OwnerSection){
 const context=useContext(Context);if(!context)throw new Error("Missing verified owner context");
 const scope=useRef<AbortController|null>(null);
 useEffect(()=>{const abort=new AbortController();scope.current=abort;return()=>{abort.abort();scope.current=null;};},[context.uid,section]);
 return async ({query,body}:{query?:Record<string,string>;body?:Row}={})=>{
   const signal=scope.current?.signal;if(!signal||signal.aborted)throw new Error("Owner section closed");
   try{return await ownerRequest(context.uid,section,{query,body,signal});}
   catch(e){if(!signal.aborted&&e instanceof OwnerRequestError&&(e.status===401||e.status===403))context.onRevoked();throw e;}
 };
}
export function useOwnerResource(section:OwnerSection,query:Record<string,string>={}){
 const call=useOwnerApi(section),[data,setData]=useState<Row|null>(null),[status,setStatus]=useState<"loading"|"ready"|"error">("loading");
 const generation=useRef(0),lastQuery=JSON.stringify(query);
 const refresh=async()=>{const id=++generation.current;setStatus("loading");try{const d=await call({query});if(id===generation.current){setData(d);setStatus("ready");return true;}}catch(e){if(id===generation.current){setData(null);setStatus("error");}}return false;};
 useEffect(()=>{void refresh();return()=>{generation.current++;};},[section,lastQuery]);
 return {data,status,refresh,call};
}
export function SectionHead({title,refresh,loading}:{title:string;refresh:()=>unknown;loading?:boolean}){const c=useOwnerCopy();return <header className="ig-owner-heading"><h3>{title}</h3><button className="ig-owner-btn" type="button" onClick={()=>void refresh()} disabled={loading} aria-label={c.refresh} title={c.refresh}><RefreshCw size={17} aria-hidden="true"/></button></header>;}
export function ResourceStatus({status,onRetry}:{status:"loading"|"ready"|"error";onRetry:()=>unknown}){const c=useOwnerCopy();if(status==="ready")return null;return <div className="ig-owner-panel"><p role={status==="loading"?"status":"alert"}>{status==="loading"?c.loading:c.unavailable}</p>{status==="error"&&<button type="button" className="ig-owner-btn" onClick={()=>void onRetry()}>{c.retry}</button>}</div>;}
export function KeyValues({items}:{items:Array<[string,unknown]>}){const c=useOwnerCopy();return <dl className="ig-owner-kv">{items.map(([label,value],i)=><div key={label+":"+i}><dt>{label}</dt><dd dir="auto">{typeof value==="string"&&value.trim()?value:typeof value==="number"&&Number.isFinite(value)?value:typeof value==="boolean"?(value?c.yes:c.no):c.unavailable}</dd></div>)}</dl>;}
export function DateValue(value:unknown,lang:ReturnType<typeof useLang>){return dateText(value,localeFor(lang))??null;}
export type Review={summary:Array<[string,unknown]>;expiresAt?:string;body:Row;extra?:ReactNode};
/** Preview and confirmation are separate. A failed or unknown confirmation is not retried automatically. */
export function useOwnerMutation(call:(args:{body:Row})=>Promise<Row>,onSuccess:(r:Row)=>void){
 const c=useOwnerCopy(),lock=useRef(false),[busy,setBusy]=useState(false),[review,setReview]=useState<Review|null>(null),[notice,setNotice]=useState<{ok:boolean;text:string}|null>(null),[blocked,setBlocked]=useState(false);
 const prepare=async(body:Row,parse:(r:Row)=>Review|null)=>{
   if(lock.current||blocked)return;lock.current=true;setBusy(true);setReview(null);setNotice(null);
   try{const r=await call({body}),next=parse(r);if(!next)throw Error();setReview(next);}catch{setNotice({ok:false,text:c.failed});}finally{lock.current=false;setBusy(false);}
 };
 const localReview=(next:Review)=>{if(!lock.current&&!blocked){setReview(next);setNotice(null);}};
 const confirm=async(validate:(r:Row,review:Review)=>boolean)=>{
   if(lock.current||blocked||!review||review.expiresAt&&(!validDate(review.expiresAt)||Date.parse(review.expiresAt)<=Date.now()))return;
   lock.current=true;setBusy(true);setNotice(null);const snapshot=review;setReview(null);
   try{const r=await call({body:snapshot.body});if(!validate(r,snapshot)){setBlocked(true);setNotice({ok:false,text:c.failed});return;}setNotice({ok:true,text:c.saved});onSuccess(r);}
   catch{setBlocked(true);setNotice({ok:false,text:c.failed});}
   finally{lock.current=false;setBusy(false);}
 };
 return {busy,blocked,review,notice,prepare,localReview,confirm,cancel:()=>setReview(null),clearBlock:()=>setBlocked(false)};
}
export function MutationFeedback({mutation,validate}:{mutation:ReturnType<typeof useOwnerMutation>;validate:(r:Row,review:Review)=>boolean}){
 const c=useOwnerCopy(),[now,setNow]=useState(Date.now);
 useEffect(()=>{if(!mutation.review?.expiresAt)return;const id=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(id);},[mutation.review?.expiresAt]);
 const expired=!!mutation.review?.expiresAt&&(!validDate(mutation.review.expiresAt)||Date.parse(mutation.review.expiresAt)<=now);
 return <>{mutation.review&&<section className="ig-owner-confirm" role="alertdialog" aria-modal="false" aria-label={c.preview} data-owner-review>
   <h4>{c.preview}</h4><KeyValues items={mutation.review.summary}/>{mutation.review.extra}
   {expired&&<p role="alert">{c.expired}</p>}
   <div className="ig-owner-actions"><button type="button" className="ig-owner-btn" disabled={mutation.busy} onClick={mutation.cancel}>{c.cancel}</button>
   <button type="button" className="ig-owner-primary" disabled={mutation.busy||expired} onClick={()=>void mutation.confirm(validate)}>{c.confirm}</button></div>
 </section>}{mutation.notice&&<p className="ig-owner-receipt" role={mutation.notice.ok?"status":"alert"}>{mutation.notice.text}</p>}</>;
}
