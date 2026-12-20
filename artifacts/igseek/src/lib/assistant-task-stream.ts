import { readAssistantStream } from './assistant-stream.ts';

export type TaskPhase = 'planning' | 'running' | 'verifying';
export type TaskStep = { id: string; label: string; state: 'queued' | 'running' | 'done' | 'failed' };
export type TaskProgress = { phase: 'connecting' | TaskPhase; plan?: { title: string; steps: TaskStep[] } };
export type TaskArtifact = { filename: string; mimeType: string; content: string };
const initial: TaskProgress = { phase: 'connecting' };
export const initialTaskProgress = () => initial;
const MIME = 'text/markdown;charset=utf-8';

/** A download is only published after a verified artifact + terminal event. */
export async function readAssistantTask(
  response: Response, signal: AbortSignal, en: boolean, update: (progress: TaskProgress) => void,
): Promise<TaskArtifact> {
  let progress = initial;
  let artifact: TaskArtifact | undefined;
  const invalid = () => new Error(en ? 'The task returned an incomplete or invalid run. No report was saved.' :
    'Не удалось подтвердить выполнение задачи. Отчёт не сохранён.');
  await readAssistantStream(response, signal, en, ({ event, data }) => {
    if (!event.startsWith('task_')) return;
    if (artifact) throw invalid();
    let body;
    try { body = JSON.parse(data); } catch { throw invalid(); }
    if (!body || typeof body !== 'object') throw invalid();
    switch (event) {
      case 'task_phase': {
        const allowed = ((progress.phase === 'connecting' && body.phase === 'planning') ||
          (progress.phase === 'planning' && body.phase === 'running' && progress.plan) ||
          (progress.phase === 'running' && body.phase === 'verifying' && progress.plan?.steps.every(s => s.state === 'done')));
        if (!allowed) throw invalid();
        progress = { ...progress, phase: body.phase };
        break;
      }
      case 'task_plan': {
        const { title, steps } = body;
        if (progress.phase !== 'planning' || progress.plan || typeof title !== 'string' || !title.trim() || title.length > 200 ||
            !Array.isArray(steps) || steps.length === 0 || steps.length > 12) throw invalid();
        const ids = new Set<string>();
        const checked: TaskStep[] = [];
        for (const step of steps) {
          if (!step || typeof step.id !== 'string' || !step.id || step.id.length > 64 || ids.has(step.id) ||
              typeof step.label !== 'string' || !step.label.trim() || step.label.length > 300) throw invalid();
          ids.add(step.id);
          checked.push({ id: step.id, label: step.label, state: 'queued' });
        }
        progress = { ...progress, plan: { title, steps: checked } };
        break;
      }
      case 'task_step': {
        const plan = progress.plan;
        if (progress.phase !== 'running' || !plan) throw invalid();
        const firstUnfinished = plan.steps.find(s => s.state !== 'done');
        if (!firstUnfinished || firstUnfinished.id !== body.id ||
            (body.state === 'running' ? firstUnfinished.state !== 'queued' :
              (body.state !== 'done' && body.state !== 'failed') || firstUnfinished.state !== 'running')) throw invalid();
        progress = { ...progress, plan: { ...plan, steps: plan.steps.map(s => s.id === body.id ? { ...s, state: body.state } : s) } };
        break;
      }
      case 'task_artifact': {
        const { filename, mimeType, content } = body;
        if (progress.phase !== 'verifying' || typeof filename !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}\.md$/.test(filename) ||
            mimeType !== MIME || typeof content !== 'string' || !content.trim() || content.length > 40_000 || content.includes('\0')) throw invalid();
        artifact = { filename, mimeType, content };
        return;
      }
      default: return;
    }
    update(progress);
  });
  signal.throwIfAborted();
  if (!artifact) throw invalid();
  return artifact;
}
