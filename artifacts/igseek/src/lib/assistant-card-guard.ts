import { validateWorkspaceAction } from './workspace-action.ts';

type WorkspaceKind = 'gmail' | 'tasks' | 'calendar';
type Review = {kind: WorkspaceKind; action: string; to?: string; title?: string; summary?: string; startTime?: string; endTime?: string; messageId?: string; eventId?: string; taskId?: string};

export const isWorkspaceWrite = (action: string) => ['create', 'update', 'delete', 'trash', 'complete', 'send'].includes(action);

function validTimestamp(value: string) {
  const fields = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.exec(value);
  if (!fields || !Number.isFinite(Date.parse(value))) return false;
  const [,y,m,d] = fields;
  return +d >= 1 && +d <= new Date(Date.UTC(+y, +m, 0)).getUTCDate();
}

export function validateAssistantReview(card: Review, en: boolean): void {
  const {kind, action} = card;
  if (!action) throw new Error(en ? 'No action was specified. Ask for a new card.' : 'Действие не указано. Запросите новую карточку.');
  validateWorkspaceAction(kind, action, kind === 'gmail' ? card.messageId : kind === 'tasks' ? card.taskId : card.eventId, card.to);
  if (kind === 'tasks' && action === 'create' && !(card.title || card.summary)?.trim()) {
    throw new Error(en ? 'Ask for a task with a title before confirming.' : 'Уточните название задачи перед подтверждением.');
  }
  if (kind !== 'calendar') return;
  if (action === 'create' && (!(card.summary || card.title)?.trim() || !card.startTime || !card.endTime)) {
    throw new Error(en ? 'Ask for an event with a title, start and end before confirming.' : 'Уточните название, начало и конец события перед подтверждением.');
  }
  if (action === 'create' || action === 'update') {
    const times = [card.startTime, card.endTime].filter((v): v is string => v !== undefined);
    if (times.some(t => !validTimestamp(t)) ||
      (card.startTime && card.endTime && Date.parse(card.endTime) <= Date.parse(card.startTime))) {
      throw new Error(en ? 'Check the event times and time zone before confirming.' : 'Проверьте время события и часовой пояс перед подтверждением.');
    }
  }
}

// Keep only a non-sensitive receipt, never the action payload or credentials.
// Session scope covers reloads of this tab, not another device or another request.
export type WriteReceipt = 'attempted' | 'confirmed';
export const receiptKey = (scope: string | undefined, id: string, kind: string, action: string) =>
  scope && id && isWorkspaceWrite(action) ? `igseek:assistant-action:${JSON.stringify([scope,id,kind,action])}` : '';
export function readReceipt(key: string): WriteReceipt | null {
  try { const r = key && window.sessionStorage.getItem(key); return r === 'attempted' || r === 'confirmed' ? r : null; } catch { return null; }
}
export function recordReceipt(key: string, value: WriteReceipt | null): void {
  try { if (key && value) window.sessionStorage.setItem(key, value); else if (key) window.sessionStorage.removeItem(key); } catch { /* the mounted card still guards duplicate confirmation */ }
}
