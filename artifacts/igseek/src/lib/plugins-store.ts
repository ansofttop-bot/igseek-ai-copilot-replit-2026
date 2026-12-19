import {
  clearWorkspaceAccessToken,
  connectGoogleWorkspace,
  getWorkspaceAccessToken,
  getWorkspaceUserEmail,
} from "./google-workspace-auth";

import { auth } from "./firebase";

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

// PATs stay in this tab, outside the settings and cloud sync payloads.
const GITHUB_SESSION = "igseek:github-session";
let githubSession: { uid: string; connection: GitHubConnection } | null = null;
let generation = 0;

function clearSession() {
  generation++;
  githubSession = null;
  try { window.sessionStorage.removeItem(GITHUB_SESSION); } catch {}
}

if (typeof window !== "undefined") {
  // Older connections were not scoped to a user. Never assign them to the next login.
  try {
    localStorage.removeItem("igseek:github_token");
    localStorage.removeItem("igseek:github_user");
    const old = JSON.parse(localStorage.getItem(PLUGINS_KEY) || "null");
    if (old?.github) localStorage.setItem(PLUGINS_KEY, JSON.stringify({
      ...old, github: null, installed: { ...old.installed, github: false },
    }));
  } catch {}
  auth.onAuthStateChanged(user => {
    if (!user || (githubSession && githubSession.uid !== user.uid)) clearSession();
    else if (!githubSession) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(GITHUB_SESSION) || "null");
        if (saved?.uid === user.uid && saved.connection?.token) githubSession = saved;
        else clearSession();
      } catch { clearSession(); }
    }
    emitPluginsChanged();
  });
}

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
  let parsed: Partial<PluginsState> = {};
  try { parsed = JSON.parse(window.localStorage.getItem(PLUGINS_KEY) || "{}") || {}; } catch {}
  const github = getGitHubConnection();
  return {
    installed: { ...DEFAULT_INSTALLED, ...parsed.installed, google_drive: false, github: Boolean(github) },
    googleAccountEmail: typeof parsed.googleAccountEmail === "string" ? parsed.googleAccountEmail : null,
    github,
  };
}

export function savePluginsState(next: PluginsState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLUGINS_KEY, JSON.stringify({
      ...next, github: null, installed: { ...next.installed, github: false },
    }));
  } catch {}
  emitPluginsChanged();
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
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Сначала войдите в IGseek.");
  const version = ++generation;
  const token = rawToken.trim();
  if (!token || token.length < 10) {
    throw new Error("Введите корректный GitHub Personal Access Token.");
  }
  const resp = await fetch("https://api.github.com/user", {
    redirect: "error", cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(15000),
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
  if (auth.currentUser?.uid !== uid || version !== generation) throw new Error("Подключение отменено.");
  githubSession = { uid, connection };
  try { window.sessionStorage.setItem(GITHUB_SESSION, JSON.stringify(githubSession)); } catch {}
  emitPluginsChanged();
  return connection;
}

export function disconnectGitHubPlugin(): PluginsState {
  clearSession();
  emitPluginsChanged();
  return loadPluginsState();
}

export function getGitHubConnection(): GitHubConnection | null {
  return githubSession && auth.currentUser?.uid === githubSession.uid ? githubSession.connection : null;
}

export async function listGitHubRepos(limit = 8): Promise<GitHubRepoSummary[]> {
  const gh = getGitHubConnection();
  if (!gh) throw new Error("GitHub plugin is not connected.");
  const resp = await fetch(
    `https://api.github.com/user/repos?sort=updated&per_page=${Math.min(20, Math.max(1, limit))}`,
    {
      redirect: "error", cache: "no-store", credentials: "omit",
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
