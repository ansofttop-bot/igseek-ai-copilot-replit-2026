import type {CreatorChatKind} from "@/lib/creator-chat-contract";
import {lazy,Suspense,useEffect,useRef,useState} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {BadgeCheck, ChartNoAxesColumnIncreasing, ChevronRight, LayoutGrid, MessageCircle, Palette, UsersRound, X} from "lucide-react";
import {auth} from "@/lib/firebase";
import {useLang,localeFor} from "@/lib/i18n";
import {creatorRequest,isCurrentCreatorOwner} from "./creator-request";
import {readCreatorAccess,readCreatorStats,type CreatorAccess,type CreatorStats,type TelegramDraft} from "./creator-contract";
import {creatorCopy} from "./creator-copy";
import {CreatorTelegram} from "./CreatorTelegram";
import {CreatorConsentDialog,creatorConsentLabel} from "./CreatorConsent";
import "./creator.css";

const CreatorChats=lazy(()=>import("./CreatorChats").then(m=>({default:m.CreatorChats})));
import {CreatorCustomization} from "./CreatorCustomization";

function CreatorOverview({ownerId}:{ownerId:string}){
  const lang=useLang(),c=creatorCopy[lang];
  const [data,setData]=useState<CreatorStats|null>(null),[status,setStatus]=useState<"loading"|"ready"|"error">("loading");
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const abort=new AbortController();setStatus("loading");setData(null);
    void creatorRequest(ownerId,"/api/creator/stats",{signal:abort.signal}).then(response=>{
      if(abort.signal.aborted)return;
      const r=response as Record<string,unknown>,result=r.ok===true?readCreatorStats(r.stats):null;
      if(!result){setStatus("error");return;}setData(result);setStatus("ready");
    }).catch(()=>{if(!abort.signal.aborted)setStatus("error");});
    return()=>abort.abort();
  },[ownerId,refresh]);
  if(status==="loading")return <p role="status">{c.loading}</p>;
  if(status==="error")return <div className="ig-creator-empty"><p role="alert">{c.error}</p><button className="ig-creator-secondary" type="button" onClick={()=>setRefresh(n=>n+1)}>{c.retry}</button></div>;
  const metric=(label:string,value:number|null)=><div className="ig-creator-metric" key={label}>
    <dt>{label}</dt><dd>{value===null?<span className="ig-creator-unavailable">{c.unavailable}</span>:new Intl.NumberFormat(localeFor(lang)).format(value)}</dd>
  </div>;
  const subscriptions=data?.subscriptions??null;
  return <section className="ig-creator-overview" data-creator-overview>
    <div className="ig-creator-section-head"><UsersRound size={19} aria-hidden="true"/><h3>{c.community}</h3></div>
    <dl className="ig-creator-metrics">{metric(c.users,data?.totalUsers??null)}{metric(c.active,data?.activeUsers??null)}</dl>
    {(data?.totalUsers===null||data?.activeUsers===null)&&<p className="ig-creator-note">{c.noMetrics}</p>}
    <div className="ig-creator-section-head"><ChartNoAxesColumnIncreasing size={19} aria-hidden="true"/><h3>{c.subscriptions}</h3></div>
    <dl className="ig-creator-metrics ig-creator-three">{metric(c.total,subscriptions?.total??null)}{metric(c.pro,subscriptions?.pro??null)}{metric(c.ultra,subscriptions?.ultra??null)}</dl>
    <p className="ig-creator-note">{c.scope}</p>
    {data?.updatedAt&&<p className="ig-creator-note">{c.updated}: <time dateTime={data.updatedAt}>{new Date(data.updatedAt).toLocaleString(localeFor(lang),{dateStyle:"medium",timeStyle:"short"})}</time></p>}
  </section>;
}
type Page="overview"|"chats"|"appearance";
export function CreatorCabinet({ownerId,access,onClose,initialKind}:{initialKind?:CreatorChatKind;ownerId:string;access:CreatorAccess;onClose:()=>void}){
  const lang=useLang(),c=creatorCopy[lang],caps=access.capabilities;
  const tabs=[
    ...(caps.includes("creator:stats")?[{id:"overview" as const,label:c.overview,icon:LayoutGrid}]:[]),
    ...(caps.some(cap=>["creator:ideas","creator:posts","creator:polls"].includes(cap))?[{id:"chats" as const,label:c.chats,icon:MessageCircle}]:[]),
    ...(caps.includes("creator:customization")?[{id:"appearance" as const,label:c.appearance,icon:Palette}]:[]),
  ];
  const [page,setPage]=useState<Page>(initialKind?"chats":tabs[0]?.id??"overview"),[review,setReview]=useState<(TelegramDraft&{expectedText:string})|null>(null);
  const [chatsOpened,setChatsOpened]=useState(!!initialKind||tabs[0]?.id==="chats");
  const contentRef=useRef<HTMLDivElement>(null),returnScroll=useRef(0);
  const current=tabs.some(t=>t.id===page)?page:tabs[0]?.id;
  useEffect(()=>{
    if(current==="chats")setChatsOpened(true);
    if(contentRef.current)contentRef.current.scrollTop=review||current!=="chats"?0:returnScroll.current;
  },[current,review]);
  return <Dialog.Root open onOpenChange={open=>{if(!open)onClose();}}>
    <Dialog.Portal>
      <Dialog.Overlay className="ig-creator-overlay"/>
      <Dialog.Content className="ig-creator-dialog ig-creator-cabinet" data-creator-cabinet>
        <header className="ig-creator-header">
          <div className="ig-creator-heading">
            <span className="ig-creator-badge"><BadgeCheck size={16} aria-hidden="true"/>{c.cofounder}</span>
            <Dialog.Title className="ig-creator-title">{c.cabinet}</Dialog.Title>
            <Dialog.Description>{c.workspaceDescription}</Dialog.Description>
          </div>
          <Dialog.Close asChild><button type="button" className="ig-creator-close" aria-label={c.close}><X size={20} aria-hidden="true"/></button></Dialog.Close>
        </header>
        {tabs.length>0&&<nav className="ig-creator-nav" aria-label={c.cabinet}>
          {tabs.map(({id,label,icon:Icon})=><button type="button" key={id} aria-pressed={current===id} onClick={()=>{setPage(id);if(id!=="chats")setReview(null);}}>
            <Icon size={18} aria-hidden="true"/><span>{label}</span>
          </button>)}
        </nav>}
        <div ref={contentRef} className="ig-creator-content">
          {!current&&<p>{c.noCapability}</p>}
          {current==="overview"&&<CreatorOverview ownerId={ownerId}/>}
          <Suspense fallback={<p role="status">{c.loading}</p>}>
            {chatsOpened&&tabs.some(t=>t.id==="chats")&&<div hidden={current!=="chats"||!!review}><CreatorChats initialKind={initialKind} ownerId={ownerId} verified={true} capabilities={caps}
              onReviewTelegram={draft=>{
                if(caps.includes("creator:posts")&&(draft.kind==="post"||draft.kind==="idea"&&caps.includes("creator:ideas"))&&
                  isCurrentCreatorOwner(ownerId)&&draft.draftId){returnScroll.current=contentRef.current?.scrollTop??0;setReview(draft);}
              }}/></div>}
            {current==="chats"&&review&&caps.includes("creator:posts")&&(review.kind==="post"||caps.includes("creator:ideas"))&&
              <CreatorTelegram key={review.kind+":"+review.draftId} ownerId={ownerId} draft={review} expectedText={review.expectedText} onBack={()=>setReview(null)}/>}
            {current==="appearance"&&<CreatorCustomization ownerId={ownerId} capabilities={caps}/>}
          </Suspense>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

/** Account entry only appears after an authenticated server grant, never from profile metadata. */
export function CreatorAccountEntry({ownerId}:{ownerId:string}){
  const lang=useLang(),c=creatorCopy[lang];
  const [consent,setConsent]=useState<{uid:string;open:boolean}|null>(null);
  const [verified,setVerified]=useState<{uid:string;access:CreatorAccess}|null>(null),[open,setOpen]=useState(false),[checking,setChecking]=useState(false);
  const request=useRef<AbortController|null>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const access=verified?.uid===ownerId&&isCurrentCreatorOwner(ownerId)&&verified.access.role==="cofounder"?verified.access:null;
  const refresh=async(show:boolean)=>{
    request.current?.abort();const abort=new AbortController();request.current=abort;
    if(show)setChecking(true);
    try{
      const data=readCreatorAccess(await creatorRequest(ownerId,"/api/creator/me",{signal:abort.signal}));
      if(abort.signal.aborted)return;
      if(data?.role!=="cofounder"){setVerified(null);setOpen(false);setConsent(data?.consentRequired?{uid:ownerId,open:show}:null);return;}
      setConsent(null);
      setVerified({uid:ownerId,access:data});
      if(!data.capabilities.includes("creator:dashboard"))setOpen(false);
      else if(show)setOpen(true);
    }catch{if(!abort.signal.aborted){setVerified(null);setOpen(false);setConsent(null);}}
    finally{if(!abort.signal.aborted)setChecking(false);}
  };
  useEffect(()=>{
    setVerified(null);setOpen(false);setChecking(false);setConsent(null);
    const stop=auth.onAuthStateChanged(account=>{
      if(account?.uid===ownerId&&!account.isAnonymous)void refresh(false);
      else{request.current?.abort();setVerified(null);setOpen(false);setConsent(null);}
    });
    return()=>{request.current?.abort();stop();};
  },[ownerId]);
  if(!access){
    if(consent?.uid!==ownerId||!isCurrentCreatorOwner(ownerId))return null;
    return <div className="ig-creator-entry"><button type="button" className="ig-creator-entry-button" onClick={()=>void refresh(true)} disabled={checking}>{creatorConsentLabel(lang)}</button>
      {consent.open&&<CreatorConsentDialog ownerId={ownerId} onClose={()=>setConsent({uid:ownerId,open:false})} onComplete={next=>{
        setConsent(null);setVerified({uid:ownerId,access:next});if(next.capabilities.includes("creator:dashboard"))setOpen(true);
      }}/>}</div>;
  }
  const dashboard=access.capabilities.includes("creator:dashboard");
  return <div className="ig-creator-entry" data-creator-access="cofounder">
    <span className="ig-creator-badge"><BadgeCheck size={16} aria-hidden="true"/>{c.cofounder}</span>
    {dashboard&&<button type="button" ref={trigger} className="ig-creator-entry-button" data-creator-entry aria-haspopup="dialog"
      aria-expanded={open} disabled={checking} onClick={()=>void refresh(true)}>
      <span className="ig-creator-entry-icon"><LayoutGrid size={21} aria-hidden="true"/></span>
      <span className="ig-creator-entry-text"><strong>{c.cabinet}</strong><small>{c.workspaceDescription}</small></span>
      <ChevronRight className="ig-creator-chevron" size={18} aria-hidden="true"/>
    </button>}
    {open&&dashboard&&<CreatorCabinet key={ownerId} ownerId={ownerId} access={access} onClose={()=>{setOpen(false);requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));}}/>}
  </div>;
}
