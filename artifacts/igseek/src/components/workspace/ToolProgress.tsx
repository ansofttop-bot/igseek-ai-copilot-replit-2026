import { memo, useEffect, useId, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CheckCircle2, CircleAlert, CircleHelp, ChevronRight, Lightbulb, Square, X } from "lucide-react";
import { useLang, useT, type LangCode } from "@/lib/i18n";
import type { ToolActivity, ToolName } from "@/lib/tool-activity";
import {
  detectFoxThemeVisuals,
  type FoxThemeVisuals,
} from "@/components/assistant/AssistantFoxMascot";
import { ToolMotionIcon, type ToolMotionStatus } from "@/components/ToolMotionIcon";
import "@/styles/activity.css";

const languageIndex: Record<LangCode, number> = { en: 0, ru: 1, es: 2, fr: 3, ar: 4 };
const names = {
  thinking: ["Thinking", "Обдумывание", "Razonando", "Réflexion", "التفكير"],
  reasoning: ["Deep reasoning", "Глубокий анализ", "Análisis profundo", "Analyse approfondie", "تحليل معمّق"],
  share_workspace_file: ["Attaching file", "Прикрепление файла", "Adjuntando archivo", "Ajout du fichier", "إرفاق الملف"],
  share_workspace_zip: ["Attaching ZIP", "Прикрепление ZIP", "Adjuntando ZIP", "Ajout du ZIP", "إرفاق ZIP"],
  create_vector_animation: ["Animating vectors", "Создание векторной анимации", "Animación vectorial", "Animation vectorielle", "رسوم متجهة"],
  create_learning_quiz: ["Preparing quiz", "Подготовка теста", "Preparando prueba", "Création du quiz", "إعداد الاختبار"],
  edit_document: ["Editing document", "Редактирование работы", "Edición del documento", "Révision du document", "تحرير المستند"],
  audit_document: ["Reviewing document", "Аудит документа", "Revisión del documento", "Audit du document", "مراجعة المستند"],
  create_microtool: ["Building mini-tool", "Создание микроинструмента", "Creando herramienta", "Création de l’outil", "إنشاء أداة"],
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
  deep_research: ["Deep Research", "Глубокое исследование", "Investigación profunda", "Recherche approfondie", "بحث معمق"],
  analyze_data: ["Data analysis", "Анализ данных", "Análisis de datos", "Analyse des données", "تحليل البيانات"],
  engine_infer_json_type: ["TypeScript type", "Тип TypeScript", "Tipo TypeScript", "Type TypeScript", "نوع TypeScript"],
  engine_check_contrast: ["Text contrast", "Контраст текста", "Contraste de texto", "Contraste du texte", "تباين النص"],
  convert_units: ["Unit conversion", "Перевод единиц", "Conversión de unidades", "Conversion des unités", "تحويل الوحدات"],
  optimize_schedule: ["Schedule optimization", "Расчёт расписания", "Optimización del horario", "Optimisation du planning", "تحسين الجدول الزمني"],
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
  get_my_profile: ["Your profile", "Ваш профиль", "Tu perfil", "Votre profil", "ملفك الشخصي"],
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
export function toolActivityTitle(tool:ToolName,lang:LangCode){return names[tool][languageIndex[lang]];}

const detailsTitles = ["Tool activity", "Действия инструментов", "Actividad de herramientas", "Activité des outils", "نشاط الأدوات"];
const replyPending = ["Preparing reply", "Готовлю ответ", "Preparando respuesta", "Préparation de la réponse", "جارٍ إعداد الرد"];
const statusLabels = {
  running: ["Running", "Выполняется", "En curso", "En cours", "قيد التنفيذ"],
  complete: ["Done", "Выполнено", "Completado", "Terminé", "اكتمل"],
  cancelled: ["Stopped", "Остановлено", "Detenido", "Interrompu", "توقف"],
  failed: ["Failed", "Ошибка", "Error", "Échec", "تعذّر التنفيذ"],
  unconfirmed: ["Unconfirmed", "Не подтверждено", "Sin confirmar", "Non confirmé", "غير مؤكد"],
};

const unconfirmedNotes = [
  "No final result was received for unconfirmed actions. Check the result before repeating an action.",
  "Для неподтверждённых действий итог не получен. Проверьте результат перед повтором действия.",
  "No se recibió un resultado final de las acciones sin confirmar. Comprueba el resultado antes de repetir una acción.",
  "Aucun résultat final n’a été reçu pour les actions non confirmées. Vérifiez le résultat avant de répéter une action.",
  "لم تصل نتيجة نهائية للإجراءات غير المؤكدة. تحقق من النتيجة قبل تكرار أي إجراء.",
];
const receiptNotes = [
  "These statuses describe tool execution, not verification of the answer’s accuracy.",
  "Статусы показывают выполнение инструментов, а не проверку достоверности ответа.",
  "Estos estados describen la ejecución de herramientas, no la verificación de la exactitud de la respuesta.",
  "Ces états décrivent l’exécution des outils, pas la vérification de l’exactitude de la réponse.",
  "توضح هذه الحالات تنفيذ الأدوات، وليس التحقق من دقة الإجابة.",
];
type DisplayState = keyof typeof statusLabels;
// Keep the receipt and its glyph on exactly the same state. A stored item can
// still say "running" after a reload; it is not evidence that a tool is active.
const glyphState = {
  running: "running",
  complete: "success",
  failed: "error",
  cancelled: "cancelled",
  unconfirmed: "unconfirmed",
} satisfies Record<DisplayState, ToolMotionStatus>;
function activityState(item: ToolActivity, streaming: boolean, stopped?: boolean): DisplayState {
  if (item.state === "failed" && item.unconfirmed === true) return "unconfirmed";
  if (item.state === "running" && (stopped || !streaming)) return stopped ? "cancelled" : "unconfirmed";
  return item.state;
}

// Receipts are shared with regular Chat and modal sheets. Only the Assistant
// header is a moving character; its small activity/status mark stays static.
const MiniFox = memo(function MiniFox() {
  const [visuals, setVisuals] = useState<FoxThemeVisuals>(() => detectFoxThemeVisuals());
  const still = visuals.isDark ? "/fox/fox-ear-blink-still.png" : "/fox/fox-light-ear-blink-still.png";

  useEffect(() => {
    const sync = () => {
      const next = detectFoxThemeVisuals();
      setVisuals((prev) =>
        prev.isDark === next.isDark && prev.videoFilter === next.videoFilter ? prev : next,
      );
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme", "data-accent"],
    });
    window.addEventListener("igseek:theme-change", sync);
    window.addEventListener("igseek:accent-change", sync);
    return () => {
      obs.disconnect();
      window.removeEventListener("igseek:theme-change", sync);
      window.removeEventListener("igseek:accent-change", sync);
    };
  }, []);

  return (
    <span
      className="ig-mini-fox"
      data-fox-theme={visuals.isDark ? "dark" : "light"}
      aria-hidden="true"
    >
      <img src={still} alt="" draggable={false} className="ig-mini-fox-media" style={{filter:visuals.videoFilter}} />
    </span>
  );
});

type Props = {
  items?: ToolActivity[];
  waiting: boolean;
  reasoning: boolean;
  streaming: boolean;
  stopped?: boolean;
};

// Keep execution details in the sheet. In particular a command is never
// needed in a completed chat headline (and may include a private filename).
const compactCopy = {
  complete: ["Actions completed", "Действия выполнены", "Acciones completadas", "Actions terminées", "اكتملت الإجراءات"],
  failed: ["Actions failed", "Не удалось выполнить действия", "Las acciones fallaron", "Les actions ont échoué", "تعذّر تنفيذ الإجراءات"],
  partial: ["Some actions failed", "Не все действия удалось выполнить", "Algunas acciones fallaron", "Certaines actions ont échoué", "تعذّر تنفيذ بعض الإجراءات"],
  unconfirmed: ["Some results are unconfirmed", "Есть неподтверждённые результаты", "Hay resultados sin confirmar", "Certains résultats restent à confirmer", "هناك نتائج غير مؤكدة"],
  cancelled: ["Actions stopped", "Выполнение остановлено", "Acciones detenidas", "Exécution interrompue", "أُوقف التنفيذ"],
};
const liveIssue = ["Earlier action failed", "Предыдущее действие не удалось", "Una acción anterior falló", "Une action précédente a échoué", "تعذّر تنفيذ إجراء سابق"];

export const ToolProgress = memo(function ToolProgress({
  items,
  waiting,
  reasoning,
  streaming,
  stopped,
}: Props) {
  const lang = useLang();
  const language = languageIndex[lang];
  const isRu = lang === "ru";
  const t = useT();

  const [summaryOpen, setSummaryOpen] = useState(false);
  const dialogId = useId();
  const opener = useRef<HTMLButtonElement | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const dialogControl = {
    "aria-haspopup": "dialog" as const,
    "aria-expanded": summaryOpen,
    "aria-controls": summaryOpen ? dialogId : undefined,
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      opener.current = event.currentTarget;
      setSummaryOpen(true);
    },
  };
  const [elapsedSec, setElapsedSec] = useState(0);
  const startedAtRef = useRef<number | null>(null);

  const hasItems = Boolean(items && items.length > 0);
  const active = streaming && !stopped ? items?.find((item) => item.state === "running") : undefined;
  const last = items?.at(-1);
  const live = Boolean(active || (streaming && !stopped && waiting));

  // Live ticking seconds counter while active (like "Выполняется · 4 с" in video)
  useEffect(() => {
    if (live) {
      if (startedAtRef.current === null) {
        startedAtRef.current = Date.now();
        setElapsedSec(0);
      }
      const timer = window.setInterval(() => {
        if (startedAtRef.current !== null) {
          setElapsedSec(Math.max(1, Math.floor((Date.now() - startedAtRef.current) / 1000)));
        }
      }, 1000);
      return () => window.clearInterval(timer);
    }
    if (!streaming && startedAtRef.current !== null) {
      setElapsedSec(Math.max(1, Math.floor((Date.now() - startedAtRef.current) / 1000)));
    }
    return undefined;
  }, [live, streaming]);

  // Reset timer if a brand-new message starts
  useEffect(() => {
    if (!streaming && !hasItems && !stopped) {
      startedAtRef.current = null;
      setElapsedSec(0);
    }
  }, [streaming, hasItems, stopped]);

  const secSuffix = isRu ? `${elapsedSec} с` : `${elapsedSec}s`;

  // Nothing to show for simple finished greeting with no tools and no stop
  if (!live && !hasItems && !stopped) {
    return null;
  }

  const displayStates = items?.map(item => activityState(item, streaming, stopped)) ?? [];
  const hasUnconfirmed = displayStates.includes("unconfirmed");
  const finalState = displayStates.includes("failed") ? "failed"
    : hasUnconfirmed ? "unconfirmed"
    : stopped || displayStates.includes("cancelled") || displayStates.includes("running") ? "cancelled"
    : "complete";
  const failedCount = displayStates.filter(state => state === "failed").length;
  const singleReceipt = items?.length === 1 && !(stopped && items[0].state === "complete") ? items[0] : undefined;
  const finalHeadline = singleReceipt
    ? `${names[singleReceipt.tool][language]} · ${statusLabels[finalState][language]}`
    : compactCopy[finalState === "failed" && failedCount < displayStates.length ? "partial" : finalState][language];
  const runningHeadline = active ? names[active.tool][language]
    : last ? replyPending[language] : reasoning ? names.thinking[language] : statusLabels.running[language];
  // These are activity receipts, not proof of answer accuracy. The detail
  // sheet retains each distinct outcome rather than flattening mixed results.
  const tally = (["failed", "unconfirmed", "cancelled", "running", "complete"] as const)
    .map(state => ({ state, count: displayStates.filter(value => value === state).length }))
    .filter(({count}) => count > 0)
    .map(({state, count}) => `${statusLabels[state][language]}: ${count}`).join(" · ");

  const liveContent = live && <>
    {active
      ? <ToolMotionIcon key={active.id} tool={active.tool} status="running" size={24} />
      : <MiniFox />}
    <span className="ig-exec-copy" role="status" aria-atomic="true">
      <span className={active ? "ig-exec-label" : "ig-exec-label is-shimmer"}>{runningHeadline}</span>
      {active && <span className="sr-only">{statusLabels.running[language]}</span>}
      {failedCount > 0 && <span className="ig-exec-notice">{liveIssue[language]}</span>}
    </span>
    {elapsedSec > 0 && <span aria-hidden="true" className="ig-exec-timer">· {secSuffix}</span>}
    {hasItems && <ChevronRight className="ig-exec-chevron" size={14} aria-hidden="true" />}
  </>;

  return (
    <div className="ig-exec-wrap" ref={wrap}>
      {live ? (
        <div className="ig-exec-live-block">
          {hasItems
            ? <button type="button" className="ig-exec-trigger is-live" {...dialogControl}>{liveContent}</button>
            : <div className="ig-exec-trigger is-live">{liveContent}</div>}
        </div>
      ) : hasItems ? (
        <button
          type="button"
          className="ig-exec-trigger is-done"
          data-state={finalState}
          {...dialogControl}
        >
          {singleReceipt ? (
            <ToolMotionIcon tool={singleReceipt.tool} status={glyphState[finalState]} size={24} />
          ) : finalState === "failed" ? (
            <CircleAlert className="ig-exec-done-ico is-err" size={16} strokeWidth={1.7} />
          ) : finalState === "unconfirmed" ? (
            <CircleHelp className="ig-exec-done-ico" size={16} strokeWidth={1.7} />
          ) : finalState === "cancelled" ? (
            <Square className="ig-exec-done-ico" size={14} strokeWidth={1.7} />
          ) : (
            <CheckCircle2 className="ig-exec-done-ico" size={16} strokeWidth={1.7} />
          )}
          <span className="ig-exec-label">
            {finalHeadline}
          </span>
          <ChevronRight className="ig-exec-chevron" size={14} aria-hidden="true" />
        </button>
      ) : stopped ? (
        <div className="ig-activity-stopped">{statusLabels.cancelled[language]}</div>
      ) : null}

      {/* Video-style Summary Bottom Sheet */}
      <Dialog.Root open={summaryOpen} onOpenChange={setSummaryOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="ig-summary-overlay" />
          <Dialog.Content id={dialogId} className="ig-summary-sheet" aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              // The live step can be replaced by a final receipt while this is open.
              const target = opener.current?.isConnected ? opener.current : wrap.current?.querySelector<HTMLButtonElement>("button.ig-exec-trigger");
              if (target) { event.preventDefault(); target.focus({ preventScroll: true }); }
            }}>
            <div className="ig-summary-head">
              <Dialog.Title className="ig-summary-title">{detailsTitles[language]}</Dialog.Title>
              <Dialog.Close className="ig-summary-close" aria-label={t("Close")}>
                <X size={18} strokeWidth={1.7} />
              </Dialog.Close>
            </div>

            <div className="ig-summary-body">
              <div className="ig-summary-meta-row">
                <Lightbulb size={16} strokeWidth={1.6} className="ig-summary-meta-ico" aria-hidden="true" />
                <span className="ig-summary-meta-text" role="status" aria-atomic="true">
                  {items && items.length > 1 ? tally : live ? runningHeadline : finalHeadline}
                </span>
                {elapsedSec > 0 && (
                  <span className="ig-summary-meta-time" aria-hidden="true">{secSuffix}</span>
                )}
              </div>

              {items && items.length > 0 && (
                <ol className="ig-summary-list" aria-label={t("Tools")}>
                  {items.map((item) => {
                    const st = activityState(item, streaming, stopped);
                    return (
                      <li key={item.id} className="ig-summary-item" data-state={st}>
                        <span className="ig-summary-item-ico">
                          <ToolMotionIcon tool={item.tool} status={glyphState[st]} size={20} />
                        </span>
                        <div className="ig-summary-item-main">
                          <div className="ig-summary-item-name">
                            {names[item.tool][language]}
                          </div>
                          {item.detail && (
                            <code className="ig-summary-item-code">{item.detail}</code>
                          )}
                        </div>
                        <span className="ig-summary-item-status">
                          {statusLabels[st][language]}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
              {hasItems && (
                <div className="ig-summary-notes">
                  {hasUnconfirmed && <p role="note">{unconfirmedNotes[language]}</p>}
                  <p>{receiptNotes[language]}</p>
                </div>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
});
