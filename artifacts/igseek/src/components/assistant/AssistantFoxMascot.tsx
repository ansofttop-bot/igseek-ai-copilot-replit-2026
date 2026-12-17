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

function resolveFoxVideoSrc(state: FoxActivityState): string {
  switch (state) {
    case "listening":
      return "/fox/fox-listening.mp4";
    case "thinking":
      return "/fox/fox-thinking.mp4";
    case "terminal":
    case "files":
    case "workspace":
      return "/fox/fox-working.mp4";
    case "browser":
    case "search":
    case "subagent":
      return "/fox/fox-search.mp4";
    case "speaking":
      return "/fox/fox-speaking.mp4";
    case "success":
      return "/fox/fox-success.mp4";
    case "error":
    case "idle":
    default:
      return "/fox/fox-idle.mp4";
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
  const label = detail || (isEn ? STATE_LABELS_EN[state] : STATE_LABELS_RU[state]);
  const videoSrc = resolveFoxVideoSrc(state);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);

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
      aria-live="polite"
    >
      <div className="ig-fox-orb-wrap ig-fox-video-orb">
        <span className="ig-fox-aura" aria-hidden="true" />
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
