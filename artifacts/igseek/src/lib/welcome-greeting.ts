import type { LangCode } from "./i18n";

const days = {
  ru: ["воскресенья","понедельника","вторника","среды","четверга","пятницы","субботы"],
  en: ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"],
  es: ["domingo","lunes","martes","miércoles","jueves","viernes","sábado"],
  fr: ["dimanche","lundi","mardi","mercredi","jeudi","vendredi","samedi"],
  ar: ["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"],
} satisfies Record<LangCode, string[]>;

// Use the device's local day and time. No location, account data, requests,
// or model calls are required, and the result is stable during a visit.
export function welcomeGreeting(lang: LangCode, now: Date, seed: number, previous?: string): string {
  const d = days[lang]?.[now.getDay()] ?? days.en[now.getDay()];
  const hour = now.getHours();
  const part = hour < 12 ? 0 : hour < 18 ? 1 : 2;
  const lines: Record<LangCode, string[]> = {
    ru: [`Хорошего ${d}!`, `Приятного ${d}!`, ["Доброе утро!","Добрый день!","Добрый вечер!"][part],
      "Рад тебя видеть!", "Что нового сегодня?", "Как настроение сегодня?", "С чего начнём?", "Пусть сегодня всё получится!"],
    en: [`Happy ${d}!`, `Have a lovely ${d}!`, ["Good morning!","Good afternoon!","Good evening!"][part],
      "Good to see you!", "What’s new today?", "How’s your day going?", "What shall we start with?", "Here’s to a good day!"],
    es: [`¡Feliz ${d}!`, `¡Que tengas un bonito ${d}!`, ["¡Buenos días!","¡Buenas tardes!","¡Buenas noches!"][part],
      "¡Qué gusto verte!", "¿Qué hay de nuevo hoy?", "¿Cómo va tu día?", "¿Por dónde empezamos?", "¡Que tengas un gran día!"],
    fr: [`Bon ${d} !`, `Excellent ${d} !`, ["Bonjour !","Bonjour !","Bonsoir !"][part],
      "Ravi de te retrouver !", "Quoi de neuf aujourd’hui ?", "Comment se passe ta journée ?", "Par quoi commence-t-on ?", "Passe une belle journée !"],
    ar: [`أتمنى لك يوم ${d} سعيدًا!`, `يوم ${d} جميل لك!`, ["صباح الخير!","طاب نهارك!","مساء الخير!"][part],
      "سعيد برؤيتك!", "ما الجديد اليوم؟", "كيف يسير يومك؟", "بماذا نبدأ؟", "أتمنى لك يومًا رائعًا!"],
  };
  if (lang === "ru" && ["среды","пятницы","субботы"].includes(d)) {
    lines.ru[0] = `Хорошей ${d}!`;
    lines.ru[1] = `Приятной ${d}!`;
  }
  const options = (lines[lang] ?? lines.en).filter(s => s !== previous);
  return options[Math.min(options.length-1,Math.max(0,Math.floor(seed * options.length)))];
}
