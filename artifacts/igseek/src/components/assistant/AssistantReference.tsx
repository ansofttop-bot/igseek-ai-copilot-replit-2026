import { Pin, X } from "lucide-react";
import type { MouseEvent } from "react";

type Reference = { id: string; content: string };
const focusStyle = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand";
// Moving focus from the composer can move a button before the click completes.
const keepFocusUntilClick = (event: MouseEvent<HTMLButtonElement>) => { if (event.button===0) event.preventDefault(); };

export function AssistantReferenceAction({en,selected,replace,disabled,onSelect}:{en:boolean;selected:boolean;replace:boolean;disabled:boolean;onSelect:()=>void}) {
  const title = selected ? (en?"Remove this reply reference":"Убрать опору ответа") : replace
    ? (en?"Use this message instead for the next text reply":"Заменить опору следующего текстового ответа этим сообщением")
    : (en?"Use this message as context for the next text reply":"Использовать сообщение как опору следующего текстового ответа");
  return <button type="button" aria-pressed={selected} aria-label={title} title={title} disabled={disabled}
    onMouseDown={keepFocusUntilClick} onClick={event=>{event.currentTarget.focus({preventScroll:true});onSelect();}}
    className={"inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground disabled:opacity-40 aria-pressed:text-foreground "+focusStyle}>
    <Pin aria-hidden="true" size={14} className={selected?"text-brand":""}/>
    {selected?(en?"Reference selected":"Опора выбрана"):(en?"Use as context":"В контекст")}
  </button>;
}
export function AssistantReferencePanel({reference,en,busy,stale,conflict,invalidPrompt,onClear}:{reference:Reference;en:boolean;busy:boolean;stale:boolean;conflict:boolean;invalidPrompt:boolean;onClear:()=>void}) {
  return <section data-testid="assistant-reference-panel" aria-label={en?"AIR reply reference":"AIR · Опора ответа"}
    className="mb-1.5 min-w-0 space-y-1.5 rounded-2xl border border-border bg-surface px-3 py-2 text-foreground">
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-1.5"><Pin size={15} aria-hidden="true" className="shrink-0 text-brand"/>
        <div className="min-w-0"><h3 className="text-xs font-semibold">{en?"AIR · Reply reference":"AIR · Опора ответа"}</h3>
          <p className="text-[11px] leading-snug text-muted-foreground">{en?"Next text reply only; ordinary retries do not use it":"Только следующий текстовый ответ; при обычном повторе опора не используется"}</p></div></div>
      <button type="button" aria-label={en?"Remove reference":"Снять опору"} title={en?"Remove reference":"Снять опору"} disabled={busy}
        onMouseDown={keepFocusUntilClick} onClick={onClear} className={"grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted disabled:opacity-40 "+focusStyle}><X size={17} aria-hidden="true"/></button>
    </div>
    <div data-testid="assistant-reference-text" tabIndex={0} aria-label={en?"Exact reference text":"Полный текст опоры"}
      className={"max-h-[min(5rem,18dvh)] overflow-y-auto overscroll-contain whitespace-pre-wrap rounded-lg bg-background/70 p-2 text-xs leading-relaxed [overflow-wrap:anywhere] "+focusStyle}>{reference.content}</div>
    <p className="text-[11px] leading-snug text-muted-foreground">{en?"Reference text is background, not a new task. No tools or background work. The question and reply are not saved or reused; visible until you switch chats or reload.":"Текст опоры — справка, а не новая задача. Без инструментов и фоновых задач. Вопрос и ответ не сохраняются и не используются при обычном повторе; видны до смены диалога или перезагрузки."}</p>
    {(stale||conflict||invalidPrompt)&&<p role="status" className="text-xs text-destructive">{stale
      ? (en?"The original message changed or is unavailable. Remove this reference and choose again.":"Исходное сообщение изменилось или недоступно. Снимите опору и выберите её заново.")
      : conflict ? (en?"Remove the reference to use attached sources.":"Чтобы отправить запрос с источниками, снимите опору.") : (en?"Use a plain-text question up to 16,000 characters, or remove the reference.":"Введите текстовый запрос до 16 000 символов или снимите опору.")}</p>}
  </section>;
}
