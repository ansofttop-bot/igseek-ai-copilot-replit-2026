import { memo } from "react";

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
  workspace: "Проверяю почту и задачи…",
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
  workspace: "Checking Workspace…",
  subagent: "Running subagent…",
  speaking: "Responding…",
  success: "Done",
  error: "Needs attention",
};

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
  const happyEyes = state === "success";
  const focusedEyes = state === "thinking" || state === "terminal";

  return (
    <div
      className={`ig-fox-stage ${compact ? "is-compact" : ""}`}
      data-fox-state={state}
      aria-live="polite"
    >
      <div className="ig-fox-orb-wrap">
        {/* Ambient Dot-inspired reactive halo */}
        <span className="ig-fox-aura" aria-hidden="true" />
        <span className="ig-fox-ring" aria-hidden="true" />
        {(state === "thinking" || state === "terminal" || state === "browser" || state === "search") && (
          <span className="ig-fox-orbit-dot" aria-hidden="true" />
        )}

        {/* Minimalist animated IGseek Brand Fox SVG */}
        <svg
          className="ig-fox-svg"
          viewBox="0 0 80 80"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label="IGseek Assistant Fox"
        >
          <defs>
            <linearGradient id="igFoxFur" x1="16" y1="12" x2="64" y2="68" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FF7A2F" />
              <stop offset="55%" stopColor="#F2541B" />
              <stop offset="100%" stopColor="#D93B16" />
            </linearGradient>
            <linearGradient id="igFoxCheek" x1="20" y1="42" x2="60" y2="66" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFF7F0" />
              <stop offset="100%" stopColor="#FFE4CF" />
            </linearGradient>
          </defs>

          <g className="ig-fox-head-group">
            {/* Left Ear */}
            <g className="ig-fox-ear-left">
              <path
                d="M17 36L13 13.5C12.7 11.7 14.7 10.5 16.2 11.6L32 23.5L17 36Z"
                fill="url(#igFoxFur)"
              />
              <path
                d="M18.5 30.5L16.3 17.5L26.5 25L18.5 30.5Z"
                fill="#FFD6B8"
                opacity="0.88"
              />
            </g>

            {/* Right Ear */}
            <g className="ig-fox-ear-right">
              <path
                d="M63 36L67 13.5C67.3 11.7 65.3 10.5 63.8 11.6L48 23.5L63 36Z"
                fill="url(#igFoxFur)"
              />
              <path
                d="M61.5 30.5L63.7 17.5L53.5 25L61.5 30.5Z"
                fill="#FFD6B8"
                opacity="0.88"
              />
            </g>

            {/* Head silhouette */}
            <path
              d="M15 39.5C15 27.5 26 21 40 21C54 21 65 27.5 65 39.5C65 52.5 52 63.5 40 65.5C28 63.5 15 52.5 15 39.5Z"
              fill="url(#igFoxFur)"
            />

            {/* Cream cheeks / muzzle */}
            <path
              d="M16.5 43.5C22.5 43 29.5 46.5 34.5 52.5L40 57.5L45.5 52.5C50.5 46.5 57.5 43 63.5 43.5C61.5 54 50.5 63.2 40 65.2C29.5 63.2 18.5 54 16.5 43.5Z"
              fill="url(#igFoxCheek)"
            />

            {/* Forehead tuft */}
            <path
              d="M36 22.5L40 27.5L44 22.5"
              stroke="#FFB27D"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.7"
            />

            {/* Eyes */}
            <g className="ig-fox-eyes">
              {happyEyes ? (
                <>
                  <path d="M25.5 41.5C27 38.5 31 38.5 32.5 41.5" stroke="#1E1B18" strokeWidth="2.6" strokeLinecap="round" />
                  <path d="M47.5 41.5C49 38.5 53 38.5 54.5 41.5" stroke="#1E1B18" strokeWidth="2.6" strokeLinecap="round" />
                </>
              ) : (
                <>
                  <ellipse
                    cx="29"
                    cy="40.5"
                    rx={focusedEyes ? "3.2" : "3.4"}
                    ry={focusedEyes ? "2.6" : "3.6"}
                    fill="#1E1B18"
                  />
                  <ellipse
                    cx="51"
                    cy="40.5"
                    rx={focusedEyes ? "3.2" : "3.4"}
                    ry={focusedEyes ? "2.6" : "3.6"}
                    fill="#1E1B18"
                  />
                  <circle cx="30.2" cy="39.3" r="1.15" fill="#FFFFFF" />
                  <circle cx="52.2" cy="39.3" r="1.15" fill="#FFFFFF" />
                </>
              )}
            </g>

            {/* Nose */}
            <path
              d="M36.5 50.5C36.5 49.4 37.4 48.8 40 48.8C42.6 48.8 43.5 49.4 43.5 50.5C43.5 52 41.6 54 40 54C38.4 54 36.5 52 36.5 50.5Z"
              fill="#1E1B18"
            />

            {/* Subtle smile */}
            <path
              d="M36.8 55.8C37.8 57 39.1 57.3 40 56.4C40.9 57.3 42.2 57 43.2 55.8"
              stroke="#5A3320"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.85"
            />
          </g>
        </svg>
      </div>

      <div className="ig-fox-caption">
        <span className="ig-fox-name">
          IGseek Assistant
          {isPro && <span className="ig-fox-pro-pill">PRO</span>}
        </span>
        <span className="ig-fox-status">{label}</span>
      </div>
    </div>
  );
});
