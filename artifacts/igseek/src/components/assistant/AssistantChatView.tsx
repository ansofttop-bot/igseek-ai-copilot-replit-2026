import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Bell,
  Calendar,
  Globe,
  Mail,
  Settings,
  Sparkles,
  Square,
  SquarePen,
  Terminal,
} from "lucide-react";
import { auth } from "@/lib/firebase";
import { firebaseClient as supabase } from "@/lib/firebase-service";
import { getStoredSubscriptionProof } from "@/lib/subscription-client";
import { getWorkspaceAccessToken } from "@/lib/google-workspace-auth";
import { SseDecoder } from "@/lib/sse-decoder";
import { applyActivityFrame, settleActivities, type ToolActivity } from "@/lib/tool-activity";
import { ToolProgress } from "@/components/workspace/ToolProgress";
import { AssistantFoxMascot, type FoxActivityState } from "./AssistantFoxMascot";
import { AssistantPanel } from "./AssistantPanel";
import {
  AssistantWorkspaceCard,
  type WorkspaceActionCardData,
  type WorkspaceServiceKind,
} from "./AssistantWorkspaceCard";
import type { EffortLevel } from "@/components/apk/ApkModelAgentSheet";

type AssistantChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  activities?: ToolActivity[];
  workspaceCards?: WorkspaceActionCardData[];
  stopped?: boolean;
  createdAt: string;
};

function detectWorkspaceSignInIntents(text: string): WorkspaceServiceKind[] {
  const kinds: WorkspaceServiceKind[] = [];
  if (/(почт[ауыеой]|письм[аоеу]|входящ|разобр\w*\s+почт|отсортир\w*\s+(почт|письм)|gmail|inbox|e-?mail)/i.test(text)) {
    kinds.push("gmail");
  }
  if (/(календар|постав\w*\s+дат|назнач\w*\s+встреч|запланир\w*\s+(встреч|событ)|расписани|google\s+calendar|calendar)/i.test(text)) {
    kinds.push("calendar");
  }
  if (/(google\s+tasks|спис\w*\s+(дел|задач)|в\s+задач[аи]|добав\w*\s+задач|созда\w*\s+задач|отмет\w*\s+задач)/i.test(text)) {
    kinds.push("tasks");
  }
  return kinds;
}

type AssistantMode = "chat" | "workspace";

function storageKey(uid: string | null) {
  return `igseek:assistant-chat:v1:${uid || "guest"}`;
}

function readTextDelta(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "string" ? parsed : "";
  } catch {
    return raw;
  }
}

function mapToolToFoxState(tool?: string): FoxActivityState {
  if (!tool) return "thinking";
  if (tool === "spawn_subagent") return "subagent";
  if (tool === "debian_terminal") return "terminal";
  if (tool === "debian_files" || tool === "create_artifact" || tool === "search_and_read_library") return "files";
  if (tool === "debian_browser") return "browser";
  if (tool === "web_search" || tool === "find_web_image") return "search";
  if (
    tool === "manage_gmail" ||
    tool === "manage_calendar_event" ||
    tool === "manage_google_task" ||
    tool === "send_push_notification"
  ) {
    return "workspace";
  }
  return "thinking";
}

const QUICK_PROMPTS_RU = [
  { icon: Terminal, label: "Проверить Debian терминал", prompt: "Выполни в терминале Debian uname -a и покажи содержимое /workspace" },
  { icon: Globe, label: "Открыть сайт в браузере", prompt: "Открой в браузере агента https://example.com и выведи заголовок и краткое содержание" },
  { icon: Calendar, label: "План дня и задачи", prompt: "Помоги составить чёткий план задач на сегодня с приоритетами и напоминаниями" },
  { icon: Bell, label: "Поставить напоминание", prompt: "Поставь напоминание через 15 минут проверить задачи" },
];

const QUICK_PROMPTS_EN = [
  { icon: Terminal, label: "Check Debian terminal", prompt: "Run uname -a in the Debian terminal and list /workspace" },
  { icon: Globe, label: "Browse a webpage", prompt: "Open https://example.com in the agent browser and summarize the page" },
  { icon: Calendar, label: "Plan my day", prompt: "Help me organize my top priorities and schedule for today" },
  { icon: Bell, label: "Set a reminder", prompt: "Set a reminder in 15 minutes to review my tasks" },
];

export function AssistantChatView({
  uid,
  isPro,
  isGuest,
  lang,
  model,
  effort,
  onOpenPro,
  onRequireAuth,
}: {
  uid: string | null;
  isPro: boolean;
  isGuest: boolean;
  lang: string;
  model: string;
  effort: EffortLevel;
  onOpenPro: () => void;
  onRequireAuth: () => void;
}) {
  const isEn = lang === "en";
  const [mode, setMode] = useState<AssistantMode>("chat");
  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [messages, setMessages] = useState<AssistantChatMessage[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(storageKey(uid));
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(-40) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [foxState, setFoxState] = useState<FoxActivityState>("idle");
  const [foxDetail, setFoxDetail] = useState<string>("");
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey(uid));
      const parsed = raw ? JSON.parse(raw) : [];
      setMessages(Array.isArray(parsed) ? parsed.slice(-40) : []);
    } catch {
      setMessages([]);
    }
  }, [uid]);

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey(uid), JSON.stringify(messages.slice(-40)));
    } catch {}
  }, [messages, uid]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, streaming]);

  useEffect(() => {
    if (streaming) return;
    if (input.trim().length > 0) {
      setFoxState("listening");
      setFoxDetail("");
    } else if (foxState === "listening") {
      setFoxState("idle");
      setFoxDetail("");
    }
  }, [input, streaming, foxState]);

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const resetChat = useCallback(() => {
    abortRef.current?.abort();
    setStreaming(false);
    setMessages([]);
    setFoxState("idle");
    setFoxDetail("");
    try {
      window.localStorage.removeItem(storageKey(uid));
    } catch {}
  }, [uid]);

  const sendMessage = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? input).trim();
      if (!text || streaming) return;

      const userMsg: AssistantChatMessage = {
        id: `asst-u-${Date.now()}`,
        role: "user",
        content: text,
        createdAt: new Date().toISOString(),
      };
      const assistantId = `asst-a-${Date.now() + 1}`;
      const assistantPlaceholder: AssistantChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        activities: [],
        createdAt: new Date().toISOString(),
      };

      const historyPayload = [...messages.slice(-14), userMsg].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
      if (!overrideText) setInput("");
      setStreaming(true);
      setFoxState("thinking");
      setFoxDetail("");

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        let token = "";
        try {
          token = (await auth.currentUser?.getIdToken()) || "";
        } catch {}
        if (!token) {
          try {
            const { data } = await supabase.auth.getSession();
            token = data?.session?.access_token || "";
          } catch {}
        }
        const subProof = getStoredSubscriptionProof(uid || "guest");
        const googleToken = getWorkspaceAccessToken();

        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        const now = new Date();

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(subProof ? { "x-igseek-sub-proof": subProof } : {}),
            ...(googleToken ? { "x-google-access-token": googleToken } : {}),
          },
          body: JSON.stringify({
            messages: historyPayload,
            model: model === "chat" || model === "f1" ? model : "instinct",
            reasoningEffort: isPro ? effort : "low",
            agent: "universal",
            workspace: "assistant",
            gmailConnected: Boolean(googleToken),
            clientTimezone: tz,
            clientTzOffsetMinutes: now.getTimezoneOffset(),
            clientTimeIso: now.toISOString(),
            clientLocalTime: now.toLocaleString(isEn ? "en-US" : "ru-RU"),
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const errText = await res.text().catch(() => "");
          let msg = isEn ? "Assistant request failed. Please try again." : "Не удалось получить ответ ассистента. Попробуйте снова.";
          try {
            const j = JSON.parse(errText);
            if (typeof j?.error === "string" && j.error.trim()) msg = j.error;
          } catch {}
          throw new Error(msg);
        }

        const reader = res.body.getReader();
        const decoder = new SseDecoder();
        let fullText = "";
        let activities: ToolActivity[] = [];
        let workspaceCards: WorkspaceActionCardData[] = [];
        let streamDone = false;

        const pushWorkspaceCard = (card: WorkspaceActionCardData) => {
          if (workspaceCards.some((c) => c.id === card.id)) return;
          workspaceCards = [...workspaceCards, card];
          setFoxState("workspace");
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, workspaceCards } : m)),
          );
        };

        while (!streamDone) {
          const { done, value } = await reader.read();
          streamDone = done;
          for (const { event, data } of decoder.push(value, done)) {
            if (event === "delta") {
              const chunk = readTextDelta(data);
              if (chunk) {
                fullText += chunk;
                setFoxState("speaking");
                setFoxDetail("");
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantId ? { ...m, content: fullText } : m)),
                );
              }
            } else if (event === "tool_activity") {
              activities = applyActivityFrame(activities, data);
              const activeItem = activities.find((item) => item.state === "running");
              if (activeItem) {
                setFoxState(mapToolToFoxState(activeItem.tool));
                setFoxDetail(activeItem.detail || "");
              }
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, activities } : m)),
              );
            } else if (event === "gmail_event") {
              try {
                const payload = JSON.parse(data);
                pushWorkspaceCard({
                  id: String(payload.id || `gmail_${Date.now()}`),
                  kind: "gmail",
                  action: String(payload.action || "list"),
                  to: payload.to,
                  subject: payload.subject,
                  body: payload.body,
                  query: payload.query,
                  messageId: payload.messageId,
                  attachments: payload.attachments,
                });
              } catch {}
            } else if (event === "calendar_event") {
              try {
                const payload = JSON.parse(data);
                pushWorkspaceCard({
                  id: String(payload.id || `cal_${Date.now()}`),
                  kind: "calendar",
                  action: String(payload.action || "create"),
                  summary: payload.summary,
                  description: payload.description,
                  location: payload.location,
                  startTime: payload.startTime || payload.start?.dateTime,
                  endTime: payload.endTime || payload.end?.dateTime,
                  eventId: payload.eventId,
                  query: payload.query,
                  reminderMinutes: payload.reminderMinutes,
                });
              } catch {}
            } else if (event === "task_event") {
              try {
                const payload = JSON.parse(data);
                pushWorkspaceCard({
                  id: String(payload.id || `task_${Date.now()}`),
                  kind: "tasks",
                  action: String(payload.action || "create"),
                  title: payload.title,
                  description: payload.notes,
                  due: payload.due,
                  taskId: payload.taskId,
                  taskListId: payload.taskListId,
                });
              } catch {}
            } else if (event === "error") {
              const errMsg = readTextDelta(data) || (isEn ? "Stream error" : "Ошибка потока");
              throw new Error(errMsg);
            }
          }
        }

        // Guarantee contextual Google sign-in card if user asked for Gmail / Calendar / Tasks while not connected
        if (!getWorkspaceAccessToken()) {
          for (const kind of detectWorkspaceSignInIntents(text)) {
            if (!workspaceCards.some((c) => c.kind === kind)) {
              workspaceCards = [
                ...workspaceCards,
                {
                  id: `auth_${kind}_${Date.now()}`,
                  kind,
                  action: "list",
                  authPromptOnly: true,
                },
              ];
            }
          }
        }

        activities = settleActivities(activities, false) ?? activities;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: fullText.trim() || (isEn ? "Done." : "Готово."),
                  activities,
                  workspaceCards: workspaceCards.length ? workspaceCards : undefined,
                }
              : m,
          ),
        );
        setFoxState("success");
        setFoxDetail("");
        setTimeout(() => {
          setFoxState((cur) => (cur === "success" ? "idle" : cur));
        }, 2200);
      } catch (err: any) {
        const aborted = err?.name === "AbortError";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: aborted
                    ? m.content || (isEn ? "Stopped." : "Остановлено.")
                    : m.content || `⚠️ ${err?.message || (isEn ? "Assistant error" : "Ошибка ассистента")}`,
                  activities: settleActivities(m.activities, aborted),
                  stopped: aborted,
                }
              : m,
          ),
        );
        setFoxState(aborted ? "idle" : "error");
        setFoxDetail("");
        if (!aborted) {
          setTimeout(() => {
            setFoxState((cur) => (cur === "error" ? "idle" : cur));
          }, 3000);
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [input, streaming, messages, uid, model, isPro, effort, isEn],
  );

  const quickPrompts = isEn ? QUICK_PROMPTS_EN : QUICK_PROMPTS_RU;

  return (
    <div className="ig-assistant-view flex flex-col flex-1 min-h-0 w-full max-w-3xl mx-auto px-3 sm:px-5 pb-3">
      {/* Compact top toolbar: Chat vs Pro Workspace Tools + New Chat */}
      <div className="flex items-center justify-between gap-2 pt-2 pb-1">
        <div className="inline-flex items-center rounded-full border border-border/80 bg-surface/70 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMode("chat")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors cursor-pointer ${
              mode === "chat"
                ? "bg-[var(--brand)] text-white"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {isEn ? "Chat" : "Чат"}
          </button>
          <button
            type="button"
            onClick={() => {
              if (isGuest) {
                onRequireAuth();
                return;
              }
              setWorkspaceModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <Mail className="h-3.5 w-3.5" />
            {isEn ? "Briefing & Autopilot" : "Брифинг и Автопилот"}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={resetChat}
              title={isEn ? "New assistant chat" : "Новый диалог ассистента"}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-border/80 px-2.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
            >
              <SquarePen className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{isEn ? "New" : "Новый"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (isGuest) onRequireAuth();
              else setWorkspaceModalOpen(true);
            }}
            title={isEn ? "Assistant settings" : "Настройки ассистента"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border/80 text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Top Brand Fox Mascot (Dot-inspired reactive companion) */}
      <AssistantFoxMascot
        state={foxState}
        detail={foxDetail}
        lang={lang}
        compact={messages.length > 0}
        isPro={isPro}
      />

      {/* Chat feed or quick-start cards */}
      <div className="flex-1 min-h-0 overflow-y-auto py-2 space-y-3">
        {messages.length === 0 ? (
          <div className="space-y-4 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {quickPrompts.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => void sendMessage(item.prompt)}
                    className="flex items-center gap-2.5 rounded-2xl border border-border/80 bg-surface/60 px-3.5 py-3 text-left text-xs font-medium text-foreground hover:border-[var(--brand)]/50 hover:bg-muted/40 transition-all cursor-pointer"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="leading-snug">{item.label}</span>
                  </button>
                );
              })}
            </div>
            {!isPro && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-border/70 bg-surface/50 px-3.5 py-2.5 text-xs text-muted-foreground">
                <span>
                  {isEn
                    ? "Debian Linux, browser & chat work on Free. Upgrade to Pro for Google Autopilot & custom effort."
                    : "Терминал Debian, браузер и чат работают бесплатно. В Pro доступны Автопилот Google и выбор уровня effort."}
                </span>
                <button
                  type="button"
                  onClick={onOpenPro}
                  className="shrink-0 rounded-full bg-[var(--brand)] px-3 py-1 font-semibold text-white cursor-pointer"
                >
                  Pro
                </button>
              </div>
            )}
          </div>
        ) : (
          messages.map((m, idx) => {
            const isLast = idx === messages.length - 1;
            const isMsgStreaming = streaming && isLast && m.role === "assistant";
            return (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
              >
                {m.role === "assistant" && (
                  <ToolProgress
                    items={m.activities}
                    waiting={isMsgStreaming && !m.content}
                    reasoning={false}
                    streaming={isMsgStreaming}
                    stopped={m.stopped}
                  />
                )}
                {(m.content || m.role === "user") && (
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                      m.role === "user"
                        ? "bg-[var(--brand)] text-white rounded-br-md"
                        : "border border-border/70 bg-surface/80 text-foreground rounded-bl-md"
                    }`}
                  >
                    {m.content}
                  </div>
                )}
                {m.role === "assistant" && m.workspaceCards && m.workspaceCards.length > 0 && (
                  <div className="w-full max-w-[88%]">
                    {m.workspaceCards.map((card) => (
                      <AssistantWorkspaceCard
                        key={card.id}
                        card={card}
                        isEn={isEn}
                        isGuest={isGuest}
                        onRequireAuth={onRequireAuth}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Chat Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="mt-2 flex items-end gap-2 rounded-2xl border border-border/80 bg-surface/90 p-2 shadow-xs"
      >
        <textarea
          ref={inputRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder={
            isEn
              ? "Ask IGseek Assistant (Debian, browser, tasks, mail)…"
              : "Напишите ассистенту IGseek (Debian, браузер, задачи, почта)…"
          }
          className="max-h-32 min-h-[38px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
        />
        {streaming ? (
          <button
            type="button"
            onClick={stopStreaming}
            aria-label={isEn ? "Stop" : "Остановить"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-destructive text-white cursor-pointer"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label={isEn ? "Send" : "Отправить"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--brand)] text-white disabled:opacity-40 cursor-pointer transition-opacity"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
      </form>

      {/* Existing Briefing / Inbox Zero / Autopilot / Google Settings Panel */}
      {workspaceModalOpen && !isGuest && (
        <AssistantPanel
          onClose={() => setWorkspaceModalOpen(false)}
          onSignIn={() => {
            setWorkspaceModalOpen(false);
            onRequireAuth();
          }}
        />
      )}
    </div>
  );
}
