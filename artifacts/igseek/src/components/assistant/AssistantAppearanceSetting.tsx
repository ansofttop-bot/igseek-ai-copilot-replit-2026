import { useState } from "react";
import { Check } from "lucide-react";
import { setAssistantAppearance, useAssistantAppearance } from "./use-assistant-appearance";
import type { AssistantAppearance } from "../../lib/assistant-appearance";
import "./assistant-appearance-setting.css";

const words = {
  ru: { title: "Аватар ассистента", classic: "Классический", error:"Не удалось сохранить выбор." },
  en: { title: "Assistant avatar", classic: "Classic", error:"Your selection couldn't be saved." },
  es: { title: "Avatar del asistente", classic: "Clásico", error:"No se pudo guardar la selección." },
  fr: { title: "Avatar de l’assistant", classic: "Classique", error:"Impossible d’enregistrer le choix." },
  ar: { title: "صورة المساعد", classic: "كلاسيكي", error:"تعذر حفظ الاختيار." },
} as const;

/** A small control in the general Appearance settings only. No fox-menu entry. */
export function AssistantAppearanceSetting({ ownerId,lang }: {ownerId:string|null;lang:string}) {
  const copy=words[lang as keyof typeof words] ?? words.en;
  const selected=useAssistantAppearance(ownerId);
  const [error,setError]=useState(false);
  function select(appearance:AssistantAppearance) {
    setError(!setAssistantAppearance(ownerId,appearance));
  }
  return <div data-assistant-appearance-control className="ig-assistant-appearance-setting">
    <div className="ig-assistant-appearance-title">{copy.title}</div>
    <div role="group" aria-label={copy.title} className="ig-assistant-appearance-segment">
      {(["classic","kitsun"] as const).map(appearance=>
        <button key={appearance} type="button" data-assistant-appearance-option={appearance}
          aria-pressed={selected===appearance} onClick={()=>select(appearance)}
          className="ig-assistant-appearance-option">
          {selected===appearance&&<Check size={14} className="shrink-0" aria-hidden="true" />}
          <span>{appearance==="classic"?copy.classic:"Kitsun"}</span>
        </button>)}
    </div>
    {error&&<p role="alert" className="text-xs text-destructive">{copy.error}</p>}
  </div>;
}
