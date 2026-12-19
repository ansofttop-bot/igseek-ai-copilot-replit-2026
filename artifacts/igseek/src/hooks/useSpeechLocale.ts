import { useEffect, useState } from "react";
import { speechLocale, speechPreference } from "@/lib/speech-locale";

export function useSpeechLocale(lang: string) {
  const [selected, setSelected] = useState<string>(speechPreference);
  useEffect(() => {
    const sync = (e: Event) => setSelected(e instanceof CustomEvent ? e.detail : speechPreference());
    window.addEventListener("igseek:speech-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("igseek:speech-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return { selected, locale: speechLocale(selected || lang) };
}
