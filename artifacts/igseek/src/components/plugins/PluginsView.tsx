import { connectGoogleWorkspace, getWorkspaceUserEmail } from "@/lib/google-workspace-auth";
import { recentDriveFiles, type DriveFile } from "@/lib/google-drive";
import { auth } from "@/lib/firebase";
import { useEffect, useState } from "react";
import {
  Calendar,
  Check,
  CheckSquare,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Github,
  LayoutGrid,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useLang } from "@/lib/i18n";
import {
  connectGitHubByToken,
  connectGooglePluginsBundle,
  countInstalledPlugins,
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
    titleRu: "Gmail (Почта)",
    titleEn: "Gmail",
    descRu: "Чтение, поиск, сортировка и отправка писем прямо из чата и ассистента.",
    descEn: "Read, search, triage, and send emails from Chat and Assistant.",
    icon: Mail,
  },
  {
    id: "google_calendar",
    titleRu: "Google Календарь",
    titleEn: "Google Calendar",
    descRu: "Просмотр расписания, создание встреч, напоминаний и событий.",
    descEn: "View schedules, create events, meetings, and reminders.",
    icon: Calendar,
  },
  {
    id: "google_tasks",
    titleRu: "Google Tasks (Задачи)",
    titleEn: "Google Tasks",
    descRu: "Создание, обновление и выполнение списков дел и задач.",
    descEn: "Create, update, and complete to-do lists and tasks.",
    icon: CheckSquare,
  },
  {
    id: "google_drive",
    titleRu: "Google Диск",
    titleEn: "Google Drive",
    descRu: "Показать 10 последних файлов. Только метаданные, без чтения содержимого.",
    descEn: "Show 10 recent files. Metadata only, no file contents.",
    icon: FolderOpen,
  },
];

export function PluginsView({ isGuest = false, onRequireAuth }: PluginsViewProps) {
  const lang = useLang();
  const ru = lang === "ru";
  const [provider, setProvider] = useState<"google" | "github">("google");

  const [state, setState] = useState<PluginsState>(() => loadPluginsState());
  const [googleAuthedNow, setGoogleAuthedNow] = useState(() => isGoogleAuthorizedNow());
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  const [driveFiles, setDriveFiles] = useState<DriveFile[] | null>(null);
  useEffect(() => auth.onAuthStateChanged(() => setDriveFiles(null)), []);
  const [ghTokenInput, setGhTokenInput] = useState("");
  const [ghBusy, setGhBusy] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const [ghRepos, setGhRepos] = useState<GitHubRepoSummary[]>([]);
  const [ghReposLoading, setGhReposLoading] = useState(false);

  const refresh = () => {
    setState(loadPluginsState());
    setGoogleAuthedNow(isGoogleAuthorizedNow());
  };

  useEffect(() => {
    const onChange = () => refresh();
    window.addEventListener("igseek:plugins-changed", onChange);
    window.addEventListener("igseek:workspace-auth-changed", onChange);
    return () => {
      window.removeEventListener("igseek:plugins-changed", onChange);
      window.removeEventListener("igseek:workspace-auth-changed", onChange);
    };
  }, []);

  const installedCount = countInstalledPlugins();
  const anyGoogleInstalled = GOOGLE_PLUGINS.some((p) => state.installed[p.id]);

  const handleConnectGoogle = async () => {
    if (isGuest) {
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
    if (isGuest) return onRequireAuth?.();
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
    if (!ghTokenInput.trim()) return;
    setGhBusy(true);
    setGhError(null);
    try {
      await connectGitHubByToken(ghTokenInput);
      setGhTokenInput("");
      refresh();
      setGhReposLoading(true);
      const repos = await listGitHubRepos(6).catch(() => []);
      setGhRepos(repos);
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
      setGhRepos(repos);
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
      <header className="ig-connections-heading">
        <h2>{ru ? "Плагины" : "Plugins"}</h2>
        <p>{ru ? "Выберите сервис и настройте его доступ в IGseek." : "Choose a service and manage its access in IGseek."}</p>
      </header>
      <div className="ig-connections-layout">
        <nav className="ig-provider-list" aria-label={ru ? "Сервисы" : "Services"}>
          {([
            ["google", "Google", LayoutGrid, googleAuthedNow && anyGoogleInstalled],
            ["github", "GitHub", Github, Boolean(state.installed.github && state.github)],
          ] as const).map(([id, name, Icon, connected]) => (
            <button type="button" key={id} aria-pressed={provider === id}
              aria-controls={`ig-provider-${id}`} onClick={() => setProvider(id)}>
              <Icon size={16} aria-hidden="true" />
              <span>{name}</span>
              {connected && <ShieldCheck size={14} aria-label={ru ? "Подключено" : "Connected"} />}
            </button>
          ))}
          <span className="ig-provider-count">{ru ? "Установлено" : "Installed"}: {installedCount}</span>
        </nav>
        <section id="ig-provider-google" aria-label="Google" className="ig-provider-detail" hidden={provider !== "google"}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border/70 bg-muted/40">
              <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
                <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
                <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24Z" />
                <path fill="#FBBC05" d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3V6.6H1.2C.4 8.2 0 10.1 0 12s.4 3.8 1.2 5.4l4-3.1Z" />
                <path fill="#EA4335" d="M12 4.8c1.8 0 3.4.6 4.6 1.8l3.5-3.5C18 1.1 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.6l4 3.1c1-2.9 3.6-4.9 6.8-4.9Z" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  {ru ? "Сервисы Google" : "Google Services"}
                </h3>
                {googleAuthedNow && anyGoogleInstalled && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-500">
                    <ShieldCheck className="h-3 w-3" />
                    {ru ? "Подключено" : "Connected"}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {ru
                  ? "Один вход для Gmail, Календаря и Задач. Доступ к Диску запрашивается отдельно."
                  : "One sign-in for Gmail, Calendar and Tasks. Drive asks for separate permission."}
              </p>
              {state.googleAccountEmail && anyGoogleInstalled && (
                <p className="mt-1 text-[11px] font-medium text-foreground/80">
                  {state.googleAccountEmail}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {googleAuthedNow && anyGoogleInstalled ? (
              <button
                type="button"
                disabled={googleBusy}
                onClick={handleDisconnectGoogle}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <LogOut className="h-3.5 w-3.5" />
                {ru ? "Отключить" : "Disconnect"}
              </button>
            ) : (
              <button
                type="button"
                disabled={googleBusy}
                onClick={() => void handleConnectGoogle()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-foreground px-3.5 py-2 text-xs font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {googleBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {ru ? "Войти через Google" : "Sign in with Google"}
              </button>
            )}
          </div>
        </div>

        {googleError && (
          <p role="alert" className="mt-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {googleError}
          </p>
        )}

        <div className="ig-service-rows">
          {GOOGLE_PLUGINS.map((p) => {
            const Icon = p.icon;
            const installed = Boolean(state.installed[p.id]);
            return (
              <div
                key={p.id}
                className="ig-service-row"
              >
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-foreground/8 text-foreground">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground">{ru ? p.titleRu : p.titleEn}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                      {ru ? p.descRu : p.descEn}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={googleBusy}
                  aria-label={`${ru ? p.titleRu : p.titleEn}: ${p.id === "google_drive" ? (driveFiles ? (ru ? "Скрыть" : "Hide") : (ru ? "Показать" : "Show")) : installed ? (ru ? "Отключить" : "Turn off") : (ru ? "Установить" : "Install")}`}
                  aria-pressed={p.id === "google_drive" ? undefined : installed}
                  aria-expanded={p.id === "google_drive" ? Boolean(driveFiles) : undefined}
                  onClick={() => void handleToggleGoogleSubPlugin(p.id)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    installed
                      ? "bg-foreground text-background"
                      : "border border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {p.id === "google_drive"
                    ? driveFiles ? (ru ? "Скрыть" : "Hide") : (ru ? "Показать" : "Show")
                    : installed ? (ru ? "Вкл" : "On") : ru ? "Установить" : "Install"}
                </button>
              </div>
            );
          })}
        </div>
        {driveFiles && (
          <div className="mt-3 space-y-1 text-xs">
            {!driveFiles.length && (ru ? "Нет файлов" : "No files")}
            {driveFiles.map(file => (
              <a key={file.id} className="block truncate px-2 py-1 hover:underline"
                target="_blank" rel="noreferrer" href={"https://drive.google.com/open?id=" + encodeURIComponent(file.id)}>
                {file.name}
              </a>
            ))}
          </div>
        )}
      </section>

      {/* GitHub Plugin (Personal Access Token) */}
      <section id="ig-provider-github" aria-label="GitHub" className="ig-provider-detail" hidden={provider !== "github"}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border/70 bg-muted/40 text-foreground">
              <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden="true">
                <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a10.9 10.9 0 0 1 5.76 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.58.23 2.75.11 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">GitHub</h3>
                {state.installed.github && state.github && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-500">
                    <Check className="h-3 w-3" />
                    @{state.github.login}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {ru
                  ? "Один токен для чата, ассистента, Wave и Engine. Для записи дайте нужным репозиториям права Read and write на Contents, Issues или Pull requests."
                  : "One token for Chat, Assistant, Wave and Engine. Grant Read and write for Contents, Issues or Pull requests only where needed."}
              </p>
            </div>
          </div>

          {state.installed.github && state.github && (
            <button
              type="button"
              onClick={handleDisconnectGitHub}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <LogOut className="h-3.5 w-3.5" />
              {ru ? "Отключить" : "Disconnect"}
            </button>
          )}
        </div>

        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {ru
            ? "Токен хранится в этой вкладке до выхода и передаётся только GitHub. По запросу модель получает данные репозитория. Перед записью вы увидите изменения."
            : "Your token stays in this tab until sign-out and goes only to GitHub. The model receives requested repository data. Review changes before writing."}
        </p>
        <a className="mt-2 inline-block text-xs underline" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">{ru ? "Создать токен GitHub" : "Create GitHub token"}</a>
        {!state.installed.github || !state.github ? (
          <form onSubmit={(e) => void handleConnectGitHub(e)} className="mt-4 flex flex-col gap-2 sm:flex-row">
            <div className="flex flex-1 items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2">
              <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                aria-label={ru ? "Токен GitHub" : "GitHub token"} type="password" autoComplete="off" spellCheck={false}
                value={ghTokenInput}
                onChange={(e) => setGhTokenInput(e.target.value)}
                placeholder={ru ? "Вставьте GitHub токен (ghp_... или github_pat_...)" : "Paste GitHub token (ghp_... or github_pat_...)"}
                className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
              />
            </div>
            <button
              type="submit"
              disabled={ghBusy || !ghTokenInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-foreground px-4 py-2 text-xs font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-45"
            >
              {ghBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {ru ? "Подключить GitHub" : "Connect GitHub"}
            </button>
          </form>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/25 p-3">
              <div className="flex items-center gap-2.5">
                {state.github.avatarUrl && (
                  <img
                    src={state.github.avatarUrl}
                    alt={state.github.login}
                    className="h-8 w-8 rounded-full border border-border"
                  />
                )}
                <div>
                  <p className="text-xs font-semibold text-foreground">{state.github.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    @{state.github.login} · {state.github.publicRepos}{" "}
                    {ru ? "публ. репозиториев" : "public repos"}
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
        )}

        {ghError && (
          <p role="alert" className="mt-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {ghError}
          </p>
        )}
      </section>
      </div>
    </div>
  );
}
