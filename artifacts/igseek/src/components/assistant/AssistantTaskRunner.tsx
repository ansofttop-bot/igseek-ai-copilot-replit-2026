import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, Download, FileText, Play, Square, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { firebaseClient } from '@/lib/firebase-service';
import { getStoredSubscriptionProof } from '@/lib/subscription-client';
import { apiErrorMessage, readApiError } from '@/lib/api-response';
import { useT } from '@/lib/i18n';
import { LOCAL_FORMATS, readSourceFile, SOURCE_LIMIT, sourceExcerpt, type SourceDraft } from '@/lib/assistant-sources';
import { initialTaskProgress, readAssistantTask, type TaskArtifact } from '@/lib/assistant-task-stream';
import type { EffortLevel } from '@/components/apk/ApkModelAgentSheet';

const GOAL_LIMIT = 2000;
const action = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50';
const primary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50';
type Result = { state: 'done'; artifact: TaskArtifact } | { state: 'failed'; error: string } | { state: 'cancelled' };
export function AssistantTaskRunner({ uid, isGuest, onRequireAuth, en, model, ultraModel, effort }: {
  uid: string | null; isGuest: boolean; onRequireAuth: () => void; en: boolean; model: string; ultraModel?: string; effort: EffortLevel;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState('');
  const [sources, setSources] = useState<SourceDraft[]>([]);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState('');
  const [busy, setBusy] = useState(false);
  const [runGoal, setRunGoal] = useState('');
  const [progress, setProgress] = useState(initialTaskProgress);
  const [result, setResult] = useState<Result | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const progressRegion = useRef<HTMLElement>(null);
  const readOwner = useRef<AbortController | null>(null);
  const runOwner = useRef<AbortController | null>(null);
  const id = useId();
  useLayoutEffect(() => () => {
    runOwner.current?.abort(); runOwner.current = null;
    readOwner.current?.abort(); readOwner.current = null;
  }, []);
  useLayoutEffect(() => { if (busy) progressRegion.current?.scrollIntoView({ block: 'nearest' }); }, [busy]);
  const label = en ? 'Run task' : 'Запустить задачу';
  const example = en ? 'Summarize the sales CSV, count how many rows it has, and find the rows that contain “renewal”. Save the findings in a report.' :
    'Составь сводку по CSV с продажами, посчитай строки и найди строки со словом «продление». Сохрани результаты в отчёте.';
  const sample = en ? 'account,amount,status\nAcme,120,renewal\nBeacon,90,new\nCedar,160,renewal' :
    'клиент,сумма,статус\nАльфа,120,продление\nВега,90,новый\nСфера,160,продление';
  const statusText = result?.state === 'done' ? (en ? 'Report verified' : 'Отчёт проверен') :
    result?.state === 'cancelled' ? (en ? 'Stopped. No report was received.' : 'Задача остановлена. Отчёт не получен.') :
    result?.state === 'failed' ? (en ? 'Task not completed' : 'Задача не завершена') : !busy ? '' :
    ({ connecting: en ? 'Connecting…' : 'Подключение…', planning: en ? 'Planning…' : 'Составление плана…',
       running: en ? 'Working through the plan…' : 'Выполнение плана…', verifying: en ? 'Verifying the report…' : 'Проверка отчёта…' })[progress.phase];
  const stop = () => {
    if (!runOwner.current) return;
    runOwner.current.abort(); runOwner.current = null;
    setBusy(false); setResult({ state: 'cancelled' });
  };
  const fileSelected = async (file: File) => {
    if (runOwner.current || readOwner.current || sources.length >= SOURCE_LIMIT) return;
    const request = new AbortController(); readOwner.current = request;
    setReading(true); setFileError('');
    try {
      const draft = await readSourceFile(file, en);
      if (request.signal.aborted) return;
      if (sources.some(s => s.name === draft.name)) throw new Error(en ? 'A source with this name is already attached.' : 'Источник с таким именем уже добавлен.');
      setSources([...sources, draft]);
    } catch (e) {
      if (!request.signal.aborted) setFileError(e instanceof Error ? e.message : (en ? 'Could not read the file.' : 'Не удалось прочитать файл.'));
    } finally {
      if (readOwner.current === request) { readOwner.current = null; setReading(false); }
    }
  };
  const run = async () => {
    const prompt = goal.trim();
    if (runOwner.current || readOwner.current || !prompt || prompt.length > GOAL_LIMIT || !sources.length) return;
    if (!uid || isGuest) { onRequireAuth(); return; }
    const request = new AbortController(); runOwner.current = request;
    const evidence = sources.map(({ name, text }) => ({ name, text }));
    setBusy(true); setRunGoal(prompt); setProgress(initialTaskProgress()); setResult(null);
    try {
      const { data } = await firebaseClient.auth.getSession();
      request.signal.throwIfAborted();
      if (data.session?.user?.id !== uid || !data.session.access_token) throw new Error(en ? 'Sign in again before running the task.' : 'Войдите снова, чтобы запустить задачу.');
      const proof = getStoredSubscriptionProof(uid);
      const response = await fetch('/api/chat', {
        method: 'POST', cache: 'no-store', redirect: 'error', signal: request.signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session.access_token}`, ...(proof ? { 'x-igseek-sub-proof': proof } : {}) },
        body: JSON.stringify({ workspace: 'assistant', model: model === 'chat' || model === 'f1' ? model : 'instinct',
          ...(ultraModel ? { ultraModel } : {}), reasoningEffort: effort, messages: [{ role: 'user', content: prompt }], assistantTask: { sources: evidence } }),
      });
      request.signal.throwIfAborted();
      if (!response.ok) throw new Error(apiErrorMessage(await readApiError(response), t));
      const artifact = await readAssistantTask(response, request.signal, en, setProgress);
      if (runOwner.current === request) setResult({ state: 'done', artifact });
    } catch (e) {
      if (runOwner.current === request) setResult({ state: 'failed', error: e instanceof TypeError ? apiErrorMessage(e, t) :
        e instanceof Error ? e.message : (en ? 'The task failed.' : 'Не удалось выполнить задачу.') });
    } finally {
      if (runOwner.current === request) { runOwner.current = null; setBusy(false); }
    }
  };
  const download = (artifact: TaskArtifact) => {
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([artifact.content], { type: artifact.mimeType }));
    link.href = url; link.download = artifact.filename;
    document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const loadSample = () => {
    const source = sourceExcerpt('sales-sample.csv', sample);
    if (source && !goal && !sources.length) { setSources([source]); setGoal(example); }
  };
  return <Dialog open={open} onOpenChange={next => {
    if (next && (isGuest || !uid)) { onRequireAuth(); return; }
    if (!next) { stop(); readOwner.current?.abort(); readOwner.current = null; setReading(false); }
    setOpen(next);
  }}>
    <DialogTrigger asChild><button type="button" className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground hover:bg-muted/70" title={label}>
      <Play aria-hidden="true" className="size-3.5 text-[var(--brand)]" />{label}
    </button></DialogTrigger>
    <DialogContent className="flex max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-xl flex-col gap-3 rounded-xl p-4 sm:p-5" style={{ overflow: 'hidden' }}>
      <DialogHeader className="shrink-0 pr-6 text-left">
        <DialogTitle>{label}</DialogTitle>
        <DialogDescription>{en ? 'Give the agent a goal and select files. It can count lines, summarize CSV/TSV tables, find exact text, or compare lines across files, then verify and return a Markdown report. No external actions.' :
          'Поставьте цель и выберите файлы. Агент посчитает строки, составит сводку таблиц CSV/TSV, найдёт точный текст или сравнит строки в файлах, а затем проверит и вернёт отчёт Markdown. Без внешних действий.'}</DialogDescription>
      </DialogHeader>
      <div className="grid min-h-0 min-w-0 gap-3 overflow-y-auto overscroll-contain px-1">
      <form className="grid min-w-0 gap-4" onSubmit={e => { e.preventDefault(); void run(); }}>
        <div className="grid gap-1.5">
          <label htmlFor={id} className="text-sm font-medium">{en ? 'Task goal' : 'Цель задачи'}</label>
          <textarea id={id} value={goal} onChange={e => setGoal(e.target.value)} required disabled={busy} maxLength={GOAL_LIMIT} rows={3} placeholder={example}
            aria-describedby={id + '-limit'} className="min-w-0 resize-y rounded-lg border border-border bg-background px-3 py-2 text-base" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={loadSample} disabled={busy || reading || !!goal || !!sources.length} className="text-xs font-medium underline underline-offset-2 disabled:no-underline disabled:opacity-50">{en ? 'Use example goal and sample CSV' : 'Подставить пример цели и CSV'}</button>
            <span id={id + '-limit'} className="text-xs text-muted-foreground">{goal.length}/{GOAL_LIMIT}</span>
          </div>
        </div>
        <div className="grid min-w-0 gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">{en ? 'Selected sources' : 'Выбранные источники'} ({sources.length}/{SOURCE_LIMIT})</p>
            <input ref={fileInput} type="file" accept={LOCAL_FORMATS} className="hidden" aria-label={en ? 'Task source file' : 'Файл для задачи'} onChange={e => {
              const file = e.target.files?.[0]; e.target.value = ''; if (file) void fileSelected(file);
            }} />
            <button type="button" disabled={busy || reading || sources.length >= SOURCE_LIMIT} className={action} onClick={() => fileInput.current?.click()}><FileText aria-hidden="true" size={15}/>{en ? 'Choose file' : 'Выбрать файл'}</button>
          </div>
          <p className="text-xs text-muted-foreground">{en ? 'Choose 1–3 local files: TXT, Markdown, CSV, TSV, JSON or RTF; up to 512 KB each. The server processes only the text below (up to 12,000 characters per file). The planning model receives the goal and file names and formats, not the file text.' :
            'Выберите 1–3 локальных файла: TXT, Markdown, CSV, TSV, JSON или RTF, до 512 КБ каждый. Сервер обрабатывает только показанный ниже текст (до 12 000 символов на файл). Модель получает цель, названия и форматы файлов, но не их текст.'}</p>
          {reading && <p role="status" className="text-xs">{en ? 'Reading file…' : 'Чтение файла…'}</p>}
          {fileError && <p role="alert" className="text-sm text-destructive">{fileError}</p>}
          {!!sources.length && <ul className="grid min-w-0 gap-1.5">{sources.map(source => <li key={source.name} className="flex min-w-0 items-start gap-2 rounded-lg border border-border px-2.5 py-1.5">
            <details className="min-w-0 flex-1"><summary className="cursor-pointer break-all text-sm">{source.name} <span className="text-xs text-muted-foreground">{source.text.length.toLocaleString()} {en ? 'chars' : 'симв.'}{source.clipped && (en ? ' · excerpt' : ' · фрагмент')}</span></summary>
              <pre className="mt-1 max-h-36 overflow-y-auto whitespace-pre-wrap break-all text-xs">{source.text}</pre></details>
            <button type="button" className="grid size-8 shrink-0 place-items-center rounded-lg hover:bg-muted disabled:opacity-50" disabled={busy || reading}
              aria-label={(en ? 'Remove ' : 'Убрать ') + source.name} onClick={() => { setSources(items => items.filter(s => s !== source)); setFileError(''); }}><X aria-hidden="true" size={15}/></button>
          </li>)}</ul>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <p className="max-w-[18rem] text-xs text-muted-foreground">{en ? 'Closing this window stops a run. Download the report before leaving this chat or refreshing.' : 'Закрытие окна останавливает задачу. Скачайте отчёт перед выходом из диалога или обновлением страницы.'}</p>
          {busy ? <button type="button" className={action} onClick={e => { e.preventDefault(); stop(); }}><Square aria-hidden="true" size={14} />{en ? 'Stop task' : 'Остановить'}</button> :
            <button type="submit" disabled={reading || !goal.trim() || !sources.length} className={primary}><Play aria-hidden="true" size={14} />{result ? (en ? 'Run again' : 'Запустить снова') : label}</button>}
        </div>
      </form>
      {statusText && <section ref={progressRegion} aria-label={en ? 'Task progress' : 'Ход выполнения задачи'} className="grid min-w-0 gap-2 rounded-lg border border-border bg-muted/40 p-3">
        <p role="status" className="text-sm font-semibold">{statusText}</p>
        {runGoal !== goal.trim() && <p className="break-words text-xs text-muted-foreground">{en ? "Goal for this run: " : "Цель этого запуска: "}{runGoal}</p>}
        {progress.plan && <><p className="break-words text-sm">{progress.plan.title}</p>
          <ol className="grid gap-1">{progress.plan.steps.map((step, index) => {
            const status = step.state === 'done' ? (en ? 'Done' : 'Готово') : step.state === 'failed' ? (en ? 'Failed' : 'Ошибка') :
              step.state === 'running' ? (busy ? (en ? 'Running' : 'Выполняется') : (en ? 'Interrupted' : 'Прервано')) : (busy ? (en ? 'Queued' : 'В очереди') : (en ? 'Not run' : 'Не выполнено'));
            return <li key={step.id} className="flex items-start gap-2 text-sm"><span className="inline-flex min-w-4 text-xs text-muted-foreground">{index + 1}.</span><span className="min-w-0 flex-1 break-words">{step.label}</span><span className="shrink-0 rounded px-1.5 text-xs text-muted-foreground">{status}</span></li>;
          })}</ol></>}
        {result?.state === 'failed' && <p role="alert" className="break-words text-sm text-destructive">{result.error}</p>}
        {result?.state === 'done' && <div className="grid gap-3 border-t border-border pt-3">
          <p className="flex items-center gap-2 break-all text-sm font-medium"><Check aria-hidden="true" size={16} />{result.artifact.filename}</p>
          <details className="min-w-0"><summary className="cursor-pointer text-sm">{en ? 'Preview report' : 'Просмотреть отчёт'}</summary>
            <pre className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap break-all rounded bg-background p-2 text-xs">{result.artifact.content}</pre></details>
          <button type="button" className={action} onClick={() => download(result.artifact)}><Download aria-hidden="true" size={16} />{en ? 'Download report' : 'Скачать отчёт'}</button>
        </div>}
      </section>}
      </div>
    </DialogContent>
  </Dialog>;
}
