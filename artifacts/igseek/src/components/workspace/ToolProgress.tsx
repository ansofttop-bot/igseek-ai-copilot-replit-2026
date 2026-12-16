import { memo } from "react";
import { Check, ChevronDown, CircleAlert, Square } from "lucide-react";
import { useLang, useT, type LangCode } from "@/lib/i18n";
import type { ToolActivity, ToolName } from "@/lib/tool-activity";
import { ActivityGlyph } from "./ActivityGlyph";
import "@/styles/activity.css";

const languageIndex: Record<LangCode, number> = { en: 0, ru: 1, es: 2, fr: 3, ar: 4 };
const names = {
  thinking: ["Thinking", "Обдумывание", "Razonando", "Réflexion", "التفكير"],
  reasoning: ["Deep reasoning", "Глубокий анализ", "Análisis profundo", "Analyse approfondie", "تحليل معمّق"],
  create_artifact: [
    "File creation",
    "Создание файла",
    "Creación de archivo",
    "Création du fichier",
    "إنشاء ملف",
  ],
  generate_image: [
    "Image generation",
    "Создание изображения",
    "Generación de imagen",
    "Création d’image",
    "إنشاء صورة",
  ],
  edit_image: [
    "Image editing",
    "Обработка изображения",
    "Edición de imagen",
    "Retouche d’image",
    "تعديل الصورة",
  ],
  web_search: ["Web search", "Поиск в интернете", "Búsqueda en Internet", "Recherche web", "بحث على الويب"],
  find_web_image: [
    "Photo search",
    "Поиск фотографий",
    "Búsqueda de fotos",
    "Recherche de photos",
    "البحث عن صور",
  ],
  manage_calendar_event: [
    "Calendar proposal",
    "Карточка события",
    "Propuesta de evento",
    "Proposition d’évènement",
    "اقتراح موعد",
  ],
  manage_google_task: [
    "Task proposal",
    "Карточка задачи",
    "Propuesta de tarea",
    "Proposition de tâche",
    "اقتراح مهمة",
  ],
  manage_gmail: [
    "Email preparation",
    "Подготовка письма",
    "Preparación del correo",
    "Préparation du courriel",
    "إعداد البريد",
  ],
  send_push_notification: [
    "Reminder setup",
    "Подготовка напоминания",
    "Preparación del aviso",
    "Préparation du rappel",
    "إعداد تذكير",
  ],
  search_and_read_library: [
    "Library search",
    "Поиск в библиотеке",
    "Búsqueda en biblioteca",
    "Recherche en bibliothèque",
    "البحث في المكتبة",
  ],
  translate_file_with_deepseek: [
    "File translation",
    "Перевод документа",
    "Traducción del archivo",
    "Traduction du document",
    "ترجمة المستند",
  ],
  search_and_read_memory: [
    "Memory search",
    "Поиск в памяти",
    "Búsqueda en memoria",
    "Recherche en mémoire",
    "البحث في الذاكرة",
  ],
  manage_memory: ["Memory", "Память", "Memoria", "Mémoire", "الذاكرة"],
  refuse_unsupported_request: [
    "Capability check",
    "Проверка возможностей",
    "Comprobación de funciones",
    "Vérification des fonctions",
    "التحقق من الإمكانات",
  ],
  suggest_tab_transition: [
    "Workspace suggestion",
    "Подбор раздела",
    "Sugerencia de sección",
    "Suggestion de section",
    "اقتراح قسم",
  ],
  council: ["AI Council", "Совет ИИ", "Consejo de IA", "Conseil IA", "مجلس الذكاء الاصطناعي"],
  skill: [
    "Skill selection",
    "Подключение навыка",
    "Selección de habilidad",
    "Sélection de compétence",
    "اختيار مهارة",
  ],
  spawn_subagent: [
    "Subagent",
    "Субагент",
    "Subagente",
    "Sous-agent",
    "وكيل فرعي",
  ],
  debian_terminal: [
    "Debian terminal",
    "Терминал Debian",
    "Terminal Debian",
    "Terminal Debian",
    "طرفية ديبيان",
  ],
  debian_files: [
    "Debian files",
    "Файлы Debian",
    "Archivos Debian",
    "Fichiers Debian",
    "ملفات ديبيان",
  ],
  debian_browser: [
    "Agent browser",
    "Браузер агента",
    "Navegador del agente",
    "Navigateur de l’agent",
    "متصفح الوكيل",
  ],
} satisfies Record<ToolName | "thinking" | "reasoning", string[]>;

const statusLabels = {
  running: ["Working", "В работе", "En curso", "En cours", "قيد التنفيذ"],
  complete: ["Complete", "Готово", "Completado", "Terminé", "اكتمل"],
  cancelled: ["Stopped", "Остановлено", "Detenido", "Interrompu", "توقف"],
  failed: ["Failed", "Не удалось выполнить", "Error", "Échec", "تعذّر التنفيذ"],
};

type Props = {
  items?: ToolActivity[];
  waiting: boolean;
  reasoning: boolean;
  streaming: boolean;
  stopped?: boolean;
};

export const ToolProgress = memo(function ToolProgress({
  items,
  waiting,
  reasoning,
  streaming,
  stopped,
}: Props) {
  const language = languageIndex[useLang()];
  const t = useT();
  const active = streaming ? items?.find((item) => item.state === "running") : undefined;
  const kind = active?.tool ?? (reasoning ? "reasoning" : "thinking");
  const live = Boolean(active || (streaming && waiting));
  const last = items?.at(-1);
  if (live) {
    return (
      <div
        role="status"
        aria-atomic="true"
        className="ig-activity-live"
        data-running="true"
        data-tool={kind}
        key={active?.id ?? kind}
      >
        <ActivityGlyph kind={kind} />
        <span>{names[kind][language]}</span>
        {active?.detail ? <small className="ig-activity-detail">{active.detail}</small> : null}
      </div>
    );
  }
  if (!last || !items)
    return stopped ? <div className="ig-activity-stopped">{statusLabels.cancelled[language]}</div> : null;
  const state = stopped || last.state === "running" ? "cancelled"
    : items.some((item) => item.state === "failed") ? "failed" : last.state;
  const Icon = state === "failed" ? CircleAlert : state === "cancelled" ? Square : Check;
  return (
    <details className="ig-activity-history">
      <summary>
        <ActivityGlyph kind={last.tool} active={false} />
        <span>{items.length > 1 ? t("Tools") : names[last.tool][language]}</span>
        {items.length > 1 ? <small>{items.length}</small> : null}
        <Icon size={14} aria-label={statusLabels[state][language]} />
        <ChevronDown aria-hidden="true" size={14} />
      </summary>
      <ol aria-label={t("Tools")}>
        {items.map((item) => (
          <li key={item.id}>
            <ActivityGlyph kind={item.tool} active={false} />
            <span>
              {names[item.tool][language]}
              {item.detail ? <code className="ig-activity-detail-code"> · {item.detail}</code> : null}
            </span>
            <small>{statusLabels[item.state === "running" ? "cancelled" : item.state][language]}</small>
          </li>
        ))}
      </ol>
    </details>
  );
});
