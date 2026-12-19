import { GitHubLookup } from "@/components/plugins/GitHubLookup";
import { githubLookup } from "@/lib/github-read";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  Calendar,
  Check,
  Code2,
  Copy,
  Globe,
  Mail,
  ArrowUpRight,
  MessageSquare,
  RotateCcw,
  Settings,
  SquarePen,
  Terminal,
  Users,
} from "lucide-react";
import { auth } from "@/lib/firebase";
import { firebaseClient as supabase } from "@/lib/firebase-service";
import { getStoredSubscriptionProof } from "@/lib/subscription-client";
import { getWorkspaceAccessToken } from "@/lib/google-workspace-auth";
import { triggerOrSchedulePushNotification } from "@/lib/notifications";
import { buildCustomSkillsPromptForMessage } from "@/lib/custom-skills";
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

  const [githubRequest, setGithubRequest] = useState("");
  useEffect(() => setGithubRequest(""), [uid]);
  const sendMessage = useCallback(
    async (overridePrompt?: string) => {
      const text = (overridePrompt ?? input).trim();
      if (!text || streaming) return;

      if (githubLookup(text)) {
        if (isGuest || !uid) { onRequireAuth(); return; }
        setGithubRequest(text);
        setInput("");
        return;
      }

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

        {
          for (const kind of detectWorkspaceSignInIntents(text)) {
            if (kind !== "github" && getWorkspaceAccessToken()) continue;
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
                    : m.content || (err?.message || (isEn ? "Assistant error" : "Ошибка ассистента")),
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
    [input, streaming, messages, uid, model, isPro, effort, isEn, isGuest, onRequireAuth, isUltra, ultraModel],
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
    <div className="ig-assistant-view flex flex-col flex-1 min-h-0 w-full max-w-3xl mx-auto px-4 sm:px-6">
      {/* Quiet Chrome Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 pb-1">
        <div className="inline-flex items-center rounded-lg border border-border bg-surface p-1 text-xs">
          <button
            type="button"
            onClick={() => setMode("chat")}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 font-medium transition-colors cursor-pointer ${
              mode === "chat"
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <MessageSquare className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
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
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <Mail className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
            {isEn ? "Briefing & Autopilot" : "Брифинг и Автопилот"}
          </button>
        </div>

        <div className="flex items-center gap-2">
          {isPro && onSelectEffort && (
            <div
              className="hidden sm:inline-flex items-center rounded-lg border border-border bg-surface p-1 text-[11px]"
              title={isEn ? "Reasoning effort level" : "Уровень глубины рассуждений"}
            >
              {PRO_EFFORT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectEffort(preset.id)}
                  className={`h-6 rounded-md px-2 font-mono transition-colors cursor-pointer ${
                    effort === preset.id
                      ? "bg-muted font-medium text-foreground"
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
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
            >
              <SquarePen className="h-4 w-4" strokeWidth={1.5} />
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
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
          >
            <Settings className="h-4 w-4" strokeWidth={1.5} />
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
      <div className="flex-1 min-h-0 overflow-y-auto py-3 space-y-4">
        {messages.length === 0 ? (
          <div className="flex flex-col gap-4 pt-2">
            {/* Structured Playbook Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {quickPlaybooks.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => void sendMessage(item.prompt)}
                    className="group flex items-start gap-3 rounded-xl border border-border bg-surface p-4 text-left hover:bg-muted/40 hover:border-foreground/20 transition-colors cursor-pointer"
                  >
                    <Icon
                      className="h-4 w-4 shrink-0 mt-0.5 text-muted-foreground group-hover:text-foreground transition-colors"
                      strokeWidth={1.5}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium text-foreground truncate">
                          {item.label}
                        </span>
                        {item.proBadge && (
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {isEn ? "Multi" : "Агенты"}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {item.hint}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Quiet Capabilities & Plan Strip */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <span
                  className={`mt-1.5 sm:mt-0 h-1.5 w-1.5 shrink-0 rounded-full ${
                    isPro ? "bg-[var(--brand)]" : "bg-muted-foreground/45"
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-foreground">
                    {isUltra
                      ? isEn
                        ? "IGseek Ultra active"
                        : "IGseek Ultra активен"
                      : isPro
                        ? isEn
                          ? "IGseek Pro active"
                          : "IGseek Pro активен"
                        : isEn
                          ? "Debian Linux, browser, and Google tools ready"
                          : "Терминал Debian, браузер, субагенты и Google готовы"}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    {isUltra
                      ? isEn
                        ? "9 flagship models, 16K output, Super Council, Debian Linux, and Autopilot"
                        : "9 флагманских моделей, 16K токенов, Супер-Совет, Debian Linux и Автопилот"
                      : isPro
                        ? isEn
                          ? "FLUX images, full Effort levels, multi-subagents, Debian Linux, and Autopilot"
                          : "Генерация FLUX, полный выбор Effort, мульти-субагенты, Debian Linux и Автопилот"
                        : isEn
                          ? "Pro adds FLUX images, full Effort control, AI Council, and Google Autopilot"
                          : "В Pro и Ultra — FLUX, уровни Effort до Max, Совет ИИ и фоновый Автопилот"}
                  </div>
                </div>
              </div>
              {!isPro && (
                <button
                  type="button"
                  onClick={onOpenPro}
                  className="inline-flex h-8 shrink-0 self-start sm:self-center items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
                >
                  {isEn ? "Plans & key" : "Тариф и ключ"}
                  <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.5} />
                </button>
              )}
            </div>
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
                    className={`max-w-[88%] rounded-xl px-4 py-3 text-[14px] leading-relaxed whitespace-pre-wrap break-words ${
                      m.role === "user"
                        ? "bg-[var(--brand)] text-white"
                        : "border border-border bg-surface text-foreground"
                    }`}
                  >
                    {m.content}
                  </div>
                )}
                {m.role === "assistant" && !isMsgStreaming && m.content && (
                  <div className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <button
                      type="button"
                      onClick={() => void copyMessage(m.id, m.content)}
                      className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
                    >
                      {copiedId === m.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" strokeWidth={1.5} />
                      ) : (
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                      )}
                      {copiedId === m.id ? (isEn ? "Copied" : "Скопировано") : (isEn ? "Copy" : "Копировать")}
                    </button>
                    {isLast && (
                      <button
                        type="button"
                        onClick={retryLastUserMessage}
                        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                        {isEn ? "Retry" : "Повторить"}
                      </button>
                    )}
                    {onOpenEngine && (
                      <button
                        type="button"
                        onClick={onOpenEngine}
                        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
                      >
                        <Code2 className="h-3.5 w-3.5" strokeWidth={1.5} />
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
      <div className="seek-foot px-0 pb-2">
        {githubRequest && <GitHubLookup key={githubRequest} text={githubRequest} ru={lang === "ru"} close={() => setGithubRequest("")} />}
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
            { icon: Globe, label: "GitHub", run: () => isGuest || !uid ? onRequireAuth() : setGithubRequest("GitHub") },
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
