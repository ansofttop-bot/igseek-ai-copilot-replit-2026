import {useEffect,useRef,useState} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {Bell,Vote} from "lucide-react";
import {auth} from "@/lib/firebase";
import {useLang} from "@/lib/i18n";
import {creatorRequest,CreatorRequestError,isCurrentCreatorOwner} from "./creator-request";
import {readParticipantPoll,readPollReply,type ParticipantPoll} from "./creator-contract";
import {creatorCopy} from "./creator-copy";
import "./creator.css";

export function PollPrompt({ownerId}:{ownerId:string|null}) {
  const lang=useLang(),c=creatorCopy[lang],ru=lang==="ru";
  const [snapshot,setSnapshot]=useState<{owner:string;poll:ParticipantPoll}|null>(null);
  const [choice,setChoice]=useState<number|null>(null),[answer,setAnswer]=useState("");
  const [working,setWorking]=useState(false),[error,setError]=useState(false);
  const lock=useRef(false),request=useRef<AbortController|null>(null);
  const poll=snapshot?.owner===ownerId&&ownerId&&isCurrentCreatorOwner(ownerId)?snapshot.poll:null;
  const refresh=async(uid:string,signal:AbortSignal)=>{
    const data=await creatorRequest(uid,"/api/polls",{signal}) as Record<string,unknown>;
    if(signal.aborted)return;
    if(data.ok!==true)throw new Error("Invalid poll response");
    if(data.poll===null){setSnapshot(null);return;}
    const valid=readParticipantPoll(data.poll);
    if(!valid)throw new Error("Invalid poll");
    setChoice(null);setAnswer("");setError(false);setSnapshot({owner:uid,poll:valid});
  };
  useEffect(()=>{
    let checked:string|null=null,initial:AbortController|null=null;
    setSnapshot(null);setChoice(null);setAnswer("");setError(false);setWorking(false);lock.current=false;
    const stop=auth.onAuthStateChanged(account=>{
      if(!ownerId||!account||account.uid!==ownerId||account.isAnonymous){
        initial?.abort();request.current?.abort();checked=null;setSnapshot(null);return;
      }
      if(checked===ownerId)return;
      checked=ownerId;initial=new AbortController();
      void refresh(ownerId,initial.signal).catch(()=>{/* Don't interrupt an ordinary login on an unavailable service. */});
    });
    return()=>{initial?.abort();request.current?.abort();stop();};
  },[ownerId]);
  const required=poll?.delivery==="required",notice=poll?.delivery==="notice";
  const submit=async(action:"skip"|"vote"|"ack")=>{
    if((action==="skip"&&required)||notice!==(action==="ack"))return;
    if(!poll||!ownerId||lock.current||!isCurrentCreatorOwner(ownerId))return;
    if(action==="vote"&&(poll.kind==="choice"?choice===null:!answer.trim()))return;
    lock.current=true;setWorking(true);setError(false);
    const abort=new AbortController();request.current=abort;
    try{
      const result=await creatorRequest(ownerId,"/api/polls",{method:"POST",signal:abort.signal,body:{
        id:poll.id,action,...(action==="vote"?(poll.kind==="choice"?{choice}:{text:answer.trim()}):{})}});
      if(!readPollReply(result,action))throw new Error("Invalid response");
      if(!abort.signal.aborted){
        setSnapshot(null);
        await refresh(ownerId,abort.signal);
      }
    }catch(e){
      if(!abort.signal.aborted){
        if(e instanceof CreatorRequestError&&[404,409].includes(e.status)){
          try{await refresh(ownerId,abort.signal);}catch{if(!abort.signal.aborted)setError(true);}
        }else setError(true);
      }
    }finally{if(!abort.signal.aborted){lock.current=false;setWorking(false);}}
  };
  if(!poll)return null;
  return <Dialog.Root open>
    <Dialog.Portal>
      <Dialog.Overlay className="ig-creator-overlay"/>
      <Dialog.Content className="ig-creator-dialog ig-creator-poll" data-creator-poll
        onPointerDownOutside={e=>e.preventDefault()} onEscapeKeyDown={e=>{e.preventDefault();if(!working&&!required&&!notice)void submit("skip");}}>
        <div className="ig-creator-symbol">{notice?<Bell size={22} aria-hidden/>:<Vote size={22} aria-hidden/>}</div>
        <Dialog.Title className="ig-creator-section-title">{notice?(ru?"Уведомление":"Announcement"):required?(ru?"Обязательный опрос":"Required survey"):c.poll}</Dialog.Title>
        <Dialog.Description dir="auto">{poll.title}</Dialog.Description>
        <form className="ig-creator-poll-form" onSubmit={e=>{e.preventDefault();void submit(notice?"ack":"vote");}}>
          {notice?null:poll.kind==="choice"?<fieldset>
            <legend className="sr-only">{c.answer}</legend>
            {poll.options.map((option,i)=><label key={i} className="ig-creator-option">
              <input type="radio" name={"creator-poll-"+poll.id} checked={choice===i} disabled={working} onChange={()=>setChoice(i)}/><span dir="auto">{option}</span>
            </label>)}
          </fieldset>:<><label className="ig-creator-label">{c.answer}<textarea value={answer} maxLength={1000} rows={4} disabled={working} onChange={e=>setAnswer(e.target.value)}/></label>
            <p className="ig-creator-note">{c.pollNote}</p></>}
          {error&&<p role="alert" className="ig-creator-status">{c.pollError}</p>}
          <div className="ig-creator-actions">
            {!required&&!notice&&<button type="button" onClick={()=>void submit("skip")} className="ig-creator-secondary" disabled={working}>{c.skip}</button>}
            <button type="submit" className="ig-creator-primary" disabled={working||!notice&&(poll.kind==="choice"?choice===null:!answer.trim())}>{working?c.loading:notice?(ru?"Понятно":"Got it"):c.sendVote}</button>
          </div>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
