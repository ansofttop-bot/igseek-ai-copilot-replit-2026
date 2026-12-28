import { exec } from "node:child_process";
import { runChromiumBrowser, type ChromiumRequest } from "./chromium-workspace-browser";
import { temporaryInput } from "./local-terminal-input";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execAsync = promisify(exec);

const DEBIAN_ROOT = path.resolve("/tmp/igseek_debian/home");
const DEBIAN_SHELL = fsSync.existsSync("/bin/bash") ? "/bin/bash" : "/bin/sh";
const MAX_OUTPUT_CHARS = 16_000;
const MAX_FILE_READ_CHARS = 24_000;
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
  workspaceSync?: boolean;
  filesWritten?: Array<{path:string;bytes:number}>;
  workspaceNotice?: string;
  notDeleted?: string[];
}

export async function runDebianTerminal(params: {
  scope?: string | null;
  command: string;
  inputPath?: string;
  inputText?: string;
  cwd?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<DebianTerminalResult | { ok: false; code: "terminal_unavailable" | "terminal_input_missing"; error: string }> {
  const env = process.env;
  const command = String(params.command || "").trim();
  if (!command) throw new Error("Missing shell command.");
  if (params.inputText !== undefined && (params.inputPath !== undefined || params.inputText.length > 65_536))
    throw new Error("Invalid terminal input.");
  for (const forbidden of FORBIDDEN_CMD_PATTERNS) {
    if (forbidden.test(command)) throw new Error("Command blocked by workspace safety policy.");
  }
  // An isolated offline VM is already configured for this service's
  // managed sandbox backend. Never share the network-enabled browser VM.
  if (env.VERCEL === "1" && (env.IGSEEK_TERMINAL_BACKEND === "vercel-sandbox" ||
      (!env.IGSEEK_TERMINAL_BACKEND && env.IGSEEK_BROWSER_BACKEND === "vercel-sandbox"))) {
    const { isPrivateTerminalScope, runVercelSandboxTerminal } = await import("./vercel-sandbox-terminal");
    if (!isPrivateTerminalScope(params.scope)) return {ok:false,code:"terminal_unavailable",error:"A verified private workspace is required."};
    return runVercelSandboxTerminal({...params,command},await ensureDebianWorkspace(params.scope));
  }
  // Local execution remains an opt-in for trusted, single-user offline
  // development. A filtered env and working directory are not a sandbox.
  if (env.IGSEEK_LOCAL_TERMINAL !== "1" ||
      !["development", "test"].includes(env.NODE_ENV ?? "") ||
      env.VERCEL || env.VERCEL_ENV || env.AWS_LAMBDA_FUNCTION_NAME || env.K_SERVICE || env.REPL_ID) {
    return {ok:false,code:"terminal_unavailable",error:"An isolated terminal is not available in this deployment."};
  }

  const { homeDir, workspaceDir } = await ensureDebianWorkspace(params.scope);
  const workDir = resolveWorkspacePath(workspaceDir, params.cwd);
  const commandEnv = buildDebianEnv(homeDir, workspaceDir);
  if (params.inputPath !== undefined) {
    const file = resolveWorkspacePath(workspaceDir, params.inputPath);
    if (await fs.realpath(file).catch(() => null) !== file || !(await fs.lstat(file)).isFile())
      throw new Error("Input is not a regular workspace file. Check the previous savedPath.");
    commandEnv.IGSEEK_INPUT = "./" + path.relative(workDir, file);
  }
  params.signal?.throwIfAborted();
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

  const temporary = params.inputText !== undefined ? await temporaryInput(params.inputText) : undefined;
  if (temporary) commandEnv.IGSEEK_INPUT = temporary.file;
  try {
    const { stdout, stderr } = await execAsync(effectiveCommand, {
      cwd: workDir,
      shell: DEBIAN_SHELL,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
      signal: params.signal,
      env: commandEnv,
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
  } finally {
    await temporary?.dispose();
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

export type { DebianBrowserAction } from "./chromium-workspace-browser";
export async function runDebianBrowser(params: ChromiumRequest) {
  if (process.env.VERCEL === "1" && process.env.IGSEEK_BROWSER_BACKEND === "vercel-sandbox") {
    const { runVercelSandboxBrowser } = await import("./vercel-sandbox-browser");
    return runVercelSandboxBrowser(params, ensureDebianWorkspace);
  }
  return runChromiumBrowser(params, ensureDebianWorkspace);
}

/**
 * Formats a short, safe status detail string for the agent activity UI (no secrets/tokens).
 */
export function formatActivityDetail(tool: "debian_terminal" | "debian_files" | "debian_browser", args: Record<string, unknown>): string {
  try {
    // The UI already localizes the stable tool name. Command arguments may be
    // sensitive; never copy them into live progress events or saved activity.
    if (tool === "debian_terminal") return "";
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
