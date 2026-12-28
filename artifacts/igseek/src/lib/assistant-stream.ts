import { SseDecoder, type SseFrame } from './sse-decoder.ts';

// A closed HTTP body is not a successful Assistant reply. Both the chat API
// and the local GitHub adapter send a terminal `done` event on success.
export async function readAssistantStream(
  response: Response,
  signal: AbortSignal,
  en: boolean,
  onFrame: (frame: SseFrame) => void,
): Promise<void> {
  signal.throwIfAborted();
  const unexpected = () => new Error(en
    ? 'The response ended before it was complete.'
    : 'Связь прервалась до завершения ответа.');
  if (!response.body || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'text/event-stream') {
    void response.body?.cancel().catch(() => {});
    throw new Error(en ? 'The server did not return an Assistant reply.' : 'Сервер не вернул ответ ассистента.');
  }
  const reader = response.body.getReader();
  const decoder = new SseDecoder();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    for (;;) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      for (const frame of decoder.push(value, done)) {
        signal.throwIfAborted();
        // The API can finish the HTTP request normally after an upstream cutoff.
        // Its partial-result warning overrides even a following done marker.
        if (frame.event === 'stream_warning') throw unexpected();
        if (frame.event === 'done') return;
        if (frame.event === 'error') {
          let message: unknown;
          try { const data = JSON.parse(frame.data); message = typeof data === 'string' ? data : data?.error ?? data?.message; } catch { /* malformed error frame */ }
          throw new Error(typeof message === 'string' && message.trim() ? message.trim().slice(0, 1000) :
            en ? 'The Assistant could not finish this reply.' : 'Ассистент не смог завершить ответ.');
        }
        onFrame(frame);
      }
      if (done) throw unexpected();
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

type Turn = { sourceTurn?: boolean; role: 'user' | 'assistant'; content: string; error?: string; stopped?: boolean; pending?: boolean };

// Only send model-visible turns, never UI errors, cancelled partial answers or
// a previous answer being regenerated. Keep the saved transcript intact.
export function assistantContext(turns: readonly Turn[]) {
  const recent = turns.filter(m => !m.sourceTurn && !m.pending && !m.error && !m.stopped && m.content.trim()).slice(-14);
  const firstUser = recent.findIndex(m => m.role === 'user');
  return (firstUser < 0 ? [] : recent.slice(firstUser)).map(({ role, content }) => ({ role, content }));
}

import { fitsAnchor, plainReferenceText, REFERENCE_MAX_TURN, type ReferencePin } from './assistant-reference.ts';
export { MAX_ASSISTANT_ANCHORS, MAX_ASSISTANT_ANCHOR_CHARS } from './assistant-reference.ts';

type SelectableTurn = Turn & { id?:string; sourceNames?: unknown; attachment?:unknown; attachments?:unknown;
  images?:unknown; artifacts?:unknown; webImages?:unknown; browserPreview?:unknown; workspaceCards?:unknown; activities?:unknown;
  backgroundStatus?:unknown };
function cleanReferenceTurn(m:SelectableTurn):boolean {
  const hasContent=(v:unknown)=>Array.isArray(v)?v.length>0:v!=null&&v!==false;
  return !m.sourceTurn && !m.pending && !m.error && !m.stopped &&
    !(m.backgroundStatus && m.backgroundStatus!=="complete" && m.backgroundStatus!=="completed") &&
    ![m.attachment,m.attachments,m.images,m.artifacts,m.webImages,m.browserPreview,m.workspaceCards,m.activities,m.sourceNames].some(hasContent) &&
    plainReferenceText(m.content);
}
export function canAnchorAssistantTurn(turn: SelectableTurn): boolean {
  return turn.role === "user" && typeof turn.id==="string" && turn.id.length>0 &&
    cleanReferenceTurn(turn) && fitsAnchor(turn.content);
}
export function buildAssistantAnchoredContext(turns:readonly SelectableTurn[], pinnedIds:readonly string[]) {
  // The unselected path retains the existing exactly-shaped Assistant payload.
  const normal=()=>({messages:assistantContext(turns), assistantContextPin:undefined as ReferencePin|undefined});
  if(pinnedIds.length!==1) return normal();
  const matches=turns.filter(m=>m.id===pinnedIds[0]);
  const anchor=matches[0];
  const latest=turns.at(-1);
  if(matches.length!==1 || !anchor || latest===anchor || !canAnchorAssistantTurn(anchor) ||
     !latest || latest.role!=="user" || !cleanReferenceTurn(latest) || latest.content.length>REFERENCE_MAX_TURN) return normal();
  // Never reach further back for new unrelated history if a recent message is
  // excluded. A selected older source is the ONLY extra historical data.
  const visible=turns.filter(m=>!m.sourceTurn && !m.pending && !m.error && !m.stopped && m.content.trim()).slice(-14);
  const recent=visible.slice(Math.max(0,visible.findIndex(m=>m.role==="user"))).filter(m=>cleanReferenceTurn(m) && m.content.length<=REFERENCE_MAX_TURN);
  const index=recent.indexOf(anchor);
  const messages=recent.map(({role,content})=>({role,content}));
  return {messages,assistantContextPin:index>=0?{index}:{text:anchor.content}};
}
