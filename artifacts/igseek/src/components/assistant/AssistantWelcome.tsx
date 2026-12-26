import { ChevronRight, PanelsTopLeft } from "lucide-react";
import { DEFAULT_ASSISTANT_NAME } from "../../lib/assistant-display-name";
import type { AssistantAppearance } from "../../lib/assistant-appearance";

const words = {
  en: {
    assistant: "Assistant", title: "Where shall we start?",
    lead: "I can explain a topic, draft a message, or summarize a file you attach.",
    examples: "What can I ask?", examplesText: "Try a live formula, reviewing a decision, checking a conclusion against a CSV, running a file task, using a chat brief, or attaching sources. Open + to pick a tool.",
    hint: "Open the fox for conversations and plans. Tools are under “+”.",
  },
  ru: {
    assistant: "Ассистент", title: "С чего начнём?",
    lead: "Могу объяснить тему, помочь написать сообщение или кратко пересказать документ.",
    examples: "С чем можно помочь?", examplesText: "Создать формулу, разобрать решение, сверить вывод с CSV, выполнить задачу по файлам, использовать памятку диалога или добавить источники. Инструменты доступны в меню «+».",
    hint: "Диалоги и планы — у лисы. Инструменты — под «+».",
  },
  es: {
    assistant: "Asistente", title: "¿Por dónde empezamos?",
    lead: "Puedo explicar un tema, redactar un mensaje o resumir un archivo que adjuntes.",
    examples: "¿Qué puedo pedir?", examplesText: "Crea fórmulas, revisa decisiones, comprueba conclusiones con un CSV, trabaja con archivos o añade notas y fuentes desde +.",
    hint: "Toca el zorro para ver conversaciones y planes. Las herramientas están en «+».",
  },
  fr: {
    assistant: "Assistant", title: "Par où commence-t-on ?",
    lead: "Je peux expliquer un sujet, rédiger un message ou résumer un fichier joint.",
    examples: "Que puis-je demander ?", examplesText: "Créez une formule, analysez une décision, vérifiez une conclusion avec un CSV, travaillez sur des fichiers ou joignez notes et sources depuis +.",
    hint: "Ouvrez le renard pour les conversations et les plans. Les outils sont dans « + ».",
  },
  ar: {
    assistant: "المساعد", title: "من أين نبدأ؟",
    lead: "يمكنني شرح موضوع أو صياغة رسالة أو تلخيص ملف تُرفقه.",
    examples: "بماذا يمكنني الاستعانة؟", examplesText: "أنشئ صيغة أو راجع قرارًا أو تحقّق من نتيجة باستخدام CSV أو اعمل على ملفات أو أضف ملخصًا ومصادر من قائمة +.",
    hint: "المحادثات والخطط عند الثعلب. الأدوات في «+».",
  },
} as const;

// Presentation only. This is not a turn, an instruction, or an actionable chip.
export function AssistantWelcome({ lang, displayName = DEFAULT_ASSISTANT_NAME, appearance="classic" }: { lang: string; displayName?: string; appearance?: AssistantAppearance }) {
  const language = lang.toLowerCase().split("-")[0];
  const copy = words[language as keyof typeof words] ?? words.en;
  return <section className="ig-a-welcome" data-assistant-welcome="" dir={language === "ar" ? "rtl" : undefined}>
    <p className="ig-a-kicker"><span aria-hidden="true" className="ig-a-mark" />
      <bdi>IGseek</bdi><span aria-hidden="true">/</span><span className="ig-a-kicker-label"><span className="sr-only">{copy.assistant}: </span><bdi>{appearance==="classic"&&displayName===DEFAULT_ASSISTANT_NAME?copy.assistant:displayName}</bdi></span></p>
    <h2>{copy.title}</h2>
    <p className="ig-a-lead">{copy.lead}</p>
    <details className="ig-a-examples"><summary><ChevronRight size={14} aria-hidden="true" />{copy.examples}</summary><p>{copy.examplesText}</p></details>
    <p className="ig-a-hint"><PanelsTopLeft size={17} aria-hidden="true" /><span>{copy.hint}</span></p>
  </section>;
}
