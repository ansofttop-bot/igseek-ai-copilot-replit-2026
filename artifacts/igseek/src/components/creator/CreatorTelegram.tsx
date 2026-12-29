import {useEffect,useRef,useState} from "react";
import {ArrowLeft,CheckCircle2,Send} from "lucide-react";
import {useLang} from "@/lib/i18n";
import {creatorRequest,CreatorRequestError,isCurrentCreatorOwner} from "./creator-request";
import {readTelegramPreview,type TelegramDraft,type TelegramPreview} from "./creator-contract";
import {creatorCopy} from "./creator-copy";

const IDEA_COPY={
  en:{heading:"Review private Telegram delivery",help:"Review the exact text and private recipient. Nothing is sent before you confirm.",send:"Send privately",confirm:"Confirm private delivery",ask:"Send this exact text to the indicated private recipient?",sent:"Sent privately",already:"This idea was already sent."},
  ru:{heading:"Проверка личного сообщения в Telegram",help:"Проверьте точный текст и получателя. До подтверждения ничего не отправится в личку.",send:"Отправить в личку",confirm:"Подтвердить личную отправку",ask:"Отправить этот точный текст указанному личному получателю?",sent:"Отправлено в личку",already:"Эта идея уже отправлена."},
  es:{heading:"Revisar envío privado a Telegram",help:"Comprueba el texto y el destinatario privado. No se envía hasta confirmar.",send:"Enviar en privado",confirm:"Confirmar envío privado",ask:"¿Enviar este texto exacto al destinatario privado indicado?",sent:"Enviado en privado",already:"Esta idea ya se envió."},
  fr:{heading:"Vérifier l’envoi privé sur Telegram",help:"Vérifiez le texte et le destinataire privé. Rien n’est envoyé avant confirmation.",send:"Envoyer en privé",confirm:"Confirmer l’envoi privé",ask:"Envoyer ce texte exact au destinataire privé indiqué ?",sent:"Envoyé en privé",already:"Cette idée a déjà été envoyée."},
  ar:{heading:"مراجعة إرسال خاص عبر تيليغرام",help:"راجع النص والمستلم الخاص. لن يتم الإرسال قبل التأكيد.",send:"إرسال خاص",confirm:"تأكيد الإرسال الخاص",ask:"هل ترسل هذا النص إلى المستلم الخاص المحدد؟",sent:"تم الإرسال بشكل خاص",already:"أُرسلت هذه الفكرة بالفعل."},
} as const;
type MessageState = "idle"|"unavailable"|"reviewError"|"expired"|"unconfirmed"|"published"|"already"|"busy"|"sendError"|"rejected";
/** The server creates the expiring preview. No generated draft text is accepted by the publish action. */
export function CreatorTelegram({ownerId,draft,onBack}:{ownerId:string;draft:TelegramDraft;onBack:()=>void}) {
  const lang=useLang(),c=creatorCopy[lang],idea=draft.kind==="idea"?IDEA_COPY[lang]:null,destinationType=draft.kind==="idea"?"private":"channel";
  const [preview,setPreview]=useState<TelegramPreview|null>(null),[state,setState]=useState<MessageState>("idle");
  const [working,setWorking]=useState(false),[confirming,setConfirming]=useState(false),[messageId,setMessageId]=useState("");
  const eventLock=useRef(false),controller=useRef<AbortController|null>(null);
  const review=async()=>{
    if(eventLock.current)return;
    eventLock.current=true;setWorking(true);setPreview(null);setConfirming(false);setState("idle");
    const abort=new AbortController();controller.current=abort;
    try{
      const data=await creatorRequest(ownerId,"/api/creator/telegram?kind="+draft.kind,{signal:abort.signal}) as Record<string,unknown>;
      if(data.available!==true||data.destinationType!==destinationType){if(!abort.signal.aborted)setState("unavailable");return;}
      const next=readTelegramPreview(await creatorRequest(ownerId,"/api/creator/telegram",{method:"POST",
        body:{action:"preview",kind:draft.kind,draftId:draft.draftId},signal:abort.signal}));
      if(abort.signal.aborted)return;
      if(!next||next.destinationType!==destinationType){setState("reviewError");return;}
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
      if(result.ok!==true||result.destinationType!==destinationType||result.destinationLabel!==preview.destinationLabel||!(typeof result.messageId==="string"&&result.messageId.trim()||Number.isSafeInteger(result.messageId))){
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
    unconfirmed:c.unconfirmed,published:idea?.sent||c.published,already:idea?.already||c.alreadyPublished,busy:c.busy,sendError:c.postFailed,rejected:c.postFailed};
  return <section className="ig-creator-telegram" data-creator-telegram>
    <button className="ig-creator-back" type="button" onClick={onBack} disabled={working}><ArrowLeft size={17} aria-hidden="true"/>{c.back}</button>
    <h3>{idea?.heading||c.telegram}</h3>
    <p>{idea?.help||c.publishHelp}</p>
    {preview&&<>
      <div className="ig-creator-destination"><small>{c.destination}</small><strong dir="auto">{preview.destinationLabel}</strong></div>
      <blockquote dir="auto" className="ig-creator-preview">{preview.text}</blockquote>
      {state==="idle"&&!confirming&&<button type="button" className="ig-creator-primary" disabled={working} onClick={()=>setConfirming(true)}><Send size={17} aria-hidden="true"/>{idea?.send||c.publish}</button>}
      {state==="idle"&&confirming&&<div className="ig-creator-confirm" role="group" aria-label={idea?.confirm||c.confirm}>
        <strong>{idea?.ask||c.confirmHelp}</strong><div className="ig-creator-actions">
          <button type="button" onClick={()=>setConfirming(false)} className="ig-creator-secondary">{c.cancel}</button>
          <button type="button" onClick={()=>void publish()} className="ig-creator-primary" disabled={working}>{idea?.confirm||c.confirm}</button>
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
