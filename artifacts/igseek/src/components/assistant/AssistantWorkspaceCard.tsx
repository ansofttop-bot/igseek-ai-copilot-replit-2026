import { busySlots, WorkspaceHttpError } from "@/lib/workspace-action";
import { isWorkspaceWrite, validateAssistantReview, receiptKey, readReceipt, recordReceipt, type WriteReceipt } from "@/lib/assistant-card-guard";
import { useEffect, useRef, useState } from "react";
import {
  Calendar,
  Check,
  CheckSquare,
  ExternalLink,
  Loader2,
  LogIn,
  Mail,
  ShieldCheck,
} from "lucide-react";
import {
  connectGitHubByToken,
  connectGooglePluginsBundle,
  getGitHubConnection,
  listGitHubRepos,
  type GitHubRepoSummary,
} from "@/lib/plugins-store";
import {
  connectGoogleWorkspace,
  getWorkspaceAccessToken,
  getWorkspaceUserEmail,
} from "@/lib/google-workspace-auth";
import {
  getGmailMessage,
  listGmailMessages,
  sendGmailMessage,
  trashGmailMessage,
  type GmailMessageSummary,
} from "@/lib/gmail";
import {
  updateCalendarEvent,
  checkCalendarFreeBusy,
  createCalendarEvent,
  deleteCalendarEvent,
  listCalendarEvents,
  type CalendarEvent,
} from "@/lib/google-calendar";
import {
  createGoogleTask,
  deleteGoogleTask,
  listGoogleTasks,
  updateGoogleTask,
  type GoogleTask,
} from "@/lib/google-tasks";

export type WorkspaceServiceKind = "gmail" | "calendar" | "tasks" | "github";

export type WorkspaceActionCardData = {
  id: string;
  kind: WorkspaceServiceKind;
  action: string;
  title?: string;
  summary?: string;
  description?: string;
  to?: string;
  subject?: string;
  body?: string;
  query?: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  due?: string;
  eventId?: string;
  taskId?: string;
  taskListId?: string;
  messageId?: string;
  reminderMinutes?: number[];
  attachments?: Array<{ filename: string; mimeType?: string; dataUrl?: string }>;
  authPromptOnly?: boolean;
};

const SERVICE_META: Record<
  WorkspaceServiceKind,
  {
    ruTitle: string;
    enTitle: string;
    ruSignInTitle: string;
    enSignInTitle: string;
    ruSignInDesc: string;
    enSignInDesc: string;
    ruSignInBtn: string;
    enSignInBtn: string;
    ruRunBtn: string;
    enRunBtn: string;
    accent: string;
  }
> = {
  gmail: {
    ruTitle: "Google Почта (Gmail)",
    enTitle: "Google Mail (Gmail)",
    ruSignInTitle: "Вход в Google Почту (Gmail)",
    enSignInTitle: "Sign in to Gmail",
    ruSignInDesc: "Подключите аккаунт Google, чтобы ассистент мог сортировать, читать, искать и отправлять письма.",
    enSignInDesc: "Connect your Google account so Assistant can sort, read, search, and send emails.",
    ruSignInBtn: "Войти в Google Почту",
    enSignInBtn: "Sign in to Gmail",
    ruRunBtn: "Выполнить в Gmail",
    enRunBtn: "Run in Gmail",
    accent: "text-rose-500",
  },
  calendar: {
    ruTitle: "Google Календарь",
    enTitle: "Google Calendar",
    ruSignInTitle: "Вход в Google Календарь",
    enSignInTitle: "Sign in to Google Calendar",
    ruSignInDesc: "Подключите аккаунт Google, чтобы ставить даты, создавать встречи и проверять расписание.",
    enSignInDesc: "Connect your Google account to schedule dates, create events, and check your calendar.",
    ruSignInBtn: "Войти в Google Календарь",
    enSignInBtn: "Sign in to Google Calendar",
    ruRunBtn: "Сохранить в Календарь",
    enRunBtn: "Run in Calendar",
    accent: "text-blue-500",
  },
  tasks: {
    ruTitle: "Google Задачи",
    enTitle: "Google Tasks",
    ruSignInTitle: "Вход в Google Задачи",
    enSignInTitle: "Sign in to Google Tasks",
    ruSignInDesc: "Подключите аккаунт Google, чтобы создавать, отмечать и управлять списком дел в Google Tasks.",
    enSignInDesc: "Connect your Google account to create, complete, and manage tasks in Google Tasks.",
    ruSignInBtn: "Войти в Google Задачи",
    enSignInBtn: "Sign in to Google Tasks",
    ruRunBtn: "Выполнить в Google Задачи",
    enRunBtn: "Run in Google Tasks",
    accent: "text-emerald-500",
  },
  github: {
    ruTitle: "GitHub (Плагин)",
    enTitle: "GitHub (Plugin)",
    ruSignInTitle: "Вход в плагин GitHub",
    enSignInTitle: "Sign in to GitHub Plugin",
    ruSignInDesc: "Токен подключит GitHub во всех разделах этой вкладки. Модель получит запрошенные данные, а вы сможете проверить каждую запись.",
    enSignInDesc: "Connect GitHub for all tools in this tab. The model receives requested data and you review every change.",
    ruSignInBtn: "Подключить GitHub",
    enSignInBtn: "Connect GitHub",
    ruRunBtn: "Показать репозитории",
    enRunBtn: "Load repositories",
    accent: "text-foreground",
  },
};

function formatDateTime(iso?: string, isEn?: boolean): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(isEn ? "en-US" : "ru-RU", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export function AssistantWorkspaceCard({
  card,
  isEn,
  isGuest,
  onRequireAuth,
  onConnected,
  turnScope,
}: {
  card: WorkspaceActionCardData;
  isEn: boolean;
  isGuest: boolean;
  onRequireAuth: () => void;
  turnScope?: string;
  onConnected?: (kind: WorkspaceServiceKind, email?: string | null) => void;
}) {
  const [connected, setConnected] = useState<boolean>(() => Boolean(getWorkspaceAccessToken()));
  const [email, setEmail] = useState<string | null>(() => getWorkspaceUserEmail());
  const storageKey = receiptKey(turnScope, card.id, card.kind, card.action);
  const [receipt, setReceipt] = useState<WriteReceipt | null>(() => readReceipt(storageKey));
  const claim = useRef(receipt);
  const busy = useRef(false);
  const mutating = card.kind !== "github" && isWorkspaceWrite(card.action);
  const mark = (value: WriteReceipt | null) => {
    claim.current = value;
    recordReceipt(storageKey, value);
    setReceipt(value);
  };
  const [status, setStatus] = useState<"idle" | "running" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultNote, setResultNote] = useState<string | null>(null);
  const [gmailItems, setGmailItems] = useState<GmailMessageSummary[]>([]);
  const [calendarItems, setCalendarItems] = useState<CalendarEvent[]>([]);
  const [taskItems, setTaskItems] = useState<GoogleTask[]>([]);
  const [htmlLink, setHtmlLink] = useState<string | null>(null);

  useEffect(() => {
    const onAuthChanged = () => {
      setConnected(Boolean(getWorkspaceAccessToken()));
      setEmail(getWorkspaceUserEmail());
    };
    window.addEventListener("igseek:workspace-auth-changed", onAuthChanged);
    return () => window.removeEventListener("igseek:workspace-auth-changed", onAuthChanged);
  }, []);

  const meta = SERVICE_META[card.kind];
  const [ghToken, setGhToken] = useState("");
  const [ghConn, setGhConn] = useState(() => getGitHubConnection());
  const [ghRepos, setGhRepos] = useState<GitHubRepoSummary[]>([]);
  const [ghLoading, setGhLoading] = useState(false);
  const [ghErr, setGhErr] = useState<string | null>(null);

  if (card.kind === "github") {
    const isRu = !isEn;
    const handleConnectGh = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!ghToken.trim()) return;
      setGhLoading(true);
      setGhErr(null);
      try {
        const conn = await connectGitHubByToken(ghToken);
        setGhConn(conn);
        setGhToken("");
        const repos = await listGitHubRepos(5).catch(() => []);
        setGhRepos(repos);
      } catch (err: any) {
        setGhErr(err?.message || (isRu ? "Ошибка подключения GitHub" : "GitHub connection failed"));
      } finally {
        setGhLoading(false);
      }
    };
    const handleLoadGhRepos = async () => {
      setGhLoading(true);
      setGhErr(null);
      try {
        setGhRepos(await listGitHubRepos(5));
      } catch (err: any) {
        setGhErr(err?.message || (isRu ? "Не удалось загрузить репозитории" : "Failed to load repos"));
      } finally {
        setGhLoading(false);
      }
    };
    return (
      <div className="mt-3 rounded-xl border border-border bg-surface p-4 text-left">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
            <span className="text-[13px] font-medium text-foreground truncate">
              {ghConn ? `GitHub · @${ghConn.login}` : isRu ? meta.ruSignInTitle : meta.enSignInTitle}
            </span>
          </div>
          {ghConn && (
            <button
              type="button"
              onClick={() => void handleLoadGhRepos()}
              disabled={ghLoading}
              className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
            >
              {isRu ? meta.ruRunBtn : meta.enRunBtn}
            </button>
          )}
        </div>
        {!ghConn ? (
          <>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              {isRu ? meta.ruSignInDesc : meta.enSignInDesc}
            </p>
            <form onSubmit={(e) => void handleConnectGh(e)} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="password" autoComplete="off" spellCheck={false}
                value={ghToken}
                onChange={(e) => setGhToken(e.target.value)}
                placeholder={isRu ? "GitHub токен (ghp_...)" : "GitHub token (ghp_...)"}
                className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 font-mono text-xs text-foreground placeholder:text-muted-foreground/55 focus:border-[var(--brand)] focus:outline-none transition-colors"
              />
              <button
                type="submit"
                disabled={ghLoading || !ghToken.trim()}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:opacity-92 transition-opacity disabled:opacity-45 cursor-pointer"
              >
                {ghLoading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : <LogIn className="h-4 w-4" strokeWidth={1.5} />}
                {isRu ? meta.ruSignInBtn : meta.enSignInBtn}
              </button>
            </form>
          </>
        ) : (
          ghRepos.length > 0 && (
            <div className="mt-3 space-y-1.5">
              {ghRepos.map((r) => (
                <a
                  key={r.id}
                  href={r.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs hover:bg-muted/40 transition-colors"
                >
                  <span className="truncate font-mono text-foreground">{r.fullName}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                </a>
              ))}
            </div>
          )
        )}
        {ghErr && <p className="mt-2 text-xs text-destructive">{ghErr}</p>}
      </div>
    );
  }
  const Icon = card.kind === "gmail" ? Mail : card.kind === "calendar" ? Calendar : CheckSquare;

  let reviewError = "";
  try { validateAssistantReview({ ...card, kind: card.kind }, isEn); }
  catch (err) { reviewError = err instanceof Error ? err.message : (isEn ? "Invalid action." : "Некорректное действие."); }

  const executeAction = async () => {
    if (isGuest) {
      onRequireAuth();
      return;
    }
    if (busy.current || (mutating && (claim.current || readReceipt(storageKey)))) return;
    busy.current = true;
    setStatus("running");
    setErrorMsg(null);
    setResultNote(null);

    try {
      if (card.kind === "github") return;
      validateAssistantReview({ ...card, kind: card.kind }, isEn);
      if (!getWorkspaceAccessToken()) {
        const res = await connectGooglePluginsBundle();
        setConnected(true);
        setEmail(res.email);
        onConnected?.(card.kind, res.email);
        if (!card.authPromptOnly) {
          setStatus("idle");
          return;
        }
      }

      // Never replay an ambiguous write. The explicit confirmation belongs to
      // this card and this turn, not every future action of the same kind.
      if (mutating) mark("attempted");
      const finish = () => { if (mutating) mark("confirmed"); setStatus("done"); };
      if (card.kind === "gmail") {
        if (card.action === "send" && card.to) {
          await sendGmailMessage({
            to: card.to,
            subject: card.subject || "IGseek",
            body: card.body || "",
            attachments: card.attachments,
          });
          setResultNote(isEn ? `Email sent to ${card.to}` : `Письмо отправлено на ${card.to}`);
        } else if (card.action === "read" && card.messageId) {
          setGmailItems([await getGmailMessage(card.messageId)]);
        } else if (["delete", "trash"].includes(card.action) && card.messageId) {
          await trashGmailMessage(card.messageId);
          setResultNote(isEn ? "Email moved to Trash" : "Письмо перемещено в корзину");
        } else {
          const items = await listGmailMessages({ q: card.query || undefined, maxResults: 8 });
          setGmailItems(items);
          setResultNote(
            items.length
              ? isEn
                ? `Loaded ${items.length} recent emails`
                : `Загружено писем: ${items.length}`
              : isEn
                ? "No matching emails found"
                : "Подходящих писем не найдено",
          );
        }
        finish();
        return;
      }

      if (card.kind === "calendar") {
        if (card.action === "check_free_busy") {
          const timeMin = card.startTime || new Date().toISOString();
          const timeMax = card.endTime || new Date(Date.parse(timeMin) + 7200000).toISOString();
          const slots = busySlots(await checkCalendarFreeBusy({ timeMin, timeMax }));
          setResultNote(slots.length ? slots.map(b => formatDateTime(b.start, isEn) + " – " + formatDateTime(b.end, isEn)).join(", ") : isEn ? "Free" : "Свободно");
        } else if (card.action === "update" && card.eventId) {
          const updated = await updateCalendarEvent(card.eventId, {
            summary: card.summary, location: card.location, description: card.description,
            start: card.startTime ? { dateTime: card.startTime } : undefined,
            end: card.endTime ? { dateTime: card.endTime } : undefined,
            reminderMinutes: card.reminderMinutes,
          });
          setHtmlLink(updated.htmlLink || null);
          setResultNote(isEn ? "Event updated" : "Событие обновлено");
        } else if (card.action === "list" || card.authPromptOnly) {
          const items = await listCalendarEvents({
            timeMin: new Date().toISOString(),
            q: card.query || undefined,
            maxResults: 8,
          });
          setCalendarItems(items);
          setResultNote(
            items.length
              ? isEn
                ? `Found ${items.length} upcoming events`
                : `Найдено ближайших событий: ${items.length}`
              : isEn
                ? "No upcoming events found"
                : "Ближайших событий не найдено",
          );
        } else if (card.action === "delete" && card.eventId) {
          await deleteCalendarEvent(card.eventId);
          setResultNote(isEn ? "Event deleted from Google Calendar" : "Событие удалено из Google Календаря");
        } else if (card.action === "create") {
          const created = await createCalendarEvent({
            summary: (card.summary || card.title)!,
            description: card.description,
            location: card.location,
            start: { dateTime: card.startTime! },
            end: { dateTime: card.endTime! },
            reminderMinutes: card.reminderMinutes,
          });
          setHtmlLink(created?.htmlLink || null);
          setResultNote(isEn ? "Added to Google Calendar" : "Событие добавлено в Google Календарь");
        }
        finish();
        return;
      }

      // Google Tasks
      if (card.action === "list" || card.authPromptOnly) {
        const items = await listGoogleTasks(card.taskListId || "@default");
        setTaskItems(items.slice(0, 8));
        setResultNote(
          items.length
            ? isEn
              ? `Loaded ${items.length} tasks`
              : `Загружено задач: ${items.length}`
            : isEn
              ? "Task list is empty"
              : "Список задач пуст",
        );
      } else if (card.action === "delete" && card.taskId) {
        await deleteGoogleTask(card.taskId, card.taskListId || "@default");
        setResultNote(isEn ? "Task deleted" : "Задача удалена");
      } else if (card.action === "complete" && card.taskId) {
        await updateGoogleTask(card.taskId, { status: "completed" }, card.taskListId || "@default");
        setResultNote(isEn ? "Task marked completed" : "Задача отмечена выполненной");
      } else if (card.action === "update" && card.taskId) {
        await updateGoogleTask(card.taskId, { title: card.title, notes: card.description, due: card.due }, card.taskListId || "@default");
        setResultNote(isEn ? "Task updated" : "Задача обновлена");
      } else if (card.action === "create") {
        await createGoogleTask(
          {
            title: (card.title || card.summary)!,
            notes: card.description,
            due: card.due,
          },
          card.taskListId || "@default",
        );
        setResultNote(isEn ? "Task saved to Google Tasks" : "Задача сохранена в Google Tasks");
      }
      finish();
    } catch (err: any) {
      // Only a definite rejection is safe to retry. An uncertain network or
      // server failure keeps the receipt until the user checks Google.
      if (mutating && claim.current && err instanceof WorkspaceHttpError && [400, 401, 403, 404, 422, 429].includes(err.status)) mark(null);
      setStatus("error");
      setErrorMsg(err?.message || (isEn ? "Google Workspace action failed." : "Не удалось выполнить действие в Google."));
    } finally { busy.current = false; }
  };

  return (
    <div className="mt-3 rounded-xl border border-border bg-surface p-4 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
            <Icon className="h-4 w-4" strokeWidth={1.5} />
          </span>
          <div className="min-w-0">
            <div className="font-semibold text-foreground truncate">
              {connected
                ? isEn
                  ? meta.enTitle
                  : meta.ruTitle
                : isEn
                  ? meta.enSignInTitle
                  : meta.ruSignInTitle}
            </div>
            <div className="text-[11px] text-muted-foreground">
              {connected ? (
                <span className="inline-flex items-center gap-1 text-emerald-500">
                  <ShieldCheck className="h-3 w-3" />
                  {email || (isEn ? "Google connected" : "Google подключён")}
                </span>
              ) : isEn ? (
                "Google account sign-in required"
              ) : (
                "Требуется вход в аккаунт Google"
              )}
            </div>
          </div>
        </div>
      </div>

      {!connected && (
        <p className="mt-2 text-muted-foreground leading-relaxed">
          {isEn ? meta.enSignInDesc : meta.ruSignInDesc}
        </p>
      )}

      {/* Action preview details */}
      {!card.authPromptOnly && (
        <div className="mt-2 space-y-1 rounded-xl bg-muted/40 px-2.5 py-2 text-[11px] text-foreground/90">
          <div className="font-medium break-all">
            {card.action} {card.messageId || card.eventId || card.taskId}
          </div>
          {card.kind === "gmail" && (
            <>
              {card.to && <div><span className="text-muted-foreground">{isEn ? "To:" : "Кому:"}</span> {card.to}</div>}
              {card.subject && <div><span className="text-muted-foreground">{isEn ? "Subject:" : "Тема:"}</span> {card.subject}</div>}
              {card.query && <div><span className="text-muted-foreground">{isEn ? "Filter:" : "Фильтр:"}</span> {card.query}</div>}
              {card.body && <div className="line-clamp-3 text-muted-foreground">{card.body}</div>}
            </>
          )}
          {card.kind === "calendar" && (
            <>
              <div className="font-medium">{card.summary || card.title}</div>
              {card.startTime && (
                <div className="text-muted-foreground">
                  {formatDateTime(card.startTime, isEn)}
                  {card.endTime ? ` — ${formatDateTime(card.endTime, isEn)}` : ""}
                </div>
              )}
              {card.location && <div className="text-muted-foreground">{card.location}</div>}
            </>
          )}
          {card.kind === "tasks" && (
            <>
              <div className="font-medium">{card.title || card.summary}</div>
              {card.due && (
                <div className="text-muted-foreground">
                  {isEn ? "Due:" : "Срок:"} {formatDateTime(card.due, isEn)}
                </div>
              )}
              {card.description && <div className="text-muted-foreground">{card.description}</div>}
            </>
          )}
        </div>
      )}

      {/* Results list if loaded */}
      {gmailItems.length > 0 && (
        <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {gmailItems.map((mail) => (
            <div key={mail.id} className="rounded-lg border border-border/60 bg-background/70 px-2.5 py-1.5">
              <div className="font-medium text-foreground truncate">{mail.subject || "(Без темы)"}</div>
              <div className="text-[10px] text-muted-foreground truncate">{mail.from}</div>
              {mail.snippet && <div className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">{mail.snippet}</div>}
            </div>
          ))}
        </div>
      )}

      {calendarItems.length > 0 && (
        <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {calendarItems.map((ev) => (
            <div key={ev.id} className="rounded-lg border border-border/60 bg-background/70 px-2.5 py-1.5">
              <div className="font-medium text-foreground truncate">{ev.summary || "(Без названия)"}</div>
              <div className="text-[10px] text-muted-foreground">
                {formatDateTime(ev.start?.dateTime || ev.start?.date, isEn)}
              </div>
            </div>
          ))}
        </div>
      )}

      {taskItems.length > 0 && (
        <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {taskItems.map((tk) => (
            <div key={tk.id} className="rounded-lg border border-border/60 bg-background/70 px-2.5 py-1.5 flex items-center justify-between gap-2">
              <span className="truncate text-foreground">{tk.title}</span>
              {tk.due && <span className="shrink-0 text-[10px] text-muted-foreground">{formatDateTime(tk.due, isEn)}</span>}
            </div>
          ))}
        </div>
      )}

      {receipt === "attempted" && status !== "running" && <p role="status" className="mt-2 text-xs">
        {isEn ? "Check Google before making another request. This action will not be sent again from this card." : "Проверьте результат в Google перед новым запросом. Эта карточка не отправит действие повторно."}
      </p>}
      {(errorMsg || reviewError) && <div role="alert" className="mt-2 text-[11px] text-red-500">{errorMsg || reviewError}</div>}
      {resultNote && (
        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-emerald-500">
          <span className="inline-flex items-center gap-1">
            <Check className="h-3.5 w-3.5" />
            {resultNote}
          </span>
          {htmlLink && (
            <a
              href={htmlLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline hover:opacity-80"
            >
              {isEn ? "Open" : "Открыть"}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onPointerDown={event => {
            // Blurring an empty composer resizes the feed during the press.
            // Keep this card under the pointer until the normal click arrives.
            const composer = event.currentTarget.closest(".ig-assistant-view")?.querySelector(".seek-compose textarea");
            if (event.isPrimary && event.button === 0 && composer && composer === document.activeElement) event.preventDefault();
          }}
          onClick={event => {
            if (event.detail) event.currentTarget.focus({ preventScroll: true });
            void executeAction();
          }}
          disabled={!!reviewError || status === "running" || (!!receipt && mutating)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:opacity-92 disabled:opacity-50 transition-opacity cursor-pointer"
        >
          {status === "running" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : !connected ? (
            <LogIn className="h-3.5 w-3.5" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          {receipt && status !== "running" ? (receipt === "confirmed" ? (isEn ? "Completed" : "Выполнено") : (isEn ? "Check Google" : "Проверьте в Google")) : !connected
            ? isEn
              ? meta.enSignInBtn
              : meta.ruSignInBtn
            : status === "done"
              ? isEn
                ? "Run again"
                : "Выполнить снова"
              : !card.authPromptOnly ? (isEn ? "Confirm" : "Подтвердить")
              : isEn
                ? meta.enRunBtn
                : meta.ruRunBtn}
        </button>
      </div>
    </div>
  );
}
