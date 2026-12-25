import { BG_CHANGED, parseRecoveredBackground, readLocalBackground, readRegisteredJobs, registerJob, type BackgroundMeta, type RecoveredBackground } from './background-recovery';

// A server job runs for at most four minutes. Allow one extra minute for
// finalization. Older jobs may already have a saved result, so give them a
// read, not a new inference request. Never infer job failure from a 503.
const WINDOW_MS = 300_000;
const NORMAL = 4_000;
const MAX_ERRORS = 6;
const BATCH = 8;
type IdUser = { uid: string; getIdToken(): Promise<string> };
type WatchEnv = {
  currentUser: () => IdUser | null;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  events: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  fetch: typeof fetch;
  now: () => number;
  later: (fn: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clear: (handle: ReturnType<typeof setTimeout>) => void;
};
type JobState = { createdAt: string; next: number; errors: number; settled: boolean; deliveredLocal: boolean };

export function watchRecovery(env: WatchEnv, owner: string, chatId: string, receive: (result: RecoveredBackground) => void, skip?: (id: string) => boolean) {
  let disposed = false, busy = false, changedDuringRead = false, discovered = false, staleReadsUnavailable = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const states = new Map<string, JobState>();
  const stillOwner = () => !disposed && env.currentUser()?.uid === owner;
  const rows = () => readRegisteredJobs(env.storage, owner, chatId, env.now());
  const present = (m: BackgroundMeta) => stillOwner() && rows().some(j => j.id === m.id && j.createdAt === m.createdAt);
  const expiry = (m: BackgroundMeta) => Date.parse(m.createdAt) + WINDOW_MS;
  const state = (m: BackgroundMeta) => {
    let st = states.get(m.id);
    if (!st || st.createdAt !== m.createdAt) {
      st = { createdAt: m.createdAt, next: 0, errors: 0, settled: false, deliveredLocal: false };
      states.set(m.id, st);
    }
    return st;
  };
  const delayAfterError = (m: BackgroundMeta, st: JobState) => {
    const now = env.now();
    ++st.errors;
    if (now >= expiry(m) || st.errors >= MAX_ERRORS) st.settled = true;
    else st.next = Math.min(expiry(m), now + Math.min(60_000, NORMAL * 2 ** st.errors));
  };
  const get = async (path: string) => {
    const user = env.currentUser();
    if (!stillOwner() || user?.uid !== owner) return null;
    const token = await user.getIdToken();
    if (!stillOwner()) return null;
    return env.fetch('/api/background-chat?' + path, { headers: { authorization: 'Bearer ' + token }, cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  };
  const schedule = (ms: number) => {
    if (timer !== undefined) env.clear(timer);
    timer = env.later(() => { timer = undefined; void run(); }, Math.max(0, ms));
  };
  const run = async () => {
    if (disposed || busy || !stillOwner()) return;
    busy = true;
    try {
      if (!discovered) {
        discovered = true;
        if (!rows().length) {
          try {
            const response = await get('chatId=' + encodeURIComponent(chatId));
            if (response?.ok && stillOwner()) {
              const data = await response.json();
              if (stillOwner() && Array.isArray(data?.jobs)) {
                for (const job of data.jobs.slice(0, 100)) {
                  if (job?.chatId === chatId && typeof job.id === 'string' && typeof job.createdAt === 'string' && Number.isSafeInteger(job.position)) {
                    registerJob(env.storage, { owner, chatId, id: job.id, position: job.position, createdAt: job.createdAt });
                  }
                }
              }
            }
          } catch { /* Single discovery attempt; registry and local answer remain intact. */ }
        }
      }
      if (!stillOwner()) return;
      const registered = rows().sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      const ids = new Set(registered.map(m => m.id));
      for (const id of states.keys()) if (!ids.has(id)) states.delete(id);
      // A verified terminal local result takes precedence over a stale running
      // row or an unavailable cloud. Do not delete the registry: reload needs it.
      const remote: BackgroundMeta[] = [];
      for (const meta of registered) {
        if (!stillOwner()) return;
        const st = state(meta);
        if (skip?.(meta.id)) continue;
        if (!st.deliveredLocal) {
          const local = readLocalBackground(env.storage, meta);
          if (local && local.status !== 'running') {
            st.deliveredLocal = st.settled = true;
            receive(local);
          }
        }
        if (!st.settled && st.next <= env.now() && !(staleReadsUnavailable && expiry(meta) <= env.now())) remote.push(meta);
      }
      // Among active jobs, unqueried or longer-overdue IDs go first even
      // when the newest eight are continually returning running responses.
      const sampleTime = env.now();
      remote.sort((a,b) => Number(expiry(a) <= sampleTime) - Number(expiry(b) <= sampleTime) || state(a).next - state(b).next);
      for (const meta of remote.slice(0, BATCH)) {
        const st = state(meta);
        if (!present(meta) || skip?.(meta.id) || (staleReadsUnavailable && expiry(meta) <= env.now())) continue;
        try {
          const response = await get('id=' + encodeURIComponent(meta.id));
          if (!response || !present(meta) || skip?.(meta.id)) continue;
          // If the answer finished on this device during the GET, prefer it.
          const local = readLocalBackground(env.storage,meta);
          if (local && local.status !== 'running') { st.deliveredLocal = st.settled = true; receive(local); continue; }
          if (response.ok) {
            const result = parseRecoveredBackground(await response.json(),meta);
            if (!present(meta) || skip?.(meta.id)) continue;
            // Response headers can arrive before JSON finishes reading. A
            // terminal local answer saved during that interval still wins.
            const savedDuringBody = readLocalBackground(env.storage, meta);
            if (savedDuringBody && savedDuringBody.status !== 'running') {
              st.deliveredLocal = st.settled = true;
              receive(savedDuringBody);
              continue;
            }
            if (!result) { delayAfterError(meta, st); continue; }
            receive(result);
            if (result.status !== 'running') st.settled = true;
            else {
              st.errors = 0;
              // A valid server deadline is authoritative for display. Do not
              // schedule unlimited background requests, even for malformed dates.
              const until = Math.min(expiry(meta), Date.parse(result.deadline));
              if (until <= env.now()) st.settled = true;
              else st.next = Math.min(env.now() + NORMAL, until);
            }
          } else if (response.status === 404 && env.now() >= expiry(meta)) {
            receive({meta,status:'failed',deadline:new Date(Date.parse(meta.createdAt)+240000).toISOString(),content:'⚠ Не удалось найти результат фоновой генерации. Повторите запрос.'});
            st.settled = true;
          } else if ([400,401,403,405].includes(response.status)) {
            st.settled = true;
          } else {
            if (expiry(meta) <= env.now() && (response.status === 429 || response.status >= 500)) staleReadsUnavailable = true;
            delayAfterError(meta,st);
          }
        } catch { if (present(meta)) { if (expiry(meta) <= env.now()) staleReadsUnavailable = true; delayAfterError(meta,st); } }
      }
    } finally {
      busy = false;
      if (stillOwner()) {
        let next = Infinity;
        const now = env.now();
        for (const meta of rows()) {
          const st = state(meta);
          if (st.settled || (staleReadsUnavailable && expiry(meta) <= now)) continue;
          if (skip?.(meta.id)) { if (now < expiry(meta)) next = Math.min(next, now + NORMAL); continue; }
          // Process other due IDs in batches, without starving them behind
          // the newest eight. Even an event storm cannot reset a job's next time.
          next = Math.min(next, st.next || now + NORMAL);
        }
        if (changedDuringRead) { changedDuringRead = false; schedule(0); }
        else if (Number.isFinite(next)) schedule(next - now);
      }
    }
  };
  const wake = () => { if (busy) { changedDuringRead = true; return; } if (timer !== undefined) { env.clear(timer); timer = undefined; } void run(); };
  env.events.addEventListener(BG_CHANGED, wake);
  env.events.addEventListener('focus', wake);
  env.events.addEventListener('storage', wake);
  void run();
  return () => {
    disposed = true; if (timer !== undefined) env.clear(timer);
    env.events.removeEventListener(BG_CHANGED, wake); env.events.removeEventListener('focus', wake); env.events.removeEventListener('storage', wake);
  };
}
