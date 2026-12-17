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

function detectIsDarkTheme(): boolean {
  if (typeof document === "undefined") return true;
  const root = document.documentElement;
  if (root.classList.contains("dark")) return true;
  if (root.classList.contains("light")) return false;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return true;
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
}: {
  state?: FoxActivityState;
  detail?: string;
  lang?: string;
  compact?: boolean;
  isPro?: boolean;
}) {
  const isEn = lang === "en";
  const [isDark, setIsDark] = useState<boolean>(() => detectIsDarkTheme());
  const label = detail || (isEn ? STATE_LABELS_EN[state] : STATE_LABELS_RU[state]);
  const videoSrc = resolveFoxVideoSrc(state, isDark);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);

  useEffect(() => {
    const syncTheme = () => setIsDark(detectIsDarkTheme());
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener?.("change", syncTheme);
    return () => {
      obs.disconnect();
      mq?.removeEventListener?.("change", syncTheme);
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
      data-fox-theme={isDark ? "dark" : "light"}
      aria-live="polite"
    >
      <div className="ig-fox-orb-wrap ig-fox-video-orb">
        {!videoFailed ? (
          <video
            ref={videoRef}
            key={videoSrc}
            className="ig-fox-video"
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
          />
        )}
      </div>

      <div className="ig-fox-caption">
        <span className="ig-fox-name">
          IGseek Assistant
          {isPro && <span className="ig-fox-pro-pill">PRO</span>}
        </span>
        <span className="ig-fox-status" title={label}>
          {label}
        </span>
      </div>
    </div>
  );
});
