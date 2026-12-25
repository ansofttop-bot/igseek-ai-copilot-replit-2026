import { useEffect, useRef, useState } from 'react';
import { auth } from '@/lib/firebase';
import { taskCheckpointIO, type CheckpointCommand, type SavedCheckpoint, type TaskCheckpoint } from '@/lib/assistant-task-checkpoint';

const button = 'min-h-11 rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-50';
type Props = { uid:string; en:boolean; canSave:boolean; allowRestore:boolean; hasCurrent:boolean;
  snapshot:() => TaskCheckpoint; restore:(work:TaskCheckpoint) => boolean };
export function AssistantTaskCheckpoint({uid,en,canSave,allowRestore,hasCurrent,snapshot,restore}:Props) {
  const [stored,setStored] = useState<SavedCheckpoint|null>(null);
  const [state,setState] = useState<'loading'|'ready'|'error'>('loading');
  const [notice,setNotice] = useState('');
  const [confirmation,setConfirmation] = useState<'delete'|'restore'|'replace'|null>(null);
  const [refresh,setRefresh] = useState(0);
  const locked = useRef(false), mounted = useRef(false);
  const tx = (cmd:CheckpointCommand) => taskCheckpointIO(window.indexedDB,uid,
    () => mounted.current && auth.currentUser?.uid === uid && !auth.currentUser?.isAnonymous,cmd);
  useEffect(() => {
    let live = true;
    mounted.current = true; setState('loading'); setConfirmation(null);
    void Promise.resolve().then(() => tx({kind:'read'})).then(data => {
      if (live) { setStored(data); setState('ready'); }
    },() => { if (live) setState('error'); });
    return () => { live = false; mounted.current = false; };
  },[uid,refresh]);
  const act = async (op:'save'|'delete'|'restore') => {
    if (locked.current || state !== 'ready' || (op === 'save' && !canSave) || (op === 'restore' && !allowRestore)) return;
    if (op === 'delete' && confirmation !== 'delete') { setConfirmation('delete'); return; }
    if (op === 'restore' && hasCurrent && confirmation !== 'restore') { setConfirmation('restore'); return; }
    if (op === 'save' && stored && confirmation !== 'replace') { setConfirmation('replace'); return; }
    locked.current = true;
    setState('loading'); setConfirmation(null); setNotice('');
    try {
      if (op === 'save') {
        const saved = await tx({kind:'save',expected:stored?.revision ?? null,work:snapshot()});
        if (!mounted.current) return;
        setStored(saved);
        setNotice(en ? 'Saved on this device.' : 'Копия сохранена на этом устройстве.');
      } else if (op === 'delete') {
        if (!stored) throw Error('conflict');
        await tx({kind:'delete',revision:stored.revision});
        if (!mounted.current) return;
        setStored(null);
        setNotice(en ? 'Saved copy deleted.' : 'Сохранённая копия удалена.');
      } else {
        const fresh = await tx({kind:'read'});
        if (!mounted.current) return;
        if (!fresh || fresh.revision !== stored?.revision) throw Error('conflict');
        if (!restore(fresh.work)) { setNotice(en ? 'A task has started. The draft was not replaced.' : 'Задача уже запущена. Черновик не заменён.'); setState('ready'); return; }
        setNotice(en ? 'Restored. No task was started.' : 'Копия открыта. Новая задача не запускалась.');
      }
      setState('ready');
    } catch (e) {
      if (mounted.current) {
        setNotice(e instanceof Error && e.message === 'conflict' ? (en ? 'The saved copy changed in another window.' : 'Копия изменилась в другом окне.') : '');
        setState('error');
      }
    } finally { locked.current = false; }
  };
  return <section aria-label={en ? 'Local task checkpoint' : 'Локальная копия задачи'} className="grid gap-2 rounded-lg border border-border p-3">
    <strong className="text-sm">{en ? 'Continue later' : 'Продолжить позже'}</strong>
    <p className="text-xs text-muted-foreground">{en ? 'One copy for this account in this browser: the goal, selected file excerpts, last observed steps and any finished report. Nothing is saved automatically. Restoring never runs the task; starting again runs from the beginning.' :
      'Одна копия для этого аккаунта в этом браузере: цель, текст выбранных фрагментов, последние шаги и готовый отчёт, если он получен. Копия сохраняется только по кнопке. Открытие не запускает ИИ; новый запуск начнётся с первого шага.'}</p>
    {stored && <p className="text-xs">{en ? 'Last saved: ' : 'Последнее сохранение: '}<time dateTime={new Date(stored.time).toISOString()}>{new Date(stored.time).toLocaleString(en ? 'en' : 'ru')}</time></p>}
    <div className="flex flex-wrap gap-2">
      {state === 'error' ? <button type="button" className={button} onClick={() => {setNotice('');setRefresh(n => n+1);}}>{en ? 'Check saved copy again' : 'Проверить копию ещё раз'}</button> :
      confirmation ? <>
        <button type="button" className={button} disabled={state !== 'ready' || (confirmation === 'restore' && !allowRestore) || (confirmation === 'replace' && !canSave)} onClick={() => void act(confirmation === 'replace' ? 'save' : confirmation)}>
          {confirmation === 'delete' ? (en ? 'Confirm deletion' : 'Подтвердить удаление') : confirmation === 'restore' ? (en ? 'Replace current draft and restore' : 'Заменить текущий черновик и открыть') : (en ? 'Replace saved copy' : 'Заменить сохранённую копию')}</button>
        <button type="button" className={button} onClick={() => setConfirmation(null)}>{en ? 'Cancel' : 'Отмена'}</button>
      </> : <>
        <button type="button" className={button} disabled={state !== 'ready' || !canSave} onClick={() => void act('save')}>{en ? 'Save local copy' : 'Сохранить локальную копию'}</button>
        {stored && <><button type="button" className={button} disabled={state !== 'ready' || !allowRestore} onClick={() => void act('restore')}>{en ? 'Open saved copy' : 'Открыть копию'}</button>
          <button type="button" className={button} disabled={state !== 'ready'} onClick={() => void act('delete')}>{en ? 'Delete saved copy' : 'Удалить копию'}</button></>}
      </>}
    </div>
    <p role="status" className="text-xs">{state === 'error' ? [notice, en ? 'Cannot access this saved copy. The current task is unchanged.' : 'Не удалось получить доступ к копии. Текущая задача не изменена.'].filter(Boolean).join(' ') : notice}</p>
  </section>;
}
