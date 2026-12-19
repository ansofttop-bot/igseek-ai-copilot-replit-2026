export const speechLanguages = {
  "ru-RU": "Русский",
  "en-US": "English",
  "es-ES": "Español",
  "fr-FR": "Français",
  "ar-SA": "العربية",
};
export type SpeechLocale = keyof typeof speechLanguages;
const locales = Object.keys(speechLanguages) as SpeechLocale[];
const storageKey = "igseek:speech-locale";

export function speechLocale(value?: string): SpeechLocale {
  const code = value?.trim().toLowerCase().split(/[-_]/)[0];
  return locales.find(locale => locale.startsWith(code + "-")) ?? "en-US";
}

export function speechPreference(): SpeechLocale | "" {
  try {
    const saved = window.localStorage.getItem(storageKey);
    return locales.find(locale => locale === saved) ?? "";
  } catch { return ""; }
}

export function setSpeechPreference(locale: string) {
  try {
    if (locale) window.localStorage.setItem(storageKey, speechLocale(locale));
    else window.localStorage.removeItem(storageKey);
  } catch { /* Session-only when storage is disabled. */ }
  window.dispatchEvent(new CustomEvent("igseek:speech-change", { detail: locale }));
}

export function replyLocale(text: string, preferred: string): SpeechLocale {
  if (/[а-яё]/i.test(text)) return "ru-RU";
  if (/\p{Script=Arabic}/u.test(text)) return "ar-SA";
  return speechLocale(preferred);
}

// Some engines return a Latin sound-alike first even with a non-Latin locale.
// Prefer the highest-ranked matching hypothesis, preserving names and numbers
// when the recognizer supplied no alternative in the expected script.
export function recognitionText(result: ArrayLike<{ transcript: string }>, locale: string): string {
  const script = locale === "ru-RU" ? /[а-яё]/i : locale === "ar-SA" ? /\p{Script=Arabic}/u : null;
  if (script) {
    for (let i = 0; i < result.length; i++) {
      if (script.test(result[i].transcript)) return result[i].transcript;
    }
  }
  return result[0]?.transcript ?? "";
}
