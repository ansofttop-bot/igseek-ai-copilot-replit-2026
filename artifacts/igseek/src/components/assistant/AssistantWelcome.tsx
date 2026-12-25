import { PanelsTopLeft } from "lucide-react";

const words = {
  en: {
    assistant: "Assistant", title: "Where shall we start?",
    lead: "I can explain a topic, draft a message, or summarize a file you attach.",
    hint: "Tap the fox for your chats, Plans and Assistant tools.",
  },
  ru: {
    assistant: "Ассистент", title: "С чего начнём?",
    lead: "Могу объяснить тему, помочь написать сообщение или кратко пересказать документ.",
    hint: "Нажмите на лису, чтобы открыть диалоги, планы и инструменты ассистента.",
  },
  es: {
    assistant: "Asistente", title: "¿Por dónde empezamos?",
    lead: "Puedo explicar un tema, redactar un mensaje o resumir un archivo que adjuntes.",
    hint: "Toca el zorro para ver tus conversaciones, planes y herramientas.",
  },
  fr: {
    assistant: "Assistant", title: "Par où commence-t-on ?",
    lead: "Je peux expliquer un sujet, rédiger un message ou résumer un fichier joint.",
    hint: "Touchez le renard pour accéder à vos conversations, à vos plans et aux outils.",
  },
  ar: {
    assistant: "المساعد", title: "من أين نبدأ؟",
    lead: "يمكنني شرح موضوع أو صياغة رسالة أو تلخيص ملف تُرفقه.",
    hint: "اضغط على الثعلب لعرض محادثاتك وخططك وأدوات المساعد.",
  },
} as const;

// Presentation only. This is not a turn, an instruction, or an actionable chip.
export function AssistantWelcome({ lang }: { lang: string }) {
  const language = lang.toLowerCase().split("-")[0];
  const copy = words[language as keyof typeof words] ?? words.en;
  return <section className="ig-a-welcome" data-assistant-welcome="" dir={language === "ar" ? "rtl" : undefined}>
    <p className="ig-a-kicker"><span aria-hidden="true" className="ig-a-mark" />
      <bdi>IGseek</bdi><span aria-hidden="true">/</span><span className="ig-a-kicker-label">{copy.assistant}</span></p>
    <h2>{copy.title}</h2>
    <p className="ig-a-lead">{copy.lead}</p>
    <p className="ig-a-hint"><PanelsTopLeft size={17} aria-hidden="true" /><span>{copy.hint}</span></p>
  </section>;
}
