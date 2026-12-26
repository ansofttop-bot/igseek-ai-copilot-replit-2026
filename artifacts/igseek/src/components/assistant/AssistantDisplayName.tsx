import { useRef, useState, type FormEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";
import { ASSISTANT_NAME_MAX, normalizeAssistantName, writeAssistantName } from "../../lib/assistant-display-name";
import { notifyAssistantDisplayName, useAssistantDisplayName } from "./use-assistant-display-name";
import { defaultAssistantName } from "../../lib/assistant-appearance";
import { useAssistantAppearance } from "./use-assistant-appearance";

const LABELS = {
  ru: { title:"Имя ассистента", description:"Выберите имя, которое будет отображаться под лисой.", label:"Имя", save:"Сохранить", cancel:"Отмена", reset:"Вернуть Kitsun", error:"Не удалось сохранить имя на этом устройстве. Повторите попытку.", invalid:"Введите имя от 1 до 32 символов.", edit:"Изменить имя ассистента" },
  en: { title:"Assistant name", description:"Choose the name displayed below the fox.", label:"Name", save:"Save", cancel:"Cancel", reset:"Reset to Kitsun", error:"Could not save your name on this device. Try again.", invalid:"Enter a name of 1–32 characters.", edit:"Change assistant name" },
  es: { title:"Nombre del asistente", description:"Elige el nombre que aparecerá debajo del zorro.", label:"Nombre", save:"Guardar", cancel:"Cancelar", reset:"Restablecer Kitsun", error:"No se pudo guardar el nombre en este dispositivo. Inténtalo de nuevo.", invalid:"Introduce un nombre de 1 a 32 caracteres.", edit:"Cambiar nombre del asistente" },
  fr: { title:"Nom de l’assistant", description:"Choisissez le nom affiché sous le renard.", label:"Nom", save:"Enregistrer", cancel:"Annuler", reset:"Rétablir Kitsun", error:"Impossible d’enregistrer le nom sur cet appareil. Réessayez.", invalid:"Saisissez un nom de 1 à 32 caractères.", edit:"Modifier le nom de l’assistant" },
  ar: { title:"اسم المساعد", description:"اختر الاسم الذي سيظهر أسفل الثعلب.", label:"الاسم", save:"حفظ", cancel:"إلغاء", reset:"استعادة Kitsun", error:"تعذر حفظ الاسم على هذا الجهاز. حاول مرة أخرى.", invalid:"أدخل اسمًا من 1 إلى 32 حرفًا.", edit:"تغيير اسم المساعد" },
} as const;

export function AssistantDisplayName({ ownerId, lang }: {ownerId: string | null; lang: string}) {
  const copy=LABELS[lang as keyof typeof LABELS] ?? LABELS.en;
  const name=useAssistantDisplayName(ownerId);
  const appearance=useAssistantAppearance(ownerId);
  const defaultName=defaultAssistantName(appearance);
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState(name);
  const [error,setError]=useState(false);
  const field=useRef<HTMLInputElement>(null);
  const changeOpen=(next:boolean)=>{
    if(next){setDraft(name);setError(false);}
    setOpen(next);
  };
  const clean=normalizeAssistantName(draft);
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!clean)return;
    let saved:string|null=null;
    try { saved=writeAssistantName(window.localStorage,ownerId,clean,appearance); } catch { /* storage disabled */ }
    if(saved===null){setError(true);return;}
    notifyAssistantDisplayName(ownerId);setOpen(false);
  }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <button type="button" className="ig-fox-name ig-fox-name-edit" aria-label={copy.edit+": "+name} title={copy.edit}>
        <bdi>{name}</bdi>
      </button>
    </DialogTrigger>
    <DialogContent className="ig-fox-rename-dialog" data-testid="assistant-name-dialog"
      onOpenAutoFocus={event=>{event.preventDefault();field.current?.focus();field.current?.select();}}>
      <DialogTitle>{copy.title}</DialogTitle>
      <DialogDescription>{copy.description}</DialogDescription>
      <form className="ig-fox-rename-form" onSubmit={save}>
        <label className="ig-fox-rename-label">
          <span>{copy.label}</span>
          <input ref={field} type="text" dir="auto" autoComplete="off" maxLength={ASSISTANT_NAME_MAX*2}
            value={draft} onChange={event=>{setDraft(event.currentTarget.value);setError(false);}}
            aria-invalid={!clean} aria-describedby="ig-fox-name-hint" />
        </label>
        <span id="ig-fox-name-hint" className="ig-fox-rename-hint">{clean?Array.from(clean).length+" / "+ASSISTANT_NAME_MAX:copy.invalid}</span>
        {error&&<p role="alert" className="ig-fox-rename-error">{copy.error}</p>}
        <button type="button" className="ig-fox-rename-reset" onClick={()=>{setDraft(defaultName);setError(false);field.current?.focus();}}>{copy.reset.replace("Kitsun",()=>defaultName)}</button>
        <div className="ig-fox-rename-actions">
          <button type="button" onClick={()=>setOpen(false)}>{copy.cancel}</button>
          <button type="submit" disabled={!clean}>{copy.save}</button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
