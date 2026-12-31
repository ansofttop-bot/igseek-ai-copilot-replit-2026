import {useEffect,useRef,useState,type FormEvent} from "react";
import {ChevronRight, FlaskConical, RefreshCw} from "lucide-react";
import {auth} from "@/lib/firebase";
import {creatorRequest,isCurrentCreatorOwner,CreatorRequestError} from "@/components/creator/creator-request";
import type {LangCode} from "@/lib/i18n";
import "./origin-lab.css";

type Turn={role:"user"|"assistant";content:string};
const endpoint="/api/chat?purpose=origin-lab";
const model="igseek-origin-v5";
const strings={
 ru:{title:"IGseek Origin 9B · Lab",private:"Закрытая версия для команды",configured:"Тестовый сервер настроен",offline:"Модель ещё не подключена к тестовому серверу.",note:"Отдельный пробный чат без инструментов и облачного сохранения. На сервер модели передаются только сообщения этого чата.",placeholder:"Задайте вопрос Origin…",send:"Отправить",retry:"Проверить подключение",clear:"Новый тест",error:"Не удалось получить подтверждённый ответ модели. Повторите вручную.",loading:"Ответ Origin…"},
 en:{title:"IGseek Origin 9B · Lab",private:"Private team preview",configured:"Test server configured",offline:"The model is not connected to a test server yet.",note:"Separate experimental chat without tools or cloud saving. Only this chat's messages are sent to the model server.",placeholder:"Ask Origin…",send:"Send",retry:"Check connection",clear:"New test",error:"No verified model response. Please retry manually.",loading:"Origin is responding…"},
};
export function OriginLabEntry({uid,lang,variant="account"}:{uid:string;lang:LangCode;variant?:"account"|"picker"}){
 const t=lang==="ru"?strings.ru:strings.en;
 const [access,setAccess]=useState<{uid:string;configured:boolean}|null>(null);
 const [open,setOpen]=useState(false),[turns,setTurns]=useState<Turn[]>([]),[text,setText]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const currentRef=useRef<AbortController|null>(null),statusRef=useRef<AbortController|null>(null),pending=useRef(false);
 const refresh=async()=>{
  statusRef.current?.abort();const abort=statusRef.current=new AbortController();
  try {const r=await creatorRequest(uid,endpoint,{method:"POST",body:{action:"status"},signal:abort.signal}) as {ok?:boolean;model?:string;configured?:boolean};
    if(!abort.signal.aborted&&isCurrentCreatorOwner(uid)&&r.ok===true&&r.model===model&&typeof r.configured==="boolean")setAccess({uid,configured:r.configured});
    else if(!abort.signal.aborted)setAccess(null);
  }catch{if(!abort.signal.aborted){setAccess(null);setOpen(false);setTurns([]);setText("");}}
 };
 useEffect(()=>{
  setAccess(null);setOpen(false);setTurns([]);setText("");
  const stop=auth.onAuthStateChanged(account=>{
    if(account?.uid===uid&&!account.isAnonymous)void refresh();
    else{statusRef.current?.abort();currentRef.current?.abort();setAccess(null);setOpen(false);setTurns([]);setText("");}
  });
  return()=>{stop();statusRef.current?.abort();currentRef.current?.abort();};
 },[uid]);
 if(access?.uid!==uid||!isCurrentCreatorOwner(uid))return null;
 const submit=async(e:FormEvent)=>{
  e.preventDefault();const clean=text.trim();if(!access.configured||!clean||pending.current)return;
  const abort=currentRef.current=new AbortController();const history:Turn[]=[...turns.slice(-14),{role:"user",content:clean}];pending.current=true;setBusy(true);setError("");
  try{
   const r=await creatorRequest(uid,endpoint,{method:"POST",body:{action:"chat",messages:history},signal:abort.signal}) as {ok?:boolean;model?:string;text?:string};
   if(!abort.signal.aborted&&isCurrentCreatorOwner(uid)&&r.ok===true&&r.model===model&&typeof r.text==="string"&&r.text.trim()){
    setTurns([...history,{role:"assistant",content:r.text}]);setText("");
   }else if(!abort.signal.aborted)setError(t.error);
  }catch(e){if(!abort.signal.aborted){if(e instanceof CreatorRequestError&&(e.status===401||e.status===403)){setAccess(null);setOpen(false);setTurns([]);setText("");}else setError(t.error);}}
  finally{pending.current=false;if(!abort.signal.aborted)setBusy(false);}
 };
 return <div className={"ig-origin-lab"+(variant==="picker"?" ig-origin-lab--picker":"")} data-testid="origin-team-lab">
  <button type="button" className={variant==="picker"?"ig-origin-picker-row":"ig-account-ref-row"} aria-expanded={open} onClick={()=>setOpen(!open)}><FlaskConical size={20} aria-hidden="true"/><span>{t.title}<small>{t.private}</small></span><ChevronRight className="ig-account-ref-chevron" size={18}/></button>
  {open&&<section className="ig-account-ref-disclosure" aria-label={t.title}>
   <div className="ig-origin-lab-state" role="status">{access.configured?t.configured:t.offline}<button type="button" aria-label={t.retry} disabled={busy} onClick={()=>void refresh()}><RefreshCw aria-hidden="true" size={16}/></button></div>
   <p>{t.note}</p>
   {turns.length>0&&<div className="ig-origin-lab-history" role="log" aria-live="polite">{turns.map((m,i)=><div key={i} data-role={m.role}>{m.content}</div>)}</div>}
   {busy&&<p role="status">{t.loading}</p>}{error&&<p role="alert">{error}</p>}
   <form onSubmit={submit}><textarea aria-label={t.placeholder} value={text} onChange={e=>setText(e.target.value)} placeholder={t.placeholder} rows={3} maxLength={4000} disabled={busy||!access.configured}/><div><button className="ig-account-ref-secondary" type="button" disabled={busy} onClick={()=>{setTurns([]);setText("");setError("");}}>{t.clear}</button><button className="ig-account-ref-primary" type="submit" disabled={busy||!access.configured||!text.trim()}>{t.send}</button></div></form>
  </section>}
 </div>;
}
