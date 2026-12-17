import { memo, useEffect, useRef, useState } from "react";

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

const STATE_LABELS_RU: Record<FoxActivityState, string> = {
  idle: "Готов помочь",
  listening: "Слушаю запрос…",
  thinking: "Анализирую задачу…",
  terminal: "Работаю в терминале Debian…",
  files: "Работаю с файлами Debian…",
  browser: "Открываю страницу в браузере…",
  search: "Ищу актуальную информацию…",
  workspace: "Работаю с Google Workspace…",
  subagent: "Запускаю субагента…",
  speaking: "Формирую ответ…",
  success: "Готово",
  error: "Нужна проверка",
};

const STATE_LABELS_EN: Record<FoxActivityState, string> = {
  idle: "Ready to help",
  listening: "Listening…",
  thinking: "Thinking…",
  terminal: "Running Debian terminal…",
  files: "Managing Debian files…",
  browser: "Browsing the web…",
  search: "Searching the web…",
  workspace: "Working with Google Workspace…",
  subagent: "Running subagent…",
  speaking: "Responding…",
  success: "Done",
  error: "Needs attention",
};

interface FoxThemeVisuals {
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
function detectFoxThemeVisuals(): FoxThemeVisuals {
  if (typeof document === "undefined") {
    return { isDark: true, videoFilter: "none" };
  }
  const root = document.documentElement;
  const styles = window.getComputedStyle(root);

  // 1. Determine true surface darkness from computed background luminance first, then classes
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

  // 2. Read active accent / custom color from --brand (set by applyAccent / custom picker)
  const brandRaw =
    styles.getPropertyValue("--brand").trim() ||
    styles.getPropertyValue("--primary").trim();
  const accentId = root.dataset.accent || "default";
  const brandRgb = parseCssColorToRgb(brandRaw);

  if (!brandRgb) {
    return { isDark, videoFilter: "none" };
  }

  // Signature red (#e52430) on dark theme is the fox's native color — zero distortion
  const [h, s, l] = rgbToHsl(brandRgb[0], brandRgb[1], brandRgb[2]);
  if (accentId === "default" && isDark) {
    return { isDark, videoFilter: "none" };
  }

  // Achromatic / black / white / monochrome themes
  // Important: keep pure black (#000) invariant on dark (for mix-blend-mode: screen)
  // and pure white (#fff) invariant on light (for mix-blend-mode: multiply).
  if (s < 0.12 || accentId === "black" || (accentId === "default" && !isDark)) {
    if (isDark) {
      return {
        isDark,
        videoFilter: "grayscale(1) brightness(1.85) contrast(1.15)",
      };
    }
    // On light mode: pure white stays #fff (invisible under multiply), red fox turns obsidian black
    return {
      isDark,
      videoFilter: "grayscale(1) contrast(3.2) brightness(1.06)",
    };
  }

  // Chromatic presets & arbitrary custom #RRGGBB themes:
  // Native fox logo is vibrant red (hue ~356°, saturation ~0.85).
  const hueShift = Math.round(((h - 356 + 540) % 360) - 180);
  const satFactor = Math.max(0.65, Math.min(1.5, s / 0.82));

  if (isDark) {
    const briFactor = Math.max(0.88, Math.min(1.28, 0.78 + l * 0.58));
    return {
      isDark,
      videoFilter: `hue-rotate(${hueShift}deg) saturate(${satFactor.toFixed(2)}) brightness(${briFactor.toFixed(2)})`,
    };
  }

  // On light mode, never drop brightness below 1.0 so the pure white video backdrop stays #ffffff
  // and disappears completely with mix-blend-mode: multiply.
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

export const AssistantFoxMascot = memo(function AssistantFoxMascot({
  state = "idle",
  detail,
  lang = "ru",
  compact = false,
  isPro = false,
  isUltra = false,
}: {
  state?: FoxActivityState;
  detail?: string;
  lang?: string;
  compact?: boolean;
  isPro?: boolean;
  isUltra?: boolean;
}) {
  const isEn = lang === "en";
  const [themeVisuals, setThemeVisuals] = useState<FoxThemeVisuals>(() => detectFoxThemeVisuals());
  const label = detail || (isEn ? STATE_LABELS_EN[state] : STATE_LABELS_RU[state]);
  const videoSrc = resolveFoxVideoSrc(state, themeVisuals.isDark);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);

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

  useEffect(() => {
    setVideoFailed(false);
    const el = videoRef.current;
    if (!el) return;
    el.load();
    const p = el.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        // Autoplay may be deferred on strict mobile WebViews; poster stays visible
      });
    }
  }, [videoSrc]);

  return (
    <div
      className={`ig-fox-stage ${compact ? "is-compact" : ""}`}
      data-fox-state={state}
      data-fox-theme={themeVisuals.isDark ? "dark" : "light"}
      aria-live="polite"
    >
      <div className="ig-fox-orb-wrap ig-fox-video-orb">
        {!videoFailed ? (
          <video
            ref={videoRef}
            key={videoSrc}
            className="ig-fox-video"
            style={{ filter: themeVisuals.videoFilter }}
            src={videoSrc}
            poster="/fox/fox-logo.png"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            aria-label="IGseek Assistant Fox"
            onError={() => setVideoFailed(true)}
          />
        ) : (
          <img
            src="/fox/fox-logo.png"
            alt="IGseek Assistant Fox"
            className="ig-fox-video"
            style={{ filter: themeVisuals.videoFilter }}
          />
        )}
      </div>

      <div className="ig-fox-caption">
        <span className="ig-fox-name">
          IGseek Assistant
          {isUltra ? (
            <span className="ig-fox-ultra-pill">ULTRA</span>
          ) : (
            isPro && <span className="ig-fox-pro-pill">PRO</span>
          )}
        </span>
        <span className="ig-fox-status" title={label}>
          {label}
        </span>
      </div>
    </div>
  );
});
