import { useId, type RefObject } from 'react';
import { Check, CheckCheck, Circle, CircleAlert, CircleDot, Download, FileText, History, Minus, Pause } from 'lucide-react';
import type { TaskArtifact, TaskProgress, TaskStep } from '@/lib/assistant-task-stream';
import { AssistantMarkdown } from '@/components/workspace/AssistantMarkdown';
import '../../styles/assistant-receipts.css';

type Outcome = 'restored' | 'done' | 'failed' | 'cancelled';
type Props = {
  regionRef: RefObject<HTMLElement | null>; status: string; en: boolean; busy: boolean;
  outcome?: Outcome; error?: string; pastGoal?: string;
  plan?: TaskProgress['plan']; artifact?: TaskArtifact; download: (artifact: TaskArtifact) => void;
};

function stepBadge(state: TaskStep['state'], en: boolean, busy: boolean, restored: boolean) {
  switch (state) {
    case 'done': return {Icon: Check, text: en ? 'Done' : 'Готово'};
    case 'failed': return {Icon: CircleAlert, text: en ? 'Failed' : 'Ошибка'};
    case 'running':
      return busy ? {Icon: CircleDot, text: en ? 'Running' : 'Выполняется'}
        : {Icon: Pause, text: restored ? (en ? 'Unfinished in copy' : 'Не завершено в копии') : (en ? 'Interrupted' : 'Прервано')};
    default:
      return busy ? {Icon: Circle, text: en ? 'Queued' : 'В очереди'} : {Icon: Minus, text: en ? 'Not run' : 'Не выполнено'};
  }
}

/** All counts come from received step states. A finished plan does not imply a verified report. */
export function AssistantTaskLedger({regionRef, status, en, busy, outcome, error, pastGoal, plan, artifact, download}: Props) {
  const titleId = useId();
  if (!status) return null;
  const done = plan?.steps.filter(step => step.state === 'done').length ?? 0;
  const total = plan?.steps.length ?? 0;
  const runState = outcome ?? 'active';
  const Marker = outcome === 'restored' ? History : outcome === 'done' ? CheckCheck : outcome === 'failed' ? CircleAlert : outcome === 'cancelled' ? Pause : CircleDot;
  const count = total ? (en ? `Steps completed: ${done} of ${total}` : `Шагов выполнено: ${done} из ${total}`) : '';
  return <section ref={regionRef} className="ig-task-ledger" data-run-state={runState} aria-labelledby={titleId}>
    <header className="ig-task-ledger__head">
      <span className="ig-task-ledger__mark" aria-hidden="true"><Marker size={19}/></span>
      <div className="ig-task-ledger__headtext">
        <h3 id={titleId}>{en ? 'Task progress' : 'Ход выполнения задачи'}</h3>
        <div role="status" aria-atomic="true" className="ig-task-ledger__status">
          <p>{status}</p>
          {count && <span className="ig-task-ledger__tally">{count}</span>}
        </div>
      </div>
    </header>
    {pastGoal && <p className="ig-task-ledger__note">{en ? 'Goal for this run: ' : 'Цель этого запуска: '}{pastGoal}</p>}
    {plan && <div className="ig-task-ledger__plan">
      <p className="ig-task-ledger__plan-title" dir="auto">{plan.title}</p>
      <ol aria-label={en ? 'Plan steps' : 'Шаги плана'}>{plan.steps.map((step, index) => {
        const {Icon,text} = stepBadge(step.state, en, busy, outcome === 'restored');
        return <li key={step.id} data-step-state={step.state === 'running' && !busy ? 'interrupted' : step.state}>
          <span className="ig-task-ledger__index" aria-hidden="true">{index + 1}</span>
          <div className="ig-task-ledger__row">
            <span className="ig-task-ledger__step" dir="auto">{step.label}</span>
            <span className="ig-task-ledger__badge"><Icon aria-hidden="true" size={13}/>{text}</span>
          </div>
        </li>;
      })}</ol>
    </div>}
    {!busy && !artifact && done > 0 && <p className="ig-task-ledger__note" data-partial-receipt="">
      {done === total
        ? (en ? 'All steps were reported as done, but no final report was confirmed.' : 'Все шаги отмечены как выполненные, но итоговый отчёт не подтверждён.')
        : (en ? 'Only some steps were completed. No final report was received.' : 'Завершена только часть шагов. Итоговый отчёт не получен.')}
    </p>}
    {outcome === 'failed' && error && <p role="alert" className="ig-task-ledger__error">{error}</p>}
    {artifact && (outcome === 'done' || outcome === 'restored') && <div className="ig-task-ledger__file">
      <div className="ig-task-ledger__file-label"><FileText aria-hidden="true" size={20}/><div>
        <span>{en ? 'Markdown report' : 'Отчёт Markdown'}</span><b dir="auto">{artifact.filename}</b>
      </div></div>
      <details>
        <summary>{en ? 'Preview report' : 'Просмотреть отчёт'}</summary>
        <div className="ig-task-ledger__preview"><AssistantMarkdown content={artifact.content}/></div>
      </details>
      <button type="button" onClick={() => download(artifact)}><Download aria-hidden="true" size={16}/>{en ? 'Download report' : 'Скачать отчёт'}</button>
    </div>}
  </section>;
}
