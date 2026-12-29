import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Minus, SlidersHorizontal, X } from "lucide-react";
import { evaluateRevisionCriterion, isRevisionText, MAX_REVISION_CORRECTION, MAX_REVISION_LITERAL, MAX_REVISION_ORIGINAL, MAX_REVISION_WORDS, type RevisionCase, type RevisionCriterion } from "@/lib/revision-check";

// A single temporary experiment. No transcript API, browser storage, analytics,
// automatic retries or submissions; nothing is written back into the conversation.
type Props = {ru:boolean;question:string;original:string;canAsk:boolean;
  request:(example:RevisionCase,signal:AbortSignal)=>Promise<string>;close:()=>void;restoreFocus:()=>void};
type Trial={criterion:RevisionCriterion; origin:"manual"|"ai"; text:string};
const field="block w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-base sm:text-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand)]";
const button="min-h-10 rounded-xl border border-border px-3 py-2 text-sm font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand)] disabled:opacity-45 disabled:cursor-not-allowed";
const primary=button+" border-transparent bg-foreground text-background hover:bg-foreground/90";
export function ReplyRevisionLab({ru,question,original,canAsk,request,close,restoreFocus}:Props) {
  const l=(en:string,rus:string)=>ru?rus:en;
  const [kind,setKind]=useState<RevisionCriterion["kind"]>("contains"),[literal,setLiteral]=useState(""),[wordLimit,setWordLimit]=useState("35"),[correction,setCorrection]=useState("");
  const [trial,setTrial]=useState<Trial|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[copied,setCopied]=useState(false);
  const active=useRef<AbortController|null>(null), timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const end=()=>{ const running=active.current;active.current=null;running?.abort(); if(timer.current!==null){ clearTimeout(timer.current);timer.current=null; } };
  useEffect(()=>()=>end(),[]);
  const dismiss=()=>{end();close();};
  const criterion:RevisionCriterion|null=kind==="maxWords" ? (/^\d{1,4}$/.test(wordLimit)&&Number(wordLimit)>=1&&Number(wordLimit)<=MAX_REVISION_WORDS?{kind,max:Number(wordLimit)}:null) :
    isRevisionText(literal,MAX_REVISION_LITERAL) ? {kind,text:literal}:null;
  const criterionText=(c:RevisionCriterion)=>c.kind==="maxWords"?l(`At most ${c.max} words`,`Не больше ${c.max} слов`):c.kind==="contains"?l(`Must contain “${c.text}”`,`Содержит «${c.text}»`):l(`Must not contain “${c.text}”`,`Не содержит «${c.text}»`);
  const validCorrection=isRevisionText(correction,MAX_REVISION_CORRECTION);
  const run=async()=>{
    if(active.current||busy||trial||!criterion||!canAsk||!validCorrection)return;
    const ac=new AbortController();active.current=ac;setBusy(true);setError("");
    timer.current=setTimeout(()=>{if(active.current===ac){end();setBusy(false);setError(l("No revision arrived in 30 seconds. Your original is unchanged.","За 30 секунд правка не пришла. Исходный ответ не изменился."));}},30_000);
    try {
      const text=await request({question,original,correction,criterion},ac.signal);
      if(active.current!==ac||ac.signal.aborted)return;
      if(!isRevisionText(text,MAX_REVISION_ORIGINAL)) throw new Error("invalid");
      setTrial({criterion,origin:"ai",text});
    } catch(e) {
      if(active.current!==ac||ac.signal.aborted)return;
      const code=e instanceof Error?e.message:"";
      setError(code==="401"?l("Sign in again to request an AI revision.","Чтобы запросить правку ИИ, войдите в аккаунт снова."):code==="429"?l("The request limit was reached. Try later or edit the text yourself.","Достигнут лимит запросов. Попробуйте позже или внесите правку сами."):code==="403"?l("An AI revision isn’t available for this request or model.","Правка ИИ недоступна для этого запроса или модели."):l("No AI revision was received. You can still edit and check the text yourself.","Правка от ИИ не получена. Можно внести свою правку и проверить её."));
    } finally { if(active.current===ac){end();setBusy(false);} }
  };
  const result=(text:string,c:RevisionCriterion,id:string)=>{
    const {pass,wordCount}=evaluateRevisionCriterion(text,c), Icon=pass?Check:Minus;
    return <p data-testid={id} className="mt-1 flex flex-wrap items-center gap-1 text-xs"><Icon aria-hidden="true" className={`h-3.5 w-3.5 ${pass?"text-[var(--brand)]":"text-muted-foreground"}`}/><span className="font-medium">{pass?l("Meets the condition","Условие выполнено"):l("Does not meet the condition","Условие не выполнено")}</span><span className="text-muted-foreground">· {l(`Words: ${wordCount}`,`Слов: ${wordCount}`)}</span></p>;
  };
  return <Dialog.Root open onOpenChange={v=>{if(!v)dismiss();}}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/55"/>
    <Dialog.Content data-tool-window="" data-testid="revision-lab" onCloseAutoFocus={e=>{e.preventDefault();restoreFocus();}}
      onOpenAutoFocus={e=>{e.preventDefault();e.currentTarget instanceof HTMLElement && e.currentTarget.querySelector<HTMLElement>('[data-revision-heading]')?.focus();}}
      onPaste={e=>e.stopPropagation()} onDrop={e=>e.stopPropagation()} onDragOver={e=>e.stopPropagation()}
      className="fixed inset-x-0 bottom-0 z-[81] mx-auto flex max-h-[92dvh] w-full max-w-[42rem] min-w-0 flex-col overflow-hidden rounded-t-[1.5rem] border border-border bg-background text-foreground shadow-2xl sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-h-[88dvh] sm:w-[min(94vw,42rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border p-4 sm:px-6">
        <div className="min-w-0"><p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[var(--brand)]"><SlidersHorizontal aria-hidden="true" size={14}/>IGseek AIR</p>
        <Dialog.Title tabIndex={-1} data-revision-heading="" className="text-lg font-semibold leading-tight outline-none">{l("Revision check","Проверка правки")}</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm leading-snug text-muted-foreground">{l("Choose one condition. Compare the original with a revision without changing your chat.","Выберите одно условие и сравните исходный ответ с правкой, не меняя чат.")}</Dialog.Description></div>
        <Dialog.Close asChild><button type="button" className={button+" shrink-0 px-2.5"} aria-label={l("Close revision check","Закрыть проверку правки")}><X aria-hidden="true" size={17}/></button></Dialog.Close>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
        <details className="mb-4 rounded-xl border border-border p-3 text-sm"><summary className="cursor-pointer font-medium">{l("Original question","Исходный вопрос")}</summary><p className="mt-2 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{question}</p></details>
        <section className="mb-4" aria-label={l("Original reply","Исходный ответ")}><h3 className="mb-1 text-sm font-semibold">{l("Original reply","Исходный ответ")}</h3>
          <pre data-testid="revision-original" className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-muted/50 p-3 font-sans text-sm leading-relaxed [overflow-wrap:anywhere]">{original}</pre>
          {(trial?.criterion||criterion)&&result(original,(trial?.criterion||criterion)!,"revision-before")}</section>
        {!trial ? <>
          <fieldset disabled={busy} className="min-w-0 space-y-3"><legend className="mb-2 text-sm font-semibold">{l("Your condition","Ваше условие")}</legend>
            <label className="block text-sm"><span className="sr-only">{l("Condition type","Вид условия")}</span><select data-testid="revision-kind" className={field} value={kind} onChange={e=>{setKind(e.target.value as RevisionCriterion["kind"]);setError("");}}><option value="contains">{l("Must contain a phrase","Содержит фразу")}</option><option value="excludes">{l("Must not contain a phrase","Не содержит фразу")}</option><option value="maxWords">{l("Maximum word count","Не больше заданного числа слов")}</option></select></label>
            {kind==="maxWords" ? <label className="block text-sm">{l("Word limit","Лимит слов")}<input className={field+" mt-1"} data-testid="revision-word-limit" inputMode="numeric" maxLength={4} value={wordLimit} onChange={e=>setWordLimit(e.target.value)} aria-describedby="revision-hint"/></label> :
              <label className="block text-sm">{l("Exact phrase","Точная фраза")}<input className={field+" mt-1"} data-testid="revision-literal" maxLength={MAX_REVISION_LITERAL} value={literal} onChange={e=>setLiteral(e.target.value)} placeholder={l("For example: 24 December","Например: 24 декабря")} aria-describedby="revision-hint"/></label>}
            <p id="revision-hint" className="text-xs leading-relaxed text-muted-foreground">{kind==="maxWords"?l(`From 1 to ${MAX_REVISION_WORDS}; words are separated by whitespace.`,`От 1 до ${MAX_REVISION_WORDS}; слова разделяются пробельными символами.`):l("Matches the exact text, including letter case.","Ищет точный фрагмент текста с учётом регистра.")}</p>
            {canAsk && <label className="block text-sm">{l("What should the AI change?","Что должен изменить ИИ?")}<textarea data-testid="revision-correction" className={field+" mt-1 resize-y"} rows={2} maxLength={MAX_REVISION_CORRECTION} value={correction} onChange={e=>setCorrection(e.target.value)} placeholder={l("For example: include the release date and keep the tone.","Например: укажи дату выхода, сохрани тон ответа.")}/></label>}
          </fieldset>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{canAsk?l("Checking and manual edits stay in this window. Only “Ask AI to revise” sends the displayed question, original, instruction and condition to your selected model. No tools or chat history.","Проверка и ручная правка остаются в этом окне. Только по кнопке «Попросить ИИ исправить» выбранной модели отправятся показанные вопрос, ответ, инструкция и условие. Без инструментов и остальной истории."):l("You can edit and check the text locally. A signed-in account is required for an AI revision.","Текст можно изменить и проверить на этом устройстве. Для правки с ИИ нужен вход в аккаунт.")}</p>
          <div className="mt-3 flex flex-wrap gap-2">{busy ? <button className={button} type="button" onClick={()=>{end();setBusy(false);setError(l("Stopped. No revision was accepted.","Остановлено. Правка не принята."));}}>{l("Stop","Остановить")}</button> : <>
            {canAsk && <button className={primary} type="button" data-testid="revision-generate" disabled={!criterion||!validCorrection} onClick={()=>void run()}>{l("Ask AI to revise","Попросить ИИ исправить")}</button>}
            <button type="button" className={canAsk?button:primary} data-testid="revision-manual" disabled={!criterion} onClick={()=>{if(criterion){setTrial({criterion,origin:"manual",text:original});setError("");}}}>{l("Edit it myself","Внести правку самому")}</button></>}</div>
          {busy&&<p role="status" className="mt-2 text-sm">{l("Waiting for the revised text…","Ждём исправленный текст…")}</p>}
        </> : <section aria-label={l("Revision","Правка")} className="space-y-2">
          <p data-testid="revision-locked" className="break-words text-sm font-medium [overflow-wrap:anywhere]">{criterionText(trial.criterion)}</p>
          <label className="block text-sm font-semibold">{trial.origin==="ai"?l("AI revision","Правка ИИ"):l("Your revision","Ваша правка")}
            {trial.origin==="ai" ? <span data-testid="revision-candidate" className="mt-1 block max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-muted/50 p-3 text-sm font-normal [overflow-wrap:anywhere]">{trial.text}</span> : <textarea data-testid="revision-candidate" className={field+" mt-1 font-normal"} rows={4} maxLength={MAX_REVISION_ORIGINAL} value={trial.text} onChange={e=>{setTrial({...trial,text:e.target.value});setCopied(false);setError("");}}/>}</label>
          {isRevisionText(trial.text,MAX_REVISION_ORIGINAL)?result(trial.text,trial.criterion,"revision-after"):<p className="text-sm text-muted-foreground">{l("Enter plain text to compare.","Введите обычный текст для сравнения.")}</p>}
          <div className="flex flex-wrap gap-2"><button className={button} disabled={!isRevisionText(trial.text,MAX_REVISION_ORIGINAL)} type="button" onClick={async()=>{try{await navigator.clipboard.writeText(trial.text);setCopied(true);setError("");}catch{setError(l("Select the text and copy it manually.","Выделите текст и скопируйте вручную."));}}}>{copied?l("Copied","Скопировано"):l("Copy revision","Скопировать правку")}</button>
          <button type="button" className={button} onClick={()=>{setTrial(null);setCopied(false);setError("");}}>{l("Start a new check","Новая проверка")}</button></div>
        </section>}
        {error&&<p role="alert" className="mt-2 text-sm font-medium">{error}</p>}
        <p className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">{l("The check uses the exact text shown, including formatting marks. It does not check facts or train the model. Closing discards the revision.","Проверяется показанный текст вместе со знаками разметки, а не достоверность фактов. Это не обучение модели. При закрытии правка исчезнет.")}</p>
      </div>
    </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
