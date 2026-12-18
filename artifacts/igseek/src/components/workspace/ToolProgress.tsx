import { memo, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { CheckCircle2, CircleAlert, Clock, Lightbulb, Square, X } from "lucide-react";
import { useLang, useT, type LangCode } from "@/lib/i18n";
import type { ToolActivity, ToolName } from "@/lib/tool-activity";
import {
  detectFoxThemeVisuals,
  type FoxThemeVisuals,
} from "@/components/assistant/AssistantFoxMascot";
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
  running: ["Running", "Выполняется", "En curso", "En cours", "قيد التنفيذ"],
  complete: ["Done", "Выполнено", "Completado", "Terminé", "اكتمل"],
  cancelled: ["Stopped", "Остановлено", "Detenido", "Interrompu", "توقف"],
  failed: ["Failed", "Ошибка", "Error", "Échec", "تعذّر التنفيذ"],
};

/**
 * Miniature theme-adaptive IGseek Fox with real tail-wagging animation.
 * Shown ONLY while the assistant is actively executing a real tool/task (not simple chat greetings).
 */
const MiniWaggingFox = memo(function MiniWaggingFox() {
  const [visuals, setVisuals] = useState<FoxThemeVisuals>(() => detectFoxThemeVisuals());
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const src = visuals.isDark ? "/fox/fox-tail-wag.mp4" : "/fox/fox-light-tail-wag.mp4";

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

  useEffect(() => {
    setFailed(false);
    const el = videoRef.current;
    if (!el) return;
    el.load();
    const p = el.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  }, [src]);

  return (
    <span
      className="ig-mini-fox"
      data-fox-theme={visuals.isDark ? "dark" : "light"}
      aria-hidden="true"
    >
      {!failed ? (
        <video
          ref={videoRef}
          key={src}
          src={src}
          poster="/fox/fox-logo.png"
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          className="ig-mini-fox-media"
          style={{ filter: visuals.videoFilter }}
          onError={() => setFailed(true)}
        />
      ) : (
        <img
          src="/fox/fox-logo.png"
          alt=""
          className="ig-mini-fox-media"
          style={{ filter: visuals.videoFilter }}
        />
      )}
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

function formatCompletedHeadline(
  items: ToolActivity[] | undefined,
  language: number,
  isRu: boolean,
): string {
  if (!items || items.length === 0) {
    return isRu ? "Обдумывание завершено" : "Thinking complete";
  }
  const last = items.at(-1)!;
  if (items.length === 1) {
    if (last.tool === "debian_terminal") {
      const cmd = last.detail ? last.detail.slice(0, 34) : "";
      return isRu
        ? cmd
          ? `Выполнена команда ${cmd} в терминале`
          : "Выполнена команда в терминале"
        : cmd
          ? `Ran ${cmd} in terminal`
          : "Ran terminal command";
    }
    return last.detail
      ? `${names[last.tool][language]} · ${last.detail.slice(0, 36)}`
      : names[last.tool][language];
  }
  return isRu
    ? `Выполнено действий: ${items.length}`
    : `Completed ${items.length} actions`;
}

function formatRunningHeadline(
  active: ToolActivity | undefined,
  last: ToolActivity | undefined,
  language: number,
  isRu: boolean,
  reasoning: boolean,
): string {
  const focus = active ?? last;
  if (focus) {
    if (focus.tool === "debian_terminal") {
      return isRu ? "Выполняется команда в терминале" : "Running terminal command";
    }
    return names[focus.tool][language];
  }
  if (reasoning) {
    return isRu ? "Обдумывание" : "Thinking";
  }
  return isRu ? "Выполняется" : "Working";
}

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
  const [elapsedSec, setElapsedSec] = useState(0);
  const startedAtRef = useRef<number | null>(null);

  const hasItems = Boolean(items && items.length > 0);
  const active = streaming ? items?.find((item) => item.state === "running") : undefined;
  const last = items?.at(-1);
  const live = Boolean(active || (streaming && waiting));
  const hasRealTask = hasItems;

  // Live ticking seconds counter while active (like "Выполняется · 4 с" in video)
  useEffect(() => {
    if (live) {
      if (startedAtRef.current === null) {
        startedAtRef.current = Date.now();
        setElapsedSec(1);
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

  const finalState =
    stopped || last?.state === "running"
      ? "cancelled"
      : items?.some((item) => item.state === "failed")
        ? "failed"
        : "complete";

  const stepPreview = active ?? last;

  return (
    <div className="ig-exec-wrap">
      {live ? (
        <div className="ig-exec-live-block" role="status" aria-atomic="true">
          <button
            type="button"
            className="ig-exec-trigger is-live"
            onClick={() => setSummaryOpen(true)}
          >
            {hasRealTask ? (
              <MiniWaggingFox />
            ) : (
              <span className="ig-exec-orb" aria-hidden="true" />
            )}
            <span className="ig-exec-label is-shimmer">
              {formatRunningHeadline(active, last, language, isRu, reasoning)}
            </span>
            {elapsedSec > 0 && (
              <span className="ig-exec-timer">· {secSuffix}</span>
            )}
          </button>

          {stepPreview && (
            <button
              type="button"
              className="ig-exec-step-row"
              data-state={stepPreview.state}
              onClick={() => setSummaryOpen(true)}
            >
              <ActivityGlyph kind={stepPreview.tool} active={stepPreview.state === "running"} />
              <span className="ig-exec-step-text">
                {names[stepPreview.tool][language]}
                {stepPreview.detail ? (
                  <code className="ig-exec-step-code"> · {stepPreview.detail}</code>
                ) : null}
              </span>
            </button>
          )}
        </div>
      ) : hasItems ? (
        <button
          type="button"
          className="ig-exec-trigger is-done"
          onClick={() => setSummaryOpen(true)}
        >
          {finalState === "failed" ? (
            <CircleAlert className="ig-exec-done-ico is-err" size={16} strokeWidth={1.7} />
          ) : finalState === "cancelled" ? (
            <Square className="ig-exec-done-ico" size={14} strokeWidth={1.7} />
          ) : (
            <CheckCircle2 className="ig-exec-done-ico" size={16} strokeWidth={1.7} />
          )}
          <span className="ig-exec-label">
            {formatCompletedHeadline(items, language, isRu)}
          </span>
          {elapsedSec > 0 && (
            <span className="ig-exec-timer">· {secSuffix}</span>
          )}
        </button>
      ) : stopped ? (
        <div className="ig-activity-stopped">{statusLabels.cancelled[language]}</div>
      ) : null}

      {/* Video-style Summary Bottom Sheet */}
      <Dialog.Root open={summaryOpen} onOpenChange={setSummaryOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="ig-summary-overlay" />
          <Dialog.Content className="ig-summary-sheet" aria-describedby={undefined}>
            <div className="ig-summary-head">
              <Dialog.Title className="ig-summary-title">Summary</Dialog.Title>
              <Dialog.Close className="ig-summary-close" aria-label={t("Close")}>
                <X size={18} strokeWidth={1.7} />
              </Dialog.Close>
            </div>

            <div className="ig-summary-body">
              <div className="ig-summary-meta-row">
                {live ? (
                  hasRealTask ? (
                    <MiniWaggingFox />
                  ) : (
                    <Clock size={16} strokeWidth={1.6} className="ig-summary-meta-ico" />
                  )
                ) : (
                  <Lightbulb size={16} strokeWidth={1.6} className="ig-summary-meta-ico" />
                )}
                <span className="ig-summary-meta-text">
                  {live
                    ? isRu
                      ? "Выполняется задача…"
                      : "Running task…"
                    : isRu
                      ? "Обдумывание завершено"
                      : "Thinking complete"}
                </span>
                {elapsedSec > 0 && (
                  <span className="ig-summary-meta-time">{secSuffix}</span>
                )}
              </div>

              {items && items.length > 0 && (
                <ol className="ig-summary-list" aria-label={t("Tools")}>
                  {items.map((item) => {
                    const st = !streaming && item.state === "running" ? "cancelled" : item.state;
                    return (
                      <li key={item.id} className="ig-summary-item" data-state={st}>
                        <span className="ig-summary-item-ico">
                          <ActivityGlyph kind={item.tool} active={st === "running"} />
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
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
});
