import {useEffect,useRef,useState} from "react";
import {ArrowLeft,CheckCircle2,Send} from "lucide-react";
import {useLang} from "@/lib/i18n";
import {creatorRequest,CreatorRequestError,isCurrentCreatorOwner} from "./creator-request";
import {readTelegramPreview,type TelegramDraft,type TelegramPreview} from "./creator-contract";
import {creatorCopy} from "./creator-copy";

type MessageState = "idle"|"unavailable"|"reviewError"|"expired"|"unconfirmed"|"published"|"already"|"busy"|"sendError"|"rejected";
/** The server creates the expiring preview. No generated draft text is accepted by the publish action. */
export function CreatorTelegram({ownerId,draft,onBack}:{ownerId:string;draft:TelegramDraft;onBack:()=>void}) {
  const c=creatorCopy[useLang()];
  const [preview,setPreview]=useState<TelegramPreview|null>(null),[state,setState]=useState<MessageState>("idle");
  const [working,setWorking]=useState(false),[confirming,setConfirming]=useState(false),[messageId,setMessageId]=useState("");
  const eventLock=useRef(false),controller=useRef<AbortController|null>(null);
  const review=async()=>{
    if(eventLock.current)return;
    eventLock.current=true;setWorking(true);setPreview(null);setConfirming(false);setState("idle");
    const abort=new AbortController();controller.current=abort;
    try{
      const data=await creatorRequest(ownerId,"/api/creator/telegram",{signal:abort.signal}) as Record<string,unknown>;
      if(data.available!==true){if(!abort.signal.aborted)setState("unavailable");return;}
      const next=readTelegramPreview(await creatorRequest(ownerId,"/api/creator/telegram",{method:"POST",
        body:{action:"preview",kind:draft.kind,draftId:draft.draftId},signal:abort.signal}));
      if(abort.signal.aborted)return;
      if(!next){setState("reviewError");return;}
      if(Date.parse(next.expiresAt)<=Date.now()){setState("expired");return;}
      setPreview(next);
    }catch(error){if(!abort.signal.aborted){
      const code=error instanceof CreatorRequestError?error.code:"";
      if(code==="telegram_already_published")setState("already");
      else if(code==="telegram_publication_busy")setState("busy");
      else if(code==="telegram_rejected")setState("rejected");
      else if(code==="telegram_outcome_unconfirmed")setState("unconfirmed");
      else setState("reviewError");
    }}
    finally{if(!abort.signal.aborted){eventLock.current=false;setWorking(false);}}
  };
  useEffect(()=>{void review();return()=>{controller.current?.abort();eventLock.current=false;};},[ownerId,draft.kind,draft.draftId]);
  const publish=async()=>{
    if(eventLock.current||!preview||!confirming||state!=="idle"||!isCurrentCreatorOwner(ownerId))return;
    if(Date.parse(preview.expiresAt)<=Date.now()){setState("expired");setConfirming(false);return;}
    eventLock.current=true;setWorking(true);setConfirming(false);
    const abort=new AbortController();controller.current=abort;
    try{
      const result=await creatorRequest(ownerId,"/api/creator/telegram",{method:"POST",
        body:{action:"publish",kind:draft.kind,draftId:draft.draftId,confirmationToken:preview.confirmationToken,confirm:true},
        signal:abort.signal}) as Record<string,unknown>;
      if(abort.signal.aborted)return;
      if(result.ok!==true||!(typeof result.messageId==="string"&&result.messageId.trim()||Number.isSafeInteger(result.messageId))){
        setState("unconfirmed");return;
      }
      setMessageId(String(result.messageId));setState("published");
    }catch(error){
      if(abort.signal.aborted)return;
      const code=error instanceof CreatorRequestError?error.code:"";
      if(code==="telegram_already_published")setState("already");
      else if(code==="telegram_publication_busy")setState("busy");
      else if(code.includes("expir")||code==="telegram_preview_changed"||code==="telegram_confirmation_invalid")setState("expired");
      // A transport failure may happen after delivery; never enable a blind resend.
      else if(code==="telegram_rejected")setState("rejected");
      else if(code==="telegram_outcome_unconfirmed"||!(error instanceof CreatorRequestError)||error.status>=500)setState("unconfirmed");
      else setState("sendError");
    }finally{if(!abort.signal.aborted){eventLock.current=false;setWorking(false);}}
  };
  const labels:Record<MessageState,string>={idle:"",unavailable:c.notAvailable,reviewError:c.reviewFailed,expired:c.expired,
    unconfirmed:c.unconfirmed,published:c.published,already:c.alreadyPublished,busy:c.busy,sendError:c.postFailed,rejected:c.postFailed};
  return <section className="ig-creator-telegram" data-creator-telegram>
    <button className="ig-creator-back" type="button" onClick={onBack} disabled={working}><ArrowLeft size={17} aria-hidden="true"/>{c.back}</button>
    <h3>{c.telegram}</h3>
    <p>{c.publishHelp}</p>
    {preview&&<>
      <div className="ig-creator-destination"><small>{c.destination}</small><strong dir="auto">{preview.destinationLabel}</strong></div>
      <blockquote dir="auto" className="ig-creator-preview">{preview.text}</blockquote>
      {state==="idle"&&!confirming&&<button type="button" className="ig-creator-primary" disabled={working} onClick={()=>setConfirming(true)}><Send size={17} aria-hidden="true"/>{c.publish}</button>}
      {state==="idle"&&confirming&&<div className="ig-creator-confirm" role="group" aria-label={c.confirm}>
        <strong>{c.confirmHelp}</strong><div className="ig-creator-actions">
          <button type="button" onClick={()=>setConfirming(false)} className="ig-creator-secondary">{c.cancel}</button>
          <button type="button" onClick={()=>void publish()} className="ig-creator-primary" disabled={working}>{c.confirm}</button>
        </div></div>}
    </>}
    {working&&<p role="status">{c.loading}</p>}
    {state!=="idle"&&<p role={state==="published"?"status":"alert"} className="ig-creator-status">
      {state==="published"&&<CheckCircle2 size={18} aria-hidden="true"/>}{labels[state]}
      {state==="published"&&messageId&&<small>{c.delivery}: <bdi>{messageId}</bdi></small>}</p>}
    {(state==="reviewError"||state==="expired"||state==="unavailable"||state==="rejected")&&!working&&
      <button className="ig-creator-secondary" type="button" onClick={()=>void review()}>{c.refresh}</button>}
  </section>;
}
