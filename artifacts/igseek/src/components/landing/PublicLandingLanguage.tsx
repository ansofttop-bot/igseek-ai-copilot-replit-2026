import { Check, Globe2, Moon, Sun } from "lucide-react";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { syncDocumentLang, useT, type LangCode } from "@/lib/i18n";
import type { Theme } from "@/lib/theme";
const locales = [
  ["en", "English"], ["ru", "Русский"], ["es", "Español"], ["fr", "Français"], ["ar", "العربية"],
] as const;
export function LanguageSelector({ lang, theme, setTheme }: {
  lang: LangCode; theme: Theme; setTheme: (theme: Theme | ((prev:Theme)=>Theme))=>void;
}) {
  const t=useT();
  return <Dropdown.Root dir={lang==="ar"?"rtl":"ltr"}>
    <Dropdown.Trigger className="ig-fl-language" aria-label={t("Change language")}><Globe2 size={17} aria-hidden="true"/>{lang.toUpperCase()}</Dropdown.Trigger>
    <Dropdown.Portal>
      <Dropdown.Content align="end" sideOffset={10} collisionPadding={14} className="ig-fl-dropdown">
        <Dropdown.RadioGroup value={lang} onValueChange={(raw)=>{
          const code=raw as LangCode;
          try{localStorage.setItem("igseek:lang",code);}catch{}
          syncDocumentLang(code); window.dispatchEvent(new Event("igseek:lang-change"));
        }}>
          {locales.map(([code,label])=><Dropdown.RadioItem className="ig-fl-dropdown-item" value={code} key={code}><span lang={code}>{label}</span><Dropdown.ItemIndicator><Check size={16}/></Dropdown.ItemIndicator></Dropdown.RadioItem>)}
        </Dropdown.RadioGroup>
        <Dropdown.Separator className="ig-fl-dropdown-rule"/>
        <Dropdown.Item className="ig-fl-dropdown-item" onSelect={()=>setTheme(theme==="dark"?"light":"dark")}>
          {theme==="dark"?<Sun size={16}/>:<Moon size={16}/>} <span>{t(theme==="dark"?"Switch to light":"Switch to dark")}</span>
        </Dropdown.Item>
      </Dropdown.Content>
    </Dropdown.Portal>
  </Dropdown.Root>
}
