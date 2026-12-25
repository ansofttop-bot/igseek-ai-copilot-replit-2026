import { useId, useRef, useState } from "react";
import { buildFoxReminder, parseReminderTime } from "@/lib/fox-calendar-reminder";
import type { FoxTask } from "@/lib/fox-task-summary";

const field = "min-h-11 w-full min-w-0 max-w-full rounded-xl border border-border bg-background px-3 text-sm";
const button = "min-h-11 rounded-xl border border-border bg-background px-3 text-sm font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary";

export function FoxTaskReminder({ tasks, en }: { tasks: readonly FoxTask[]; en: boolean }) {
  const t = (ru: string, english: string) => en ? english : ru;
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const [when, setWhen] = useState("");
  const [error, setError] = useState("");
  const [requested, setRequested] = useState(false);
  const [zone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "");
  const draft = useRef<{ key: string; uid: string; stamp: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const formId = useId();
  const task = tasks.find(item => item.id === selected);
  const reset = () => { setOpen(false); setError(""); setRequested(false); setWhen(""); setSelected(""); draft.current = null; trigger.current?.focus(); };
  const edit = () => { setRequested(false); setError(""); };
  return <div className="space-y-2">
    <button ref={trigger} type="button" className={button} aria-expanded={open} aria-controls={open ? formId : undefined}
      onClick={() => open ? reset() : setOpen(true)}>{t("Напомнить о задаче", "Remind me about a task")}</button>
    {open && <form id={formId} noValidate className="grid min-w-0 gap-2 rounded-xl border border-border p-3" onSubmit={event => {
      event.preventDefault();
      const now = Date.now();
      if (!task) { setRequested(false); setError(t("Выберите задачу.", "Choose a task.")); return; }
      const parsed = parseReminderTime(when, now);
      if (!parsed.ok) {
        setRequested(false);
        setError(parsed.reason === "past" ? t("Выберите время в будущем.", "Choose a future time.") :
          parsed.reason === "gap" || parsed.reason === "overlap" ? t("При переводе часов это время пропускается или повторяется. Выберите другое время.", "This time is skipped or repeated when clocks change. Choose another time.") :
            t("Укажите дату и время.", "Enter a date and time."));
        return;
      }
      try {
        const key = JSON.stringify([task.id, task.title, parsed.at]);
        if (draft.current?.key !== key) draft.current = {key, uid: crypto.randomUUID(), stamp: now};
        const file = buildFoxReminder(task.title || t("Задача IGseek", "IGseek task"), parsed.at, draft.current.stamp, draft.current.uid);
        const blob = new Blob([file], {type: "text/calendar;charset=utf-8"});
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        try { link.href = url; link.download = "igseek-reminder.ics"; document.body.append(link); link.click(); }
        finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
        setError(""); setRequested(true);
      } catch {
        setRequested(false); setError(t("Не удалось подготовить файл. Повторите попытку.", "Could not prepare the file. Try again."));
      }
    }}>
      <p className="text-sm">{t("Выберите задачу и добавьте напоминание в свой календарь. В файл попадут только название задачи и время. План сам не запустится.", "Pick a task and add a reminder to your calendar. The file includes only the task title and timing. It won’t run the plan.")}</p>
      <label className="min-w-0 space-y-1 text-sm">{t("Задача", "Task")}
        <select className={field} value={task?.id || ""} onChange={e => { setSelected(e.target.value); edit(); }}>
          <option value="">{t("Выберите задачу", "Select a task")}</option>
          {tasks.map(item => <option key={item.id} value={item.id}>{item.title || t("Без названия", "Untitled")}</option>)}
        </select>
      </label>
      <label className="min-w-0 space-y-1 text-sm">{t("Дата и время на устройстве", "Date and time on this device")}{zone && " (" + zone + ")"}
        <input type="datetime-local" className={field} value={when} onChange={e => { setWhen(e.target.value); edit(); }}/>
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={button}>{t("Скачать .ics", "Download .ics")}</button>
        <button type="button" className={button} onClick={reset}>{t("Закрыть", "Close form")}</button>
      </div>
      {requested && <p role="status" className="text-sm">{t("Откройте скачанный .ics в календаре и сохраните событие. Проверьте оповещение там: IGseek не может проверить импорт или доставку. Изменить или отменить сохранённое событие можно в календаре.", "Open the downloaded .ics in your calendar and save the event. Check its alert there: IGseek can’t verify import or delivery. Edit or cancel the saved event in your calendar.")}</p>}
    </form>}
  </div>;
}
