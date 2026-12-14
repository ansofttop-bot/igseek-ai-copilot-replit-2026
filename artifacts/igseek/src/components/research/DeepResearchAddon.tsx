import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isUserProStatus } from "@/lib/prompt-limits";

interface ResearchStep {
  id: string;
  label: string;
  query?: string;
  status: "pending" | "active" | "done";
}

interface ResearchSession {
  active: boolean;
  finished: boolean;
  collapsed: boolean;
  topic: string;
  phase: "plan" | "search" | "verify" | "report" | "done" | "error";
  steps: ResearchStep[];
  sources: Array<{ domain: string; url: string }>;
  startedAt: number;
  elapsedSec: number;
}

const STORAGE_KEY = "igseek:deep_research_enabled";
const USAGE_KEY = "igseek:deep_research_daily_usage_v1";
const FREE_DAILY_LIMIT = 3;

function getTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function readDailyUsage(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(USAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { day?: string; count?: number };
    if (parsed?.day !== getTodayKey()) return 0;
    return typeof parsed.count === "number" && parsed.count >= 0 ? parsed.count : 0;
  } catch {
    return 0;
  }
}

function incrementDailyUsage(): number {
  const next = readDailyUsage() + 1;
  try {
    window.localStorage.setItem(USAGE_KEY, JSON.stringify({ day: getTodayKey(), count: next }));
  } catch {
    // ignore
  }
  return next;
}

/** Custom Telescope SVG icon (not a magnifying glass). */
function TelescopeIcon({ size = 16, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="m10.065 12.493-6.18 1.318a.934.934 0 0 1-1.108-.702l-.537-2.15a1.07 1.07 0 0 1 .691-1.265l13.504-4.44" />
      <path d="m13.56 11.747 4.332-.924" />
      <path d="m16 21-3.105-6.21" />
      <path d="M16.485 5.94a2 2 0 0 1 1.455-2.425l1.09-.272a1 1 0 0 1 1.212.727l1.515 6.06a1 1 0 0 1-.727 1.213l-1.09.272a2 2 0 0 1-2.425-1.455z" />
      <path d="m6.158 8.633 1.114 4.456" />
      <path d="m8 21 3.105-6.21" />
      <circle cx="12" cy="13" r="2" />
    </svg>
  );
}

/** Extract plain assistant text from IGseek's SSE /api/chat response. */
async function readChatSseText(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload);
        if (typeof parsed === "string") {
          text += parsed;
        } else if (typeof parsed?.content === "string") {
          text += parsed.content;
        } else if (typeof parsed?.delta === "string") {
          text += parsed.delta;
        } else if (typeof parsed?.text === "string") {
          text += parsed.text;
        } else if (typeof parsed?.choices?.[0]?.delta?.content === "string") {
          text += parsed.choices[0].delta.content;
        }
      } catch {
        // Non-JSON data chunk
      }
    }
  }
  return text.trim();
}

function extractUrls(text: string): Array<{ domain: string; url: string }> {
  const found: Array<{ domain: string; url: string }> = [];
  const seen = new Set<string>();
  const matches = text.match(/https?:\/\/[^\s)\]>\"'`]+/g) || [];
  for (const raw of matches) {
    const url = raw.replace(/[.,;:!?]+$/, "");
    try {
      const host = new URL(url).hostname.replace(/^www\./, "");
      if (!host || seen.has(url)) continue;
      seen.add(url);
      found.push({ domain: host, url });
      if (found.length >= 12) break;
    } catch {
      // ignore invalid url
    }
  }
  return found;
}

function parsePlannedQueries(planText: string, fallbackTopic: string): string[] {
  const lines = planText
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s\-*•\d.)]+/, "").replace(/^["'`]+|["'`]+$/g, "").trim())
    .filter((l) => l.length >= 6 && l.length <= 160 && !l.startsWith("#"));
  const unique: string[] = [];
  for (const l of lines) {
    if (!unique.some((u) => u.toLowerCase() === l.toLowerCase())) {
      unique.push(l);
    }
    if (unique.length >= 3) break;
  }
  if (unique.length === 0) {
    return [
      `${fallbackTopic} overview key facts`,
      `${fallbackTopic} comparison pros cons latest`,
      `${fallbackTopic} data statistics sources`,
    ];
  }
  return unique;
}

export function DeepResearchAddon() {
  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("igseek:research-change", { detail: enabled }));
  }, [enabled]);

  const [usedToday, setUsedToday] = useState<number>(() => readDailyUsage());
  const [limitNotice, setLimitNotice] = useState<boolean>(false);
  const [session, setSession] = useState<ResearchSession | null>(null);
  const [menuHost, setMenuHost] = useState<HTMLElement | null>(null);

  const isPro = isUserProStatus();
  const remaining = Math.max(0, FREE_DAILY_LIMIT - usedToday);

  const toggleEnabled = () => {
    if (!enabled && !isUserProStatus() && readDailyUsage() >= FREE_DAILY_LIMIT) {
      setLimitNotice(true);
      return;
    }
    setLimitNotice(false);
    setEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Timer for live elapsed seconds while research is running
  useEffect(() => {
    if (!session || !session.active || session.finished) return;
    const id = window.setInterval(() => {
      setSession((prev) =>
        prev && prev.active && !prev.finished
          ? { ...prev, elapsedSec: Math.max(0, Math.floor((Date.now() - prev.startedAt) / 1000)) }
          : prev,
      );
    }, 500);
    return () => window.clearInterval(id);
  }, [session?.active, session?.finished]);

  // 1. Ensure active-chat composer ALSO uses a clean "+" button (not a messy inline strip)
  // 2. Mount Deep Research button cleanly INSIDE the "+" popover menu (.apk-tools-menu-content)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const upgradeComposers = () => {
      const detailsList = document.querySelectorAll<HTMLDetailsElement>(
        ".igseek-chat-composer details.apk-tools-details, .fx-composer details.apk-tools-details",
      );

      for (const details of detailsList) {
        if (!details.querySelector(":scope > summary")) {
          const summary = document.createElement("summary");
          summary.setAttribute("aria-label", "Инструменты");
          summary.setAttribute("title", "Инструменты");
          summary.setAttribute("data-igseek-plus-summary", "1");
          summary.innerHTML =
            '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>';
          details.prepend(summary);

          if (!details.getAttribute("data-igseek-collapsed-init")) {
            details.removeAttribute("open");
            details.setAttribute("data-igseek-collapsed-init", "1");
          }
        }
      }

      const menuContent = document.querySelector<HTMLElement>(
        "[data-research-menu], .igseek-chat-composer .apk-tools-menu-content, .fx-composer .apk-tools-menu-content",
      );
      setMenuHost((prev) => (prev === menuContent ? prev : menuContent));
    };

    upgradeComposers();
    const observer = new MutationObserver(() => upgradeComposers());
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  // Intercept POST /api/chat when Deep Research mode is enabled
  useEffect(() => {
    if (typeof window === "undefined") return;
    const originalFetch = window.fetch.bind(window);

    const wrappedFetch: typeof window.fetch = async (input, init) => {
      const urlStr = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();

      if (
        !enabledRef.current ||
        method !== "POST" ||
        !urlStr.includes("/api/chat") ||
        (init?.headers && new Headers(init.headers).get("x-igseek-internal-research") === "1")
      ) {
        return originalFetch(input, init);
      }

      // Enforce daily limit: 3/day on Free, unlimited on Pro
      if (!isUserProStatus()) {
        const currentUsed = readDailyUsage();
        if (currentUsed >= FREE_DAILY_LIMIT) {
          setUsedToday(currentUsed);
          setLimitNotice(true);
          setEnabled(false);
          try {
            window.localStorage.setItem(STORAGE_KEY, "0");
          } catch {
            // ignore
          }
          return originalFetch(input, init);
        }
        const updatedCount = incrementDailyUsage();
        setUsedToday(updatedCount);
      }

      let bodyObj: Record<string, any> | null = null;
      try {
        if (typeof init?.body === "string") {
          bodyObj = JSON.parse(init.body);
        }
      } catch {
        bodyObj = null;
      }

      if (!bodyObj || !Array.isArray(bodyObj.messages) || bodyObj.messages.length === 0) {
        return originalFetch(input, init);
      }

      const lastUserMsg = [...bodyObj.messages].reverse().find((m: any) => m?.role === "user");
      const topic = String(lastUserMsg?.content || "").trim().slice(0, 600);
      if (!topic) {
        return originalFetch(input, init);
      }

      const baseHeaders = new Headers(init?.headers || {});
      baseHeaders.set("x-igseek-internal-research", "1");
      if (!baseHeaders.has("content-type")) {
        baseHeaders.set("content-type", "application/json");
      }

      const startedAt = Date.now();
      setSession({
        active: true,
        finished: false,
        collapsed: false,
        topic: topic.slice(0, 120),
        phase: "plan",
        steps: [
          { id: "plan", label: "Формирую план исследования", status: "active" },
          { id: "search", label: "Многошаговый поиск по источникам", status: "pending" },
          { id: "verify", label: "Сверка фактов и пробелов", status: "pending" },
          { id: "report", label: "Сборка подробного отчёта", status: "pending" },
        ],
        sources: [],
        startedAt,
        elapsedSec: 0,
      });

      try {
        // Stage 1: Planning 3 distinct search sub-queries
        const planRes = await originalFetch(urlStr, {
          method: "POST",
          headers: baseHeaders,
          signal: init?.signal,
          body: JSON.stringify({
            ...bodyObj,
            model: "f1",
            reasoning: false,
            webSearch: false,
            councilMode: false,
            messages: [
              {
                role: "user",
                content:
                  `Break this research question into 3 concise, distinct web search queries (one per line, no numbering, no extra text):\n\n${topic}`,
              },
            ],
          }),
        });
        const planText = planRes.ok ? await readChatSseText(planRes) : "";
        const subQueries = parsePlannedQueries(planText, topic.slice(0, 80));

        setSession((prev) =>
          prev
            ? {
                ...prev,
                phase: "search",
                steps: [
                  { id: "plan", label: "План исследования готов", status: "done" },
                  ...subQueries.map((q, idx) => ({
                    id: `q_${idx}`,
                    label: `Поиск ${idx + 1}`,
                    query: q,
                    status: "active" as const,
                  })),
                  { id: "verify", label: "Сверка фактов и пробелов", status: "pending" },
                  { id: "report", label: "Сборка подробного отчёта", status: "pending" },
                ],
              }
            : prev,
        );

        // Stage 2: Parallel web-search rounds
        const collectedFindings: string[] = [];
        const collectedSources: Array<{ domain: string; url: string }> = [];

        await Promise.all(
          subQueries.map(async (q, idx) => {
            try {
              const r = await originalFetch(urlStr, {
                method: "POST",
                headers: baseHeaders,
                signal: init?.signal,
                body: JSON.stringify({
                  ...bodyObj,
                  model: "f1",
                  reasoning: false,
                  webSearch: true,
                  councilMode: false,
                  messages: [
                    {
                      role: "user",
                      content:
                        `Use web search to investigate: "${q}". Return concise factual findings with exact figures, dates, and full source URLs.`,
                    },
                  ],
                }),
              });
              const finding = r.ok ? await readChatSseText(r) : "";
              if (finding) {
                collectedFindings.push(`### Sub-query ${idx + 1}: ${q}\n${finding.slice(0, 3500)}`);
                const urls = extractUrls(finding);
                for (const u of urls) {
                  if (!collectedSources.some((s) => s.url === u.url)) {
                    collectedSources.push(u);
                  }
                }
              }
            } catch {
              // continue with remaining queries
            } finally {
              setSession((prev) =>
                prev
                  ? {
                      ...prev,
                      sources: [...collectedSources].slice(0, 12),
                      steps: prev.steps.map((s) => (s.id === `q_${idx}` ? { ...s, status: "done" } : s)),
                    }
                  : prev,
              );
            }
          }),
        );

        // Stage 3: Cross-check & transition to final report synthesis
        setSession((prev) =>
          prev
            ? {
                ...prev,
                phase: "report",
                steps: prev.steps.map((s) =>
                  s.id === "verify"
                    ? { ...s, status: "done" }
                    : s.id === "report"
                      ? { ...s, status: "active" }
                      : s,
                ),
              }
            : prev,
        );

        const dossier = collectedFindings.join("\n\n");
        const enhancedMessages = [
          ...bodyObj.messages.slice(0, -1),
          {
            role: "user",
            content:
              `${topic}\n\n` +
              `[IGseek Deep Research Dossier — multi-round web findings]\n` +
              `${dossier || "Perform a thorough web-grounded analysis."}\n\n` +
              `Instructions: Cross-check the findings above, note any gaps or conflicts, and write a comprehensive, well-structured research report in the user's language with clear headings, comparisons where helpful, and clickable Markdown links to the primary sources.`,
          },
        ];

        const finalRes = await originalFetch(urlStr, {
          ...init,
          headers: baseHeaders,
          body: JSON.stringify({
            ...bodyObj,
            webSearch: true,
            reasoning: true,
            messages: enhancedMessages,
          }),
        });

        setSession((prev) =>
          prev
            ? {
                ...prev,
                active: false,
                finished: true,
                phase: "done",
                elapsedSec: Math.max(1, Math.floor((Date.now() - startedAt) / 1000)),
                steps: prev.steps.map((s) => ({ ...s, status: "done" })),
              }
            : prev,
        );

        return finalRes;
      } catch (err) {
        setSession((prev) =>
          prev ? { ...prev, active: false, finished: true, phase: "error" } : prev,
        );
        throw err;
      }
    };

    window.fetch = wrappedFetch;
    return () => {
      window.fetch = originalFetch;
    };
  }, []);

  const [uiLang, setUiLang] = useState<"ru" | "en">(() => {
    if (typeof window === "undefined") return "en";
    try {
      const saved = (window.localStorage.getItem("igseek:lang") || document.documentElement.lang || "en").toLowerCase();
      return saved.startsWith("ru") ? "ru" : "en";
    } catch {
      return "en";
    }
  });

  useEffect(() => {
    const syncLang = () => {
      try {
        const saved = (window.localStorage.getItem("igseek:lang") || document.documentElement.lang || "en").toLowerCase();
        setUiLang(saved.startsWith("ru") ? "ru" : "en");
      } catch {
        // ignore
      }
    };
    window.addEventListener("igseek:lang-change", syncLang);
    window.addEventListener("storage", syncLang);
    return () => {
      window.removeEventListener("igseek:lang-change", syncLang);
      window.removeEventListener("storage", syncLang);
    };
  }, []);

  const isRu = uiLang === "ru";
  const baseResearchName = isRu ? "Исследование" : "Deep Research";
  const onWord = isRu ? "вкл" : "on";
  const researchLabel = isPro
    ? enabled
      ? `${baseResearchName} (${onWord} · ∞)`
      : `${baseResearchName} (∞)`
    : enabled
      ? `${baseResearchName} (${onWord} · ${remaining}/${FREE_DAILY_LIMIT})`
      : `${baseResearchName} (${remaining}/${FREE_DAILY_LIMIT})`;

  return (
    <>
      <style>{`
        @keyframes ig-dr-scan {
          0% { transform: translateX(-120%); }
          100% { transform: translateX(260%); }
        }
        @keyframes ig-dr-orbit {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes ig-dr-enter {
          from { opacity: 0; transform: translateY(14px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .ig-dr-card {
          animation: ig-dr-enter 0.45s cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        .ig-dr-scanbar {
          animation: ig-dr-scan 2.2s ease-in-out infinite;
        }
        .ig-dr-orbit {
          animation: ig-dr-orbit 6s linear infinite;
        }
      `}</style>

      {/* Deep Research toggle cleanly inside the "+" popover menu (never clutters composer bar) */}
      {menuHost &&
        createPortal(
          <button
            type="button"
            onClick={toggleEnabled}
            aria-label={researchLabel}
            aria-pressed={enabled}
            title={
              isPro
                ? isRu
                  ? "Глубокое исследование (Pro — безлимит)"
                  : "Deep Research (Pro — unlimited)"
                : isRu
                  ? `Глубокое исследование: осталось ${remaining} из ${FREE_DAILY_LIMIT} сегодня`
                  : `Deep Research: ${remaining} of ${FREE_DAILY_LIMIT} left today`
            }
            className={`inline-flex items-center transition-colors ${
              enabled ? "text-primary font-semibold" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <TelescopeIcon size={21} className={enabled ? "text-primary" : ""} />{menuHost.hasAttribute("data-research-menu") && researchLabel}
          </button>,
          menuHost,
        )}

      {/* Daily limit reached banner for Free users */}
      {limitNotice && !isPro && (
        <div
          className="ig-dr-card fixed bottom-28 left-1/2 z-40 flex w-[min(92vw,460px)] -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border border-border/80 bg-background/95 p-3.5 shadow-2xl backdrop-blur-xl"
          role="alert"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <TelescopeIcon size={16} />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-foreground">
                Лимит глубокого исследования исчерпан ({FREE_DAILY_LIMIT}/{FREE_DAILY_LIMIT} в день)
              </div>
              <p className="text-[11px] text-muted-foreground">
                На тарифе Pro глубокое исследование доступно без ограничений.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setLimitNotice(false);
                window.dispatchEvent(new CustomEvent("igseek:open-subscription"));
              }}
              className="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:opacity-90"
            >
              Pro
            </button>
            <button
              type="button"
              onClick={() => setLimitNotice(false)}
              className="rounded-lg px-1.5 py-1 text-xs text-muted-foreground hover:bg-accent"
              aria-label="Закрыть"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Animated Deep Research progress card floating cleanly in the chat viewport */}
      {session && (
        <div
          className="ig-dr-card fixed bottom-28 left-1/2 z-40 w-[min(92vw,540px)] -translate-x-1/2 overflow-hidden rounded-2xl border border-border/80 bg-background/90 p-3.5 shadow-2xl backdrop-blur-xl"
          role="status"
          aria-live="polite"
        >
          {session.active && (
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-primary/15">
              <div className="ig-dr-scanbar h-full w-2/5 rounded-full bg-gradient-to-r from-transparent via-primary to-transparent" />
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                {session.active && (
                  <span className="ig-dr-orbit pointer-events-none absolute inset-0 rounded-xl border border-dashed border-primary/50" />
                )}
                <TelescopeIcon size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <span>
                    {session.active
                      ? isRu
                        ? "Глубокое исследование"
                        : "Deep Research"
                      : session.phase === "error"
                        ? isRu
                          ? "Ошибка исследования"
                          : "Research error"
                        : isRu
                          ? "Исследование завершено"
                          : "Research complete"}
                  </span>
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {session.elapsedSec}s
                  </span>
                </div>
                <p className="truncate text-[11px] text-muted-foreground">{session.topic}</p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSession((p) => (p ? { ...p, collapsed: !p.collapsed } : p))}
                className="rounded-lg px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                {session.collapsed ? "Показать" : "Свернуть"}
              </button>
              {!session.active && (
                <button
                  type="button"
                  onClick={() => setSession(null)}
                  className="rounded-lg px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                  aria-label="Закрыть"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {!session.collapsed && (
            <div className="mt-3 space-y-1.5 border-t border-border/60 pt-2.5">
              {session.steps.map((step) => (
                <div key={step.id} className="flex items-start gap-2 text-xs">
                  <span
                    className={`mt-1 h-2 w-2 shrink-0 rounded-full transition-colors ${
                      step.status === "done"
                        ? "bg-emerald-500"
                        : step.status === "active"
                          ? "animate-pulse bg-primary"
                          : "bg-muted-foreground/30"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <span
                      className={
                        step.status === "active"
                          ? "font-medium text-foreground"
                          : step.status === "done"
                            ? "text-muted-foreground"
                            : "text-muted-foreground/60"
                      }
                    >
                      {step.label}
                    </span>
                    {step.query && (
                      <p className="truncate text-[11px] text-muted-foreground/80">«{step.query}»</p>
                    )}
                  </div>
                </div>
              ))}

              {session.sources.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1.5">
                  {session.sources.map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/60 px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                    >
                      <span>{src.domain}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
