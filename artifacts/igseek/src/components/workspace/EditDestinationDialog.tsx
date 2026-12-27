import { Button } from "../ui/button";
import {AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription} from "../ui/alert-dialog";
export function EditDestinationDialog({ru, open, busy, error, following, onClose, onBranch, onReplace}:{
  ru:boolean; open:boolean; busy:boolean; error:string; following:number; onClose:()=>void; onBranch:()=>void; onReplace:()=>void;
}) {
  return <AlertDialog open={open} onOpenChange={v=>{if(!v&&!busy)onClose();}}>
    <AlertDialogContent className="max-w-[min(94vw,28rem)] gap-3 p-5">
      <AlertDialogTitle>{ru ? "Где продолжить разговор?" : "Where do you want to continue?"}</AlertDialogTitle>
      <AlertDialogDescription>{ru
        ? "В новом чате исходный разговор останется как есть. Скопируется только текст предыдущих сообщений, без вложений, инструментов и других вариантов ответа. Изменённый вопрос появится в поле ввода. Отправьте его, когда будете готовы."
        : "A new chat keeps the original intact. Only the text of earlier messages is copied, not attachments, tools or alternate replies. Your edited question will be in the composer, ready for you to send."}</AlertDialogDescription>
      {error && <p role="alert" className="ig-window-error text-sm">{error}</p>}
      <Button type="button" aria-busy={busy} disabled={busy} onClick={onBranch}>
        {busy?(ru?"Создаём чат…":"Creating chat…"):(ru?"Продолжить в новом чате":"Continue in a new chat")}
      </Button>
      <p className="text-sm leading-relaxed text-muted-foreground">{ru
        ? `Если заменить вопрос здесь, все сообщения после него будут удалены (${following}), а ответ будет создан заново.`
        : `Replacing the question here removes all ${following} following messages and generates a new reply.`}</p>
      <Button type="button" variant="outline" disabled={busy} onClick={onReplace}>{ru?"Заменить вопрос в этом чате":"Replace question in this chat"}</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{ru?"Отмена":"Cancel"}</Button>
    </AlertDialogContent>
  </AlertDialog>;
}
