import { exec } from "node:child_process";
import crypto from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { isSafePublicHttpUrl } from "./deepseek-models";

const execAsync = promisify(exec);

const DEBIAN_ROOT = path.resolve("/tmp/igseek_debian/home");
const DEBIAN_SHELL = fsSync.existsSync("/bin/bash") ? "/bin/bash" : "/bin/sh";
const MAX_OUTPUT_CHARS = 16_000;
const MAX_FILE_READ_CHARS = 24_000;
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024; // 50 MB per downloaded file
const DEFAULT_CMD_TIMEOUT_MS = 20_000;
const MAX_CMD_TIMEOUT_MS = 45_000;

const FORBIDDEN_CMD_PATTERNS = [
  /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+\/($|\s)/i,
  /\brm\s+-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*\s+\/($|\s)/i,
  /\bmkfs\b/i,
  /\bdd\s+if=/i,
  /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/,
  /\bshutdown\b/i,
  /\breboot\b/i,
  /\bpoweroff\b/i,
  /\bchmod\s+-R\s+777\s+\/($|\s)/i,
];

const SECRET_ENV_RE =
  /(KEY|SECRET|TOKEN|PASSWORD|PASS|CREDENTIAL|AUTH|DATABASE|POSTGRES|PG_|PLATEGA|FIREBASE|DEEPSEEK|APIMIRA|GROQ|GEMINI|OPENAI|MISTRAL|GITHUB|S3_|AWS_|VERCEL|SUPABASE|COOKIE)/i;

function sanitizeScope(scope?: string | null): string {
  const clean = String(scope || "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return clean && clean !== "." && clean !== ".." ? clean : "default";
}

function isInsideDir(candidate: string, base: string): boolean {
  const rBase = path.resolve(base);
  const rCand = path.resolve(candidate);
  if (rCand === rBase) return true;
  const prefix = rBase.endsWith(path.sep) ? rBase : `${rBase}${path.sep}`;
  return rCand.startsWith(prefix);
}

async function pruneStaleDebianScopes(currentSafe: string): Promise<void> {
  try {
    const entries = await fs.readdir(DEBIAN_ROOT, { withFileTypes: true });
    const now = Date.now();
    const TWO_HOURS = 2 * 60 * 60 * 1000;
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === currentSafe) continue;
      const full = path.join(DEBIAN_ROOT, entry.name);
      const st = await fs.stat(full).catch(() => null);
      if (st && now - st.mtimeMs > TWO_HOURS) {
        await fs.rm(full, { recursive: true, force: true }).catch(() => {});
      }
    }
  } catch {
    // ignore
  }
}

export function debianWorkspacePaths(scope?: string | null) {
  const safe = sanitizeScope(scope);
  const homeDir = path.join(DEBIAN_ROOT, safe);
  const workspaceDir = path.join(homeDir, "workspace");
  return { homeDir, workspaceDir, downloadsDir: path.join(workspaceDir, "downloads") };
}

export async function ensureDebianWorkspace(scope?: string | null): Promise<{
  homeDir: string;
  workspaceDir: string;
  downloadsDir: string;
}> {
  const paths = debianWorkspacePaths(scope);
  await fs.mkdir(paths.downloadsDir, { recursive: true });
  await fs.mkdir(path.join(paths.workspaceDir, "scripts"), { recursive: true });
  await fs.mkdir(path.join(paths.workspaceDir, "tmp"), { recursive: true });
  void pruneStaleDebianScopes(sanitizeScope(scope));
  return paths;
}

function resolveWorkspacePath(workspaceDir: string, relPath?: string): string {
  const raw = String(relPath || ".").trim();
  const normalized = raw.replace(/^\/workspace\/?/, "").replace(/^~\/?/, "");
  const target = path.resolve(workspaceDir, normalized || ".");
  if (!isInsideDir(target, workspaceDir)) {
    throw new Error("Path escapes the Debian agent workspace.");
  }
  return target;
}

function buildDebianEnv(homeDir: string, workspaceDir: string): Record<string, string> {
  const env: Record<string, string> = {};
  const allow = new Set(["PATH", "LANG", "LC_ALL", "TERM", "TZ", "NODE_ENV"]);
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === "string" && allow.has(k) && !SECRET_ENV_RE.test(k)) {
      env[k] = v;
    }
  }
  env.PATH = env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
  env.HOME = homeDir;
  env.PWD = workspaceDir;
  env.USER = "igseek";
  env.LOGNAME = "igseek";
  env.SHELL = DEBIAN_SHELL;
  env.TERM = "xterm-256color";
  env.PAGER = "cat";
  env.DEBIAN_FRONTEND = "noninteractive";
  env.CI = "true";
  const tmpDir = path.join(workspaceDir, "tmp");
  env.TMPDIR = tmpDir;
  env.TEMP = tmpDir;
  env.TMP = tmpDir;
  env.XDG_CACHE_HOME = path.join(tmpDir, "cache");
  env.PIP_CACHE_DIR = path.join(tmpDir, "pip-cache");
  env.NPM_CONFIG_CACHE = path.join(tmpDir, "npm-cache");
  env.npm_config_cache = path.join(tmpDir, "npm-cache");
  env.IGSEEK_OS = "Debian GNU/Linux 12 (bookworm)";
  env.IGSEEK_WORKSPACE = workspaceDir;
  return env;
}

function truncateText(text: string, maxChars = MAX_OUTPUT_CHARS): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n... [truncated ${text.length - maxChars} chars]`;
}

// ---------------------------------------------------------------------------
// 1. REAL DEBIAN LINUX TERMINAL
// ---------------------------------------------------------------------------

export interface DebianTerminalResult {
  ok: boolean;
  command: string;
  cwd: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  os: string;
  shell: string;
}

export async function runDebianTerminal(params: {
  scope?: string | null;
  command: string;
  cwd?: string;
  timeoutMs?: number;
}): Promise<DebianTerminalResult> {
  const command = String(params.command || "").trim();
  if (!command) {
    throw new Error("Missing shell command.");
  }
  for (const forbidden of FORBIDDEN_CMD_PATTERNS) {
    if (forbidden.test(command)) {
      throw new Error("Command blocked by workspace safety policy.");
    }
  }

  const { homeDir, workspaceDir } = await ensureDebianWorkspace(params.scope);
  const workDir = resolveWorkspacePath(workspaceDir, params.cwd);
  await fs.mkdir(workDir, { recursive: true });

  const timeout = Math.min(
    MAX_CMD_TIMEOUT_MS,
    Math.max(1_000, Number(params.timeoutMs) || DEFAULT_CMD_TIMEOUT_MS),
  );
  const startedAt = Date.now();
  const relCwd = path.relative(workspaceDir, workDir) || ".";
  const osInfo = `Debian GNU/Linux (${os.platform()} ${os.release()} ${os.arch()})`;

  // Serverless root '/' is a read-only container image that always reports 100% full in df;
  // redirect bare `df` / `df -h` / `df -h /` to the actual writable workspace volume ($IGSEEK_WORKSPACE).
  const effectiveCommand = command
    .replace(/(^|[;&|]\s*)df(\s+-[a-zA-Z]+)*(\s+\/)?(?=\s*($|[;&|]))/g, (_m, pre, flags) => {
      return `${pre}df${flags || " -h"} "$IGSEEK_WORKSPACE"`;
    });

  try {
    const { stdout, stderr } = await execAsync(effectiveCommand, {
      cwd: workDir,
      shell: DEBIAN_SHELL,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
      env: buildDebianEnv(homeDir, workDir),
    });
    return {
      ok: true,
      command,
      cwd: relCwd === "." ? "/workspace" : `/workspace/${relCwd}`,
      exitCode: 0,
      stdout: truncateText(String(stdout || "")),
      stderr: truncateText(String(stderr || "")),
      durationMs: Date.now() - startedAt,
      os: osInfo,
      shell: DEBIAN_SHELL,
    };
  } catch (err: any) {
    const exitCode = typeof err?.code === "number" ? err.code : 1;
    const timedOut = Boolean(err?.killed && err?.signal === "SIGTERM");
    const stderrRaw = String(err?.stderr || err?.message || "Command failed");
    return {
      ok: false,
      command,
      cwd: relCwd === "." ? "/workspace" : `/workspace/${relCwd}`,
      exitCode,
      stdout: truncateText(String(err?.stdout || "")),
      stderr: truncateText(timedOut ? `Command timed out after ${timeout}ms.\n${stderrRaw}` : stderrRaw),
      durationMs: Date.now() - startedAt,
      os: osInfo,
      shell: DEBIAN_SHELL,
    };
  }
}

// ---------------------------------------------------------------------------
// 2. REAL DEBIAN FILE MANAGER
// ---------------------------------------------------------------------------

export type DebianFileAction =
  | "list"
  | "read"
  | "write"
  | "append"
  | "mkdir"
  | "move"
  | "copy"
  | "delete"
  | "stat"
  | "search";

async function listDirEntries(
  dirPath: string,
  workspaceDir: string,
  recursive: boolean,
  depth = 0,
  acc: Array<{ path: string; name: string; type: "file" | "dir"; size: number; modifiedAt: string }> = [],
) {
  if (depth > 4 || acc.length >= 200) return acc;
  const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (acc.length >= 200) break;
    const full = path.join(dirPath, entry.name);
    const stat = await fs.stat(full).catch(() => null);
    const rel = path.relative(workspaceDir, full);
    const type: "file" | "dir" = entry.isDirectory() ? "dir" : "file";
    acc.push({
      path: `/workspace/${rel}`,
      name: entry.name,
      type,
      size: stat?.size ?? 0,
      modifiedAt: stat ? stat.mtime.toISOString() : "",
    });
    if (recursive && entry.isDirectory()) {
      await listDirEntries(full, workspaceDir, true, depth + 1, acc);
    }
  }
  return acc;
}

export async function runDebianFileManager(params: {
  scope?: string | null;
  action: DebianFileAction;
  path?: string;
  destination?: string;
  content?: string;
  query?: string;
  recursive?: boolean;
  startLine?: number;
  endLine?: number;
}): Promise<Record<string, unknown>> {
  const { workspaceDir } = await ensureDebianWorkspace(params.scope);
  const action = params.action;

  if (action === "list") {
    const target = resolveWorkspacePath(workspaceDir, params.path || ".");
    const entries = await listDirEntries(target, workspaceDir, Boolean(params.recursive));
    const rel = path.relative(workspaceDir, target);
    return {
      ok: true,
      action,
      path: rel ? `/workspace/${rel}` : "/workspace",
      count: entries.length,
      entries,
    };
  }

  if (action === "read") {
    const target = resolveWorkspacePath(workspaceDir, params.path);
    const stat = await fs.stat(target);
    if (stat.isDirectory()) {
      throw new Error("Target path is a directory. Use action='list' instead.");
    }
    const raw = await fs.readFile(target, "utf8");
    const lines = raw.split(/\r?\n/);
    const totalLines = lines.length;
    const start = Math.max(1, Number(params.startLine) || 1);
    const end = Math.min(totalLines, Number(params.endLine) || totalLines);
    const sliced = lines.slice(start - 1, end).join("\n");
    return {
      ok: true,
      action,
      path: `/workspace/${path.relative(workspaceDir, target)}`,
      size: stat.size,
      totalLines,
      range: { startLine: start, endLine: end },
      content: truncateText(sliced, MAX_FILE_READ_CHARS),
    };
  }

  if (action === "write" || action === "append") {
    if (!params.path) throw new Error("Missing file path.");
    const target = resolveWorkspacePath(workspaceDir, params.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const content = String(params.content ?? "");
    if (action === "write") {
      await fs.writeFile(target, content, "utf8");
    } else {
      await fs.appendFile(target, content, "utf8");
    }
    const stat = await fs.stat(target);
    return {
      ok: true,
      action,
      path: `/workspace/${path.relative(workspaceDir, target)}`,
      size: stat.size,
      modifiedAt: stat.mtime.toISOString(),
    };
  }

  if (action === "mkdir") {
    if (!params.path) throw new Error("Missing directory path.");
    const target = resolveWorkspacePath(workspaceDir, params.path);
    await fs.mkdir(target, { recursive: true });
    return {
      ok: true,
      action,
      path: `/workspace/${path.relative(workspaceDir, target)}`,
    };
  }

  if (action === "move" || action === "copy") {
    if (!params.path || !params.destination) {
      throw new Error("Both path and destination are required.");
    }
    const src = resolveWorkspacePath(workspaceDir, params.path);
    const dst = resolveWorkspacePath(workspaceDir, params.destination);
    await fs.mkdir(path.dirname(dst), { recursive: true });
    if (action === "move") {
      await fs.rename(src, dst);
    } else {
      await fs.cp(src, dst, { recursive: true });
    }
    return {
      ok: true,
      action,
      from: `/workspace/${path.relative(workspaceDir, src)}`,
      to: `/workspace/${path.relative(workspaceDir, dst)}`,
    };
  }

  if (action === "delete") {
    if (!params.path) throw new Error("Missing path to delete.");
    const target = resolveWorkspacePath(workspaceDir, params.path);
    if (path.resolve(target) === path.resolve(workspaceDir)) {
      throw new Error("Cannot delete the workspace root directory.");
    }
    await fs.rm(target, { recursive: true, force: true });
    return {
      ok: true,
      action,
      deleted: `/workspace/${path.relative(workspaceDir, target)}`,
    };
  }

  if (action === "stat") {
    const target = resolveWorkspacePath(workspaceDir, params.path || ".");
    const stat = await fs.stat(target);
    const rel = path.relative(workspaceDir, target);
    return {
      ok: true,
      action,
      path: rel ? `/workspace/${rel}` : "/workspace",
      type: stat.isDirectory() ? "dir" : "file",
      size: stat.size,
      mode: (stat.mode & 0o777).toString(8),
      modifiedAt: stat.mtime.toISOString(),
      createdAt: stat.birthtime.toISOString(),
    };
  }

  if (action === "search") {
    const target = resolveWorkspacePath(workspaceDir, params.path || ".");
    const needle = String(params.query || "").trim().toLowerCase();
    if (!needle) throw new Error("Missing search query.");
    const entries = await listDirEntries(target, workspaceDir, true);
    const matches: Array<{ path: string; matchType: "filename" | "content"; line?: number; snippet?: string }> = [];
    for (const entry of entries) {
      if (matches.length >= 40) break;
      if (entry.name.toLowerCase().includes(needle)) {
        matches.push({ path: entry.path, matchType: "filename" });
      }
      if (entry.type === "file" && entry.size > 0 && entry.size <= 512 * 1024) {
        const abs = resolveWorkspacePath(workspaceDir, entry.path);
        const text = await fs.readFile(abs, "utf8").catch(() => "");
        if (!text || text.includes("\u0000")) continue;
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          if (lines[i].toLowerCase().includes(needle)) {
            matches.push({
              path: entry.path,
              matchType: "content",
              line: i + 1,
              snippet: lines[i].trim().slice(0, 180),
            });
            if (matches.length >= 40) break;
          }
        }
      }
    }
    return {
      ok: true,
      action,
      query: params.query,
      count: matches.length,
      matches,
    };
  }

  throw new Error(`Unsupported file action: ${String(action)}`);
}

// ---------------------------------------------------------------------------
// 3. REAL AGENT WEB BROWSER (Cookies, Navigation, Links, Forms, Extraction, Downloads)
// ---------------------------------------------------------------------------

interface BrowserLink {
  index: number;
  text: string;
  href: string;
}

interface BrowserForm {
  index: number;
  action: string;
  method: string;
  fields: Array<{ name: string; type: string; value?: string }>;
}

interface BrowserSession {
  currentUrl: string;
  title: string;
  status: number;
  contentType: string;
  rawHtml: string;
  text: string;
  links: BrowserLink[];
  forms: BrowserForm[];
  history: string[];
  cookies: Map<string, Map<string, string>>; // host -> cookieName -> value
  updatedAt: number;
}

function getBrowserSessions(): Map<string, BrowserSession> {
  const g = globalThis as typeof globalThis & { __igseekBrowserSessions?: Map<string, BrowserSession> };
  if (!g.__igseekBrowserSessions) {
    g.__igseekBrowserSessions = new Map();
  }
  return g.__igseekBrowserSessions;
}

function getOrCreateSession(scope: string): BrowserSession {
  const store = getBrowserSessions();
  const existing = store.get(scope);
  if (existing) return existing;
  // Evict oldest session if map grows large
  if (store.size > 60) {
    const oldestKey = [...store.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0]?.[0];
    if (oldestKey) store.delete(oldestKey);
  }
  const fresh: BrowserSession = {
    currentUrl: "",
    title: "",
    status: 0,
    contentType: "",
    rawHtml: "",
    text: "",
    links: [],
    forms: [],
    history: [],
    cookies: new Map(),
    updatedAt: Date.now(),
  };
  store.set(scope, fresh);
  return fresh;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : "";
    });
}

function parseHtmlPage(html: string, baseUrl: string): {
  title: string;
  description: string;
  text: string;
  links: BrowserLink[];
  forms: BrowserForm[];
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, " ").trim() : "";

  const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i)
    || html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i);
  const description = descMatch ? decodeHtmlEntities(descMatch[1]).replace(/\s+/g, " ").trim() : "";

  const links: BrowserLink[] = [];
  const seenHrefs = new Set<string>();
  const linkRe = /<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let lm: RegExpExecArray | null;
  while ((lm = linkRe.exec(html)) !== null && links.length < 60) {
    try {
      const resolved = new URL(decodeHtmlEntities(lm[1].trim()), baseUrl).toString();
      if (!/^https?:\/\//i.test(resolved) || seenHrefs.has(resolved)) continue;
      seenHrefs.add(resolved);
      const label = decodeHtmlEntities(lm[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
      if (!label) continue;
      links.push({ index: links.length + 1, text: label.slice(0, 120), href: resolved });
    } catch {}
  }

  const forms: BrowserForm[] = [];
  const formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let fm: RegExpExecArray | null;
  while ((fm = formRe.exec(html)) !== null && forms.length < 15) {
    const attrs = fm[1] || "";
    const inner = fm[2] || "";
    const actionMatch = attrs.match(/action=["']([^"']*)["']/i);
    const methodMatch = attrs.match(/method=["']([^"']*)["']/i);
    let actionUrl = baseUrl;
    try {
      actionUrl = new URL(decodeHtmlEntities(actionMatch?.[1] || ""), baseUrl).toString();
    } catch {}
    const method = (methodMatch?.[1] || "GET").toUpperCase();
    const fields: Array<{ name: string; type: string; value?: string }> = [];
    const inputRe = /<(?:input|textarea|select)\b([^>]*)>/gi;
    let im: RegExpExecArray | null;
    while ((im = inputRe.exec(inner)) !== null && fields.length < 25) {
      const iAttrs = im[1] || "";
      const nameMatch = iAttrs.match(/name=["']([^"']+)["']/i);
      if (!nameMatch) continue;
      const typeMatch = iAttrs.match(/type=["']([^"']+)["']/i);
      const valMatch = iAttrs.match(/value=["']([^"']*)["']/i);
      fields.push({
        name: nameMatch[1],
        type: (typeMatch?.[1] || "text").toLowerCase(),
        ...(valMatch ? { value: decodeHtmlEntities(valMatch[1]).slice(0, 120) } : {}),
      });
    }
    forms.push({ index: forms.length + 1, action: actionUrl, method, fields });
  }

  const cleanText = decodeHtmlEntities(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
      .replace(/<\/(p|div|li|tr|h[1-6]|section|article|br)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  return { title, description, text: cleanText, links, forms };
}

function storeResponseCookies(session: BrowserSession, url: string, headers: Headers): void {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return;
  }
  const getSetCookie = (headers as any).getSetCookie;
  const rawList: string[] =
    typeof getSetCookie === "function"
      ? getSetCookie.call(headers)
      : headers.get("set-cookie")
        ? [headers.get("set-cookie") as string]
        : [];
  if (!rawList.length) return;
  let jar = session.cookies.get(host);
  if (!jar) {
    jar = new Map();
    session.cookies.set(host, jar);
  }
  for (const cookieStr of rawList) {
    const firstPart = cookieStr.split(";")[0]?.trim() || "";
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (name) jar.set(name, val);
    }
  }
}

function buildCookieHeader(session: BrowserSession, url: string): string | undefined {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const jar = session.cookies.get(host);
    if (!jar || jar.size === 0) return undefined;
    return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  } catch {
    return undefined;
  }
}

async function fetchBrowserUrl(
  session: BrowserSession,
  targetUrl: string,
  options?: { method?: string; body?: string; contentType?: string },
): Promise<{
  ok: boolean;
  url: string;
  status: number;
  contentType: string;
  title: string;
  description?: string;
  text: string;
  linksCount: number;
  links: BrowserLink[];
  forms: BrowserForm[];
}> {
  const normalizedUrl = /^https?:\/\//i.test(targetUrl) ? targetUrl : `https://${targetUrl}`;
  if (!isSafePublicHttpUrl(normalizedUrl)) {
    throw new Error("Blocked unsafe or private network URL.");
  }

  const headers: Record<string, string> = {
    "user-agent":
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 IGseekAgent/2.0",
    accept: "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8",
    "accept-language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
  };
  const cookieHeader = buildCookieHeader(session, normalizedUrl);
  if (cookieHeader) headers.cookie = cookieHeader;
  if (options?.contentType) headers["content-type"] = options.contentType;

  const res = await fetch(normalizedUrl, {
    method: options?.method || "GET",
    headers,
    ...(options?.body ? { body: options.body } : {}),
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
  });

  const finalUrl = res.url || normalizedUrl;
  if (!isSafePublicHttpUrl(finalUrl)) {
    throw new Error("Redirect landed on an unsafe or private URL.");
  }
  storeResponseCookies(session, finalUrl, res.headers);

  const contentType = (res.headers.get("content-type") || "text/plain").toLowerCase();
  const rawBody = await res.text();

  let title = "";
  let description = "";
  let text = "";
  let links: BrowserLink[] = [];
  let forms: BrowserForm[] = [];

  if (contentType.includes("html")) {
    const parsed = parseHtmlPage(rawBody, finalUrl);
    title = parsed.title;
    description = parsed.description;
    text = parsed.text;
    links = parsed.links;
    forms = parsed.forms;
  } else {
    text = rawBody.trim();
  }

  if (session.currentUrl && session.currentUrl !== finalUrl) {
    session.history.push(session.currentUrl);
    if (session.history.length > 25) session.history.shift();
  }
  session.currentUrl = finalUrl;
  session.title = title;
  session.status = res.status;
  session.contentType = contentType;
  session.rawHtml = rawBody.slice(0, 120_000);
  session.text = text;
  session.links = links;
  session.forms = forms;
  session.updatedAt = Date.now();

  return {
    ok: res.ok,
    url: finalUrl,
    status: res.status,
    contentType,
    title,
    ...(description ? { description } : {}),
    text: truncateText(text, 12_000),
    linksCount: links.length,
    links: links.slice(0, 25),
    forms: forms.slice(0, 8),
  };
}

export type DebianBrowserAction =
  | "open"
  | "click"
  | "submit_form"
  | "extract"
  | "download"
  | "back"
  | "status";

export async function runDebianBrowser(params: {
  scope?: string | null;
  action: DebianBrowserAction;
  url?: string;
  linkIndex?: number;
  linkText?: string;
  formIndex?: number;
  fields?: Record<string, string>;
  pattern?: string;
  filename?: string;
}): Promise<Record<string, unknown>> {
  const safeScope = sanitizeScope(params.scope);
  const session = getOrCreateSession(safeScope);
  const action = params.action || "open";

  if (action === "status") {
    return {
      ok: true,
      action,
      currentUrl: session.currentUrl || null,
      title: session.title || null,
      status: session.status,
      historyLength: session.history.length,
      linksCount: session.links.length,
      formsCount: session.forms.length,
      cookieDomains: [...session.cookies.keys()],
    };
  }

  if (action === "open") {
    if (!params.url) throw new Error("Missing URL to open.");
    return await fetchBrowserUrl(session, params.url);
  }

  if (action === "back") {
    const prev = session.history.pop();
    if (!prev) throw new Error("Browser history is empty.");
    return await fetchBrowserUrl(session, prev);
  }

  if (action === "click") {
    let targetHref = "";
    if (typeof params.linkIndex === "number" && params.linkIndex >= 1) {
      targetHref = session.links.find((l) => l.index === params.linkIndex)?.href || "";
    } else if (params.linkText) {
      const needle = params.linkText.toLowerCase();
      targetHref = session.links.find((l) => l.text.toLowerCase().includes(needle))?.href || "";
    } else if (params.url) {
      targetHref = params.url;
    }
    if (!targetHref) {
      throw new Error("Could not find matching link on the current page.");
    }
    return await fetchBrowserUrl(session, targetHref);
  }

  if (action === "submit_form") {
    const form =
      session.forms.find((f) => f.index === (params.formIndex || 1)) || session.forms[0];
    const targetUrl = params.url || form?.action;
    if (!targetUrl) throw new Error("No form found on the current page and no target URL provided.");
    const method = (form?.method || "POST").toUpperCase();
    const formParams = new URLSearchParams();
    if (form) {
      for (const f of form.fields) {
        if (f.value !== undefined) formParams.set(f.name, f.value);
      }
    }
    for (const [k, v] of Object.entries(params.fields || {})) {
      formParams.set(k, String(v));
    }
    if (method === "GET") {
      const u = new URL(targetUrl);
      for (const [k, v] of formParams.entries()) u.searchParams.set(k, v);
      return await fetchBrowserUrl(session, u.toString(), { method: "GET" });
    }
    return await fetchBrowserUrl(session, targetUrl, {
      method: "POST",
      body: formParams.toString(),
      contentType: "application/x-www-form-urlencoded",
    });
  }

  if (action === "extract") {
    if (!session.currentUrl) throw new Error("No page is currently open in the browser.");
    const pattern = String(params.pattern || "").trim();
    if (!pattern) {
      return {
        ok: true,
        action,
        url: session.currentUrl,
        title: session.title,
        text: truncateText(session.text, 14_000),
        links: session.links.slice(0, 40),
      };
    }
    const lines = session.text.split("\n");
    const re = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const matched = lines.filter((line) => re.test(line)).slice(0, 40);
    return {
      ok: true,
      action,
      url: session.currentUrl,
      pattern,
      matchCount: matched.length,
      matches: matched,
    };
  }

  if (action === "download") {
    const targetUrl = params.url || session.currentUrl;
    if (!targetUrl) throw new Error("Missing URL to download.");
    const normalizedUrl = /^https?:\/\//i.test(targetUrl) ? targetUrl : `https://${targetUrl}`;
    if (!isSafePublicHttpUrl(normalizedUrl)) {
      throw new Error("Blocked unsafe or private download URL.");
    }
    const { downloadsDir, workspaceDir } = await ensureDebianWorkspace(safeScope);
    const res = await fetch(normalizedUrl, {
      headers: {
        "user-agent":
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 IGseekAgent/2.0",
        ...(buildCookieHeader(session, normalizedUrl)
          ? { cookie: buildCookieHeader(session, normalizedUrl) as string }
          : {}),
      },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Download failed with HTTP ${res.status}`);
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > MAX_DOWNLOAD_BYTES) {
      throw new Error(`File exceeds ${MAX_DOWNLOAD_BYTES / (1024 * 1024)} MB download limit.`);
    }
    const urlPathName = path.basename(new URL(res.url || normalizedUrl).pathname || "") || `download_${crypto.randomBytes(3).toString("hex")}`;
    const safeName = (params.filename || urlPathName).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "download.bin";
    const outPath = path.join(downloadsDir, safeName);
    await fs.writeFile(outPath, Buffer.from(arrayBuf));
    return {
      ok: true,
      action,
      url: res.url || normalizedUrl,
      savedPath: `/workspace/${path.relative(workspaceDir, outPath)}`,
      bytes: arrayBuf.byteLength,
      contentType: res.headers.get("content-type") || "application/octet-stream",
    };
  }

  throw new Error(`Unsupported browser action: ${String(action)}`);
}

/**
 * Formats a short, safe status detail string for the agent activity UI (no secrets/tokens).
 */
export function formatActivityDetail(tool: "debian_terminal" | "debian_files" | "debian_browser", args: Record<string, unknown>): string {
  try {
    if (tool === "debian_terminal") {
      const cmd = String(args.command || "").trim().split(/\s+/).slice(0, 3).join(" ");
      return cmd.slice(0, 36);
    }
    if (tool === "debian_files") {
      const act = String(args.action || "list").trim();
      const p = String(args.path || "/workspace").trim();
      return `${act} ${p}`.slice(0, 36);
    }
    if (tool === "debian_browser") {
      const act = String(args.action || "open").trim();
      const rawUrl = String(args.url || "").trim();
      if (rawUrl) {
        try {
          const host = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`).hostname;
          return `${act} ${host}`.slice(0, 36);
        } catch {}
      }
      return act.slice(0, 36);
    }
  } catch {}
  return "";
}
