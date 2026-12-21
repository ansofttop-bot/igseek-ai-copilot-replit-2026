import { memo, useEffect, useRef, useState, type MouseEvent } from "react";
import { FoxMedia, useFoxReducedMotion } from "./FoxMedia";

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

const STATE_LABELS_RU: Record<Exclude<FoxActivityState, "idle">, string> = {
  listening: "Слушаю запрос…",
  thinking: "Анализирую задачу…",
  terminal: "Терминал Debian…",
  files: "Файлы Debian…",
  browser: "Открываю страницу…",
  search: "Ищу в сети…",
  workspace: "Google Workspace…",
  subagent: "Запускаю субагента…",
  speaking: "Формирую ответ…",
  success: "Выполнено",
  error: "Требуется проверка",
};

const STATE_LABELS_EN: Record<Exclude<FoxActivityState, "idle">, string> = {
  listening: "Listening…",
  thinking: "Thinking…",
  terminal: "Debian terminal…",
  files: "Debian files…",
  browser: "Browsing…",
  search: "Searching web…",
  workspace: "Google Workspace…",
  subagent: "Running subagent…",
  speaking: "Responding…",
  success: "Done",
  error: "Needs attention",
};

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

function resolveFoxVideoSrc(state: FoxActivityState, isDark: boolean): string {
  const prefix = isDark ? "/fox/fox-" : "/fox/fox-light-";
  switch (state) {
    case "listening":
      return `${prefix}listening.mp4`;
    case "thinking":
      return `${prefix}thinking.mp4`;
    case "terminal":
    case "files":
    case "workspace":
      return `${prefix}working.mp4`;
    case "browser":
    case "search":
    case "subagent":
      return `${prefix}search.mp4`;
    case "speaking":
      return `${prefix}speaking.mp4`;
    case "success":
      return `${prefix}success.mp4`;
    case "error":
    case "idle":
    default:
      return `${prefix}idle.mp4`;
  }
}

const OPEN_TASKS: Record<string, string> = {
  ru: "Открыть задачи",
  en: "Open tasks",
  es: "Abrir tareas",
  fr: "Ouvrir les tâches",
  ar: "فتح المهام",
};

export const AssistantFoxMascot = memo(function AssistantFoxMascot({
  state = "idle",
  detail,
  lang = "ru",
  isPro = false,
  isUltra = false,
  placement = "assistant",
  onOpenTasks,
}: {
  state?: FoxActivityState;
  detail?: string;
  lang?: string;
  isPro?: boolean;
  isUltra?: boolean;
  placement?: "assistant" | "welcome";
  onOpenTasks?: () => void;
}) {
  const isEn = lang === "en";
  const [themeVisuals, setThemeVisuals] = useState<FoxThemeVisuals>(() => detectFoxThemeVisuals());
  const label = state === "idle" ? "" : detail || (isEn ? STATE_LABELS_EN[state] : STATE_LABELS_RU[state]);
  const videoSrc = resolveFoxVideoSrc(state, themeVisuals.isDark);
  const reducedMotion = useFoxReducedMotion();
  const [tapped, setTapped] = useState(false);
  const openTimer = useRef<number | null>(null);
  const reactionSrc = themeVisuals.isDark ? "/fox/fox-tail-wag.mp4" : "/fox/fox-light-tail-wag.mp4";
  const tasksLabel = OPEN_TASKS[lang] || OPEN_TASKS.en;
  function openTasks(event: MouseEvent<HTMLButtonElement>) {
    if (!onOpenTasks || openTimer.current !== null) return;
    // Safari doesn't always focus clicked buttons. Give the dialog a reliable
    // return-focus target without moving the surrounding conversation.
    event.currentTarget.focus({ preventScroll: true });
    if (reducedMotion) {
      onOpenTasks();
      return;
    }
    setTapped(true);
    openTimer.current = window.setTimeout(() => {
      openTimer.current = null;
      setTapped(false);
      onOpenTasks();
    }, 205);
  }

  useEffect(() => () => {
    if (openTimer.current !== null) {
      window.clearTimeout(openTimer.current);
      openTimer.current = null;
    }
  }, []);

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

  return (
    <div
      className="ig-fox-stage"
      data-fox-state={state}
      data-fox-theme={themeVisuals.isDark ? "dark" : "light"}
      data-fox-placement={placement}
    >
      {onOpenTasks ? (
        <button
          type="button"
          className="ig-fox-trigger"
          data-fox-task-trigger
          data-fox-tapped={tapped}
          aria-label={tasksLabel}
          aria-haspopup="dialog"
          title={tasksLabel}
          onClick={openTasks}
        >
          <span className="ig-fox-orb-wrap ig-fox-video-orb">
            <FoxMedia
              src={videoSrc}
              className="ig-fox-video"
              filter={themeVisuals.videoFilter}
              reactionSrc={reactionSrc}
              reactOnTap={tapped && (state === "idle" || state === "success" || state === "error")}
            />
          </span>
        </button>
      ) : (
        <div className="ig-fox-orb-wrap ig-fox-video-orb">
          <FoxMedia src={videoSrc} className="ig-fox-video" filter={themeVisuals.videoFilter} />
        </div>
      )}

      {placement === "assistant" && <div className="ig-fox-caption">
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
      </div>}
    </div>
  );
});
