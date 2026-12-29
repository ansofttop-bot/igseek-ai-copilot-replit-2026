import { useEffect, useId, useState } from "react";
import { AssistantInlineTool } from "./AssistantInlineTool";
import { NotebookPen } from "lucide-react";
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { BLANK, BRIEF_FIELDS, FIELD_LIMIT, LABELS, briefKey, changeBrief, loadBrief, previewBrief,
  type Brief, type Field, type Snapshot } from "@/lib/assistant-brief";

const button = "inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-3 text-sm hover:bg-muted disabled:opacity-50";
const storage = () => window.localStorage;

export function AssistantBrief({uid,thread,en,canInsert,onInsert,inline=false,onClose}:{
  uid:string;thread:string;en:boolean;canInsert:(s:string)=>boolean;onInsert:(s:string)=>boolean;inline?:boolean;onClose?:()=>void
}) {
  const title=en?"Conversation brief":"Памятка диалога";
  const key=briefKey(uid,thread);
  const id=useId();
  const [open,setOpen]=useState(false);
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [fields,setFields]=useState<Brief>({...BLANK});
  const [selected,setSelected]=useState<Field[]>([...BRIEF_FIELDS]);
  const [status,setStatus]=useState("");
  const [deleting,setDeleting]=useState(false);
  const reload=()=>{
    const s=loadBrief(storage,key);
    setSnapshot(s); setFields(s.ok?s.value:{...BLANK}); setDeleting(false);setStatus("");
    setSelected([...BRIEF_FIELDS]);
  };
  useEffect(()=>{ if(inline)reload(); },[key,inline]);
  const close=()=>{if(inline)onClose?.();else setOpen(false);};
  const failed=en?"Could not verify the change on this device.":"Не удалось подтвердить изменение на этом устройстве.";
  const save=(value:Brief|null)=>{
    if(!snapshot || !("raw" in snapshot) || (value!==null && !snapshot.ok)) return;
    const result=changeBrief(storage,key,snapshot.raw,value);
    if(result!=="ok") {
      setStatus(result==="changed" ? (en?"Changed in another window. Reopen to load its version.":"Памятка изменилась в другом окне. Откройте её заново, чтобы загрузить ту версию.") : failed);
      setDeleting(false);return;
    }
    const raw=value===null?null:JSON.stringify({v:1,fields:value});
    setSnapshot({ok:true,raw,value:value?{...value}:{...BLANK}});setDeleting(false);
    if(value===null) setFields({...BLANK});
    setStatus(value===null?(en?"Deleted on this device.":"Удалено с этого устройства."):(en?"Saved on this device.":"Сохранено на этом устройстве."));
  };
  const formatted=previewBrief(fields,selected,en);
  const dirty=snapshot?.ok && BRIEF_FIELDS.some(k=>fields[k]!==snapshot.value[k]);
  const description=en?"Keep this chat’s goals and decisions on this device. Choose which parts go into the message draft; nothing is sent until you send the message.":"Храните цель и решения этого диалога на устройстве. Выберите, что вставить в черновик. Ничего не отправится, пока вы не отправите сообщение.";
  const body=<>
    {snapshot && !snapshot.ok && <p role="alert" className="text-sm">{snapshot.reason==="corrupt"
        ? (en?"The saved brief can't be read. You can delete it and start again.":"Сохранённая памятка повреждена. Её можно удалить и начать заново.")
        : (en?"Device storage is unavailable. You can still prepare a draft without saving the brief.":"Хранилище устройства недоступно. Можно подготовить черновик без сохранения памятки.")}</p>}
      {snapshot && (snapshot.ok || snapshot.reason!=="corrupt") && <>
        <div className="space-y-2">{BRIEF_FIELDS.map(k=>{
          const label=(en?LABELS.en:LABELS.ru)[k];
          return <div key={k}>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <label htmlFor={id+k} className="font-medium text-sm">{label}</label>
              <label className="inline-flex min-h-9 items-center gap-1 text-xs"><input type="checkbox" checked={selected.includes(k)} aria-label={(en?"Include in draft: ":"Включить в черновик: ")+label}
                onChange={e=>setSelected(e.currentTarget.checked?[...selected,k]:selected.filter(a=>a!==k))}/>{en?"Include":"Включить"}</label>
            </div>
            <textarea id={id+k} rows={2} maxLength={FIELD_LIMIT} value={fields[k]} className="w-full resize-y rounded-md border border-border bg-background p-2 text-sm"
              onChange={e=>{setFields({...fields,[k]:e.currentTarget.value});setStatus("");setDeleting(false);}} />
          </div>;
        })}</div>
        {formatted && <details className="text-xs"><summary className="min-h-8 cursor-pointer">{en?"Preview insertion":"Что попадёт в сообщение"}</summary>
          <pre className="max-h-36 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{formatted}</pre></details>}
        <p className="text-xs text-muted-foreground">{en?"Closing discards unsaved edits. Deleting the brief doesn’t remove text already pasted into drafts or messages.":"При закрытии несохранённые правки пропадут. Удаление памятки не удаляет уже вставленный текст из черновиков и сообщений."}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={!dirty||!BRIEF_FIELDS.some(k=>fields[k].trim())} onClick={()=>save(fields)}>{en?"Save on device":"Сохранить на устройстве"}</button>
          <button type="button" className={button} disabled={!formatted || !canInsert(formatted)} onClick={()=>{if(onInsert(formatted)) close();}}>
            {en?"Insert into draft":"Вставить в черновик"}</button>
        </div>
        {formatted && !canInsert(formatted) && <p className="text-xs text-muted-foreground">{en?"Insertion is unavailable: make sure the assistant is idle, this text isn’t already at the end, and the draft fits 16,000 characters.":"Вставка недоступна: дождитесь свободного ассистента, проверьте, что текст не повторяется в конце и черновик не длиннее 16 000 символов."}</p>}
      </>}
      {snapshot && "raw" in snapshot && snapshot.raw!==null && <div className="flex flex-wrap gap-2">
        {deleting ? <><button type="button" className={button} onClick={()=>save(null)}>{en?"Confirm deletion":"Подтвердить удаление"}</button>
          <button type="button" className={button} onClick={()=>setDeleting(false)}>{en?"Cancel":"Отмена"}</button></> :
          <button type="button" className={button} onClick={()=>setDeleting(true)}>{en?"Delete saved brief":"Удалить сохранённую памятку"}</button>}
      </div>}
      <p role="status" className="text-xs" aria-live="polite">{status}</p>
  </>;
  if(inline)return <AssistantInlineTool kind="brief" title={title} description={description} closeLabel={en?"Close brief":"Закрыть памятку"} onClose={close}>{body}</AssistantInlineTool>;
  return <Dialog open={open} onOpenChange={v=>{if(v)reload();setOpen(v);}}>
    <DialogTrigger asChild><button type="button" className="ig-fox-menu-button"><NotebookPen size={16} aria-hidden="true"/>{title}</button></DialogTrigger>
    <DialogContent data-tool-window="" className="max-h-[85dvh] w-[calc(100%-1rem)] max-w-md overflow-y-auto p-4 text-foreground">
      <DialogTitle className="pr-7">{title}</DialogTitle>
      <DialogDescription>{description}</DialogDescription>
      {body}
    </DialogContent>
  </Dialog>;
}
