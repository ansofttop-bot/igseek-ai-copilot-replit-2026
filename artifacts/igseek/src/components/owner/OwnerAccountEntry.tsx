import {useEffect,useRef,useState,type ReactNode} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {Activity,BarChart3,BookOpen,ChevronRight,ClipboardCheck,Command,KeyRound,OctagonAlert,Radio,Tally5,UsersRound,X} from "lucide-react";
import type {OwnerIdentity} from "./owner-identity";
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
/** Entry uses the same server-authoritative owner identity as the main settings hero. */
export function OwnerAccountEntry({ownerId,identity,fallback,integrated=false}:{ownerId:string;identity:OwnerIdentity;fallback?:ReactNode;integrated?:boolean}){
 const c=useOwnerCopy(),[open,setOpen]=useState(false),[busy,setBusy]=useState(false);
 const trigger=useRef<HTMLButtonElement>(null),opening=useRef(false);
 useEffect(()=>{if(!identity.valid)setOpen(false);},[identity.valid]);
 async function openVerified(){
   if(opening.current)return;opening.current=true;setBusy(true);
   try{if(await identity.refresh())setOpen(true);}finally{opening.current=false;setBusy(false);}
 }
 if(!identity.valid)return identity.checked?fallback??null:null;
 return <div className={"ig-owner-entry"+(integrated?" ig-owner-entry-inline":"")} data-owner-verified>
   {!integrated&&<span className="ig-owner-badge"><OriginMark/>{c.origin} · {c.founder}</span>}
   <button ref={trigger} type="button" className="ig-owner-entry-button" data-owner-entry aria-haspopup="dialog" aria-expanded={open} aria-label={c.open} disabled={busy} onClick={()=>void openVerified()}>
    <Command size={19} aria-hidden="true"/><span><strong>{c.owner}</strong>{!integrated&&<small>{c.description}</small>}</span><ChevronRight size={18} aria-hidden="true"/>
   </button>
   {open&&<OwnerConsole key={ownerId} uid={ownerId} onRevoked={identity.revoke} onClose={()=>{setOpen(false);requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));}}/>}
 </div>;
}
