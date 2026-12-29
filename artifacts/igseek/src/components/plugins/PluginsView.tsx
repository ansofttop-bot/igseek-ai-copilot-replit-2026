import { connectGoogleWorkspace, getWorkspaceUserEmail } from "@/lib/google-workspace-auth";
import { recentDriveFiles, type DriveFile } from "@/lib/google-drive";
import { auth } from "@/lib/firebase";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Plus,
  SlidersHorizontal,
  CheckSquare,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useLang, useT } from "@/lib/i18n";
import {
  connectGitHubByToken,
  connectGooglePluginsBundle,
  disconnectGitHubPlugin,
  disconnectGooglePluginsBundle,
  isGoogleAuthorizedNow,
  listGitHubRepos,
  loadPluginsState,
  setPluginInstalled,
  type GitHubRepoSummary,
  type PluginId,
  type PluginsState,
} from "@/lib/plugins-store";

interface PluginsViewProps {
  isGuest?: boolean;
  onRequireAuth?: () => void;
  onChat: () => void;
  onMore: () => void;
  onSettings: () => void;
}

const GOOGLE_PLUGINS: Array<{
  id: PluginId;
  titleRu: string;
  titleEn: string;
  descRu: string;
  descEn: string;
  icon: typeof Mail;
}> = [
  {
    id: "google_gmail",
    titleRu: "Gmail",
    titleEn: "Gmail",
    descRu: "Поиск и отправка писем",
    descEn: "Search and send mail",
    icon: Mail,
  },
  {
    id: "google_calendar",
    titleRu: "Google Календарь",
    titleEn: "Google Calendar",
    descRu: "Встречи и напоминания",
    descEn: "Events and reminders",
    icon: CalendarDays,
  },
  {
    id: "google_tasks",
    titleRu: "Google Задачи",
    titleEn: "Google Tasks",
    descRu: "Списки дел",
    descEn: "To-do lists",
    icon: CheckSquare,
  },
  {
    id: "google_drive",
    titleRu: "Google Диск",
    titleEn: "Google Drive",
    descRu: "10 последних файлов",
    descEn: "10 recent files",
    icon: FolderOpen,
  },
];

export function PluginsView({ isGuest = false, onRequireAuth, onChat, onSettings, onMore }: PluginsViewProps) {
  const lang = useLang();
  const ru = lang === "ru";
  const t = useT();
  const [showToken, setShowToken] = useState(false);
  const [hasSession, setHasSession] = useState(() => Boolean(auth.currentUser?.uid));

  const [state, setState] = useState<PluginsState>(() => loadPluginsState());
  const [googleAuthedNow, setGoogleAuthedNow] = useState(() => isGoogleAuthorizedNow());
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  const [driveFiles, setDriveFiles] = useState<DriveFile[] | null>(null);
  const [ghTokenInput, setGhTokenInput] = useState("");
  const [ghBusy, setGhBusy] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const [ghRepos, setGhRepos] = useState<GitHubRepoSummary[]>([]);
  const [ghReposLoading, setGhReposLoading] = useState(false);

  useEffect(
    () =>
      auth.onAuthStateChanged((user) => {
        setDriveFiles(null);
        setHasSession(Boolean(user?.uid));
        setGhTokenInput("");
        setShowToken(false);
        setGhRepos([]);
        setGhError(null);
        setGoogleError(null);
        setState(loadPluginsState());
        setGoogleAuthedNow(isGoogleAuthorizedNow());
      }),
    [],
  );

  const refresh = () => {
    setState(loadPluginsState());
    setGoogleAuthedNow(isGoogleAuthorizedNow());
  };

  useEffect(() => {
    const onChange = () => refresh();
    window.addEventListener("focus", onChange);
    window.addEventListener("igseek:plugins-changed", onChange);
    window.addEventListener("igseek:workspace-auth-changed", onChange);
    return () => {
      window.removeEventListener("focus", onChange);
      window.removeEventListener("igseek:plugins-changed", onChange);
      window.removeEventListener("igseek:workspace-auth-changed", onChange);
    };
  }, []);

  const github = !isGuest && hasSession && state.installed.github && state.github;

  const handleConnectGoogle = async () => {
    if (isGuest || !auth.currentUser?.uid) {
      onRequireAuth?.();
      return;
    }
    setGoogleBusy(true);
    setGoogleError(null);
    try {
      await connectGooglePluginsBundle();
      refresh();
    } catch (err: any) {
      setGoogleError(err?.message || (ru ? "Не удалось войти в Google." : "Failed to connect Google."));
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleDisconnectGoogle = () => {
    setDriveFiles(null);
    disconnectGooglePluginsBundle();
    refresh();
  };

  const handleToggleGoogleSubPlugin = async (id: PluginId) => {
    if (isGuest || !auth.currentUser?.uid) return onRequireAuth?.();
    if (id === "google_drive") {
      if (driveFiles) return setDriveFiles(null);
      const owner = auth.currentUser?.uid;
      setGoogleBusy(true);
      setGoogleError(null);
      try {
        const { accessToken } = await connectGoogleWorkspace(getWorkspaceUserEmail(), true);
        const files = await recentDriveFiles(accessToken);
        if (owner === auth.currentUser?.uid) setDriveFiles(files);
      } catch (error) {
        setGoogleError(error instanceof Error ? error.message : "Google Drive");
      } finally {
        setGoogleBusy(false);
      }
      return;
    }
    const currentlyOn = state.installed[id];
    if (!currentlyOn && !googleAuthedNow) {
      await handleConnectGoogle();
      return;
    }
    setPluginInstalled(id, !currentlyOn);
    refresh();
  };

  const handleConnectGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGuest || !auth.currentUser?.uid) return onRequireAuth?.();
    if (!ghTokenInput.trim()) return;
    setGhBusy(true);
    setGhError(null);
    try {
      const connection = await connectGitHubByToken(ghTokenInput);
      setGhTokenInput("");
      setShowToken(false);
      refresh();
      setGhReposLoading(true);
      const repos = await listGitHubRepos(6).catch(() => []);
      if (loadPluginsState().github === connection) setGhRepos(repos);
    } catch (err: any) {
      setGhError(err?.message || (ru ? "Ошибка авторизации GitHub." : "GitHub auth failed."));
    } finally {
      setGhBusy(false);
      setGhReposLoading(false);
    }
  };

  const handleLoadRepos = async () => {
    setGhReposLoading(true);
    setGhError(null);
    try {
      const repos = await listGitHubRepos(6);
      if (loadPluginsState().github === github) setGhRepos(repos);
    } catch (err: any) {
      setGhError(err?.message || (ru ? "Не удалось загрузить репозитории." : "Failed to load repos."));
    } finally {
      setGhReposLoading(false);
    }
  };

  const handleDisconnectGitHub = () => {
    disconnectGitHubPlugin();
    setGhRepos([]);
    refresh();
  };

  return (
    <div className="ig-connections">
      <header className="ig-plugins-header">
        <button type="button" className="ig-workspace-logo" onClick={onMore} aria-label={`IGseek AI · ${t("More")}`}>
          IGseek AI
        </button>
        <button type="button" className="ig-plugin-settings" onClick={onSettings} aria-label={t("Settings")}>
          <SlidersHorizontal aria-hidden="true" />
        </button>
        <button type="button" className="ig-plugin-back" onClick={onChat}>
          <ArrowLeft aria-hidden="true" />
          {ru ? "В чат" : t("Back to chat")}
        </button>
      </header>
      <div className="ig-connections-heading">
        <h1>{t("Plugins")}</h1>
        <p>{ru ? "Подключите сервисы к чату и помощнику." : "Connect services to chat and your assistant."}</p>
      </div>
      <div className="ig-connections-layout">
        <section id="ig-provider-google" aria-label="Google" className="ig-provider-detail">
          <div className="ig-google-heading">
            <span className="ig-google-icon">
              <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3V6.6H1.2C.4 8.2 0 10.1 0 12s.4 3.8 1.2 5.4l4-3.1Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.8c1.8 0 3.4.6 4.6 1.8l3.5-3.5C18 1.1 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.6l4 3.1c1-2.9 3.6-4.9 6.8-4.9Z"
                />
              </svg>
            </span>
            <h2>Google</h2>
            <button
              type="button"
              disabled={googleBusy}
              className="ig-google-login"
              onClick={googleAuthedNow ? handleDisconnectGoogle : handleConnectGoogle}
              aria-label={googleAuthedNow ? (ru ? "Отключить Google" : "Disconnect Google") : t("Sign in with Google")}
            >
              {googleAuthedNow ? (
                ru ? (
                  "Отключить"
                ) : (
                  "Disconnect"
                )
              ) : (
                <>
                  <span>{ru ? "Войти" : "Sign in"}</span>
                  <span>{t("Sign in with Google")}</span>
                </>
              )}
              {googleBusy ? <Loader2 className="animate-spin" /> : googleAuthedNow ? <LogOut /> : <ArrowUpRight />}
            </button>
          </div>
          <p className="ig-google-info">
            {ru ? "Один вход для почты, календаря и задач." : "One sign-in for mail, calendar and tasks."}
          </p>
          {googleAuthedNow && (
            <p className="ig-google-status">
              <Check aria-hidden="true" /> {getWorkspaceUserEmail() || (ru ? "Подключено" : "Connected")}
            </p>
          )}
          {googleError && <p role="alert">{googleError}</p>}
          <div className="ig-service-rows">
            {GOOGLE_PLUGINS.map((p) => {
              const Icon = p.icon;
              const drive = p.id === "google_drive";
              const installed = !isGuest && hasSession && Boolean(state.installed[p.id]);
              const title = ru ? p.titleRu : p.titleEn;
              const action = drive
                ? driveFiles
                  ? ru
                    ? "Скрыть"
                    : "Hide"
                  : ru
                    ? "Показать"
                    : "Show"
                : installed
                  ? ru
                    ? "Отключить"
                    : "Turn off"
                  : ru
                    ? "Установить"
                    : "Install";
              return (
                <div key={p.id} className="ig-service-row">
                  <Icon aria-hidden="true" />
                  <div>
                    <h3>{title}</h3>
                    <p>{ru ? p.descRu : p.descEn}</p>
                  </div>
                  <button
                    type="button"
                    disabled={googleBusy}
                    aria-label={`${title}: ${action}`}
                    aria-pressed={drive ? undefined : installed}
                    aria-expanded={drive ? Boolean(driveFiles) : undefined}
                    aria-description={
                      drive
                        ? ru
                          ? "Отдельный доступ только к метаданным файлов"
                          : "Separate permission for file metadata only"
                        : undefined
                    }
                    onClick={() => void handleToggleGoogleSubPlugin(p.id)}
                  >
                    {action}
                    {drive ? <ChevronRight /> : installed ? <Check /> : <Plus />}
                  </button>
                </div>
              );
            })}
          </div>
          {driveFiles && (
            <div className="mt-3 space-y-1 text-xs">
              {!driveFiles.length && (ru ? "Нет файлов" : "No files")}
              {driveFiles.map((file) => (
                <a
                  key={file.id}
                  className="block truncate px-2 py-1 hover:underline"
                  target="_blank"
                  rel="noreferrer"
                  href={"https://drive.google.com/open?id=" + encodeURIComponent(file.id)}
                >
                  {file.name}
                </a>
              ))}
            </div>
          )}
        </section>

        <section id="ig-provider-github" aria-label="GitHub" className="ig-provider-detail">
          <div className="ig-github-heading">
            <h2>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a10.9 10.9 0 0 1 5.76 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.58.23 2.75.11 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
              </svg>
              GitHub
            </h2>
            <p>
              {ru
                ? "Репозитории в чате, помощнике, Wave и Engine."
                : "Repositories in chat, Assistant, Wave and Engine."}
            </p>
          </div>
          <div className="ig-github-body">
            {github ? (
              <>
                <button type="button" onClick={handleDisconnectGitHub} className="ig-gh-disconnect">
                  <LogOut size={16} />
                  {ru ? "Отключить" : "Disconnect"}
                </button>
                <div className="mt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/25 p-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {github.avatarUrl && (
                        <img
                          src={github.avatarUrl}
                          alt={github.login}
                          className="h-8 w-8 rounded-full border border-border"
                        />
                      )}
                      <div>
                        <p className="text-xs font-semibold text-foreground">{github.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          @{github.login} · {github.publicRepos} {ru ? "публ. репозиториев" : "public repos"}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleLoadRepos()}
                      disabled={ghReposLoading}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-medium text-foreground hover:bg-muted"
                    >
                      <RefreshCw className={`h-3 w-3 ${ghReposLoading ? "animate-spin" : ""}`} />
                      {ru ? "Репозитории" : "Repos"}
                    </button>
                  </div>

                  {ghRepos.length > 0 && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {ghRepos.map((repo) => (
                        <a
                          key={repo.id}
                          href={repo.htmlUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-start justify-between gap-2 rounded-xl border border-border/60 bg-muted/15 p-2.5 text-left transition-colors hover:border-foreground/35 hover:bg-muted/35"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-foreground">{repo.fullName}</p>
                            {repo.description && (
                              <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                                {repo.description}
                              </p>
                            )}
                          </div>
                          <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : isGuest || !hasSession ? (
              <>
                <p>
                  {ru ? "Для подключения GitHub войдите в аккаунт IGseek." : "Sign in to IGseek to connect GitHub."}
                </p>
                {onRequireAuth && (
                  <button type="button" className="ig-gh-connect" onClick={onRequireAuth}>
                    {ru ? "Войти в IGseek" : "Sign in to IGseek"} <ArrowRight />
                  </button>
                )}
              </>
            ) : (
              <form onSubmit={handleConnectGitHub}>
                <div className="ig-token-heading">
                  <label htmlFor="ig-github-token">{ru ? "Токен GitHub" : "GitHub token"}</label>
                  <a
                    href="https://github.com/settings/personal-access-tokens/new"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {ru ? "Создать токен" : "Create token"} <ArrowUpRight />
                  </a>
                </div>
                <div className="ig-token-input">
                  <KeyRound aria-hidden="true" />
                  <input
                    id="ig-github-token"
                    type={showToken ? "text" : "password"}
                    autoComplete="off"
                    spellCheck={false}
                    value={ghTokenInput}
                    onChange={(event) => setGhTokenInput(event.target.value)}
                    placeholder={ru ? "Вставьте токен" : "Paste token"}
                  />
                  <button
                    type="button"
                    aria-label={showToken ? t("Hide password") : t("Show password")}
                    onClick={() => setShowToken(!showToken)}
                  >
                    {showToken ? <EyeOff /> : <Eye />}
                  </button>
                </div>
                <button type="submit" className="ig-gh-connect" disabled={ghBusy || !ghTokenInput.trim()}>
                  {ru ? "Подключить GitHub" : "Connect GitHub"}
                  {ghBusy ? <Loader2 className="animate-spin" /> : <ArrowRight />}
                </button>
              </form>
            )}
            {ghError && <p role="alert">{ghError}</p>}
            {hasSession && !isGuest && (
              <div className="ig-github-note">
                <ShieldCheck aria-hidden="true" />
                <div>
                  <p>
                    {ru
                      ? "Токен хранится в этой вкладке до выхода. Перед записью вы сможете проверить изменения."
                      : "Your token stays in this tab until sign-out. Review changes before writing."}
                  </p>
                  <details>
                    <summary>{ru ? "Доступ к репозиториям" : "Repository access"}</summary>
                    <p>
                      {ru
                        ? "Токен передаётся только GitHub. По запросу модель получает данные репозитория. Для записи дайте нужным репозиториям права Read and write на Contents, Issues или Pull requests."
                        : "Your token goes only to GitHub. The model receives requested repository data. Grant Read and write for Contents, Issues or Pull requests only where needed."}
                    </p>
                  </details>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
