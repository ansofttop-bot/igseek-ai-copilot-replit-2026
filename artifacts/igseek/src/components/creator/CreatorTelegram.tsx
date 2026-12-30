import {useEffect,useRef,useState} from "react";
import {ArrowLeft,CheckCircle2,Send,RefreshCw} from "lucide-react";
import {useLang} from "@/lib/i18n";
import {creatorRequest,CreatorRequestError,isCurrentCreatorOwner} from "./creator-request";
import {readTelegramPreview,type TelegramDraft,type TelegramPreview} from "./creator-contract";
import {creatorCopy} from "./creator-copy";
import {connectionText,readTelegramConnection,readTelegramPublication,readTelegramReceiptId,telegramReason,telegramStatusCopy,type TelegramKind,type TelegramConnection,type TelegramReason} from "./creator-telegram-state";

const IDEA_COPY={
  en:{heading:"Review private Telegram delivery",help:"Review the exact text and private recipient. Nothing is sent before you confirm.",send:"Send privately",confirm:"Confirm private delivery",ask:"Send this exact text to the indicated private recipient?",sent:"Sent privately",already:"This idea was already sent."},
  ru:{heading:"Проверка личного сообщения в Telegram",help:"Проверьте точный текст и получателя. До подтверждения ничего не отправится в личку.",send:"Отправить в личку",confirm:"Подтвердить личную отправку",ask:"Отправить этот точный текст указанному личному получателю?",sent:"Отправлено в личку",already:"Эта идея уже отправлена."},
  es:{heading:"Revisar envío privado a Telegram",help:"Comprueba el texto y el destinatario privado. No se envía hasta confirmar.",send:"Enviar en privado",confirm:"Confirmar envío privado",ask:"¿Enviar este texto exacto al destinatario privado indicado?",sent:"Enviado en privado",already:"Esta idea ya se envió."},
  fr:{heading:"Vérifier l’envoi privé sur Telegram",help:"Vérifiez le texte et le destinataire privé. Rien n’est envoyé avant confirmation.",send:"Envoyer en privé",confirm:"Confirmer l’envoi privé",ask:"Envoyer ce texte exact au destinataire privé indiqué ?",sent:"Envoyé en privé",already:"Cette idée a déjà été envoyée."},
  ar:{heading:"مراجعة إرسال خاص عبر تيليغرام",help:"راجع النص والمستلم الخاص. لن يتم الإرسال قبل التأكيد.",send:"إرسال خاص",confirm:"تأكيد الإرسال الخاص",ask:"هل ترسل هذا النص إلى المستلم الخاص المحدد؟",sent:"تم الإرسال بشكل خاص",already:"أُرسلت هذه الفكرة بالفعل."},
} as const;
/** Displays a read-only connectivity check before the user prepares a draft.
 * A verified chat is not a delivery receipt. Neither this component nor the chat sends anything. */
export function TelegramConnectionStatus({ownerId,kind,canPublish}:{ownerId:string;kind:TelegramKind;canPublish:boolean}){
  const lang=useLang(),c=telegramStatusCopy[lang];
  const [connection,setConnection]=useState<TelegramConnection|null>(null),[generation,setGeneration]=useState(0);
  useEffect(()=>{
    const abort=new AbortController();setConnection(null);
    if(!canPublish){setConnection({available:false,reason:"creator_forbidden"});return ()=>abort.abort();}
    void creatorRequest(ownerId,"/api/creator/telegram?kind="+kind,{signal:abort.signal})
      .then(data=>{if(!abort.signal.aborted)setConnection(readTelegramConnection(data,kind));})
      .catch(error=>{if(!abort.signal.aborted)setConnection({available:false,reason:error instanceof CreatorRequestError?(telegramReason(error.code)??"telegram_check_unavailable"):"telegram_check_unavailable"});});
    return()=>abort.abort();
  },[ownerId,kind,canPublish,generation]);
  return <section className="flex items-center gap-2 min-w-0 rounded-xl border border-border px-3 py-1.5" data-creator-telegram-connection>
    <span aria-hidden="true" className={"size-2 shrink-0 rounded-full "+(connection?.available?"bg-emerald-500":connection?"bg-amber-500":"bg-muted-foreground")}/>
    <div role="status" className="flex-1 min-w-0 text-xs leading-snug break-words text-muted-foreground">{connection?connectionText(lang,kind,connection):c.checking}
      {connection?.available&&<p className="font-medium text-foreground break-words" dir="auto">{connection.destinationLabel}</p>}</div>
    {canPublish&&<button type="button" className="ig-creator-secondary shrink-0 !p-2" aria-label={c.recheck} title={c.recheck} disabled={!connection} onClick={()=>setGeneration(n=>n+1)}><RefreshCw size={16} aria-hidden="true"/></button>}
  </section>;
}
type MessageState = "idle"|"unavailable"|"reviewError"|"expired"|"unconfirmed"|"published"|"already"|"busy"|"sendError"|"rejected";
/** The server creates the expiring preview. No generated draft text is accepted by the publish action. */
export function CreatorTelegram({ownerId,draft,onBack,expectedText}:{ownerId:string;draft:TelegramDraft;onBack:()=>void;expectedText?:string}) {
  const lang=useLang(),c=creatorCopy[lang],sc=telegramStatusCopy[lang],idea=draft.kind==="idea"?IDEA_COPY[lang]:null,destinationType=draft.kind==="idea"?"private":"channel";
  const [preview,setPreview]=useState<TelegramPreview|null>(null),[state,setState]=useState<MessageState>("idle");
  const [reason,setReason]=useState<TelegramReason>("telegram_check_unavailable");
  const [working,setWorking]=useState(false),[confirming,setConfirming]=useState(false),[messageId,setMessageId]=useState("");
  const eventLock=useRef(false),controller=useRef<AbortController|null>(null);
  // A possibly delivered request may only be reconciled via the server's durable receipt, never by blind resend.
  const possibleDelivery=useRef(false);
  const review=async()=>{
    if(eventLock.current)return;
    eventLock.current=true;setWorking(true);setPreview(null);setConfirming(false);setState("idle");
    const abort=new AbortController();controller.current=abort;
    try{
      const data=await creatorRequest(ownerId,"/api/creator/telegram?kind="+draft.kind+"&draftId="+encodeURIComponent(draft.draftId),{signal:abort.signal});
      if(abort.signal.aborted)return;
      const publication=readTelegramPublication(data);
      if(publication?.state==="sent"){possibleDelivery.current=true;setMessageId(publication.messageId);setState("published");return;}
      if(publication?.state==="sending"||publication?.state==="unconfirmed"){possibleDelivery.current=true;setState(publication.state==="sending"?"busy":"unconfirmed");return;}
      if(publication?.state==="rejected")possibleDelivery.current=false;
      if(possibleDelivery.current){setState("unconfirmed");return;}
      const connection=readTelegramConnection(data,draft.kind);
      if(!connection.available){setReason(connection.reason);setState("unavailable");return;}
      const next=readTelegramPreview(await creatorRequest(ownerId,"/api/creator/telegram",{method:"POST",
        body:{action:"preview",kind:draft.kind,draftId:draft.draftId},signal:abort.signal}));
      if(abort.signal.aborted)return;
      if(!next||next.destinationType!==destinationType||next.destinationLabel!==connection.destinationLabel||
        (expectedText!==undefined&&next.text!==expectedText)){setState("reviewError");return;}
      if(Date.parse(next.expiresAt)<=Date.now()){setState("expired");return;}
      setPreview(next);
    }catch(error){if(!abort.signal.aborted){
      const code=error instanceof CreatorRequestError?error.code:"",connectionError=telegramReason(code);
      if(code==="telegram_already_published"){possibleDelivery.current=true;setState("already");}
      else if(code==="telegram_publication_busy"){possibleDelivery.current=true;setState("busy");}
      else if(code==="telegram_rejected")setState("rejected");
      else if(code==="telegram_outcome_unconfirmed"||possibleDelivery.current){possibleDelivery.current=true;setState("unconfirmed");}
      else if(connectionError){setReason(connectionError);setState("unavailable");}
      else setState("reviewError");
    }}
    finally{if(!abort.signal.aborted){eventLock.current=false;setWorking(false);}}
  };
  useEffect(()=>{possibleDelivery.current=false;setMessageId("");void review();return()=>{controller.current?.abort();eventLock.current=false;};},[ownerId,draft.kind,draft.draftId]);
  useEffect(()=>{
    if(!preview||state!=="idle")return;
    const timeout=setTimeout(()=>{if(!eventLock.current){setState("expired");setConfirming(false);}},Math.max(0,Date.parse(preview.expiresAt)-Date.now()));
    return()=>clearTimeout(timeout);
  },[preview,state]);
  const publish=async()=>{
    if(eventLock.current||possibleDelivery.current||!preview||!confirming||state!=="idle"||!isCurrentCreatorOwner(ownerId))return;
    if(Date.parse(preview.expiresAt)<=Date.now()){setState("expired");setConfirming(false);return;}
    eventLock.current=true;setWorking(true);setConfirming(false);
    const abort=new AbortController();controller.current=abort;
    try{
      const result=await creatorRequest(ownerId,"/api/creator/telegram",{method:"POST",
        body:{action:"publish",kind:draft.kind,draftId:draft.draftId,confirmationToken:preview.confirmationToken,confirm:true},
        signal:abort.signal}) as Record<string,unknown>;
      if(abort.signal.aborted)return;
      const receipt=readTelegramReceiptId(result.messageId);
      possibleDelivery.current=true;
      if(result.ok!==true||result.destinationType!==destinationType||result.destinationLabel!==preview.destinationLabel||!receipt){
        setState("unconfirmed");return;
      }
      setMessageId(receipt);setState("published");
    }catch(error){
      if(abort.signal.aborted)return;
      const code=error instanceof CreatorRequestError?error.code:"",connectionError=telegramReason(code);
      if(code==="telegram_already_published"){possibleDelivery.current=true;setState("already");}
      else if(code==="telegram_publication_busy"){possibleDelivery.current=true;setState("busy");}
      else if(code.includes("expir")||code==="telegram_preview_changed"||code==="telegram_confirmation_invalid")setState("expired");
      else if(code==="telegram_rejected")setState("rejected");
      // The server explicitly guarantees these connectivity failures precede the delivery claim.
      else if(connectionError&&connectionError!=="telegram_storage_unavailable"){setReason(connectionError);setState("unavailable");}
      else if(code==="telegram_outcome_unconfirmed"||!(error instanceof CreatorRequestError)||error.status>=500){possibleDelivery.current=true;setState("unconfirmed");}
      else setState("sendError");
    }finally{if(!abort.signal.aborted){eventLock.current=false;setWorking(false);}}
  };
  const labels:Record<MessageState,string>={idle:"",unavailable:connectionText(lang,draft.kind,{available:false,reason}),reviewError:c.reviewFailed,expired:c.expired,
    unconfirmed:c.unconfirmed,published:idea?.sent||c.published,already:idea?.already||c.alreadyPublished,busy:c.busy,sendError:c.postFailed,rejected:sc.rejected};
  const receiptOnly=state==="busy"||state==="unconfirmed"||state==="already";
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
    {(receiptOnly||state==="reviewError"||state==="expired"||state==="unavailable"||state==="rejected")&&!working&&
      <button className="ig-creator-secondary" type="button" onClick={()=>void review()}>{receiptOnly?sc.status:c.refresh}</button>}
  </section>;
}
