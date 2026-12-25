import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogTitle} from "@/components/ui/dialog";
import {X,ListChecks} from "lucide-react";
import {DECISION_LIMITS as L,decisionDraft,locateDecisionCards,startDecisionReview,validDecisionSource,validInterpretation,type DecisionCard,type ReviewedCard,type ReviewState} from "@/lib/decision-inbox";
import {isRevisionText} from "@/lib/revision-check";
import "./assistant-decision-inbox.css";
import {AssistantInlineTool} from "./AssistantInlineTool";
type Props={open:boolean;onOpenChange:(open:boolean)=>void;en:boolean;inline?:boolean;initialSource?:string;initialCards?:readonly DecisionCard[];
  request:(source:string,locale:"en"|"ru",signal:AbortSignal)=>Promise<unknown>;canAsk:boolean;modelLabel:string;
  canInsert:(text:string)=>boolean;onInsert:(text:string)=>boolean;restoreFocus:()=>void};
const local=(en:boolean,a:string,r:string)=>en?a:r;
export function AssistantDecisionInbox({open,onOpenChange,en,restoreFocus,inline=false,...props}:Props){
  const title=useRef<HTMLHeadingElement>(null);
  if(inline)return open?<AssistantInlineTool kind="decision" title={local(en,"Decision Inbox","Разбор намерения")}
    description={local(en,"Review requests, constraints and open questions against their source.","Проверьте требования, ограничения и открытые вопросы по исходнику.")}
    icon={<ListChecks size={18}/>} closeLabel={local(en,"Close","Закрыть")} bodyClass="ig-inbox"
    onClose={()=>{onOpenChange(false);restoreFocus();}}>
      <Session {...props} en={en} close={()=>onOpenChange(false)} inline/>
    </AssistantInlineTool>:null;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="ig-inbox-dialog" onOpenAutoFocus={e=>{e.preventDefault();title.current?.focus({preventScroll:true});}}
      onCloseAutoFocus={e=>{e.preventDefault();restoreFocus();}}>
      <div className="ig-inbox">
        <header className="ig-inbox-header"><DialogTitle ref={title} tabIndex={-1}>{local(en,"Decision Inbox","Разбор намерения")}</DialogTitle>
          <DialogClose asChild><button type="button" className="ig-inbox-close" aria-label={local(en,"Close","Закрыть")}><X aria-hidden="true" size={20}/></button></DialogClose>
        </header>
        <DialogDescription>{local(en,"Turn a message into grounded requests, constraints and open questions to review.","Превратите сообщение в требования, ограничения и открытые вопросы, которые можно проверить по исходнику.")}</DialogDescription>
        {open&&<Session {...props} en={en} close={()=>onOpenChange(false)}/>}
      </div>
    </DialogContent>
  </Dialog>;
}
function Session({en,request,canAsk,canInsert,onInsert,close,modelLabel,initialSource,initialCards,inline=false}:{en:boolean;initialSource?:string;initialCards?:readonly DecisionCard[];inline?:boolean;request:Props["request"];canAsk:boolean;canInsert:Props["canInsert"];onInsert:Props["onInsert"];close:()=>void;modelLabel:string}){
  const t=(a:string,r:string)=>local(en,a,r);
  const [source,setSource]=useState(()=>validDecisionSource(initialSource)?initialSource:"");
  const [cards,setCards]=useState<ReviewedCard[]|null>(()=>{
    if(initialCards===undefined)return null;
    const verified=locateDecisionCards(source,{cards:initialCards});
    return verified===null?null:startDecisionReview(verified);
  });
  const [busy,setBusy]=useState(false),[error,setError]=useState(()=>initialCards!==undefined&&cards===null?t("No valid complete set of source-backed proposals arrived. Nothing was added.","Не получен полный корректный набор предложений с точными цитатами. Ничего не добавлено."):""),[preview,setPreview]=useState<string|null>(null);
  const active=useRef<AbortController|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),head=useRef<HTMLHeadingElement>(null);
  const stop=()=>{const was=active.current;active.current=null;was?.abort();if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}};
  useLayoutEffect(()=>()=>stop(),[]);
  useEffect(()=>{const hide=()=>{stop();setBusy(false);close();};window.addEventListener("pagehide",hide);window.addEventListener("popstate",hide);return()=>{window.removeEventListener("pagehide",hide);window.removeEventListener("popstate",hide);};},[]);
  const reset=()=>{stop();setBusy(false);setCards(null);setPreview(null);setError("");};
  const run=async()=>{
    if(active.current||busy||cards||!canAsk||!validDecisionSource(source))return;
    const captured=source;const ac=new AbortController();active.current=ac;setBusy(true);setError("");
    timer.current=setTimeout(()=>{if(active.current===ac){stop();setBusy(false);setError(t("No complete review arrived within 24 seconds. Nothing was added.","За 24 секунды полный разбор не пришёл. Ничего не добавлено."));}},L.deadlineMs);
    try{
      const data=await request(captured,en?"en":"ru",ac.signal);
      if(ac.signal.aborted||active.current!==ac)return;
      const verified=locateDecisionCards(captured,data);
      if(!verified)throw Error("invalid");
      setCards(startDecisionReview(verified));setPreview(null);
    }catch(e){
      if(ac.signal.aborted||active.current!==ac)return;
      const code=e instanceof Error?e.message:"";
      setError(code==="401"?t("Sign in again before sending text.","Перед отправкой текста войдите снова."):code==="429"?t("The request limit was reached. Try later.","Достигнут лимит запросов. Попробуйте позже."):code==="403"?t("This model is unavailable on your plan.","Эта модель недоступна на вашем тарифе."):t("No valid, complete set of source-backed proposals arrived. Nothing was added.","Не получен полный корректный набор предложений с точными цитатами. Ничего не добавлено."));
    } finally {if(active.current===ac){stop();setBusy(false);}}
  };
  useLayoutEffect(()=>{if(cards)head.current?.focus({preventScroll:true});},[!!cards]);
  const change=(i:number,patch:Partial<ReviewedCard>)=>{setCards(current=>current?.map((row,j)=>i===j?{...row,...patch}:row)??null);setPreview(null);setError("");};
  const draft=cards?decisionDraft(cards,en):null;
  const labels={request:t("Request","Требование"),constraint:t("Constraint","Ограничение"),question:t("Open question","Открытый вопрос")};
  return <>
    <p className="ig-inbox-notice">{t("The model may miss details or misunderstand a message. The quotes are checked against your source, not for semantic truth. Review every proposal. Nothing here is automatically sent as a chat message or executed.","ИИ может пропустить детали или неверно понять сообщение. Цитаты сверяются с исходником, но это не проверка смысла или достоверности. Проверьте каждое предложение. Здесь ничего автоматически не отправляется в чат и не выполняется.")}</p>
    {!cards?<form className="ig-inbox-panel ig-inbox-stack" onSubmit={e=>{e.preventDefault();void run();}}>
      <label htmlFor="ig-intent-source">{t("Paste the message to review","Вставьте сообщение для разбора")}</label>
      <textarea id="ig-intent-source" data-testid="intent-source" rows={inline?3:6} maxLength={L.source} value={source} disabled={busy} onChange={e=>{setSource(e.target.value);setError("");}} placeholder={t("Paste a message or brief here","Вставьте сообщение или бриф")} autoComplete="off"/>
      <p className="ig-inbox-muted">{source.length}/{L.source} · <strong>{modelLabel}</strong> · {t("Only this exact text is sent once to the selected model when you press the button. No conversation, files or memory are included. Your plan and limits apply.","Только этот текст будет один раз отправлен выбранной модели по нажатию. Без диалога, файлов и памяти. Действуют ваш тариф и лимиты.")}</p>
      <button type="submit" className="ig-inbox-button ig-inbox-primary" disabled={busy||!canAsk||!validDecisionSource(source)}>{t("Send text for AI review","Отправить текст на разбор ИИ")}</button>
      {busy&&<><p role="status">{t("Reviewing this message…","Разбираю сообщение…")}</p><button type="button" className="ig-inbox-button" onClick={()=>{stop();setBusy(false);setError(t("Stopped. Nothing was added.","Остановлено. Ничего не добавлено."));}}>{t("Stop","Остановить")}</button></>}
      {!canAsk&&<p role="status">{t("Finish the current task before starting a review.","Дождитесь окончания текущей задачи перед разбором.")}</p>}
      {error&&<p role="alert" className="ig-inbox-error">{error}</p>}
    </form>:cards.length===0?
      <section className="ig-inbox-panel ig-inbox-stack" aria-label={t("Source coverage","Покрытие исходника")}>
        <h3 ref={head} tabIndex={-1} data-testid="intent-empty">{t("No proposals identified","Предложения не выявлены")}</h3>
        <p>{t("The model returned no requests, constraints or open questions. The model may have missed something. Check your original message below. Nothing was added.","ИИ не предложил требований, ограничений или открытых вопросов. ИИ мог что-то пропустить. Проверьте исходное сообщение ниже. Ничего не добавлено.")}</p>
        <p className="ig-inbox-source" data-testid="intent-coverage">{source}</p>
        <button type="button" className="ig-inbox-button" onClick={()=>{reset();setSource("");}}>{t("New review (discard this board)","Новый разбор (сбросить этот)")}</button>
      </section>
      :<>
      <section className="ig-inbox-panel ig-inbox-stack" aria-label={t("Source coverage","Покрытие исходника")}>
        <h3 ref={head} tabIndex={-1}>{t("Review proposals","Проверьте предложения")}</h3>
        <p>{t("Highlighted text is cited by the model. Unmarked text was not extracted; check it yourself. A cited span can still be misinterpreted.","Выделенный текст процитирован ИИ. Невыделенный текст не извлечён; проверьте его самостоятельно. Даже точная цитата может быть неверно понята.")}</p>
        <p className="ig-inbox-source" data-testid="intent-coverage">{cards.map((v,i)=><span key={v.start}>{source.slice(i?cards[i-1].end:0,v.start)}<mark>{v.quote}</mark></span>)}{source.slice(cards.at(-1)!.end)}</p>
      </section>
      {cards.map((row,i)=><article className="ig-inbox-panel ig-inbox-stack" data-testid={"intent-card-"+i} key={row.start}>
        <div className="ig-inbox-row"><h3>{labels[row.kind]}</h3><span className="ig-inbox-state">{row.state==="accepted"?t("Included","Включено"):row.state==="deferred"?t("Deferred","Отложено"):row.state==="rejected"?t("Rejected","Отклонено"):t("Review needed","Нужна проверка")}</span></div>
        <blockquote><bdi>{row.quote}</bdi></blockquote>
        <label htmlFor={"ig-intent-edit-"+i}>{t("Proposed interpretation (editable)","Предложенная трактовка (можно изменить)")}</label>
        <textarea id={"ig-intent-edit-"+i} data-testid={"intent-edit-"+i} rows={3} maxLength={L.interpretation} value={row.draft} onChange={e=>change(i,{draft:e.target.value,state:"pending"})} autoComplete="off"/>
        {row.kind==="question"&&<p className="ig-inbox-muted">{t("Including this card keeps it an open question, not a fact.","При включении это останется открытым вопросом, а не фактом.")}</p>}
        <div className="ig-inbox-row" role="group" aria-label={t("Review this proposal","Решение по предложению")}>
          {(["accepted","deferred","rejected"] as const satisfies readonly ReviewState[]).map(state=><button type="button" key={state} className="ig-inbox-button" aria-pressed={row.state===state}
            disabled={state==="accepted"&&!validInterpretation(row.draft)} onClick={()=>change(i,{state})}>{state==="accepted"?(row.kind==="question"?t("Include question","Включить вопрос"):t("Accept","Принять")):state==="deferred"?t("Defer","Отложить"):t("Reject","Отклонить")}</button>)}
        </div>
      </article>)}
      <section className="ig-inbox-panel ig-inbox-stack">
        <p>{t("Deferred, rejected and unreviewed proposals are not added. Include a question explicitly if you want to ask it. You can add missing details in the editable preview.","Отложенные, отклонённые и непроверенные предложения не добавляются. Включайте вопрос явно, если хотите его задать. Пропущенные детали можно дописать в редактируемом черновике.")}</p>
        <button type="button" className="ig-inbox-button ig-inbox-primary" disabled={!draft} onClick={()=>setPreview(draft)}>{t("Create editable draft preview","Создать редактируемый черновик")}</button>
        {preview!==null&&<>
          <label htmlFor="ig-intent-preview">{t("Draft preview (not sent)","Черновик (не отправлен)")}</label>
          <textarea id="ig-intent-preview" data-testid="intent-preview" rows={inline?4:7} maxLength={L.draft} value={preview} onChange={e=>setPreview(e.target.value)} />
          <p className="ig-inbox-muted">{t("Append only this displayed draft to the current Assistant composer; existing text is preserved. Ordinary composer drafts can be saved on this device. Nothing is sent until you press Send yourself.","Добавится только показанный черновик в текущее поле ассистента, существующий текст сохранится. Обычный черновик может сохраняться на этом устройстве. Ничего не отправится, пока вы сами не нажмёте «Отправить».")}</p>
          <button type="button" className="ig-inbox-button ig-inbox-primary" disabled={!isRevisionText(preview,L.draft)||!canInsert(preview)} onClick={()=>{if(isRevisionText(preview,L.draft)&&onInsert(preview)){close();}else setError(t("The current draft could not be changed.","Текущий черновик не удалось изменить."));}}>{t("Append unsent draft","Добавить в поле без отправки")}</button>
        </>}
        {error&&<p role="alert" className="ig-inbox-error">{error}</p>}
        <button type="button" className="ig-inbox-button" onClick={()=>{reset();setSource("");}}>{t("New review (discard this board)","Новый разбор (сбросить этот)")}</button>
      </section>
    </>}
    <p className="ig-inbox-muted">{t("This tool does not save the local review or pasted text. Closing discards the local session; pressing Send for AI review processes the source through the selected model.","Этот инструмент не сохраняет локальную доску и вставленный текст. При закрытии локальный сеанс сбрасывается; нажатие «Отправить текст на разбор ИИ» передаёт исходник выбранной модели.")}</p>
  </>;
}
