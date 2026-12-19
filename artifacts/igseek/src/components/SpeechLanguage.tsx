import { useSpeechLocale } from "@/hooks/useSpeechLocale";
import { useT } from "@/lib/i18n";
import { setSpeechPreference, speechLanguages, speechLocale } from "@/lib/speech-locale";

export function SpeechLanguage({ lang }: { lang: string }) {
  const t = useT();
  const { selected } = useSpeechLocale(lang);
  return (
    <select className="ig-speech-language" value={selected} aria-label={t("Voice recognition language")}
      onChange={event => setSpeechPreference(event.target.value)}>
      <option value="">{t("Auto")} · {speechLanguages[speechLocale(lang)]}</option>
      {Object.entries(speechLanguages).map(([locale, name]) =>
        <option key={locale} lang={locale} value={locale}>{name}</option>)}
    </select>
  );
}
