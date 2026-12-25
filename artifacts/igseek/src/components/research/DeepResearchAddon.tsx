import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isUserProStatus } from "@/lib/prompt-limits";

import { researchNotebook, RESEARCH_ENABLED as STORAGE_KEY, type Notebook } from "@/lib/research-notebook";
import { ResearchEvidencePanel } from "./ResearchEvidencePanel";

const EVENT="igseek:research-notebook";
type Session=Notebook & {scope:string};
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

// Called exclusively by the ordinary Chat composer; other modes and requests are untouched.
export async function startDeepResearch(init:RequestInit,topic:string,isRu:boolean,scope:string) {
  const base=JSON.parse(String(init.body));
  if(base.userAttachments?.length || /<!--IGFILE:|!\[[^\]]*\]\(data:/i.test(topic))
    throw Error(isRu?"Исследование пока работает только с текстовым вопросом.":"Research currently supports a text question only.");
  if(!isUserProStatus() && readDailyUsage()>=FREE_DAILY_LIMIT){
    window.dispatchEvent(new CustomEvent(EVENT,{detail:{limit:true,scope}}));
    throw Error(isRu?"Дневной лимит исследований исчерпан.":"Daily research limit reached.");
  }
  if(!isUserProStatus())incrementDailyUsage();
  const headers=new Headers(init.headers);headers.set("x-igseek-internal-research","1");
  return researchNotebook({topic,isRu,signal:init.signal || new AbortController().signal,
    request:(stage,content)=>fetch("/api/chat",{method:"POST",headers,signal:init.signal,
      body:JSON.stringify({workspace:"chat",researchStage:stage,model:stage==="report"?base.model:"f1",
        ...(stage==="report"?{reasoning:true,reasoningEffort:base.reasoningEffort,ultraModel:base.ultraModel}:{}),
        messages:[{role:"user",content}]})}),
    publish:data=>window.dispatchEvent(new CustomEvent(EVENT,{detail:{...data,scope}}))});
}

export function DeepResearchAddon({scope}:{scope:string}) {
  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("igseek:research-change", { detail: enabled }));
  }, [enabled]);

  const [usedToday, setUsedToday] = useState<number>(() => readDailyUsage());
  const [limitNotice, setLimitNotice] = useState<boolean>(false);
  const [latest,setSession] = useState<Session|null>(null);
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const [collapsed,setCollapsed]=useState(false);
  const [elapsedSec,setElapsedSec]=useState(0);
  const session=latest?.scope===scope?latest:null;
  const active=Boolean(session && ["plan","search","report"].includes(session.phase));
  useEffect(()=>{
    setSession(prev=>prev?.scope===scope?prev:null);
    setCollapsed(false);
  },[scope]);
  useEffect(()=>{
    function receive(event:Event){
      const next=(event as CustomEvent<Session & {limit?:boolean}>).detail;
      if(!next||next.scope!==scopeRef.current)return;
      setUsedToday(readDailyUsage());
      if(next.limit){setLimitNotice(true);setEnabled(false);try{window.localStorage.setItem(STORAGE_KEY,"0");}catch{}return;}
      if(next.phase==="plan"){setCollapsed(false);setLimitNotice(false);}
      setSession(prev=>prev && prev.startedAt>next.startedAt?prev:next);
    }
    window.addEventListener(EVENT,receive);
    return ()=>window.removeEventListener(EVENT,receive);
  },[]);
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

  useEffect(()=>{
    if(!session)return;
    const tick=()=>setElapsedSec(Math.max(0,Math.floor((Date.now()-session.startedAt)/1000)));
    tick();if(!active)return;
    const timer=window.setInterval(tick,1000);return ()=>window.clearInterval(timer);
  },[session?.startedAt,active]);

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
              aria-label={isRu ? "Закрыть" : "Close"}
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
          role="region"
          aria-label={isRu?"Глубокое исследование":"Deep Research"}
        >
          {active && (
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-primary/15">
              <div className="ig-dr-scanbar h-full w-2/5 rounded-full bg-gradient-to-r from-transparent via-primary to-transparent" />
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                {active && (
                  <span className="ig-dr-orbit pointer-events-none absolute inset-0 rounded-xl border border-dashed border-primary/50" />
                )}
                <TelescopeIcon size={16} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <span>
                    {active
                      ? isRu
                        ? "Глубокое исследование"
                        : "Deep Research"
                      : session.phase === "cancelled" ? (isRu ? "Исследование отменено" : "Research cancelled") : session.phase === "error"
                        ? isRu
                          ? "Ошибка исследования"
                          : "Research error"
                        : isRu
                          ? "Исследование завершено"
                          : "Research complete"}
                  </span>
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {elapsedSec}s
                  </span>
                </div>
                <p className="truncate text-[11px] text-muted-foreground">{session.topic}</p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-expanded={!collapsed}
                onClick={() => setCollapsed(v=>!v)}
                className="rounded-lg px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                {collapsed ? (isRu ? "Показать" : "Show") : (isRu ? "Свернуть" : "Collapse")}
              </button>
              {!active && (
                <button
                  type="button"
                  onClick={() => setSession(null)}
                  className="rounded-lg px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
                  aria-label={isRu ? "Закрыть" : "Close"}
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {!collapsed && <div className="mt-2 border-t border-border/60 pt-2">
            <ResearchEvidencePanel isRu={isRu} topic={session.topic} phase={session.phase}
              rounds={session.rounds} sources={session.sources} />
            {session.phase==="done" && <p className="mt-1 text-[11px] text-muted-foreground">{isRu?"Выводы отчёта сформулировала модель. Сверяйте ссылки с найденными источниками.":"The report is model-written. Compare its citations with the sources returned above."}</p>}
            {active && <p className="mt-1 text-[11px] text-muted-foreground">{isRu?"До окончания исследования оставьте чат открытым.":"Keep this chat open until the research finishes."}</p>}
          </div>}
        </div>
      )}
    </>
  );
}
