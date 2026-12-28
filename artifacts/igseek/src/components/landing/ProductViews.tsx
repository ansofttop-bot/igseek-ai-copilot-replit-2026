import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AudioLines,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleCheck,
  CodeXml,
  Copy,
  EllipsisVertical,
  FolderClosed,
  GitBranch,
  Image,
  Link2,
  ListChecks,
  Maximize2,
  MessageCircle,
  Mic,
  Orbit,
  PanelTop,
  Paperclip,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  SquareTerminal,
  TextAlignStart,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { IgseekMark } from "../auth/IgseekMark";
import { useT } from "@/lib/i18n";
import { useSiteText } from "./SiteHeader";

function useDescriptions() {
  const s = useSiteText();
  return [
    s(
      "Сравните источники из интернета\nи задайте вопросы по файлам.",
      "Compare web sources and ask questions about files.",
      "Compara fuentes web y haz preguntas sobre tus archivos.",
      "Comparez des sources web et posez des questions sur vos fichiers.",
      "قارن مصادر الويب واسأل عن الملفات.",
    ),
    s(
      "Поручите ассистенту составить\nплан и следить за задачами.",
      "Ask the assistant to make a plan and track tasks.",
      "Pide al asistente un plan y el seguimiento de tus tareas.",
      "Demandez à l’assistant de planifier et de suivre vos tâches.",
      "اطلب من المساعد وضع خطة ومتابعة المهام.",
    ),
    s(
      "Создавайте приложения вместе\nс ИИ и запускайте код в терминале.",
      "Build apps with AI and run code in the terminal.",
      "Crea apps con IA y ejecuta código en el terminal.",
      "Créez des applis avec l’IA et exécutez le code dans le terminal.",
      "أنشئ تطبيقات مع الذكاء الاصطناعي وشغّل الكود في الطرفية.",
    ),
  ];
}

export function Features() {
  const t = useT();
  const s = useSiteText();
  const descriptions = useDescriptions();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL("/app?tab=space", window.location.origin).href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error(t("Failed to copy"));
    }
  }
  const cards = [
    {
      name: "Chat",
      Icon: MessageCircle,
      art: (
        <div className="site-bubbles">
          <span>
            {s(
              "Вопросы по документам",
              "Questions about files",
              "Preguntas sobre archivos",
              "Questions sur les fichiers",
              "أسئلة حول الملفات",
            )}
          </span>
          <span>
            {s(
              "Ответы с источниками",
              "Answers with sources",
              "Respuestas con fuentes",
              "Réponses avec sources",
              "إجابات مع مصادر",
            )}
          </span>
        </div>
      ),
    },
    {
      name: "Kitsun",
      Icon: ListChecks,
      art: (
        <div className="site-tasks">
          <span>
            <CircleCheck />
            {s("Планирование", "Planning", "Planificación", "Planification", "التخطيط")}
          </span>
          <span>
            <CircleCheck />
            {s("Список задач", "Task list", "Lista de tareas", "Liste des tâches", "قائمة المهام")}
          </span>
          <span>
            <Circle />
            {s("Напоминания", "Reminders", "Recordatorios", "Rappels", "التذكيرات")}
          </span>
        </div>
      ),
    },
    {
      name: "Engine",
      Icon: SquareTerminal,
      art: (
        <div className="site-terminal">
          <span>
            <i />
            <i />
            <i />
          </span>
          <span dir="ltr">&gt; IGseek Engine</span>
          <span>
            <Check size={15} />
            {s("Запуск кода", "Code execution", "Ejecución de código", "Exécution de code", "تشغيل الكود")}
          </span>
        </div>
      ),
    },
  ];
  return (
    <section className="site-features">
      <h1>
        {s(
          "Что умеет IGseek AI",
          "What IGseek AI can do",
          "Qué hace IGseek AI",
          "Que fait IGseek AI ?",
          "ماذا يقدم IGseek AI؟",
        )}
      </h1>
      <div className="site-grid">
        {cards.map(({ name, Icon, art }, i) => (
          <article key={name}>
            <div className="site-art" aria-hidden>
              {art}
            </div>
            <h2>
              <Icon />
              {name}
            </h2>
            <p>{descriptions[i]}</p>
          </article>
        ))}
      </div>
      <div className="site-pair">
        <article className="site-air">
          <h2>
            <AudioLines />
            IGseek AIR
          </h2>
          <p>
            {s(
              "IGseek AIR обрабатывает ответы разных моделей, прежде чем вы увидите их в чате.",
              "IGseek AIR processes responses from different models before you see them in chat.",
              "IGseek AIR procesa las respuestas de distintos modelos antes de mostrarlas en el chat.",
              "IGseek AIR traite les réponses des modèles avant de les afficher dans le chat.",
              "يعالج IGseek AIR ردود النماذج قبل عرضها في الدردشة.",
            )}
          </p>
        </article>
        <article className="site-space">
          <h2>
            <Orbit />
            Space
          </h2>
          <p>
            {s(
              "Отправьте ссылку на готовый сайт, изображение или переписку в чате.",
              "Share a link to a site, an image or a conversation.",
              "Comparte un enlace a tu sitio, imagen o conversación.",
              "Partagez un lien vers un site, une image ou un chat.",
              "شارك رابطًا لموقع أو صورة أو محادثة.",
            )}
          </p>
          <div>
            <Link2 size={20} />
            <Link to="/app" search={{ tab: "space" }}>
              IGseek Space<small dir="ltr">/app?tab=space</small>
            </Link>
            <button type="button" className="site-pill" onClick={copy} aria-live="polite">
              {copied ? t("Copied") : t("Copy")}
              {copied ? <Check size={19} /> : <Copy size={19} />}
            </button>
          </div>
        </article>
      </div>
    </section>
  );
}

function Phone({ index }: { index: number }) {
  const s = useSiteText();
  const t = useT();
  const descriptions = useDescriptions();
  const start = s(
    "С чего начнём?",
    "Where shall we start?",
    "¿Cómo empezamos?",
    "Par où commencer ?",
    "من أين نبدأ؟",
  );
  const kitsun = index === 2;
  const ask = s("Спросить", "Ask", "Preguntar a", "Demander à", "اسأل");
  const features = s(
    "Что умеет IGseek AI?",
    "What can IGseek AI do?",
    "¿Qué hace IGseek AI?",
    "Que fait IGseek AI ?",
    "ماذا يقدم IGseek AI؟",
  );
  return (
    <div className="site-phone" aria-hidden>
      <div className="site-phone-top">
        <TextAlignStart />
        {!kitsun && (
          <>
            <b>
              IGseek <ChevronDown />
            </b>
            <AudioLines />
            {index === 1 && <EllipsisVertical />}
          </>
        )}
      </div>
      {index === 0 ? (
        <>
          <div className="site-phone-home">
            <div>
              <svg viewBox="0 0 280 80" fill="none" stroke="currentColor" strokeWidth=".45">
                {[0, 1, 2, 3].map((n) => (
                  <path
                    key={n}
                    d={`M0 21 C36 -11 60 ${132 - n * 4} 98 56 S120 48 140 39 S163 58 186 17 S241 ${94 - n * 3} 280 61`}
                  />
                ))}
              </svg>
              <IgseekMark />
            </div>
            <b>{start}</b>
            <span>
              <ListChecks />
              {t("New chat")}
              <ChevronRight />
            </span>
          </div>
          <div className="site-phone-tools">
            <FolderClosed />
            {t("Projects")}
            <CodeXml />
            Engine
            <GitBranch />
            GitHub
            <Image />
          </div>
        </>
      ) : kitsun ? (
        <div className="site-phone-kit">
          <img src="/kitsun/kitsun-sand.png" alt="" />
          <b>Kitsun</b>
          <small>IGseek　/　Kitsun</small>
          <strong>{start}</strong>
          <p>{descriptions[1]}</p>
          <span>
            <ChevronRight />
            {t("Assistant")}
          </span>
          <span>
            <PanelTop />
            {t("Chat")} · {t("Plans")}
          </span>
        </div>
      ) : (
        <div className="site-phone-reply">
          <span>{features}</span>
          <strong>IGseek AI</strong>
          {descriptions.map((d, i) => (
            <p key={i}>
              <b>{["Chat", "Kitsun", "Engine"][i]}</b> · {d}
            </p>
          ))}
          <div>
            <Maximize2 />
            <Copy />
            <Volume2 />
            <RefreshCw />
            <EllipsisVertical />
          </div>
          <div>
            <SlidersHorizontal />
            {t("Settings")}
          </div>
        </div>
      )}
      <div className="site-phone-ask">
        {kitsun && <span>{ask} Kitsun</span>}
        <div>
          <Plus />
          {kitsun ? (
            <>
              <Paperclip />
              Instinct · Low
              <ChevronDown />
            </>
          ) : (
            ask + " IGseek"
          )}
          <Mic />
        </div>
      </div>
    </div>
  );
}

export function Overview({ demo }: { demo: () => void }) {
  const s = useSiteText();
  const names = [
    s("Главная", "Home", "Inicio", "Accueil", "الرئيسية"),
    s("Ответ в чате", "Chat reply", "Respuesta del chat", "Réponse du chat", "الرد في الدردشة"),
    s("Ассистент Kitsun", "Kitsun assistant", "Asistente Kitsun", "Assistant Kitsun", "مساعد Kitsun"),
  ];
  return (
    <section className="site-overview">
      <h1>
        {s(
          "Обзор интерфейса",
          "Interface overview",
          "Vista de la interfaz",
          "Aperçu de l’interface",
          "نظرة على الواجهة",
        )}
      </h1>
      <p>
        {s(
          "От первого вопроса до плана на неделю.",
          "From your first question to a weekly plan.",
          "De la primera pregunta al plan semanal.",
          "De la première question au planning de la semaine.",
          "من أول سؤال إلى خطة الأسبوع.",
        )}
      </p>
      <div className="site-grid">
        {names.map((name, i) => (
          <article key={name}>
            <h2>
              {i === 1 ? (
                <button onClick={demo}>{name}</button>
              ) : (
                <Link to="/app" search={{ tab: i === 2 ? "assistant" : "chat" }}>
                  {name}
                </Link>
              )}
            </h2>
            <Phone index={i} />
          </article>
        ))}
      </div>
    </section>
  );
}
