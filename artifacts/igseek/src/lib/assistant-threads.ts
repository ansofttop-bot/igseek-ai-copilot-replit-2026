// The v1 transcript is deliberately the first thread: no copying/deleting old
// messages or changing their cloud ids is required during upgrade.
export type AssistantThread = { id: string; title: string; updatedAt: string };
export const legacyThreadId = (uid: string | null) => `assistant_${uid || 'guest'}`;
const threadPrefix = (uid: string | null) => `assistant-${uid || 'guest'}-`;
export const newThreadId = (uid: string | null) => threadPrefix(uid) + crypto.randomUUID();
export const belongsToAssistant = (uid: string | null, id: string) => id === legacyThreadId(uid) ||
  (id.startsWith(threadPrefix(uid)) && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id.slice(threadPrefix(uid).length)));
export const catalogKey = (uid: string | null) => `igseek:assistant-threads:v1:${uid || 'guest'}`;
export const transcriptKey = (uid: string | null, id: string) => id === legacyThreadId(uid)
  ? `igseek:assistant-chat:v1:${uid || 'guest'}` : `igseek:assistant-turns:v1:${id}`;
export const titleFromPrompt = (text: string) => Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, 64).join('');

export function mergeThreads(current: AssistantThread[], incoming: AssistantThread[], uid: string | null) {
  const byId = new Map(current.map(t => [t.id, t]));
  let changed = false;
  for (const t of incoming) {
    if (!t || typeof t.id !== 'string' || !belongsToAssistant(uid, t.id) || typeof t.title !== 'string' || typeof t.updatedAt !== 'string' || !Number.isFinite(Date.parse(t.updatedAt))) continue;
    const before = byId.get(t.id);
    if (before && Date.parse(before.updatedAt) >= Date.parse(t.updatedAt)) continue;
    byId.set(t.id, {id: t.id, title: titleFromPrompt(t.title), updatedAt: t.updatedAt});
    changed = true;
  }
  return changed ? [...byId.values()].sort((a,b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)) : current;
}

export function readThreads(uid: string | null) {
  const id = legacyThreadId(uid);
  let first: AssistantThread = { id, title: '', updatedAt: new Date(0).toISOString() };
  try {
    const rows = JSON.parse(localStorage.getItem(transcriptKey(uid, id)) || '[]');
    const prompt = Array.isArray(rows) && rows.find(m => m?.role === 'user' && !m.sourceTurn && typeof m.content === 'string');
    if (prompt) first = { ...first, title: titleFromPrompt(prompt.content) };
  } catch { /* Browser storage is optional. */ }
  try {
    const key = catalogKey(uid);
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    const threads = mergeThreads([first], Array.isArray(parsed) ? parsed : [], uid);
    const activeId = localStorage.getItem(key + ':active');
    return { threads, activeId: threads.find(t => t.id === activeId)?.id || id };
  } catch { return { threads: [first], activeId: id }; }
}
