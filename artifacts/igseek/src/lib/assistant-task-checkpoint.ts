import type { SourceDraft } from './assistant-sources';
import type { TaskArtifact, TaskProgress } from './assistant-task-stream';

export type SavedRun = { goal: string; plan?: TaskProgress['plan']; artifact?: TaskArtifact };
export type TaskCheckpoint = { goal: string; sources: SourceDraft[]; lastRun: SavedRun | null };
export type SavedCheckpoint = { version: 1; revision: string; time: number; work: TaskCheckpoint };
export type CheckpointCommand = { kind: 'read' } | { kind: 'delete'; revision: string } |
  { kind: 'save'; expected: string | null; work: TaskCheckpoint };
// One explicit, account-scoped slot per origin. No network, tokens, timers, or replays.
const DB = 'igseek.assistant.task-checkpoints.v1';
const STORE = 'checkpoints';
const fail = (code: string): never => { throw new Error(code); };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number, blank = false): v is string =>
  typeof v === 'string' && v.length <= max && !v.includes('\0') && (blank || !!v.trim());
export function parseTaskCheckpoint(raw: unknown): TaskCheckpoint {
  if (!object(raw) || !text(raw.goal, 2000, true) || !Array.isArray(raw.sources) || raw.sources.length > 3) return fail('invalid');
  const seen = new Set<string>();
  const sources: SourceDraft[] = raw.sources.map(s => {
    if (!object(s) || !text(s.name, 160) || /[\r\n\t\u202a-\u202e\u2066-\u2069]/.test(s.name) || seen.has(s.name) ||
        !text(s.text, 12000) || typeof s.clipped !== 'boolean') return fail('invalid');
    seen.add(s.name);
    return { name: s.name, text: s.text, clipped: s.clipped };
  });
  const r = raw.lastRun;
  if (r === null) {
    if (!raw.goal.trim() && !sources.length) return fail('empty');
    return { goal:raw.goal, sources, lastRun:null };
  }
  if (!object(r) || !text(r.goal,2000)) return fail('invalid');
  const lastRun: SavedRun = { goal:r.goal };
  if (r.plan !== undefined) {
    const p = r.plan;
    if (!object(p) || !text(p.title,200) || !Array.isArray(p.steps) || p.steps.length < 1 || p.steps.length > 12) return fail('invalid');
    let pending = false;
    const ids = new Set<string>();
    const steps = p.steps.map(s => {
      if (!object(s) || !text(s.id,64) || ids.has(s.id) || !text(s.label,300)) return fail('invalid');
      const state = s.state;
      if (state !== 'queued' && state !== 'running' && state !== 'done' && state !== 'failed') return fail('invalid');
      // After the first unfinished step the executor can only have queued steps.
      if (pending && state !== 'queued') return fail('invalid');
      if (state !== 'done') pending = true;
      ids.add(s.id);
      return { id:s.id, label:s.label, state } as const;
    });
    lastRun.plan = {title:p.title, steps};
  }
  if (r.artifact !== undefined) {
    const a = r.artifact;
    if (!lastRun.plan?.steps.every(s => s.state === 'done') || !object(a) || !text(a.filename,66) ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}\.md$/.test(a.filename) || a.mimeType !== 'text/markdown;charset=utf-8' ||
        !text(a.content,40000)) return fail('invalid');
    lastRun.artifact = { filename:a.filename, mimeType:a.mimeType, content:a.content };
  }
  return { goal:raw.goal, sources, lastRun };
}
function parseRecord(v: unknown): SavedCheckpoint {
  if (!object(v) || v.version !== 1 || !text(v.revision,64) || typeof v.time !== 'number' ||
    !Number.isSafeInteger(v.time) || v.time < 1 || v.time > 8640000000000000) return fail('invalid');
  return { version:1, revision:v.revision, time:v.time, work:parseTaskCheckpoint(v.work) };
}
// The transaction's complete event, not put.onsuccess, is the local-save receipt.
// Compare and swap prevents tabs from silently overwriting one another's work.
export async function taskCheckpointIO(dbFactory:IDBFactory, owner:string, isOwner:() => boolean,
  command:CheckpointCommand): Promise<SavedCheckpoint | null> {
  const authorize = () => { if (!text(owner,128) || !isOwner()) fail('owner'); };
  authorize();
  const work = command.kind === 'save' ? parseTaskCheckpoint(command.work) : null;
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    let blocked = false;
    const q = dbFactory.open(DB,1);
    q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains(STORE)) q.result.createObjectStore(STORE); };
    q.onerror = () => reject(q.error);
    q.onblocked = () => { blocked = true; reject(Error('blocked')); };
    q.onsuccess = () => { if (blocked) q.result.close(); else resolve(q.result); };
  });
  try {
    authorize();
    return await new Promise<SavedCheckpoint|null>((resolve,reject) => {
      const tx = db.transaction(STORE, command.kind === 'read' ? 'readonly' : 'readwrite');
      const store = tx.objectStore(STORE);
      let result:SavedCheckpoint|null = null;
      let error:unknown;
      tx.oncomplete = () => { try { authorize(); resolve(result); } catch (e) { reject(e); } };
      tx.onabort = () => reject(error || tx.error || Error('aborted'));
      const read = store.get(owner);
      read.onsuccess = () => {
        try {
          authorize();
          const prev = read.result === undefined ? null : parseRecord(read.result);
          if (command.kind === 'read') { result = prev; return; }
          const expected = command.kind === 'save' ? command.expected : command.revision;
          if ((prev?.revision ?? null) !== expected) return fail('conflict');
          if (command.kind === 'delete') { store.delete(owner); return; }
          result = { version:1,revision:crypto.randomUUID(),time:Date.now(),work:work! };
          store.put(result,owner);
        } catch (e) { error = e; tx.abort(); }
      };
    });
  } finally { db.close(); }
}
