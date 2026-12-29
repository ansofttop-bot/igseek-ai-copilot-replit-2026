import { useState } from "react";
import { ArrowUpRight, BookOpenText, Dices, Feather, Lightbulb } from "lucide-react";
import { useLang } from "@/lib/i18n";
import type { Theme } from "@/lib/theme";

const copy = {
  ru: {
    start: "С чего начнём",
    idea: "Подкинь идею",
    hello: "Привет",
    subtitle: "Что придумаем сегодня?",
    lead: "Помоги мне",
    plan: "составить план",
    actions: ["Написать текст", "Найти идею", "Разобраться в теме"],
    prompts: [
      "Помоги мне написать текст. Сначала уточни тему, аудиторию и формат.",
      "Предложи несколько идей. Сначала спроси, для чего они мне нужны.",
      "Спроси, в какой теме я хочу разобраться, и объясни её на простом примере.",
    ],
  },
  en: {
    start: "Where do we start",
    idea: "Give me an idea",
    hello: "Hello",
    subtitle: "What shall we come up with today?",
    lead: "Help me",
    plan: "make a plan",
    actions: ["Write something", "Find an idea", "Explore a topic"],
    prompts: [
      "Help me write. Ask about the topic, audience and format first.",
      "Suggest some ideas. First ask what I need them for.",
      "Ask what I want to learn and explain it with a simple example.",
    ],
  },
  es: {
    start: "¿Por dónde empezamos",
    idea: "Dame una idea",
    hello: "¡Hola",
    subtitle: "¿Qué inventamos hoy?",
    lead: "Ayúdame a",
    plan: "hacer un plan",
    actions: ["Escribir un texto", "Encontrar una idea", "Entender un tema"],
    prompts: [
      "Ayúdame a escribir. Pregunta por el tema, el público y el formato.",
      "Dame algunas ideas. Primero pregunta para qué las necesito.",
      "Pregunta qué quiero aprender y explícalo con un ejemplo sencillo.",
    ],
  },
  fr: {
    start: "Par où commencer ",
    idea: "Une idée",
    hello: "Bonjour ",
    subtitle: "Qu’allons-nous créer aujourd’hui ?",
    lead: "Aide-moi à",
    plan: "faire un plan",
    actions: ["Écrire un texte", "Trouver une idée", "Comprendre un sujet"],
    prompts: [
      "Aide-moi à écrire. Demande-moi le sujet, le public et le format.",
      "Propose des idées. Demande-moi d’abord dans quel but.",
      "Demande-moi ce que je veux apprendre et explique-le avec un exemple simple.",
    ],
  },
  ar: {
    start: "من أين نبدأ",
    idea: "اقترح فكرة",
    hello: "مرحبًا",
    subtitle: "ماذا سنبتكر اليوم؟",
    lead: "ساعدني في",
    plan: "وضع خطة",
    actions: ["كتابة نص", "إيجاد فكرة", "فهم موضوع"],
    prompts: [
      "ساعدني في كتابة نص. اسألني عن الموضوع والجمهور والشكل أولاً.",
      "اقترح أفكارًا واسألني أولاً لماذا أحتاج إليها.",
      "اسألني عما أريد تعلمه واشرحه بمثال بسيط.",
    ],
  },
};

export const greetings = ["landscape", "origami", "plan"] as const;

export function NewChatWelcome({
  theme,
  onPick,
  show,
  previewLayout,
}: {
  theme: Theme;
  onPick: (prompt: string) => void;
  show: boolean;
  previewLayout?: (typeof greetings)[number];
}) {
  const lang = useLang();
  const text = copy[lang];
  // The parent keys this component by account and new-chat visit, never by draft.
  const [layout] = useState(() => previewLayout ?? greetings[Math.floor(Math.random() * greetings.length)]);
  return (
    <section className="ig-start" data-layout={layout}>
      {layout === "landscape" ? (
        <>
          <div className="ig-start-scene">
            <img src={`/new-chat/landscape-${theme}.png`} width="2048" height="683" alt="" />
          </div>
          <h1>
            {text.start}
            <span>{lang === "ar" ? "؟" : "?"}</span>
          </h1>
          {show && (
            <button type="button" className="ig-start-idea" onClick={() => onPick(text.prompts[1])}>
              <Dices aria-hidden="true" />
              {text.idea}
            </button>
          )}
        </>
      ) : layout === "origami" ? (
        <>
          <div className="ig-start-fox">
            <img alt="" src="/new-chat/origami.png" width="1254" height="1254" />
          </div>
          <h1>
            {text.hello}
            <span>!</span>
          </h1>
          <p>{text.subtitle}</p>
        </>
      ) : (
        <>
          <h1>
            {text.lead}
            <br />
            <span>{text.plan}</span>
          </h1>
          {show && (
            <div className="ig-start-actions">
              {[Feather, Lightbulb, BookOpenText].map((Icon, index) => (
                <button type="button" key={index} onClick={() => onPick(text.prompts[index])}>
                  <Icon aria-hidden="true" />
                  {text.actions[index]}
                  <ArrowUpRight aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
