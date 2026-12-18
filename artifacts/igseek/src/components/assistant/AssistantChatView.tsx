import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  Calendar,
  Check,
  Code2,
  Copy,
  Globe,
  Mail,
  RotateCcw,
  Settings,
  Sparkles,
  SquarePen,
  Terminal,
  Users,
  Zap,
} from "lucide-react";
import { auth } from "@/lib/firebase";
import { firebaseClient as supabase } from "@/lib/firebase-service";
import { getStoredSubscriptionProof } from "@/lib/subscription-client";
import { getWorkspaceAccessToken } from "@/lib/google-workspace-auth";
import { triggerOrSchedulePushNotification } from "@/lib/notifications";
import { buildCustomSkillsPromptForMessage } from "@/lib/custom-skills";
import { getGitHubConnection, isPluginInstalled } from "@/lib/plugins-store";
import { SseDecoder } from "@/lib/sse-decoder";
import { applyActivityFrame, settleActivities, type ToolActivity } from "@/lib/tool-activity";
import { ToolProgress } from "@/components/workspace/ToolProgress";
import { Composer } from "@/components/workspace/WorkspaceShell";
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
  if (/(календар|постав\w*\s+дат|назнач\w*\s+встреч|запланир\w*\s+(встреч|событ)|расписани|google\s+calendar|\bcalendar\b)/i.test(text)) {
    kinds.push("calendar");
  }
  if (/(google\s+tasks|спис\w*\s+(дел|задач)|в\s+задач[аи]|добав\w*\s+задач|созда\w*\s+задач|отмет\w*\s+задач)/i.test(text)) {
    kinds.push("tasks");
  }
  if (/(github|гитхаб|репозитор|коммит|pull\s*request|\bpr\b|issue)/i.test(text)) {
    kinds.push("github");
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

type QuickPlaybook = {
  icon: typeof Terminal;
  label: string;
  hint: string;
  prompt: string;
  proBadge?: boolean;
};

const QUICK_PLAYBOOKS_RU: QuickPlaybook[] = [
  {
    icon: Terminal,
    label: "Терминал Debian",
    hint: "Реальный Linux-шелл и /workspace",
    prompt: "Выполни в терминале Debian uname -a и покажи содержимое /workspace",
  },
  {
    icon: Mail,
    label: "Разобрать почту Gmail",
    hint: "Сортировка входящих и важные письма",
    prompt: "Отсортируй мою почту Gmail: выдели важные письма и предложи ответы",
  },
  {
    icon: Calendar,
    label: "Поставить встречу в Календарь",
    hint: "Событие и напоминание в Google",
    prompt: "Поставь встречу в Google Календаре на завтра в 11:00 — Планирование недели",
  },
  {
    icon: Users,
    label: "Запустить субагентов",
    hint: "Делегировать подзадачи параллельно",
    prompt: "Создай двух субагентов: Архитектора и QA-инженера, чтобы спроектировать и проверить план запуска мини-приложения",
    proBadge: true,
  },
];

const QUICK_PLAYBOOKS_EN: QuickPlaybook[] = [
  {
    icon: Terminal,
    label: "Debian Terminal",
    hint: "Real Linux shell & /workspace",
    prompt: "Run uname -a in the Debian terminal and list /workspace",
  },
  {
    icon: Mail,
    label: "Sort Gmail Inbox",
    hint: "Prioritize emails & draft replies",
    prompt: "Sort my Gmail inbox: highlight urgent emails and suggest replies",
  },
  {
    icon: Calendar,
    label: "Schedule Calendar Event",
    hint: "Add date & reminder in Google",
    prompt: "Add a meeting in Google Calendar for tomorrow at 11:00 AM — Weekly Planning",
  },
  {
    icon: Users,
    label: "Spawn Subagents",
    hint: "Delegate parallel specialist tasks",
    prompt: "Spawn two subagents (Architect and QA Engineer) to design and audit a mini-app launch plan",
    proBadge: true,
  },
];

const PRO_EFFORT_PRESETS: Array<{ id: EffortLevel; label: string }> = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Med" },
  { id: "high", label: "High" },
  { id: "xhigh", label: "Max" },
];

export function AssistantChatView({
  uid,
  isPro,
  isUltra = false,
  isGuest,
  lang,
  model,
  ultraModel = "",
  effort,
  onOpenPro,
  onRequireAuth,
  onOpenModel,
  onSelectEffort,
  onOpenEngine,
}: {
  uid: string | null;
  isPro: boolean;
  isUltra?: boolean;
  isGuest: boolean;
  lang: string;
  model: string;
  ultraModel?: string;
  effort: EffortLevel;
  onOpenPro: () => void;
  onRequireAuth: () => void;
  onOpenModel?: () => void;
  onSelectEffort?: (next: EffortLevel) => void;
  onOpenEngine?: () => void;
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
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(storageKey(uid));
      const parsed = raw ? JSON.parse(raw) : [];
      setMessages(Array.isArray(parsed) ? parsed.slice(-40) : []);
    } catch {
      setMessages([]);
    }
  }, [uid]);

  useEffect(() => {
    if (typeof window === "undefined") return;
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
    } else if (foxState === "listening") {
      setFoxState("idle");
    }
  }, [input, streaming, foxState]);

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setFoxState("idle");
    setFoxDetail("");
  }, []);

  const resetChat = useCallback(() => {
    stopStreaming();
    setMessages([]);
    setFoxState("idle");
    setFoxDetail("");
    try {
      window.localStorage.removeItem(storageKey(uid));
    } catch {}
  }, [stopStreaming, uid]);

  const sendMessage = useCallback(
    async (overridePrompt?: string) => {
      const text = (overridePrompt ?? input).trim();
      if (!text || streaming) return;

      const userMsg: AssistantChatMessage = {
        id: `u_${Date.now()}`,
        role: "user",
        content: text,
        createdAt: new Date().toISOString(),
      };
      const assistantId = `a_${Date.now() + 1}`;
      const placeholder: AssistantChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        activities: [],
        createdAt: new Date().toISOString(),
      };

      const historyPayload = [...messages, userMsg].slice(-14).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages((prev) => [...prev, userMsg, placeholder]);
      if (!overridePrompt) setInput("");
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
            ...(isUltra && ultraModel ? { ultraModel } : {}),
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
            } else if (event === "notification") {
              try {
                const notif = JSON.parse(data);
                if (notif && (notif.title || notif.body)) {
                  void triggerOrSchedulePushNotification({
                    id: String(notif.id || `assistant_notif_${Date.now()}`),
                    title: String(notif.title || "IGseek Assistant"),
                    body: String(notif.body || ""),
                    source: notif.source === "calendar" || notif.source === "tasks" || notif.source === "gmail" ? notif.source : "general",
                    delaySeconds: typeof notif.delaySeconds === "number" ? notif.delaySeconds : undefined,
                    scheduledAt: typeof notif.scheduledAt === "string" ? notif.scheduledAt : undefined,
                  });
                }
              } catch {}
            } else if (event === "error") {
              const errMsg = readTextDelta(data) || (isEn ? "Stream error" : "Ошибка потока");
              throw new Error(errMsg);
            }
          }
        }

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

  const copyMessage = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {}
  }, []);

  const [isRecording, setIsRecording] = useState(false);
  const recognitionRef = useRef<any>(null);

  const toggleVoice = useCallback(() => {
    if (isRecording && recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      setIsRecording(false);
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      inputRef.current?.focus();
      return;
    }
    try {
      const rec = new SR();
      rec.lang = isEn ? "en-US" : "ru-RU";
      rec.interimResults = false;
      rec.onresult = (ev: any) => {
        const transcript = ev?.results?.[0]?.[0]?.transcript;
        if (transcript) {
          setInput((prev) => (prev.trim() ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onend = () => setIsRecording(false);
      rec.onerror = () => setIsRecording(false);
      recognitionRef.current = rec;
      setIsRecording(true);
      setFoxState("listening");
      rec.start();
    } catch {
      setIsRecording(false);
    }
  }, [isRecording, isEn]);

  const retryLastUserMessage = useCallback(() => {
    if (streaming) return;
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (lastUser) void sendMessage(lastUser.content);
  }, [messages, streaming, sendMessage]);

  const quickPlaybooks = isEn ? QUICK_PLAYBOOKS_EN : QUICK_PLAYBOOKS_RU;
  const activeEffort = isPro ? effort : "low";
  const modelDisplayName =
    (model === "f1" ? "F1" : model === "chat" ? "Chat" : "Instinct") +
    " · " +
    (activeEffort === "xhigh"
      ? "Max"
      : activeEffort === "high"
        ? "High"
        : activeEffort === "medium"
          ? "Med"
          : activeEffort === "minimal"
            ? "Min"
            : activeEffort === "none"
              ? "Off"
              : "Low");

  return (
    <div className="ig-assistant-view flex flex-col flex-1 min-h-0 w-full max-w-3xl mx-auto px-3 sm:px-5">
      {/* Top toolbar: Chat vs Briefing/Autopilot + Pro quick effort + New Chat */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 pb-1">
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
          {isPro && onSelectEffort && (
            <div
              className="hidden sm:inline-flex items-center rounded-full border border-border/80 bg-surface/70 p-0.5 text-[11px]"
              title={isEn ? "Reasoning effort level" : "Уровень глубины рассуждений"}
            >
              {PRO_EFFORT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectEffort(preset.id)}
                  className={`rounded-full px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                    effort === preset.id
                      ? "bg-[var(--brand)] text-white"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}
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

      {/* Theme-Adaptive Original Brand Fox Video Mascot */}
      <AssistantFoxMascot
        state={foxState}
        detail={foxDetail}
        lang={lang}
        compact={messages.length > 0}
        isPro={isPro}
        isUltra={isUltra}
      />

      {/* Scrollable Chat Feed */}
      <div className="flex-1 min-h-0 overflow-y-auto py-2 space-y-3">
        {messages.length === 0 ? (
          <div className="flex flex-col gap-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {quickPlaybooks.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => void sendMessage(item.prompt)}
                    className="group flex items-start gap-2.5 rounded-2xl border border-border/80 bg-surface/75 px-3.5 py-2.5 text-left transition-all hover:border-[var(--brand)]/50 hover:bg-surface cursor-pointer"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] mt-0.5">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                        <span className="truncate">{item.label}</span>
                        {item.proBadge && (
                          <span className="rounded-full bg-[var(--brand)]/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--brand)]">
                            AGENT
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                        {item.hint}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Value-First Plan Bar for Free & Pro */}
            {!isPro ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-border/75 bg-surface/65 px-3.5 py-2.5 text-xs">
                <div className="space-y-0.5">
                  <div className="font-medium text-foreground flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-[var(--brand)]" />
                    {isEn ? "Free includes Debian Linux, Browser & Google Tools" : "Бесплатно уже доступны Debian Linux, браузер, субагенты и Google"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {isEn
                      ? "Upgrade to Pro for FLUX images, full Effort levels (Low→Max), AI Council & Google Autopilot."
                      : "В Pro: генерация FLUX, все уровни Effort (Low→Max), AI Council и фоновый Автопилот Google."}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenPro}
                  className="shrink-0 self-start sm:self-center rounded-full bg-[var(--brand)] px-3.5 py-1.5 font-semibold text-white hover:opacity-95 transition-opacity cursor-pointer"
                >
                  {isEn ? "Unlock Pro" : "Открыть Pro"}
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-2 text-[11px] text-muted-foreground">
                <span>
                  {isEn
                    ? "IGseek Pro active: FLUX, full Effort control, multi-subagents, Debian Linux & Autopilot unlocked."
                    : "IGseek Pro активен: FLUX, полный выбор Effort, мульти-субагенты, Debian Linux и Автопилот Google."}
                </span>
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
                {m.role === "assistant" && !isMsgStreaming && m.content && (
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                    <button
                      type="button"
                      onClick={() => void copyMessage(m.id, m.content)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
                    >
                      {copiedId === m.id ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                      {copiedId === m.id ? (isEn ? "Copied" : "Скопировано") : (isEn ? "Copy" : "Копировать")}
                    </button>
                    {isLast && (
                      <button
                        type="button"
                        onClick={retryLastUserMessage}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {isEn ? "Retry" : "Повторить"}
                      </button>
                    )}
                    {onOpenEngine && (
                      <button
                        type="button"
                        onClick={onOpenEngine}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
                      >
                        <Code2 className="h-3 w-3" />
                        {isEn ? "Engine" : "В Engine"}
                      </button>
                    )}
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

      {/* Exact Same Chat Composer as Main Chat */}
      <div className="seek-foot px-0 pb-1">
        <Composer
          value={input}
          change={setInput}
          field={inputRef}
          send={() => void sendMessage()}
          mic={toggleVoice}
          recording={isRecording}
          busy={streaming}
          stop={stopStreaming}
          model={modelDisplayName}
          choose={() => onOpenModel?.()}
          attach={() => {
            if (isGuest) onRequireAuth();
            else setWorkspaceModalOpen(true);
          }}
          plugins={[
            {
              icon: Terminal,
              label: isEn ? "Debian Terminal" : "Терминал Debian",
              run: () => {
                setInput((prev) => (prev.trim() ? prev : isEn ? "Run in Debian terminal: " : "Выполни в терминале Debian: "));
                inputRef.current?.focus();
              },
            },
            {
              icon: Globe,
              label: isEn ? "Agent Browser" : "Браузер агента",
              run: () => {
                setInput((prev) => (prev.trim() ? prev : isEn ? "Open in browser and summarize: " : "Открой в браузере и разбери: "));
                inputRef.current?.focus();
              },
            },
            {
              icon: Users,
              label: isEn ? "Spawn Subagent" : "Запустить субагента",
              run: () => {
                setInput((prev) => (prev.trim() ? prev : isEn ? "Spawn subagents to handle: " : "Запусти субагентов для задачи: "));
                inputRef.current?.focus();
              },
            },
            {
              icon: Mail,
              label: isEn ? "Gmail / Calendar" : "Почта / Календарь",
              run: () => {
                setInput((prev) => (prev.trim() ? prev : isEn ? "Check my Gmail and Calendar for today" : "Проверь мою почту Gmail и календарь на сегодня"));
                inputRef.current?.focus();
              },
            },
            {
              icon: Bot,
              label: isEn ? "Model & Effort" : "Модель и Effort",
              run: () => onOpenModel?.(),
            },
          ]}
        />
      </div>

      {/* Full Assistant Pro Modal (Briefing / Inbox Zero / Autopilot / Settings) */}
      {workspaceModalOpen && !isGuest && (
        <AssistantPanel
          onSignIn={() => {
            setWorkspaceModalOpen(false);
            onRequireAuth();
          }}
          onClose={() => setWorkspaceModalOpen(false)}
        />
      )}
    </div>
  );
}
