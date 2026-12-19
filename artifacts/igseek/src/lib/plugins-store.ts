import {
  clearWorkspaceAccessToken,
  connectGoogleWorkspace,
  getWorkspaceAccessToken,
  getWorkspaceUserEmail,
} from "./google-workspace-auth";

export type PluginId =
  | "google_gmail"
  | "google_calendar"
  | "google_tasks"
  | "google_drive"
  | "github";

export interface GitHubConnection {
  token: string;
  login: string;
  name: string;
  avatarUrl: string;
  publicRepos: number;
  connectedAt: string;
}

export interface GitHubRepoSummary {
  id: number;
  fullName: string;
  description: string;
  private: boolean;
  htmlUrl: string;
  language: string | null;
  updatedAt: string;
}

export interface PluginsState {
  /** By default NO plugins are installed in Chat or Assistant until the user connects/installs them. */
  installed: Record<PluginId, boolean>;
  googleAccountEmail: string | null;
  github: GitHubConnection | null;
}

const PLUGINS_KEY = "igseek:installed_plugins_v1";

const DEFAULT_INSTALLED: Record<PluginId, boolean> = {
  google_gmail: false,
  google_calendar: false,
  google_tasks: false,
  google_drive: false,
  github: false,
};

export const GOOGLE_PLUGIN_IDS: readonly PluginId[] = [
  "google_gmail",
  "google_calendar",
  "google_tasks",
  "google_drive",
];

function emitPluginsChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("igseek:plugins-changed"));
}

export function loadPluginsState(): PluginsState {
  if (typeof window === "undefined") {
    return { installed: { ...DEFAULT_INSTALLED }, googleAccountEmail: null, github: null };
  }
  try {
    const raw = window.localStorage.getItem(PLUGINS_KEY);
    if (!raw) {
      return { installed: { ...DEFAULT_INSTALLED }, googleAccountEmail: null, github: null };
    }
    const parsed = JSON.parse(raw) as Partial<PluginsState>;
    const installed: Record<PluginId, boolean> = {
      ...DEFAULT_INSTALLED,
      ...(parsed.installed || {}),
      google_drive: false, // Drive uses one-time authorization, never a persisted connection.
    };
    return {
      installed,
      googleAccountEmail: typeof parsed.googleAccountEmail === "string" ? parsed.googleAccountEmail : null,
      github: parsed.github && typeof parsed.github.token === "string" ? parsed.github : null,
    };
  } catch {
    return { installed: { ...DEFAULT_INSTALLED }, googleAccountEmail: null, github: null };
  }
}

export function savePluginsState(next: PluginsState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLUGINS_KEY, JSON.stringify(next));
    emitPluginsChanged();
  } catch {}
}

export function isPluginInstalled(id: PluginId): boolean {
  return Boolean(loadPluginsState().installed[id]);
}

export function countInstalledPlugins(): number {
  const { installed } = loadPluginsState();
  return (Object.values(installed) as boolean[]).filter(Boolean).length;
}

export function setPluginInstalled(id: PluginId, value: boolean): PluginsState {
  const state = loadPluginsState();
  state.installed[id] = value;
  savePluginsState(state);
  return state;
}

/**
 * Connect Gmail, Calendar and Tasks. Drive authorization is separate.
 */
export async function connectGooglePluginsBundle(): Promise<{
  email: string | null;
  state: PluginsState;
}> {
  const res = await connectGoogleWorkspace();
  const state = loadPluginsState();
  for (const id of GOOGLE_PLUGIN_IDS) {
    state.installed[id] = id !== "google_drive";
  }
  state.googleAccountEmail = res.userEmail || getWorkspaceUserEmail();
  savePluginsState(state);
  return { email: state.googleAccountEmail, state };
}

export function disconnectGooglePluginsBundle(): PluginsState {
  clearWorkspaceAccessToken();
  const state = loadPluginsState();
  for (const id of GOOGLE_PLUGIN_IDS) {
    state.installed[id] = false;
  }
  state.googleAccountEmail = null;
  savePluginsState(state);
  return state;
}

export function isGoogleAuthorizedNow(): boolean {
  return Boolean(getWorkspaceAccessToken());
}

/**
 * Verify a GitHub Personal Access Token against https://api.github.com/user
 * and install/activate the GitHub plugin.
 */
export async function connectGitHubByToken(rawToken: string): Promise<GitHubConnection> {
  const token = rawToken.trim();
  if (!token || token.length < 10) {
    throw new Error("Введите корректный GitHub Personal Access Token.");
  }
  const resp = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
    },
  });
  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new Error("Токен GitHub недействителен или не имеет нужных прав.");
    }
    throw new Error(`Ошибка проверки GitHub (HTTP ${resp.status}).`);
  }
  const data = (await resp.json()) as {
    login?: string;
    name?: string;
    avatar_url?: string;
    public_repos?: number;
  };
  if (!data?.login) {
    throw new Error("Не удалось получить профиль GitHub по этому токену.");
  }
  const connection: GitHubConnection = {
    token,
    login: data.login,
    name: data.name || data.login,
    avatarUrl: data.avatar_url || "",
    publicRepos: Number(data.public_repos || 0),
    connectedAt: new Date().toISOString(),
  };
  const state = loadPluginsState();
  state.github = connection;
  state.installed.github = true;
  savePluginsState(state);
  return connection;
}

export function disconnectGitHubPlugin(): PluginsState {
  const state = loadPluginsState();
  state.github = null;
  state.installed.github = false;
  savePluginsState(state);
  return state;
}

export function getGitHubConnection(): GitHubConnection | null {
  const state = loadPluginsState();
  if (!state.installed.github || !state.github?.token) return null;
  return state.github;
}

export async function listGitHubRepos(limit = 8): Promise<GitHubRepoSummary[]> {
  const gh = getGitHubConnection();
  if (!gh) throw new Error("GitHub plugin is not connected.");
  const resp = await fetch(
    `https://api.github.com/user/repos?sort=updated&per_page=${Math.min(20, Math.max(1, limit))}`,
    {
      headers: {
        Authorization: `Bearer ${gh.token}`,
        Accept: "application/vnd.github+json",
      },
    },
  );
  if (!resp.ok) {
    throw new Error(`GitHub API error (HTTP ${resp.status})`);
  }
  const arr = (await resp.json()) as any[];
  return (Array.isArray(arr) ? arr : []).map((r) => ({
    id: Number(r.id),
    fullName: String(r.full_name || r.name || ""),
    description: String(r.description || ""),
    private: Boolean(r.private),
    htmlUrl: String(r.html_url || ""),
    language: r.language ? String(r.language) : null,
    updatedAt: String(r.updated_at || ""),
  }));
}
