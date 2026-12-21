import { useEffect, useRef, useState } from "react";
import { NotebookPen } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { downloadBrowserFile } from "@/lib/download-browser-file";
import { makeNoteCopy, type NoteCopy } from "@/lib/local-note";

export function AssistantLocalNote({ reply, en }: { reply: string; en: boolean }) {
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState<NoteCopy | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  useEffect(() => () => { revision.current++; }, []);
  const changeOpen = (next: boolean) => {
    revision.current++; setCopy(null); setError(""); setReading(false); setOpen(next);
  };
  const read = async (file: File) => {
    const rev = ++revision.current;
    setCopy(null); setError(""); setReading(true);
    try {
      const result = await makeNoteCopy(file, reply, en);
      if (rev === revision.current) setCopy(result);
    } catch (e) {
      if (rev === revision.current) setError(e instanceof Error && e.name === "Error" ? e.message :
        en ? "Could not read the file. Choose it again." : "Не удалось прочитать файл. Выберите его ещё раз.");
    } finally { if (rev === revision.current) setReading(false); }
  };
  const save = async () => {
    if (!copy) return;
    const rev = revision.current;
    try {
      await downloadBrowserFile(copy.filename, undefined, copy.text);
      if (rev === revision.current) changeOpen(false);
    } catch {
      if (rev === revision.current) setError(en ? "Could not start the download. Try again." : "Не удалось начать скачивание. Попробуйте ещё раз.");
    }
  };
  const action = "rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted focus-visible:ring-2";
  const title = en ? "Add reply to a local note" : "Добавить ответ в заметку";
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><button type="button" className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 hover:bg-muted/60 hover:text-foreground" aria-label={title}>
      <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />{en ? "Add to note" : "В заметку"}
    </button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] w-[94vw] max-w-lg overflow-y-auto rounded-xl p-4 sm:p-5">
      <DialogTitle className="pr-6">{title}</DialogTitle>
      <DialogDescription>{en ?
        "Choose a TXT or Markdown note (UTF-8, up to 256 KiB). Review the result, then download a new copy. Your original stays unchanged and the note is not sent to IGseek." :
        "Выберите заметку TXT или Markdown (UTF-8, до 256 КиБ). Проверьте результат и скачайте новую копию. Исходный файл не изменится, и заметка не отправится в IGseek."}</DialogDescription>
      <input type="file" accept=".txt,.md" ref={pick} className="hidden" aria-label={en ? "Local note file" : "Файл заметки"}
        onChange={event => { const f = event.target.files?.[0]; event.target.value = ""; if (f) void read(f); }} />
      <button type="button" className={action} onClick={() => pick.current?.click()}>{en ? "Choose a note…" : "Выбрать заметку…"}</button>
      {reading && <p role="status">{en ? "Reading…" : "Чтение…"}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {copy && <div className="min-w-0 space-y-3">
        <p className="break-all text-sm font-medium">{en ? "Preview: " : "Предпросмотр: "}{copy.filename}</p>
        <pre tabIndex={0} aria-label={en ? "Updated note preview" : "Предпросмотр новой заметки"} className="max-h-[32dvh] overflow-auto whitespace-pre-wrap break-words rounded-lg border p-3 text-xs">{copy.text}</pre>
        <button type="button" className={action} onClick={() => void save()}>{en ? "Download updated copy" : "Скачать обновлённую копию"}</button>
      </div>}
    </DialogContent>
  </Dialog>;
}
