import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowDown, Check, ChevronDown, Copy, Download, Layers, RotateCcw, Upload, X } from "lucide-react";
import {
  acceptPlaybookOutput, createPlaybook, defaultPlaybook, exportPlaybook, importPlaybook,
  isPlaybookTemplate, isPlaybookText, playbookPreview, playbookStepInput,
  PLAYBOOK_LIMITS, resetPlaybook, setPlaybookInput, setPlaybookOutput, setPlaybookTemplate,
  type PlaybookStepInput, type PlaybookTemplate,
} from "@/lib/playbook";

type Props = {
  ru: boolean; canAsk: boolean; modelLabel: string; timeoutMs: number;
  request: (input: PlaybookStepInput, signal: AbortSignal) => Promise<string>;
  close: () => void; restoreFocus: () => void;
};
const ring = " focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]";
const field = "mt-1.5 block w-full min-w-0 rounded-xl border border-border bg-background px-3 py-2 text-base font-normal leading-relaxed text-foreground sm:text-sm" + ring;
const button = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-45" + ring;
const primary = button + " border-transparent bg-foreground text-background hover:bg-foreground/90";
const label = "block min-w-0 text-sm font-medium";
const muted = "text-xs leading-relaxed text-muted-foreground";

// One mounted dialog = one local run. Import/export transfers only the template.
// No transcript, persistence, history retrieval, automatic execution or model chaining.
export default function PlaybookStudio({ru, canAsk, modelLabel, timeoutMs, request, close, restoreFocus}: Props) {
  const l = (en: string, rus: string) => ru ? rus : en;
  const [run, setRun] = useState(() => createPlaybook(defaultPlaybook(ru ? "ru" : "en")));
  const [selected, select] = useState(0);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [candidate, setCandidate] = useState<PlaybookTemplate | null>(null);
  const active = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const file = useRef<HTMLInputElement | null>(null);
  const importId = useRef(0);
  const sheet = useRef<HTMLDivElement | null>(null);
  const mounted = useRef(false);
  const stop = () => {
    const ac = active.current; active.current = null; ac?.abort();
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => {mounted.current = true; return () => {mounted.current = false; importId.current++; stop();};}, []);
  const clear = () => {setError(""); setNotice("");};
  const move = (index: number) => {
    select(index);
    requestAnimationFrame(() => sheet.current?.querySelector<HTMLButtonElement>('[data-step-heading="'+index+'"]')?.focus());
  };
  const updateTemplate = (t: PlaybookTemplate) => {
    if (active.current) return;
    clear(); setCandidate(null);
    const next = setPlaybookTemplate(run,t);
    setRun(next);
    const unaccepted = next.outputs.findIndex(o => !o?.accepted);
    select(i => Math.min(i,next.template.steps.length - 1,unaccepted < 0 ? i : unaccepted));
  };
  const newRun = (t?: PlaybookTemplate) => {
    stop(); importId.current++; setBusy(null); clear(); setCandidate(null);
    setRun(t ? createPlaybook(t) : resetPlaybook(run)); setEditing(false); select(0);
    setNotice(l("New run. Your template is ready for fresh input.","Новый прогон. Шаблон готов, введите новые данные."));
    requestAnimationFrame(() => sheet.current?.querySelector<HTMLTextAreaElement>('[data-testid="pb-input"]')?.focus());
  };
  const copyResult = async () => {
    const final = run.outputs[run.template.steps.length-1];
    if (!final?.accepted) return;
    try {
      await navigator.clipboard.writeText(final.text);
      if (mounted.current) setNotice(l("Final answer copied.","Итоговый ответ скопирован."));
    } catch {
      const area=sheet.current?.querySelector<HTMLTextAreaElement>('[data-testid="pb-output-'+(run.template.steps.length-1)+'"]');
      area?.focus(); area?.select();
      if (mounted.current) setNotice(l("Clipboard unavailable. Select and copy the final answer manually.","Буфер обмена недоступен. Выделите итоговый ответ и скопируйте вручную."));
    }
  };
  const download = () => {
    try {
      const url = URL.createObjectURL(new Blob([exportPlaybook(run.template)],{type:"application/json"}));
      const a = document.createElement("a"); a.href = url; a.download = "igseek-playbook.json"; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(l("Template exported without this run’s input or answers.","Шаблон экспортирован без исходных данных и ответов этого прогона."));
    } catch {setError(l("Complete the template before exporting it.","Перед экспортом заполните шаблон."));}
  };
  const loadFile = async (f?: File) => {
    if (!f || active.current) return;
    const id = ++importId.current; clear(); setCandidate(null);
    try {
      if (f.size > PLAYBOOK_LIMITS.fileBytes) throw Error();
      const t = importPlaybook(await f.text());
      if (mounted.current && id === importId.current && !active.current) setCandidate(t);
    } catch {if (mounted.current && id === importId.current) setError(l("Not a valid IGseek Playbook JSON template (16 KB max). Nothing changed.","Нужен JSON-шаблон IGseek Playbook до 16 КБ. Ничего не изменилось."));}
  };
  const generate = async (i: number) => {
    const input = playbookStepInput(run,i);
    if (!canAsk || !input || !isPlaybookTemplate(run.template) || active.current || busy !== null) return;
    clear(); setCandidate(null); importId.current++;
    const ac = new AbortController(); active.current = ac; setBusy(i);
    timer.current = setTimeout(() => {
      if (active.current === ac) {stop(); setBusy(null); setError(l("No answer arrived in time. Nothing advanced; you can retry.","Ответ не пришёл вовремя. Шаг не принят, можно повторить."));}
    },timeoutMs);
    try {
      const text = await request(input,ac.signal);
      if (active.current !== ac || ac.signal.aborted) return;
      if (!isPlaybookText(text,4000)) throw new Error("invalid");
      setRun(prev => setPlaybookOutput(prev,i,text));
      setNotice(l("Answer ready. Review it before accepting.","Ответ готов. Проверьте его перед принятием."));
    } catch (e) {
      if (active.current !== ac || ac.signal.aborted) return;
      const code=e instanceof Error?e.message:"";
      setError(code==="429"?l("Request limit reached. Try this step later.","Достигнут лимит запросов. Повторите шаг позже."):
        code==="401"?l("Sign in again to run this step.","Чтобы выполнить шаг, войдите снова."):
        code==="403"?l("This request or model is unavailable for this account.","Этот запрос или модель недоступны этому аккаунту."):
        l("No answer was received. Your input is intact; retry when ready.","Ответ не получен. Исходные данные на месте, шаг можно повторить."));
    } finally {if (active.current === ac) {stop(); setBusy(null);}}
  };
  const {template, outputs} = run;
  const complete = template.steps.every((_,i) => outputs[i]?.accepted);
  const done = outputs.filter(o => o?.accepted).length;
  const builtIn = JSON.stringify(template) === JSON.stringify(defaultPlaybook(ru?"ru":"en"));
  return <Dialog.Root open onOpenChange={v => {if (!v) {stop(); close();}}}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/55"/>
    <Dialog.Content data-tool-window="" ref={sheet} data-testid="playbook-studio" onOpenAutoFocus={e => {e.preventDefault(); sheet.current?.querySelector<HTMLElement>('[data-playbook-title]')?.focus();}}
      onCloseAutoFocus={e => {e.preventDefault(); restoreFocus();}} onPaste={e=>e.stopPropagation()} onDrop={e=>e.stopPropagation()} onDragOver={e=>e.stopPropagation()}
      className="fixed inset-x-0 bottom-0 z-[81] mx-auto flex max-h-[92dvh] w-full max-w-[42rem] min-w-0 flex-col overflow-hidden rounded-t-[1.5rem] border border-border bg-background text-foreground shadow-2xl sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-h-[88dvh] sm:w-[min(94vw,42rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border p-4 sm:px-6">
        <div className="min-w-0"><Dialog.Title tabIndex={-1} data-playbook-title="" className="flex items-center gap-2 text-lg font-semibold outline-none"><Layers aria-hidden="true" size={18} className="text-[var(--brand)]"/>IGseek Playbook</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm leading-snug text-muted-foreground">{l("Run your template one step at a time. Only an answer you accept moves forward.","Запускайте шаблон по шагам. Дальше переходит только тот ответ, который вы приняли.")}</Dialog.Description></div>
        <Dialog.Close asChild><button type="button" className={button+" shrink-0 px-3"} aria-label={l("Close Playbook","Закрыть Playbook")}><X aria-hidden="true" size={17}/></button></Dialog.Close>
      </header>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><p className={muted}>{builtIn ? l("Starter template","Стартовый шаблон") : l("Your template","Ваш шаблон")}</p><h3 className="break-words text-base font-semibold [overflow-wrap:anywhere]">{template.title || l("Untitled","Без названия")}</h3></div>
          <button type="button" data-testid="pb-edit-template" aria-expanded={editing} aria-controls="pb-template" className={button} disabled={busy !== null} onClick={()=>setEditing(v=>!v)}>{editing?l("Done editing","Готово"):l("Edit template","Настроить шаблон")}</button></div>
        {editing && <section id="pb-template" className="space-y-3 rounded-xl border border-border p-3">
          <label className={label}>{l("Template name","Название шаблона")}<input className={field} maxLength={80} value={template.title} disabled={busy !== null} onChange={e=>updateTemplate({...template,title:e.target.value})}/></label>
          <label className={label}>{l("Input name","Название поля ввода")}<input className={field} maxLength={80} value={template.inputLabel} disabled={busy !== null} onChange={e=>updateTemplate({...template,inputLabel:e.target.value})}/></label>
          {template.steps.map((s,i)=><label className={label} key={i}>{l("Instruction","Инструкция")+" "+(i+1)}<textarea data-testid={'pb-instruction-'+i} className={field} rows={2} maxLength={600} value={s} disabled={busy !== null} onChange={e=>updateTemplate({...template,steps:template.steps.map((v,j)=>j===i?e.target.value:v)})}/></label>)}
          <div className="flex flex-wrap gap-2">{template.steps.length===2?<button type="button" className={button} disabled={busy!==null} onClick={()=>updateTemplate({...template,steps:[...template.steps,""]})}>{l("Add third step","Добавить третий шаг")}</button>:<button type="button" className={button} disabled={busy!==null} onClick={()=>updateTemplate({...template,steps:template.steps.slice(0,2)})}>{l("Remove third step","Убрать третий шаг")}</button>}</div>
          <p className={muted}>{l("Editing an instruction clears its answer and all later steps.","Изменение инструкции сбрасывает ответ на этом шаге и всё, что шло после.")}</p>
          <div className="flex flex-wrap gap-2"><button type="button" data-testid="pb-export" className={button} disabled={busy!==null||!isPlaybookTemplate(template)} onClick={download}><Download aria-hidden="true" size={15}/>{l("Export template","Экспорт шаблона")}</button>
          <button type="button" className={button} disabled={busy!==null} onClick={()=>file.current?.click()}><Upload aria-hidden="true" size={15}/>{l("Import template","Импорт шаблона")}</button>
          <input ref={file} type="file" data-testid="pb-import" className="hidden" accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];e.target.value="";void loadFile(f);}}/></div>
          {candidate && <div className="space-y-2 rounded-xl bg-muted p-3 text-sm"><p className="break-words">{l("Replace this run with the imported template","Заменить текущий прогон шаблоном")} «{candidate.title}»?</p>
          <button type="button" className={primary} onClick={()=>newRun(candidate)}>{l("Use imported template","Применить шаблон")}</button>{" "}<button type="button" className={button} onClick={()=>setCandidate(null)}>{l("Cancel","Отмена")}</button></div>}
        </section>}
        <label className={label}>{template.inputLabel || l("Input","Исходные данные")}<textarea data-testid="pb-input" className={field} rows={3} maxLength={4000} value={run.input} disabled={busy!==null} placeholder={l("Paste fresh notes for this run…","Вставьте новые заметки для этого прогона…")} onChange={e=>{clear();setRun(setPlaybookInput(run,e.target.value));select(0);}}/></label>
        <p className={muted}>{l("Changing this input clears the answers. Nothing is published or added to your chat. Closing discards this run.","Изменение исходных данных сбрасывает ответы. Ничего не публикуется и не добавляется в чат. При закрытии прогон не сохраняется.")}</p>
        <div className="flex items-center justify-between gap-2 border-t border-border pt-3"><h3 className="text-sm font-semibold">{l("Run","Прогон")}</h3><span className={muted}>{l("Accepted","Принято")}: {done} / {template.steps.length}</span></div>
        {!canAsk && <p className="rounded-xl bg-muted p-3 text-sm">{l("You can prepare a template here. Sign in to run steps with AI.","Здесь можно подготовить шаблон. Чтобы выполнить шаги с ИИ, войдите в аккаунт.")}</p>}
        {template.steps.map((s,i)=>{
          const available = i===0 || !!outputs[i-1]?.accepted, open=available && i===selected, out=outputs[i], preview=playbookPreview(run,i);
          return <section key={i} className="min-w-0 rounded-xl border border-border">
            <h4><button type="button" data-step-heading={i} className={"flex min-h-12 w-full items-center gap-3 rounded-xl p-3 text-left disabled:opacity-60"+ring} aria-expanded={open} aria-controls={open?'pb-panel-'+i:undefined} disabled={!available || busy!==null} onClick={()=>select(i)}>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold">{out?.accepted?<Check aria-label={l("Accepted","Принято")} size={16}/>:i+1}</span>
              <span className="min-w-0 flex-1"><span className={muted}>{l("Step","Шаг")} {i+1}</span><span className="block truncate text-sm font-medium">{s || l("Add an instruction","Добавьте инструкцию")}</span></span><ChevronDown aria-hidden="true" size={16} className={open?"rotate-180":""}/></button></h4>
            {open && <div id={'pb-panel-'+i} className="space-y-3 border-t border-border p-3">
              {preview ? <div><p className={label}>{l("What the model will receive","Что получит модель")}</p><pre data-testid={'pb-preview-'+i} className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 font-sans text-sm leading-relaxed [overflow-wrap:anywhere]">{preview}</pre></div>:
              <p className={muted}>{l("Fill in the input and instructions to preview the request.","Заполните исходные данные и инструкции, чтобы увидеть запрос.")}</p>}
              <p className={muted}>{modelLabel} · {l("One model request when you press Run.","Один запрос к модели по нажатию кнопки.")}</p>
              <div className="flex flex-wrap gap-2">{busy===i?<button type="button" data-testid="pb-stop" className={button} onClick={()=>{stop();setBusy(null);setNotice(l("Stopped. No answer was accepted.","Остановлено. Новый ответ не принят."));}}>{l("Stop","Остановить")}</button>:
              <button type="button" data-testid={'pb-generate-'+i} className={out?button:primary} disabled={busy!==null||!preview||!canAsk||!isPlaybookTemplate(template)} onClick={()=>void generate(i)}>{out?l("Run step again","Повторить шаг"):l("Run step","Выполнить шаг")} {i+1}</button>}</div>
              {busy===i && <p role="status" className={muted}>{l("Waiting for the model…","Ожидаем ответ модели…")}</p>}
              {out && <div className="space-y-2">{i < template.steps.length-1 && <p className={muted}>{l("The next step receives only this accepted answer, not the original notes. Editing it clears later answers.","Следующий шаг получит только принятый ответ, без исходных заметок. Правка ответа сбросит следующие шаги.")}</p>}<label className={label}>{l("Answer to review or edit","Ответ для проверки и правок")}<textarea data-testid={'pb-output-'+i} className={field} rows={4} maxLength={4000} disabled={busy!==null} value={out.text} onChange={e=>{clear();setRun(setPlaybookOutput(run,i,e.target.value));}}/></label>
              <button type="button" data-testid={'pb-accept-'+i} className={primary} disabled={busy!==null||out.accepted||!isPlaybookText(out.text,4000)} onClick={()=>{clear();setRun(acceptPlaybookOutput(run,i));if(i<template.steps.length-1)move(i+1);else setNotice(l("Run complete. The last accepted answer is your result.","Готово. Последний принятый ответ и есть результат."));}}>
              {out.accepted?l("Accepted","Принято"):i<template.steps.length-1?l("Accept and continue","Принять и перейти дальше"):l("Accept final answer","Принять итоговый ответ")}{!out.accepted && i<template.steps.length-1 && <ArrowDown aria-hidden="true" size={14}/>}</button></div>}
            </div>}
          </section>;
        })}
        {complete && <div className="flex flex-wrap items-center justify-between gap-2"><p role="status" className="flex items-center gap-2 text-sm font-semibold"><Check className="text-[var(--brand)]" aria-hidden="true" size={18}/>{l("All steps accepted","Все шаги приняты")}</p>
          <button type="button" className={button} data-testid="pb-copy-final" onClick={()=>void copyResult()}><Copy aria-hidden="true" size={15}/>{l("Copy final answer","Скопировать итог")}</button></div>}
        {error && <p role="alert" className="rounded-lg border border-border bg-muted p-3 text-sm">{error}</p>}
        <p role="status" aria-live="polite" className={muted}>{notice}</p>
        <button type="button" data-testid="pb-new-run" className={button} disabled={busy!==null || (!run.input && !outputs.some(Boolean))} onClick={()=>newRun()}><RotateCcw aria-hidden="true" size={15}/>{l("New run with this template","Новый прогон с этим шаблоном")}</button>
      </div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
