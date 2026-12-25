import { useState } from 'react';
import { Check, ChevronDown, History, Pencil, SquarePen } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import type { AssistantThread } from '@/lib/assistant-threads';
import './assistant-thread-picker.css';

export function AssistantThreadPicker({ threads, current, isEn, streaming, select, rename, create, focusOnMount }: {
  threads: AssistantThread[]; current: AssistantThread; isEn: boolean; streaming: boolean;
  select: (id: string) => void; rename: (id: string, title: string) => void; create: () => void; focusOnMount: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState('');
  const [name, setName] = useState('');
  const history = isEn ? 'Chat history' : 'История диалогов';
  const untitled = isEn ? 'New chat' : 'Новый диалог';
  const edit = isEn ? 'Rename' : 'Переименовать';
  return <Dialog open={open} onOpenChange={value => { setOpen(value); setEditing(''); }}>
    <DialogTrigger asChild>
      <button type="button" autoFocus={focusOnMount} aria-label={`${history}: ${current.title || untitled}`} title={history}
        className="inline-flex min-h-9 min-w-0 items-center gap-1.5 rounded-md bg-muted px-2 font-medium text-foreground">
        <History aria-hidden="true" className="size-4 shrink-0" /><span className="max-w-[7rem] truncate sm:max-w-[12rem]">{current.title || (isEn ? 'Chats' : 'Диалоги')}</span><ChevronDown aria-hidden="true" className="size-3 shrink-0" />
      </button>
    </DialogTrigger>
    <DialogContent className="ig-assistant-thread-picker flex max-h-[85dvh] w-[calc(100%-2rem)] max-w-md flex-col gap-3 rounded-xl p-4">
      <DialogHeader className="pr-6 text-left"><DialogTitle>{history}</DialogTitle>
        <DialogDescription>{streaming ? (isEn ? 'Opening another chat stops this reply and keeps the text so far.' : 'При смене диалога ответ остановится. Полученный текст сохранится.') : (isEn ? 'Pick up where you left off.' : 'Выберите диалог, чтобы продолжить.')}</DialogDescription>
      </DialogHeader>
      <button type="button" onClick={() => { setOpen(false); create(); }} className="flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">
        <SquarePen aria-hidden="true" className="size-4" />{untitled}</button>
      <ul className="min-h-0 overflow-y-auto overscroll-contain" aria-label={history}>
        {threads.map(thread => <li key={thread.id} className="flex items-center gap-1 border-t border-border py-1">
          {editing === thread.id ? <form className="flex w-full min-w-0 flex-wrap gap-1" onSubmit={e => { e.preventDefault(); if (!name.trim()) return; rename(thread.id, name); setEditing(''); }}>
            <input autoFocus aria-label={isEn ? 'Chat name' : 'Название диалога'} value={name} onChange={e => setName(e.target.value)} maxLength={64}
              className="min-w-0 max-w-full flex-[1_1_12ch] rounded-md border border-border bg-background px-2 text-base" />
            <button type="submit" disabled={!name.trim()} className="min-h-10 px-2 text-sm disabled:opacity-50">{isEn ? 'Save' : 'Сохранить'}</button>
            <button type="button" onClick={() => setEditing('')} className="px-2 text-sm text-muted-foreground">{isEn ? 'Cancel' : 'Отмена'}</button>
          </form> : <>
            <button type="button" aria-current={current.id === thread.id || undefined} onClick={() => { setOpen(false); select(thread.id); }}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-muted aria-[current=true]:bg-muted">
              <span className="min-w-0 flex-1 truncate">{thread.title || untitled}</span>{current.id === thread.id && <Check aria-hidden="true" className="size-4 shrink-0" />}
            </button>
            <button type="button" aria-label={`${edit}: ${thread.title || untitled}`} title={edit} onClick={() => { setName(thread.title); setEditing(thread.id); }}
              className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><Pencil aria-hidden="true" className="size-4" /></button>
          </>}
        </li>)}
      </ul>
    </DialogContent>
  </Dialog>;
}
