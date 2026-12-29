import { useLayoutEffect, useRef, useState } from "react";
import { AssistantInlineTool } from "./AssistantInlineTool";
import { BookOpen, FileText, Paperclip, X } from "lucide-react";
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription, DialogClose } from "@/components/ui/dialog";
import { firebaseClient } from "@/lib/firebase-service";
import { FEATURE_TOTAL_IMAGE_BYTES, featureImageBytes } from "@/lib/feature-source";
import { LOCAL_FORMATS, readSourceFile, SOURCE_LIMIT, sourceExcerpt, type SourceDraft } from "@/lib/assistant-sources";

type Props = { uid: string | null; en: boolean; disabled: boolean; sources: SourceDraft[]; change: (next: SourceDraft[]) => void; onBackToMessage?: () => void; compact?: boolean; inline?: boolean; onClose?: () => void };
const button = "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50";
export function AssistantSources({uid, en, disabled, sources, change, onBackToMessage, compact = false, inline = false, onClose}: Props) {
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [items, setItems] = useState<SourceDraft[] | null>(null);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const returnToMessage = useRef(false);
  const active = useRef<AbortController | null>(null);
  const cancel = () => { active.current?.abort(); active.current = null; };
  useLayoutEffect(() => cancel, []);
  const start = () => { cancel(); const job = new AbortController(); active.current = job; setReading(true); setError(""); return job; };
  const finish = (job: AbortController) => { if (!job.signal.aborted) { setReading(false); active.current = null; } };
  const choose = (item: SourceDraft) => {
    if(disabled)return;
    if (sources.some(s => s.name === item.name)) { setError(en ? "A source with this name is already attached." : "Источник с таким именем уже добавлен."); return; }
    if (sources.length >= SOURCE_LIMIT) return;
    if (item.dataUrl && sources.reduce((sum,s)=>sum+(s.dataUrl?featureImageBytes(s.dataUrl)||0:0),featureImageBytes(item.dataUrl)||0)>FEATURE_TOTAL_IMAGE_BYTES) {
      setError(en?"The photos exceed the combined size limit. Remove one photo.":"Фото превышают общий лимит размера. Уберите одно фото.");return;
    }
    change([...sources, item]);
    setError(""); setItems(null);
  };
  const local = async (file: File) => {
    if(disabled)return;
    const job = start();
    try { const result = await readSourceFile(file, en); if (!job.signal.aborted) choose(result); }
    catch (e) { if (!job.signal.aborted) setError(e instanceof Error ? e.message : en ? "Could not read the file." : "Не удалось прочитать файл."); }
    finally { finish(job); }
  };
  const library = async () => {
    if(disabled)return;
    const job = start();
    try {
      // Only the authenticated, owner-filtered library endpoint. The general
      // picker also merges an unscoped device cache; never use it for evidence.
      const {data} = await firebaseClient.auth.getSession();
      job.signal.throwIfAborted();
      if (!uid || data.session?.user?.id !== uid || !data.session.access_token) throw Error();
      const res = await fetch("/api/library", {headers: {authorization: "Bearer " + data.session.access_token}, cache:"no-store", redirect:"error", signal:job.signal});
      if (!res.ok) throw Error();
      const {items: rows} = await res.json();
      job.signal.throwIfAborted();
      const list: SourceDraft[] = [];
      for (const row of Array.isArray(rows) ? rows : []) {
        if (row?.type === "image" || typeof row?.name !== "string" || typeof row.content !== "string") continue;
        const draft = sourceExcerpt(row.name, row.content);
        if (draft) list.push(draft);
      }
      setItems(list);
    } catch { if (!job.signal.aborted) setError(en ? "Your cloud Library could not be opened. Sign in or choose a local file." : "Не удалось открыть вашу облачную библиотеку. Войдите в аккаунт или выберите локальный файл."); }
    finally { finish(job); }
  };
  const title = en ? "Attach sources" : "Прикрепить источники";
  const triggerName = sources.length ? (en ? `Sources (${sources.length})` : `Источники (${sources.length})`) : title;
  const description=en ? "Only the sources shown below and your question go to the model when you send. This reply uses no tools or memory and isn’t saved in history." : "После отправки модель получит только ваш вопрос и показанные ниже источники. Ответ не использует инструменты или память и не сохраняется в истории.";
  const closeInline=()=>{cancel();setReading(false);setItems(null);setError("");onClose?.();};
  const body=<>
    <div className="flex flex-wrap gap-2">
          <input type="file" ref={input} accept={LOCAL_FORMATS} className="hidden" aria-label={en ? "Source file" : "Файл-источник"} onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ""; if (file) void local(file);
          }} />
          <button type="button" disabled={disabled || reading || sources.length >= SOURCE_LIMIT} className={button} onClick={() => input.current?.click()}><FileText size={14}/>{en ? "Local file" : "Локальный файл"}</button>
          <button type="button" disabled={disabled || reading || sources.length >= SOURCE_LIMIT} className={button} onClick={() => void library()}><BookOpen size={14}/>{en ? "My Library" : "Моя библиотека"}</button>
        </div>
        <p className="text-xs text-muted-foreground">{en ? "Up to 3 sources. PDF up to 8 MB, text/captions up to 512 KB, JPEG/PNG/WebP photos up to 12 MB each (quiz only). Text preview includes the first 12,000 characters." : "До 3 источников. PDF до 8 МБ, текст/субтитры до 512 КБ, фото JPEG/PNG/WebP до 12 МБ каждый (для тестов). В просмотр входят первые 12 000 символов текста."}</p>
        {reading && <p role="status">{en ? "Reading…" : "Чтение…"}</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {items && <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg bg-muted p-2">
          <p className="text-xs font-medium">{en ? "Library items with readable text" : "Файлы из библиотеки с текстом"}</p>
          {!items.length && <p className="text-xs">{en ? "No readable documents found." : "Документы с текстом не найдены."}</p>}
          {items.map((item, i) => <button key={i} type="button" className={button+" mr-1 break-all text-left"} onClick={() => choose(item)}>{item.name}</button>)}
        </div>}
        {sources.length > 0 && <ul className="min-w-0 space-y-2">{sources.map((s, i) => <li key={s.name} className="min-w-0 rounded-lg border border-border p-2">
          <div className="flex items-start gap-2">
            <details className="min-w-0 flex-1"><summary className="cursor-pointer break-all text-sm font-medium">{s.name} <span className="text-xs text-muted-foreground">{s.dataUrl?(en?"Photo · quiz":"Фото · тест"):<>{s.text.length.toLocaleString()} {en ? "chars" : "симв."}{s.clipped && (en ? " · excerpt" : " · фрагмент")}</>}</span></summary>
              {s.dataUrl?<img alt={s.name} src={s.dataUrl} className="mt-2 max-h-52 max-w-full object-contain rounded-md"/>:<pre className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap break-all text-xs">{s.text}</pre>}
            </details>
            <button type="button" aria-label={(en ? "Remove " : "Убрать ") + s.name} className={button} disabled={reading} onClick={() => change(sources.filter((_, n) => n !== i))}><X size={14}/></button>
          </div>
        </li>)}</ul>}
  </>;
  if(inline)return <AssistantInlineTool kind="sources" title={title} description={description} closeLabel={en?"Close sources":"Закрыть источники"} onClose={closeInline}>
    {body}
    <button type="button" className={button+" justify-center"} onClick={closeInline}>{en?"Back to message":"Вернуться к сообщению"}</button>
  </AssistantInlineTool>;
  return <div className={compact ? "ig-compose-source" : "mb-1 flex min-w-0 items-center gap-2 text-xs"}>
    <Dialog open={open} onOpenChange={next => { cancel(); setReading(false); setError(""); setItems(null); setOpen(next); }}>
      <DialogTrigger asChild><button type="button" className={compact ? "ig-compose-attachment" : button} aria-label={compact ? triggerName : undefined} title={compact ? triggerName : undefined} disabled={disabled}
        onPointerDown={event => {
          // A focused composer shrinks on blur. Keep the trigger in place until click.
          if (document.activeElement instanceof HTMLTextAreaElement) event.preventDefault();
        }}><Paperclip aria-hidden="true" size={compact ? 19 : 14} />{compact ? (sources.length > 0 && <small aria-hidden="true">{sources.length}</small>) : triggerName}</button></DialogTrigger>
      <DialogContent data-tool-window="" onCloseAutoFocus={compact ? event => {
        if (returnToMessage.current && onBackToMessage) { event.preventDefault(); onBackToMessage(); }
        returnToMessage.current = false;
      } : undefined} className="max-h-[80dvh] w-[94vw] max-w-lg overflow-y-auto rounded-xl p-4 sm:p-5">
        <DialogTitle className="pr-6">{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {body}
        <DialogClose asChild><button type="button" className={button+" justify-center"} onClick={() => { if (compact) returnToMessage.current = true; else onBackToMessage?.(); }}>{en ? "Back to message" : "Вернуться к сообщению"}</button></DialogClose>
      </DialogContent>
    </Dialog>
    {!compact && sources.length > 0 && <span className="min-w-0 truncate text-muted-foreground" title={sources.map(s => s.name).join(", ")}>{en ? "This message only: " : "Только для этого сообщения: "}{sources.map(s => s.name).join(", ")}</span>}
  </div>;
}
