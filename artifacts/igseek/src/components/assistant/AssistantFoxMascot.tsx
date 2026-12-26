import { Component, lazy, memo, Suspense, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { AssistantDisplayName } from "./AssistantDisplayName";
import { useAvatarMotion } from "./assistant-avatar-motion";
import { DEFAULT_ASSISTANT_NAME } from "../../lib/assistant-display-name";
import type { KitsunState } from "./kitsun/types";
import "../../styles/assistant-fox-floating.css";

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
  portraitColor: string;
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
    return { isDark: true, videoFilter: "none", portraitColor: "#f7f7f8" };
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
  // Match the visible workspace palette, not the legacy red logo token.
  // Very low-contrast custom accents are moved only as far toward the visible
  // foreground as needed, so the fox never disappears on its background.
  const background = bgRgb ?? (isDark ? [26,26,27] : [255,255,255]) as [number,number,number];
  const foreground = parseCssColorToRgb(styles.getPropertyValue("--ig-ui-text")) ??
    (isDark ? [247,247,248] : [24,24,24]) as [number,number,number];
  const preferred = accentId === "default" ? foreground : brandRgb ?? foreground;
  const contrast = (rgb: [number,number,number]) => {
    const a=computeRelativeLuminance(rgb), b=computeRelativeLuminance(background);
    return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  };
  let rgb = preferred;
  for(let amount=0;contrast(rgb)<3&&amount<1;) {
    amount=Math.min(1,amount+.05);
    rgb=preferred.map((channel,i)=>Math.round(channel+(foreground[i]-channel)*amount)) as [number,number,number];
  }
  const portraitColor = "#" + rgb.map(c=>c.toString(16).padStart(2,"0")).join("");

  if (!brandRgb) {
    return { isDark, videoFilter: "none", portraitColor };
  }

  const [h, s, l] = rgbToHsl(brandRgb[0], brandRgb[1], brandRgb[2]);
  if (accentId === "default" && isDark) {
    return { isDark, videoFilter: "none", portraitColor };
  }

  if (s < 0.12 || accentId === "black" || (accentId === "default" && !isDark)) {
    if (isDark) {
      return {
        isDark, portraitColor,
        videoFilter: "grayscale(1) brightness(1.85) contrast(1.15)",
      };
    }
    return {
      isDark, portraitColor,
      videoFilter: "grayscale(1) contrast(3.2) brightness(1.06)",
    };
  }

  const hueShift = Math.round(((h - 356 + 540) % 360) - 180);
  const satFactor = Math.max(0.65, Math.min(1.5, s / 0.82));

  if (isDark) {
    const briFactor = Math.max(0.88, Math.min(1.28, 0.78 + l * 0.58));
    return {
      isDark, portraitColor,
      videoFilter: `hue-rotate(${hueShift}deg) saturate(${satFactor.toFixed(2)}) brightness(${briFactor.toFixed(2)})`,
    };
  }

  const lightSat = Math.max(0.75, Math.min(1.6, satFactor * 1.05));
  return {
    isDark, portraitColor,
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

// Keep Three and the sculpture outside the ordinary chat's dependency path.
const KitsunAvatar = lazy(() => import("./kitsun/KitsunAvatar"));
const KITSUN_STATE: Record<FoxActivityState, KitsunState> = {
  idle: "idle", listening: "listening", thinking: "thinking", speaking: "speaking",
  terminal: "working", files: "working", browser: "working", workspace: "working", subagent: "working",
  search: "search", success: "success", error: "error",
};

// A failed decorative chunk must never take down the name field, menu or chat.
class PortraitBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, {failed:boolean}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export const AssistantFoxMascot = memo(function AssistantFoxMascot({
  state = "idle",
  detail,
  lang = "ru",
  isPro = false,
  isUltra = false,
  onOpenTasks,
  ownerId,
}: {
  state?: FoxActivityState;
  detail?: string;
  lang?: string;
  isPro?: boolean;
  isUltra?: boolean;
  onOpenTasks?: () => void;
  ownerId?: string | null;
}) {
  const {ref, motion} = useAvatarMotion();
  const [gesture, setGesture] = useState(0);
  const [themeVisuals, setThemeVisuals] = useState<FoxThemeVisuals>(() => detectFoxThemeVisuals());
  useEffect(() => {
    const syncTheme = () => {
      const next = detectFoxThemeVisuals();
      setThemeVisuals((prev) =>
        prev.isDark === next.isDark && prev.videoFilter === next.videoFilter && prev.portraitColor === next.portraitColor ? prev : next,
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

  const theme = themeVisuals.isDark ? "dark" : "light";
  const poster = <img className="ig-kitsun-poster" src={themeVisuals.isDark ? "/kitsun/kitsun-pearl.png" : "/kitsun/kitsun-sand.png"} alt="" draggable={false} />;
  const label = state === "idle" ? "" : detail || LABELS[state][langIndex[lang] ?? 0];
  const tasksLabel = OPEN_TASKS[lang] || OPEN_TASKS.en;
  function openTasks(event: MouseEvent<HTMLButtonElement>) {
    // Don't delay a menu action for an animation. Safari needs an explicit
    // return-focus target for pointer activation.
    event.currentTarget.focus({ preventScroll: true });
    if (motion) setGesture(previous => previous + 1);
    onOpenTasks?.();
  }
  const avatar = <span className="ig-fox-orb-wrap ig-fox-video-orb">
    <span className="ig-kitsun-portrait" data-kitsun-state={KITSUN_STATE[state]} aria-hidden="true">
      <PortraitBoundary fallback={poster}>
        <Suspense fallback={poster}>
          <KitsunAvatar state={KITSUN_STATE[state]} motion={motion} color={themeVisuals.portraitColor} theme={theme} gesture={gesture} />
        </Suspense>
      </PortraitBoundary>
    </span>
  </span>;

  return (
    <div
      ref={ref}
      className="ig-fox-stage"
      data-fox-state={state}
      data-ig-fox-surface=""
      data-fox-theme={themeVisuals.isDark ? "dark" : "light"}
      data-fox-color={themeVisuals.portraitColor}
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
        <div className="ig-fox-caption-pill">
          {ownerId === undefined ? <span className="ig-fox-name">{DEFAULT_ASSISTANT_NAME}</span> : <AssistantDisplayName key={ownerId ?? "guest"} ownerId={ownerId} lang={lang} />}
          <div className="sr-only">
            <span>Assistant</span>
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
    </div>
  );
});
