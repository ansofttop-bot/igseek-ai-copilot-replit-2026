import { memo, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { avatarPose, useAvatarMotion } from "./assistant-avatar-motion";
import "./assistant-avatar-motion.css";

export type FoxActivityState =
  | "idle"
  | "listening"
  | "thinking"
  | "terminal"
  | "files"
  | "browser"
  | "search"
  | "workspace"
  | "subagent"
  | "speaking"
  | "success"
  | "error";

// Caption is the one accessible source of status; motion is decorative.
// "speaking" is the existing name for a real text delta, not speech playback.
const LABELS: Record<Exclude<FoxActivityState, "idle">, readonly string[]> = {
  listening: ["Listening…", "Слушаю…", "Escuchando…", "Écoute…", "جارٍ الاستماع…"],
  thinking: ["Processing request…", "Обрабатываю запрос…", "Procesando solicitud…", "Traitement de la demande…", "جارٍ معالجة الطلب…"],
  terminal: ["Using terminal…", "Работаю с терминалом…", "Usando el terminal…", "Utilisation du terminal…", "جارٍ استخدام الطرفية…"],
  files: ["Working with files…", "Работаю с файлами…", "Procesando archivos…", "Traitement des fichiers…", "جارٍ التعامل مع الملفات…"],
  browser: ["Using browser…", "Работаю в браузере…", "Usando el navegador…", "Utilisation du navigateur…", "جارٍ استخدام المتصفح…"],
  search: ["Searching…", "Ищу…", "Buscando…", "Recherche…", "جارٍ البحث…"],
  workspace: ["Using workspace tools…", "Работаю с инструментами…", "Usando herramientas…", "Utilisation des outils…", "جارٍ استخدام الأدوات…"],
  subagent: ["Running subagent…", "Работает субагент…", "Ejecutando subagente…", "Sous-agent en cours…", "الوكيل الفرعي يعمل…"],
  speaking: ["Writing reply…", "Пишу ответ…", "Escribiendo respuesta…", "Rédaction de la réponse…", "جارٍ كتابة الرد…"],
  success: ["Reply ready", "Ответ готов", "Respuesta lista", "Réponse prête", "الرد جاهز"],
  error: ["Needs attention", "Требуется проверка", "Requiere atención", "À vérifier", "بحاجة إلى مراجعة"],
};
const langIndex: Record<string, number> = { en: 0, ru: 1, es: 2, fr: 3, ar: 4 };

export interface FoxThemeVisuals {
  isDark: boolean;
  videoFilter: string;
}

function parseCssColorToRgb(raw: string): [number, number, number] | null {
  const value = String(raw || "").trim();
  if (!value || value === "transparent" || value === "none") return null;
  const hexMatch = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const h = hexMatch[1];
    if (h.length === 3) {
      return [
        parseInt(h[0] + h[0], 16),
        parseInt(h[1] + h[1], 16),
        parseInt(h[2] + h[2], 16),
      ];
    }
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }
  const rgbMatch = value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgbMatch) {
    return [
      Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1])))),
      Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2])))),
      Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3])))),
    ];
  }
  return null;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }
  return [h, s, l];
}

function computeRelativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Computes exact fox video polarity (dark vs light) and CSS color filter so the
 * original IGseek fox adapts cleanly to ALL built-in themes, all accent presets,
 * and ANY arbitrary custom #RRGGBB theme color without opaque bounding boxes.
 */
export function detectFoxThemeVisuals(): FoxThemeVisuals {
  if (typeof document === "undefined") {
    return { isDark: true, videoFilter: "none" };
  }
  const root = document.documentElement;
  const styles = window.getComputedStyle(root);

  let isDark = true;
  const bgRaw =
    styles.getPropertyValue("--seek-bg").trim() ||
    styles.getPropertyValue("--ig-window-bg").trim() ||
    styles.backgroundColor ||
    (document.body ? window.getComputedStyle(document.body).backgroundColor : "");
  const bgRgb = parseCssColorToRgb(bgRaw);
  if (bgRgb) {
    isDark = computeRelativeLuminance(bgRgb) < 0.42;
  } else if (root.classList.contains("light")) {
    isDark = false;
  } else if (root.classList.contains("dark")) {
    isDark = true;
  } else if (window.matchMedia) {
    isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  }

  const brandRaw =
    styles.getPropertyValue("--brand").trim() ||
    styles.getPropertyValue("--primary").trim();
  const accentId = root.dataset.accent || "default";
  const brandRgb = parseCssColorToRgb(brandRaw);

  if (!brandRgb) {
    return { isDark, videoFilter: "none" };
  }

  const [h, s, l] = rgbToHsl(brandRgb[0], brandRgb[1], brandRgb[2]);
  if (accentId === "default" && isDark) {
    return { isDark, videoFilter: "none" };
  }

  if (s < 0.12 || accentId === "black" || (accentId === "default" && !isDark)) {
    if (isDark) {
      return {
        isDark,
        videoFilter: "grayscale(1) brightness(1.85) contrast(1.15)",
      };
    }
    return {
      isDark,
      videoFilter: "grayscale(1) contrast(3.2) brightness(1.06)",
    };
  }

  const hueShift = Math.round(((h - 356 + 540) % 360) - 180);
  const satFactor = Math.max(0.65, Math.min(1.5, s / 0.82));

  if (isDark) {
    const briFactor = Math.max(0.88, Math.min(1.28, 0.78 + l * 0.58));
    return {
      isDark,
      videoFilter: `hue-rotate(${hueShift}deg) saturate(${satFactor.toFixed(2)}) brightness(${briFactor.toFixed(2)})`,
    };
  }

  const lightSat = Math.max(0.75, Math.min(1.6, satFactor * 1.05));
  return {
    isDark,
    videoFilter: `hue-rotate(${hueShift}deg) saturate(${lightSat.toFixed(2)})`,
  };
}

const OPEN_TASKS: Record<string, string> = {
  ru: "Открыть меню ассистента",
  en: "Open Assistant menu",
  es: "Abrir el menú del asistente",
  fr: "Ouvrir le menu de l’assistant",
  ar: "فتح قائمة المساعد",
};

// Use the original ring-free rendered fox, not a reconstruction. The idle
// PNG is a lossless extraction of frame 0 from its exact original MP4, since
// some video compositors never present a decoded but never-played frame.
const AssistantFoxPortrait = memo(function AssistantFoxPortrait({
  theme, motion, state,
}: {theme: FoxThemeVisuals; motion: boolean; state: FoxActivityState}) {
  const prefix = theme.isDark ? "/fox/fox-" : "/fox/fox-light-";
  const src = prefix + "ear-blink.mp4";
  const originalPoster = "/fox/fox-logo.png";
  const still = prefix + "ear-blink-still.png";
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [failedStill, setFailedStill] = useState<string | null>(null);
  const fallback = motion && failedStill !== still ? still : originalPoster;
  const playing = motion && failedSrc !== src &&
    state !== "idle" && state !== "success" && state !== "error";

  const portrait = (painted: boolean) => <img src={fallback} className="ig-fox-video"
    style={{filter:theme.videoFilter, visibility:painted ? "hidden" : "visible"}}
    alt="" aria-hidden="true" onError={() => setFailedStill(still)} />;
  if (!playing) return portrait(false);
  return <OriginalFoxClip key={src + ":" + state} src={src} poster={fallback}
    filter={theme.videoFilter} onFailure={() => setFailedSrc(src)} portrait={portrait} />;
});

/** One finite video for a real state. Never overlay an unpresented frame
 * with the still; if blocked or unsupported the original still stays shown. */
function OriginalFoxClip({src, poster, filter, portrait, onFailure}: {
  src: string; poster: string; filter: string;
  portrait: (painted: boolean) => ReactNode; onFailure: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [painted, setPainted] = useState(false);
  useLayoutEffect(() => {
    const video = ref.current;
    if (!video) return;
    let mounted = true;
    let frame: number | undefined;
    if (video.requestVideoFrameCallback) {
      frame = video.requestVideoFrameCallback(() => {
        if (mounted && !video.paused && !video.ended) setPainted(true);
      });
    }
    if (document.visibilityState === "visible")
      void video.play().catch(() => { /* preserve the original still */ });
    return () => {
      mounted = false;
      if (frame !== undefined) video.cancelVideoFrameCallback?.(frame);
      video.pause();
    };
  }, []);
  return <>
    {portrait(painted)}
    <video ref={ref} src={src} poster={poster} className="ig-fox-video ig-fox-avatar-clip"
      style={{filter, opacity:painted ? 1 : 0}}
      muted playsInline preload="auto" aria-hidden="true" tabIndex={-1}
      onTimeUpdate={event => {
        const video = event.currentTarget;
        // Legacy media engines do not expose requestVideoFrameCallback.
        if (!video.requestVideoFrameCallback && !video.paused && video.currentTime > 0)
          setPainted(true);
      }}
      onEnded={() => setPainted(false)}
      onError={onFailure} />
  </>;
}

export const AssistantFoxMascot = memo(function AssistantFoxMascot({
  state = "idle",
  detail,
  lang = "ru",
  isPro = false,
  isUltra = false,
  onOpenTasks,
}: {
  state?: FoxActivityState;
  detail?: string;
  lang?: string;
  isPro?: boolean;
  isUltra?: boolean;
  onOpenTasks?: () => void;
}) {
  const {ref, motion} = useAvatarMotion();
  const [themeVisuals, setThemeVisuals] = useState<FoxThemeVisuals>(() => detectFoxThemeVisuals());
  useEffect(() => {
    const syncTheme = () => {
      const next = detectFoxThemeVisuals();
      setThemeVisuals((prev) =>
        prev.isDark === next.isDark && prev.videoFilter === next.videoFilter ? prev : next,
      );
    };
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme", "data-accent"],
    });
    if (document.body) {
      obs.observe(document.body, { attributes: true, attributeFilter: ["class", "style"] });
    }
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener?.("change", syncTheme);
    window.addEventListener("igseek:theme-change", syncTheme);
    window.addEventListener("igseek:accent-change", syncTheme);
    window.addEventListener("storage", syncTheme);
    return () => {
      obs.disconnect();
      mq?.removeEventListener?.("change", syncTheme);
      window.removeEventListener("igseek:theme-change", syncTheme);
      window.removeEventListener("igseek:accent-change", syncTheme);
      window.removeEventListener("storage", syncTheme);
    };
  }, []);

  const pose = avatarPose(state);
  const label = state === "idle" ? "" : detail || LABELS[state][langIndex[lang] ?? 0];
  const tasksLabel = OPEN_TASKS[lang] || OPEN_TASKS.en;
  function openTasks(event: MouseEvent<HTMLButtonElement>) {
    // Don't delay a menu action for an animation. Safari needs an explicit
    // return-focus target for pointer activation.
    event.currentTarget.focus({ preventScroll: true });
    onOpenTasks?.();
  }
  const avatar = <span className="ig-fox-orb-wrap ig-fox-video-orb">
    <span className="ig-fox-motion" data-ig-avatar="" aria-hidden="true"
      data-avatar-state={motion ? pose : "idle"} data-ig-avatar-pose={motion ? pose : "idle"}>
      <AssistantFoxPortrait theme={themeVisuals} motion={motion} state={state} />
    </span>
  </span>;

  return (
    <div
      ref={ref}
      className="ig-fox-stage"
      data-fox-state={state}
      data-ig-fox-surface=""
      data-fox-theme={themeVisuals.isDark ? "dark" : "light"}
      data-motion={motion ? "on" : "off"}
    >
      {onOpenTasks ? (
        <button
          type="button"
          className="ig-fox-trigger"
          data-fox-task-trigger
          aria-label={tasksLabel}
          aria-haspopup="dialog"
          title={tasksLabel}
          onClick={openTasks}
        >
          {avatar}
        </button>
      ) : avatar}

      <div className="ig-fox-caption">
        <div className="sr-only">
          <span>IGseek Assistant</span>
          {isUltra ? (
            <span className="ig-fox-tier-tag">Ultra</span>
          ) : (
            isPro && <span className="ig-fox-tier-tag">Pro</span>
          )}
        </div>
        <span role="status" aria-atomic="true" className={state === "idle" ? "sr-only" : "ig-fox-status"} title={label}>
          {label}
        </span>
      </div>
    </div>
  );
});
