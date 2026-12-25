import { useCallback, useEffect, useRef, useState } from 'react';
import { catalogKey, mergeThreads, newThreadId, readThreads, titleFromPrompt, type AssistantThread } from '@/lib/assistant-threads';
import { saveAssistantThread } from '@/lib/assistant-history';

// The owner component is keyed by account; only the conversation pane remounts on switch.
export function useAssistantThreads(uid: string | null, remote: AssistantThread[]) {
  const [initial] = useState(() => readThreads(uid));
  const [threads, setThreads] = useState(initial.threads);
  const [activeId, setActiveId] = useState(initial.activeId);
  const [storageFailed, setStorageFailed] = useState(false);
  const current = useRef(threads);
  const focusOnSwitch = useRef(false);
  const key = catalogKey(uid);
  const merge = useCallback((incoming: AssistantThread[]) => {
    const next = mergeThreads(current.current, incoming, uid);
    if (next === current.current) return;
    current.current = next;
    setThreads(next);
    try { localStorage.setItem(key, JSON.stringify(next)); setStorageFailed(false); } catch { setStorageFailed(true); }
  }, [key, uid]);
  useEffect(() => { merge(remote); }, [remote, merge]);
  useEffect(() => {
    const refresh = (e: StorageEvent) => { if (e.key === key) merge(readThreads(uid).threads); };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [key, uid, merge]);
  const select = (id: string) => {
    if (!current.current.some(t => t.id === id)) return;
    focusOnSwitch.current = true;
    setActiveId(id);
    try { localStorage.setItem(key + ':active', id); } catch { setStorageFailed(true); }
  };
  const update = (id: string, title: string, sync: boolean) => {
    const previous = current.current.find(t => t.id === id);
    const lastUpdate = previous ? Date.parse(previous.updatedAt) : 0;
    const updatedAt = new Date(Math.max(Date.now(), lastUpdate + 1)).toISOString();
    const next = { id, title: titleFromPrompt(title), updatedAt };
    merge([next]);
    if (sync) void saveAssistantThread(uid, next);
  };
  const create = () => { const id = newThreadId(uid); update(id, '', false); select(id); };
  const rename = (id: string, title: string) => { if (title.trim()) update(id, title, true); };
  const onPrompt = (text: string) => update(activeId, current.current.find(t => t.id === activeId)?.title || text, true);
  return { threads, current: threads.find(t => t.id === activeId)!, activeId, create, select, rename, onPrompt, storageFailed, focusOnMount: focusOnSwitch.current };
}
