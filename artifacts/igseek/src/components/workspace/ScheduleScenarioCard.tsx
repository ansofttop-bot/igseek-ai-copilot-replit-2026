import { useId, useMemo, useState, type MouseEvent } from "react";
import { ChevronDown, FlaskConical, RotateCcw } from "lucide-react";
import { parseScheduleScenario, solveScheduleVariant, type ScheduleScenario } from "@/lib/schedule-scenario";

type NumericField = "due" | "duration" | "weight";
type Draft = { jobs: Record<NumericField, string>[]; setup: string; precedence: [string, string][] };

const defaults = (scenario: ScheduleScenario): Draft => ({
  jobs: scenario.input.jobs.map(j => ({ due: String(j.due), duration: String(j.duration), weight: String(j.weight) })),
  setup: String(scenario.input.setup),
  precedence: scenario.input.precedence.map(([a, b]) => [a, b]),
});
const whole = (raw: string, min: number) => /^\d{1,7}$/.test(raw) && Number(raw) >= min && Number(raw) <= 1_000_000;
const control = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-2.5 py-1.5 text-base font-normal text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand";
const focusButton = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand";
// A focused composer can resize when focus moves. Delay focus on disclosure
// controls until the completed click so a first tap cannot move its own target
// during mousedown. Native click, keyboard activation and gesture cancellation
// remain the only ways to activate the control.
const keepFocusUntilClick = (event: MouseEvent<HTMLElement>) => { if (event.button===0) event.preventDefault(); };
const focusWithoutScroll = (event: MouseEvent<HTMLElement>) => event.currentTarget.focus({preventScroll:true});
const nf = (n: number, ru: boolean) => n.toLocaleString(ru ? "ru-RU" : "en-US");

function Plan({ label, plan, ru }: { label: string; plan: ScheduleScenario["baseline"]; ru: boolean }) {
  return <section aria-label={label} className="min-w-0 rounded-xl border border-border bg-background/60 p-2.5">
    <h4 className="text-xs font-semibold">{label}</h4>
    <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
      {([[ru ? "Штраф" : "Penalty", plan.penalty], [ru ? "Время завершения" : "Finish time", plan.makespan]] as const).map(([name,value]) =>
        <div key={name}><dt className="text-[11px] text-muted-foreground">{name}</dt><dd className="break-all text-base font-semibold leading-tight tabular-nums">{nf(value, ru)}</dd></div>)}
    </dl>
    <p className="mt-1.5 text-xs leading-relaxed [overflow-wrap:anywhere]"><span className="text-muted-foreground">{ru ? "Порядок: " : "Order: "}</span>{plan.order.join(" → ")}</p>
  </section>;
}
function EditableScenario({ scenario, ru }: { scenario: ScheduleScenario; ru: boolean }) {
  const identity = useId();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(0);
  const initial = useMemo(() => defaults(scenario), [scenario]);
  const [draft, setDraft] = useState<Draft>(initial);
  const {jobs} = scenario.input;
  const job = jobs[selected];
  const edit = draft.jobs[selected];
  const names = { due: ru ? "Срок" : "Deadline", duration: ru ? "Длительность" : "Duration", weight: ru ? "Штраф за единицу опоздания" : "Penalty per unit late" };
  const changed = draft.setup !== initial.setup || draft.jobs.some((j,i) =>
    (["due", "duration", "weight"] as const).some(k => j[k] !== initial.jobs[i][k])) ||
    draft.precedence.length !== initial.precedence.length ||
    draft.precedence.some(([a,b]) => !initial.precedence.some(([x,y]) => a===x && b===y));
  const result = useMemo(() => {
    if (!changed) return { plan: scenario.baseline };
    for (let i=0; i<jobs.length; i++) {
      for (const field of ["due","duration","weight"] as const) {
        const min = field==="duration" ? 1 : 0;
        if (!whole(draft.jobs[i][field], min)) return { invalid: { field, job: i, min } };
      }
    }
    if (!whole(draft.setup,0)) return { invalid: { field:"setup" as const, min:0 } };
    const variant = solveScheduleVariant({ jobs:jobs.map((j,i) => ({...j,
      due:Number(draft.jobs[i].due), duration:Number(draft.jobs[i].duration), weight:Number(draft.jobs[i].weight)})),
      setup:Number(draft.setup), precedence:draft.precedence });
    return variant.ok ? { plan:variant.optimal } : { infeasible:true };
  },[scenario, jobs, changed, draft]);
  const setField = (field:NumericField, value:string) => setDraft(prev => ({...prev,jobs:prev.jobs.map((j,i) => i===selected ? {...j,[field]:value} : j)}));
  const edge = (source:string, enabled:boolean) => setDraft(prev => ({...prev,precedence: enabled
    ? [...prev.precedence.filter(([a,b])=>a!==source||b!==job.id),[source,job.id] as [string,string]]
    : prev.precedence.filter(([a,b])=>a!==source||b!==job.id)}));
  function field(key:NumericField) {
    const min=key==="duration"?1:0;
    return <label className="min-w-0 text-xs font-medium" key={key}>{names[key]}
      <input type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={8}
        value={edit[key]} onChange={e=>setField(key,e.target.value)} aria-invalid={!whole(edit[key],min)}
        aria-describedby={!whole(edit[key],min)?identity+"-status":undefined} className={control}/>
    </label>;
  }
  const penaltyDiff = result.plan ? result.plan.penalty - scenario.baseline.penalty : 0;
  let status = "";
  if (result.invalid) {
    const i=result.invalid;
    const label = i.field==="setup" ? (ru ? "Смена типа" : "Type change") : (jobs[i.job!].id+" · "+names[i.field]);
    status = ru ? label+": введите целое число от "+i.min+" до 1 000 000." : label+": enter a whole number from "+i.min+" to 1,000,000.";
  } else if (result.infeasible) {
    status=ru ? "Такого порядка нет: зависимости образуют цикл. Уберите одну из связей." : "No valid order: the dependencies form a cycle. Remove one of the links.";
  } else if (changed) {
    status=penaltyDiff===0 ? (ru?"Штраф не изменился.":"The penalty is unchanged.") : (ru?"Штраф ":"Penalty ")+(penaltyDiff<0?(ru?"снизился на ":"decreased by "):(ru?"вырос на ":"increased by "))+nf(Math.abs(penaltyDiff),ru)+".";
  }
  return <section data-testid="schedule-scenario-card" aria-labelledby={identity+"-title"} className="w-full min-w-0 space-y-3 rounded-2xl border border-border bg-surface p-3 text-foreground shadow-sm">
    <header className="flex items-start gap-2"><FlaskConical aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-brand"/>
      <div className="min-w-0"><span className="text-[11px] font-medium text-muted-foreground">IGseek Scenario Lab</span>
        <h3 id={identity+"-title"} className="text-sm font-semibold">{ru?"Что изменится в расписании?":"What changes in the schedule?"}</h3>
      </div>
    </header>
    <Plan label={ru?"Исходный план":"Original plan"} plan={scenario.baseline} ru={ru}/>
    <details className="text-xs"><summary onMouseDown={keepFocusUntilClick} onClick={focusWithoutScroll} className={"cursor-pointer py-2 font-medium "+focusButton}>{ru?"Исходные условия из запроса":"Inputs interpreted from the request"}</summary>
      <p className="mb-1 text-muted-foreground">{ru?"ИИ интерпретировал запрос. Проверьте, правильно ли он понял условия.":"The AI interpreted your request. Check that the assumptions match what you meant."}</p>
      <ul className="space-y-1.5 py-1 text-muted-foreground">{jobs.map(j=><li key={j.id} className="[overflow-wrap:anywhere]"><strong className="text-foreground">{j.id}</strong>{": "+(ru?"длительность ":"duration ")+j.duration+", "+(ru?"срок ":"deadline ")+j.due+", "+(ru?"вес ":"weight ")+j.weight+(j.type?", "+(ru?"тип ":"type ")+j.type:"")}</li>)}</ul>
      <p className="mt-1 text-muted-foreground">{(ru?"Время при смене типа: ":"Time per type change: ")+scenario.input.setup}</p>
      <p className="mt-1 text-muted-foreground [overflow-wrap:anywhere]">{(ru?"Зависимости: ":"Dependencies: ")+(scenario.input.precedence.map(([a,b])=>a+" → "+b).join("; ")||(ru?"нет":"none"))}</p>
    </details>
    <button type="button" aria-expanded={open} aria-controls={identity+"-edit"}
      onMouseDown={keepFocusUntilClick}
      onClick={event=>{focusWithoutScroll(event);setOpen(value=>!value);}}
      className={"inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-medium hover:bg-muted "+focusButton}>
      {open?(ru?"Свернуть параметры":"Hide parameters"):(ru?"Изменить параметры":"Change parameters")}<ChevronDown aria-hidden="true" size={15} className={open?"rotate-180":""}/>
    </button>
    <div id={identity+"-edit"} hidden={!open}>
      <div className="space-y-3 border-t border-border pt-3">
        <p className="text-xs leading-relaxed text-muted-foreground">{ru?"Изменения пересчитываются только в этой карточке: они не сохраняются в чате и не отправляются ИИ. Исходный план остаётся прежним.":"Changes recalculate only in this card. They are not saved to the chat or sent to the AI. The original stays unchanged."}</p>
        <label className="block text-xs font-medium">{ru?"Задача":"Task"}<select className={control} value={selected} onChange={e=>setSelected(Number(e.target.value))}>
          {jobs.map((j,i)=><option value={i} key={j.id}>{j.id}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-2">{field("due")}{field("duration")}</div>
        <details className="rounded-lg border border-border px-2.5"><summary onMouseDown={keepFocusUntilClick} onClick={focusWithoutScroll} className={"cursor-pointer py-3 text-xs font-medium "+focusButton}>
          {ru?"Штраф, смена типа и зависимости":"Penalty, type changes and dependencies"}</summary>
          <div className="space-y-3 pb-3">
            <div className="grid gap-2 sm:grid-cols-2">{field("weight")}
              <label className="text-xs font-medium">{ru?"Время при смене типа":"Time per type change"}
                <input type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={8} value={draft.setup}
                  onChange={e=>setDraft({...draft,setup:e.target.value})} aria-invalid={!whole(draft.setup,0)} aria-describedby={!whole(draft.setup,0)?identity+"-status":undefined} className={control}/></label>
            </div>
            {jobs.length>1&&<fieldset className="min-w-0"><legend className="text-xs font-medium [overflow-wrap:anywhere]">{ru?"Перед «"+job.id+"» выполнить:":"Must finish before "+job.id+":"}</legend>
              <div className="mt-1 flex flex-wrap gap-x-3">{jobs.filter(j=>j.id!==job.id).map(other=><label key={other.id} className="inline-flex min-h-11 min-w-0 items-center gap-2 text-xs [overflow-wrap:anywhere]">
                <input type="checkbox" className="accent-brand" checked={draft.precedence.some(([a,b])=>a===other.id&&b===job.id)} onChange={e=>edge(other.id,e.target.checked)}/>{other.id}
              </label>)}</div></fieldset>}
          </div>
        </details>
        {changed && result.plan && <Plan label={ru?"Ваш вариант":"Your alternative"} plan={result.plan} ru={ru}/>}
        <p id={identity+"-status"} role="status" aria-live="polite" aria-atomic="true" className="empty:hidden text-sm font-medium [overflow-wrap:anywhere]">{status}</p>
        {changed&&<button type="button" onClick={()=>setDraft(initial)} className={"inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-xs hover:bg-muted "+focusButton}>
          <RotateCcw aria-hidden="true" size={14}/>{ru?"Сбросить изменения":"Reset changes"}</button>}
        <p className="text-[11px] leading-relaxed text-muted-foreground">{ru?"Один исполнитель, без простоев. Сроки и длительности считаются в целых единицах от старта, а не в календарных датах. Штраф = сумма опозданий с учётом веса.":"One resource and no idle time. Deadlines and durations use whole units from the start, not calendar dates. Penalty is the sum of each task’s lateness times its weight."}</p>
      </div>
    </div>
  </section>;
}
export function ScheduleScenarioCard({content,ru}:{content:string;ru:boolean}) {
  const scenario=useMemo(()=>parseScheduleScenario(content),[content]);
  if(!scenario) return <p role="status" className="rounded-lg border border-border p-3 text-sm text-muted-foreground">{ru?"Не удалось прочитать параметры расписания. Попросите пересчитать план.":"Could not read the schedule inputs. Ask to recalculate the plan."}</p>;
  return <EditableScenario key={content} scenario={scenario} ru={ru}/>;
}
