import {useEffect,useRef,useState,type ReactNode} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {Activity,BarChart3,BookOpen,ChevronRight,ClipboardCheck,Command,KeyRound,OctagonAlert,Radio,Tally5,UsersRound,X} from "lucide-react";
import {auth} from "@/lib/firebase";
import {isCurrentOwnerAccount,verifiedOwner} from "./owner-client";
import {OriginMark,OwnerProvider,useOwnerCopy} from "./OwnerShared";
import {OwnerAccess} from "./OwnerAccess";
import {OwnerAudit,OwnerOperations} from "./OwnerOperations";
import {OwnerCommunity} from "./OwnerCommunity";
import {OwnerCommand} from "./OwnerCommand";
import {OriginSection} from "./OriginProfile";
import "../creator/creator.css";
import "./owner.css";
type Page="command"|"access"|"releases"|"analytics"|"audit"|"monitor"|"emergency"|"notifications"|"decisions"|"profile";
const navigation=[
 {id:"command",icon:Command},{id:"access",icon:KeyRound},{id:"releases",icon:BookOpen},{id:"analytics",icon:BarChart3},{id:"audit",icon:ClipboardCheck},
 {id:"monitor",icon:Activity},{id:"emergency",icon:OctagonAlert},{id:"notifications",icon:Radio},{id:"decisions",icon:UsersRound},{id:"profile",icon:Tally5}
] as const;
function OwnerConsole({uid,onClose,onRevoked}:{uid:string;onClose:()=>void;onRevoked:()=>void}){
 const c=useOwnerCopy(),[page,setPage]=useState<Page>("command"),body=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(body.current)body.current.scrollTop=0;},[page]);
 return <OwnerProvider uid={uid} onRevoked={onRevoked}><Dialog.Root open onOpenChange={open=>{if(!open)onClose();}}>
  <Dialog.Portal><Dialog.Overlay className="ig-creator-overlay"/>
  <Dialog.Content className="ig-creator-dialog ig-owner-console" data-owner-console>
   <header className="ig-owner-header"><OriginMark/><section>
    <div className="ig-owner-badge">{c.origin} · {c.verified}</div>
    <Dialog.Title>{c.owner}</Dialog.Title><Dialog.Description>{c.description}</Dialog.Description>
   </section><Dialog.Close asChild><button type="button" className="ig-creator-close" aria-label={c.close}><X size={20} aria-hidden="true"/></button></Dialog.Close></header>
   <div className="ig-owner-layout">
    <nav className="ig-owner-nav" role="tablist" aria-label={c.owner}>{navigation.map(({id,icon:Icon})=><button type="button" role="tab" id={"owner-tab-"+id} aria-controls={"owner-panel-"+id} aria-selected={page===id} key={id} onClick={()=>setPage(id)}><Icon size={18} aria-hidden="true"/><span>{c[id]}</span></button>)}</nav>
    <div ref={body} className="ig-owner-body" role="tabpanel" id={"owner-panel-"+page} aria-labelledby={"owner-tab-"+page}>
      {page==="command"?<OwnerCommand/>:page==="access"?<OwnerAccess/>:page==="audit"?<OwnerAudit/>:
       page==="monitor"||page==="emergency"?<OwnerOperations key={page} mode={page}/>:
       page==="analytics"||page==="notifications"||page==="decisions"?<OwnerCommunity key={page} mode={page}/>:
       <OriginSection key={page} mode={page}/>}
    </div>
   </div>
  </Dialog.Content></Dialog.Portal>
 </Dialog.Root></OwnerProvider>;
}
/** A local role, co-owner grant, profile metadata, display name, or email never unlocks the owner account. */
export function OwnerAccountEntry({ownerId,fallback}:{ownerId:string;fallback?:ReactNode}){
 const c=useOwnerCopy(),[checked,setChecked]=useState<string|null>(null),[granted,setGranted]=useState<string|null>(null),[open,setOpen]=useState(false),[busy,setBusy]=useState(false);
 const request=useRef<AbortController|null>(null),trigger=useRef<HTMLButtonElement>(null);
 const revoke=()=>{request.current?.abort();setGranted(null);setOpen(false);setChecked(ownerId);setBusy(false);};
 const valid=granted===ownerId&&isCurrentOwnerAccount(ownerId);
 async function refresh(show:boolean){
   request.current?.abort();const abort=request.current=new AbortController();
   if(show)setBusy(true);
   try{const allowed=await verifiedOwner(ownerId,abort.signal);if(abort.signal.aborted)return;
     setChecked(ownerId);setGranted(allowed?ownerId:null);if(show&&allowed)setOpen(true);else if(!allowed)setOpen(false);
   }catch{if(!abort.signal.aborted){setChecked(ownerId);setGranted(null);setOpen(false);}}
   finally{if(!abort.signal.aborted)setBusy(false);}
 }
 useEffect(()=>{
   setChecked(null);setGranted(null);setOpen(false);setBusy(false);
   const stop=auth.onAuthStateChanged(account=>{if(account?.uid===ownerId&&!account.isAnonymous)void refresh(false);else revoke();});
   return ()=>{request.current?.abort();stop();};
 },[ownerId]);
 if(!valid)return checked===ownerId?fallback??null:null;
 return <div className="ig-owner-entry" data-owner-verified>
   <span className="ig-owner-badge"><OriginMark/>{c.origin} · {c.founder}</span>
   <button ref={trigger} type="button" className="ig-owner-entry-button" data-owner-entry aria-haspopup="dialog" aria-expanded={open} aria-label={c.open} disabled={busy} onClick={()=>void refresh(true)}>
    <OriginMark/><span><strong>{c.owner}</strong><small>{c.description}</small></span><ChevronRight size={18} aria-hidden="true"/>
   </button>
   {open&&<OwnerConsole key={ownerId} uid={ownerId} onRevoked={revoke} onClose={()=>{setOpen(false);requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));}}/>}
 </div>;
}
