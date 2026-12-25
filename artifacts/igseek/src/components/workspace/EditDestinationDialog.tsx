import {AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription} from "../ui/alert-dialog";
export function EditDestinationDialog({ru, open, busy, error, following, onClose, onBranch, onReplace}:{
  ru:boolean; open:boolean; busy:boolean; error:string; following:number; onClose:()=>void; onBranch:()=>void; onReplace:()=>void;
}) {
  const button = "rounded-xl px-4 py-2.5 text-sm font-medium disabled:opacity-50";
  return <AlertDialog open={open} onOpenChange={v=>{if(!v&&!busy)onClose();}}>
    <AlertDialogContent className="max-w-[min(94vw,28rem)] gap-3 p-5">
      <AlertDialogTitle>{ru ? "Где продолжить разговор?" : "Where do you want to continue?"}</AlertDialogTitle>
      <AlertDialogDescription>{ru
        ? "В новом чате исходный разговор останется как есть. Скопируется только текст предыдущих сообщений, без вложений, инструментов и других вариантов ответа. Изменённый вопрос появится в поле ввода. Отправьте его, когда будете готовы."
        : "A new chat keeps the original intact. Only the text of earlier messages is copied, not attachments, tools or alternate replies. Your edited question will be in the composer, ready for you to send."}</AlertDialogDescription>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <button type="button" className={button+" bg-foreground text-background"} disabled={busy} onClick={onBranch}>
        {busy?(ru?"Создаём чат…":"Creating chat…"):(ru?"Продолжить в новом чате":"Continue in a new chat")}
      </button>
      <p className="text-xs text-muted-foreground">{ru
        ? `Если заменить вопрос здесь, все сообщения после него будут удалены (${following}), а ответ будет создан заново.`
        : `Replacing the question here removes all ${following} following messages and generates a new reply.`}</p>
      <button type="button" className={button+" border border-border"} disabled={busy} onClick={onReplace}>{ru?"Заменить вопрос в этом чате":"Replace question in this chat"}</button>
      <button type="button" className={button} disabled={busy} onClick={onClose}>{ru?"Отмена":"Cancel"}</button>
    </AlertDialogContent>
  </AlertDialog>;
}
