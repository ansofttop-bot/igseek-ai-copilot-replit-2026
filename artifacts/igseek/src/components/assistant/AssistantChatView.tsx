import { AssistantTaskRunner } from "./AssistantTaskRunner";
import { transcriptKey, type AssistantThread } from "@/lib/assistant-threads";
import { AssistantThreadPicker } from "./AssistantThreadPicker";
import { useAssistantThreads } from "./useAssistantThreads";
import { saveAssistantTurn, watchAssistantHistory } from "@/lib/assistant-history";
import { AssistantSources } from "./AssistantSources";
import type { SourceDraft } from "@/lib/assistant-sources";
import { GitHubLookup } from "@/components/plugins/GitHubLookup";
import { chatWithGitHub } from "@/lib/github-agent";
import { getGitHubConnection } from "@/lib/plugins-store";
import { githubLookup } from "@/lib/github-read";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Bot,
  Calendar,
  Check,
  Code2,
  Copy,
  Globe,
  Mail,
  ArrowDown,
  ArrowUpRight,
  RotateCcw,
  Settings,
  SquarePen,
  Terminal,
  Users,
} from "lucide-react";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { useT } from "@/lib/i18n";
import { auth } from "@/lib/firebase";
import { firebaseClient as supabase } from "@/lib/firebase-service";
import { getStoredSubscriptionProof } from "@/lib/subscription-client";
import { getWorkspaceAccessToken } from "@/lib/google-workspace-auth";
import { handleNotificationFrame } from "@/lib/notifications";
import { buildCustomSkillsPromptForMessage } from "@/lib/custom-skills";
import { readTextDelta } from "@/lib/sse-decoder";
import { assistantContext, readAssistantStream } from "@/lib/assistant-stream";
import { apiErrorMessage, readApiError } from "@/lib/api-response";
import { applyActivityFrame, settleActivities, type ToolActivity } from "@/lib/tool-activity";
import { ToolProgress } from "@/components/workspace/ToolProgress";
import { Composer } from "@/components/workspace/WorkspaceShell";
import { AssistantFoxMascot, type FoxActivityState } from "./AssistantFoxMascot";
import { AssistantPanel, type AssistantPanelTab } from "./AssistantPanel";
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
  sourceTurn?: boolean;
  sourceNames?: string[];
  stopped?: boolean;
  pending?: boolean;
  error?: string;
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

type AssistantChatProps = {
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
  remoteThreads: AssistantThread[];
};

// The /app route keys this container by UID; remount all request, card, voice,
// and composer state when the active conversation changes, too.
export function AssistantChatView(props: AssistantChatProps) {
  const history = useAssistantThreads(props.uid, props.remoteThreads);
  return <AssistantThreadView key={history.activeId} {...props} history={history} />;
}

function AssistantThreadView({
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
  history,
}: AssistantChatProps & { history: ReturnType<typeof useAssistantThreads> }) {
  const threadId = history.activeId;
  const localKey = transcriptKey(uid, threadId);
  const isEn = lang === "en";
  const t = useT();
  const [workspaceTab, setWorkspaceTab] = useState<AssistantPanelTab | null>(null);
  const workspaceTrigger = useRef<HTMLButtonElement | null>(null);
  const openWorkspace = (next: AssistantPanelTab, trigger: HTMLButtonElement) => {
    if (isGuest) { onRequireAuth(); return; }
    workspaceTrigger.current = trigger;
    setWorkspaceTab(next);
  };
  const [messages, setMessages] = useState<AssistantChatMessage[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(localKey);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((m): m is AssistantChatMessage =>
        !!m && typeof m.id === "string" && typeof m.content === "string" &&
        (m.role === "assistant" || m.role === "user"),
      ).map(m => m.pending ? { ...m, pending: false, stopped: true, activities: settleActivities(m.activities, true) } : m);
    } catch {
      return [];
    }
  });
  const [sources, setSources] = useState<SourceDraft[]>([]);
  const [input, setInput] = useState(() => {
    try { return localStorage.getItem(localKey + ":draft") || ""; } catch { return ""; }
  });
  const [transcriptNotSaved, setTranscriptNotSaved] = useState(false);
  const [draftNotSaved, setDraftNotSaved] = useState(false);
  useEffect(() => {
    try {
      if (input) localStorage.setItem(localKey + ":draft", input);
      else localStorage.removeItem(localKey + ":draft");
      setDraftNotSaved(false);
    } catch { setDraftNotSaved(true); }
  }, [input, localKey]);
  const [streaming, setStreaming] = useState(false);
  const [foxState, setFoxState] = useState<FoxActivityState>("idle");
  const [foxDetail, setFoxDetail] = useState<string>("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const active = useRef<{ id: string; controller: AbortController } | null>(null);
  useLayoutEffect(() => () => {
    const request = active.current;
    active.current = null;
    request?.controller.abort();
  }, []);
  const feedRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const jumpToLatest = useCallback(() => {
    followLatest.current = true;
    setAwayFromLatest(false);
    const feed = feedRef.current;
    if (feed) feed.scrollTop = feed.scrollHeight;
  }, []);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => watchAssistantHistory<AssistantChatMessage>(uid, threadId, merge => setMessages(merge)), [uid, threadId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(localKey, JSON.stringify(messages.filter(m => !m.sourceTurn)));
      setTranscriptNotSaved(false);
    } catch { setTranscriptNotSaved(true); }
  }, [messages, localKey]);

  // Only move the message pane, never the outer workspace. A reader who scrolls
  // back keeps their place even as more stream frames arrive.
  useLayoutEffect(() => {
    if (!messages.length) {
      followLatest.current = true;
      setAwayFromLatest(false);
      return;
    }
    const feed = feedRef.current;
    if (followLatest.current && feed) feed.scrollTop = feed.scrollHeight;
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
    const request = active.current;
    if (!request) return;
    active.current = null;
    request.controller.abort();
    setMessages(prev => prev.map(m => m.id === request.id
      ? { ...m, pending: false, stopped: true, activities: settleActivities(m.activities, true) } : m));
    setStreaming(false);
    setFoxState("idle");
    setFoxDetail("");
  }, []);

  const [githubRequest, setGithubRequest] = useState("");
  useEffect(() => setGithubRequest(""), [uid]);
  const sendMessage = useCallback(
    async (overridePrompt?: string, retryId?: string) => {
      const text = (overridePrompt ?? input).trim();
      if (!text || streaming || active.current) return;

      // Never reuse attachments on retry or run document turns through a plugin.
      const evidence = retryId ? [] : sources.map(({name, text}) => ({name, text}));
      const sourceTurn = evidence.length > 0;
      if (!sourceTurn && !getGitHubConnection() && githubLookup(text)) {
        if (isGuest || !uid) { onRequireAuth(); return; }
        setGithubRequest(text);
        setInput("");
        return;
      }

      const started = Date.now();
      const previousReply = retryId ? messages.at(-1) : undefined;
      const previousUser = retryId ? messages.at(-2) : undefined;
      if (retryId && (previousReply?.sourceTurn || previousUser?.sourceTurn || previousReply?.id !== retryId || previousReply.role !== "assistant" || previousUser?.role !== "user")) return;
      const userMsg: AssistantChatMessage = previousUser || {
        id: crypto.randomUUID(), role: "user", content: text, ...(sourceTurn ? {sourceTurn, sourceNames: evidence.map(d => d.name)} : {}), createdAt: new Date(started).toISOString(),
      };
      const assistantId = previousReply?.id ?? crypto.randomUUID();
      const placeholder: AssistantChatMessage = {
        id: assistantId, role: "assistant", content: "", ...(sourceTurn ? {sourceTurn} : {}), activities: [], pending: true,
        createdAt: previousReply?.createdAt ?? new Date(started + 1).toISOString(),
      };
      const historyPayload = assistantContext(retryId ? messages.slice(0, -1) : [...messages, userMsg]);
      const controller = new AbortController();
      active.current = { id: assistantId, controller };
      setMessages(prev => retryId ? prev.map(m => m.id === retryId ? placeholder : m) : [...prev, userMsg, placeholder]);
      if (sourceTurn) setSources([]);
      if (!sourceTurn && !retryId) { history.onPrompt(text); void saveAssistantTurn(uid, threadId, userMsg); }
      if (!overridePrompt) setInput("");
      setStreaming(true);
      setFoxState("thinking");
      setFoxDetail("");

      let fullText = "";

      try {
        let token = "";
        if (sourceTurn) {
          // Recheck identity after async parsing/selection and token refresh;
          // never submit a document from one account under another session.
          const {data} = await supabase.auth.getSession();
          controller.signal.throwIfAborted();
          const session = data?.session;
          if ((session?.user?.id ?? null) !== (isGuest ? null : uid)) {
            throw new Error(isEn ? "The account changed. Select the sources again." : "Аккаунт изменился. Выберите источники заново.");
          }
          token = session?.access_token || "";
        } else {
          try { token = (await auth.currentUser?.getIdToken()) || ""; } catch {}
          controller.signal.throwIfAborted();
          if (!token) {
            try {
              const { data } = await supabase.auth.getSession();
              token = data?.session?.access_token || "";
            } catch {}
          }
        }
        controller.signal.throwIfAborted();
        const subProof = getStoredSubscriptionProof(uid || "guest");
        const googleToken = sourceTurn ? null : getWorkspaceAccessToken();

        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        const now = new Date();

        const init: RequestInit = {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(subProof ? { "x-igseek-sub-proof": subProof } : {}),
            ...(googleToken ? { "x-google-access-token": googleToken } : {}),
          },
          body: JSON.stringify({
            messages: sourceTurn ? [{ role:"user", content:text }] : historyPayload,
            ...(sourceTurn ? { assistantSources: evidence } : {}),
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
        };
        const res = sourceTurn ? await fetch("/api/chat", init) : await chatWithGitHub(init, {workspace:"assistant"});

        controller.signal.throwIfAborted();
        if (!res.ok) throw new Error(apiErrorMessage(await readApiError(res), t));
        let activities: ToolActivity[] = [];
        let workspaceCards: WorkspaceActionCardData[] = [];

        const pushWorkspaceCard = (card: WorkspaceActionCardData) => {
          if (workspaceCards.some((c) => c.id === card.id)) return;
          workspaceCards = [...workspaceCards, card];
          setFoxState("workspace");
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, workspaceCards } : m)),
          );
        };

        await readAssistantStream(res, controller.signal, isEn, ({ event, data }) => {
          if (sourceTurn && event !== "delta") return;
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
                action: typeof payload.action === "string" ? payload.action : "",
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
                action: typeof payload.action === "string" ? payload.action : "",
                title: payload.title,
                description: payload.notes,
                due: payload.due,
                taskId: payload.taskId,
                taskListId: payload.taskListId,
              });
            } catch {}
          } else if (event === "notification_event" || event === "notification") {
            handleNotificationFrame(event, data);
          }
        });
        controller.signal.throwIfAborted();

        if (!sourceTurn) {
          for (const kind of detectWorkspaceSignInIntents(text)) {
            if (kind === "github" ? getGitHubConnection() : getWorkspaceAccessToken()) continue;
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

        if (active.current?.controller !== controller) return;
        if (!fullText.trim() && !workspaceCards.length) {
          throw new Error(isEn ? "The Assistant returned no reply." : "Ассистент не вернул ответ.");
        }
        const reply = fullText.trim() || (isEn ? "Review the card below." : "Проверьте карточку ниже.");
        activities = settleActivities(activities, false) ?? activities;
        if (!sourceTurn) void saveAssistantTurn(uid, threadId, { ...placeholder, content: reply });
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: reply,
                  pending: false,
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
      } catch (err: unknown) {
        if (active.current?.controller !== controller) return;
        const aborted = controller.signal.aborted;
        const message = err instanceof TypeError ? apiErrorMessage(err, t)
          : err instanceof Error ? err.message : (isEn ? "Assistant error" : "Ошибка ассистента");
        // A partial answer is visible locally but is never synced as a finished reply.
        setMessages(prev => prev.map(m => m.id === assistantId ? {
          ...m, content: fullText, pending: false, stopped: aborted,
          error: aborted ? undefined : message, activities: settleActivities(m.activities, aborted),
        } : m));
        setFoxState(aborted ? "idle" : "error");
        setFoxDetail("");
        if (!aborted) {
          setTimeout(() => {
            setFoxState((cur) => (cur === "error" ? "idle" : cur));
          }, 3000);
        }
      } finally {
        if (active.current?.controller === controller) {
          active.current = null;
          setStreaming(false);
        }
      }
    },
    [input, sources, streaming, messages, uid, threadId, history, model, isPro, effort, isEn, isGuest, onRequireAuth, isUltra, ultraModel, t],
  );

  const copyMessage = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {}
  }, []);

  const voice = useVoiceInput({ value: input, onChange: setInput, locale: lang, t });

  const retryLastUserMessage = useCallback(() => {
    if (streaming) return;
    const reply = messages.at(-1), user = messages.at(-2);
    if (reply?.role === "assistant" && user?.role === "user") void sendMessage(user.content, reply.id);
  }, [messages, streaming, sendMessage]);

  const quickPlaybooks = isEn ? QUICK_PLAYBOOKS_EN : QUICK_PLAYBOOKS_RU;
  const hasCustomDraft = !!input.trim() && !quickPlaybooks.some(item => item.prompt === input);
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

  const mascot = (
    <AssistantFoxMascot
      state={foxState}
      detail={foxDetail}
      lang={lang}
      compact={messages.length > 0}
      isPro={isPro}
      isUltra={isUltra}
    />
  );

  return (
    <div className="ig-assistant-view flex flex-col flex-1 min-h-0 w-full max-w-3xl mx-auto px-4 sm:px-6">
      {/* Quiet Chrome Top Bar */}
      <div className="ig-assistant-toolbar flex flex-wrap items-center justify-between gap-2 pt-3 pb-1">
        <div className="inline-flex items-center rounded-lg border border-border bg-surface p-1 text-xs">
          <AssistantThreadPicker {...history} isEn={isEn} streaming={streaming} />
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={event => openWorkspace("briefing", event.currentTarget)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <Mail className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
            {isEn ? "Briefing & Autopilot" : "Брифинг и Автопилот"}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <AssistantTaskRunner uid={uid} isGuest={isGuest} onRequireAuth={onRequireAuth} en={isEn}
            model={model} ultraModel={isUltra ? ultraModel : undefined} effort={activeEffort} />
          {isPro && onSelectEffort && (
            <div
              className="hidden sm:inline-flex items-center rounded-lg border border-border bg-surface p-1 text-[11px]"
              title={isEn ? "Reasoning effort level" : "Уровень глубины рассуждений"}
            >
              {PRO_EFFORT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={effort === preset.id}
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
              onClick={history.create}
              aria-label={isEn ? "New assistant chat" : "Новый диалог ассистента"}
              title={isEn ? "New assistant chat" : "Новый диалог ассистента"}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
            >
              <SquarePen className="h-4 w-4" strokeWidth={1.5} />
              <span className="hidden sm:inline">{isEn ? "New" : "Новый"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={event => openWorkspace("settings", event.currentTarget)}
            aria-haspopup="dialog"
            aria-label={isEn ? "Assistant settings" : "Настройки ассистента"}
            title={isEn ? "Assistant settings" : "Настройки ассистента"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
          >
            <Settings className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {(history.storageFailed || transcriptNotSaved || draftNotSaved) && <p role="status" className="text-xs text-muted-foreground">
        {isEn ? "Browser storage is unavailable. Recent changes may not survive a reload." : "Хранилище браузера недоступно. После перезагрузки последние изменения могут пропасть."}
      </p>}
      {messages.length > 0 && mascot}

      {/* Scrollable Chat Feed */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={feedRef}
          role="region"
          aria-label={isEn ? "Assistant conversation" : "Диалог с ассистентом"}
          tabIndex={0}
          className="h-full overflow-y-auto overscroll-contain py-3 space-y-4"
          onScroll={event => {
            if (!messages.length) return;
            const feed = event.currentTarget;
            const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight <= 48;
            followLatest.current = nearBottom;
            setAwayFromLatest(!nearBottom);
          }}
        >
        {messages.length === 0 ? (
          <div className="ig-assistant-starters flex flex-col gap-4 pt-2">
            {mascot}
            <div>
              <h2 className="text-sm font-semibold text-foreground">{isEn ? "Start with an example" : "Начните с примера"}</h2>
              <p className="mt-1 text-xs text-muted-foreground">{hasCustomDraft
                ? (isEn ? "Clear your draft to choose another example." : "Очистите черновик, чтобы выбрать другой пример.")
                : (isEn ? "Choose a prompt, then edit it before sending." : "Выберите запрос. Перед отправкой его можно отредактировать.")}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {quickPlaybooks.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    disabled={hasCustomDraft}
                    onClick={() => {
                      setInput(item.prompt);
                      inputRef.current?.focus({ preventScroll: true });
                    }}
                    className="group disabled:opacity-60 disabled:cursor-default flex items-start gap-3 rounded-xl border border-border bg-surface p-4 text-left hover:bg-muted/40 hover:border-foreground/20 transition-colors cursor-pointer"
                  >
                    <Icon
                      className="h-4 w-4 shrink-0 mt-0.5 text-muted-foreground group-hover:text-foreground transition-colors"
                      strokeWidth={1.5}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium text-foreground break-words">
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
                        : "IGseek Free"}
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
            const isMsgStreaming = streaming && m.pending === true && m.id === active.current?.id;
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
                {m.sourceNames?.length ? <p className="mt-1 max-w-[88%] break-all text-xs text-muted-foreground">{isEn ? "Sources: " : "Источники: "}{m.sourceNames.join(", ")}</p> : null}
                {m.error && <p role="alert" className="mt-1 text-sm text-destructive">{m.error}</p>}
                {m.role === "assistant" && !isMsgStreaming && (m.content || m.error || m.stopped) && (
                  <div className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
                    {m.content && <button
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
                    </button>}
                    {isLast && !m.sourceTurn && !sources.length && messages[idx - 1]?.role === "user" && (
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
                        turnScope={JSON.stringify([uid || "guest", m.id])}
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
        </div>
        {awayFromLatest && messages.length > 0 && (
          <button
            type="button"
            onPointerDown={event => {
              // Keep the composer from collapsing and moving this target before pointerup.
              if (document.activeElement === inputRef.current) event.preventDefault();
            }}
            onClick={() => { jumpToLatest(); feedRef.current?.focus({ preventScroll: true }); }}
            className="absolute bottom-2 right-2 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-medium text-foreground shadow-sm"
          >
            <ArrowDown aria-hidden="true" className="h-4 w-4" />
            {isEn ? "Jump to latest" : "К последнему сообщению"}
          </button>
        )}
      </div>

      {/* Exact Same Chat Composer as Main Chat */}
      <div className="seek-foot px-0 pb-2">
        {githubRequest && <GitHubLookup key={githubRequest} text={githubRequest} ru={lang === "ru"} close={() => setGithubRequest("")} />}
        <AssistantSources uid={uid} en={isEn} disabled={streaming} sources={sources} change={setSources} />
        <Composer
          value={input}
          change={setInput}
          field={inputRef}
          send={() => { jumpToLatest(); void sendMessage(); }}
          mic={voice.toggle}
          recording={voice.isRecording}
          transcribing={voice.isTranscribing}
          busy={streaming}
          stop={stopStreaming}
          model={modelDisplayName}
          choose={() => onOpenModel?.()}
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
      {workspaceTab && !isGuest && (
        <AssistantPanel
          initialTab={workspaceTab}
          returnFocusTo={workspaceTrigger.current}
          onSignIn={() => {
            setWorkspaceTab(null);
            onRequireAuth();
          }}
          onClose={() => setWorkspaceTab(null)}
        />
      )}
    </div>
  );
}
