// Server-only adapter. No public VM port, shell string, caller-selected VM or credential forwarding.
// Provider lookups reconnect to the same VM from independent serverless invocations.
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { Sandbox } from "@vercel/sandbox";
import type { ChromiumRequest } from "./chromium-workspace-browser";
import { MANUAL_BROWSER_ACTIONS } from "./chromium-workspace-browser";
import { isBrowserObservation, uncertainBrowserEffect, partialBrowserDownload } from "./browser-effect-receipts";
import { MAX_BROWSER_UPLOAD_BYTES } from "./workspace-browser-upload";
import { publicUrl, publicWatchUrl } from "./browser-public-network";
import { reserveDownload } from "./browser-download";

type Provider = Pick<typeof Sandbox, "get" | "create">;
type Workspace = (
  scope: string,
) => Promise<{ workspaceDir: string; downloadsDir: string }>;
type Session = ReturnType<Sandbox["currentSession"]>;
type Result = Record<string, unknown>;
const ROOT = "/tmp/igseek-browser";
const INSTALL = "igseek-browser-v3";
export const MANAGED_BROWSER_TTL_MS = 15 * 60_000;
const MAX_FILE = 8 * 1024 * 1024;
const failure = (code: string, error: string): Result => ({
  ok: false,
  engine: "chromium",
  code,
  error,
});
const unavailable = () =>
  failure(
    "browser_unavailable",
    "The managed browser is unavailable. Check Sandbox access, worker setup and the free usage limit.",
  );
const busy = () =>
  failure("browser_busy", "The browser is starting or busy. Retry shortly.");
const noSession = () =>
  failure(
    "browser_no_session",
    "This private browser has expired or is closed. Open a public page to start again.",
  );
const idle = { ok: true, engine: "chromium", action: "status", active: false };
const closed = { ok: true, engine: "chromium", action: "close", active: false };
const actions = new Set([
  "open", "new_tab","list_tabs","close_tab","switch_tab","watch_start","watch_status","watch_stop",
  "click",
  "fill",
  "submit_form",
  "extract",
  "download",
  "back",
  "forward",
  "reload",
  "status",
  "screenshot",
  "scroll",
  "close",
  ...MANUAL_BROWSER_ACTIONS,
]);
export const isVercelBrowserEnabled = () =>
  process.env.VERCEL === "1" &&
  process.env.IGSEEK_BROWSER_BACKEND === "vercel-sandbox";
function errorStatus(err: unknown): unknown {
  if (!err || typeof err !== "object") return;
  const e = err as {
    status?: number;
    statusCode?: number;
    response?: { status?: number; statusCode?: number };
  };
  return (
    e.status ?? e.statusCode ?? e.response?.status ?? e.response?.statusCode
  );
}
declare const __IGSEEK_SANDBOX_WORKER__: string;
// Compatible releases within this production project may reacquire the same VM.
// A new worker (or guard policy), a preview, or an unknown project/deployment does not share it.
const workerFingerprint = typeof __IGSEEK_SANDBOX_WORKER__ === "string"
  ? createHash("sha256").update(__IGSEEK_SANDBOX_WORKER__).digest("hex") : null;
export function managedBrowserName(scope: string) {
  const project = process.env.VERCEL_PROJECT_ID;
  const production = process.env.VERCEL_ENV === "production" && project && workerFingerprint;
  const boundary = production
    ? ["production", project, workerFingerprint]
    : ["deployment", process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_URL || "local"];
  const hash = createHash("sha256").update(JSON.stringify([INSTALL,boundary,scope])).digest("hex");
  return "igbrowser-" + hash.slice(0,40);
}
async function boundedRead(
  vm: Session,
  file: string,
  max: number,
  signal: AbortSignal,
) {
  const stream = await vm.readFile({ path: file }, { signal });
  if (!stream) throw Error();
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    signal.throwIfAborted();
    const b = Buffer.from(chunk);
    bytes += b.length;
    if (bytes > max) throw Error();
    chunks.push(b);
  }
  return Buffer.concat(chunks, bytes);
}
function confirmedDownloadName(r: Result) {
  const match =
    typeof r.savedPath === "string" &&
    /^\/workspace\/downloads\/([a-zA-Z0-9_-][a-zA-Z0-9._-]{0,99})$/.exec(
      r.savedPath,
    );
  if (
    !match ||
    typeof r.bytes !== "number" ||
    !Number.isSafeInteger(r.bytes) ||
    r.bytes < 0 ||
    r.bytes > MAX_FILE
  )
    return undefined;
  return match[1];
}
async function storeDownload(
  s: Session,
  scope: string | undefined,
  workspace: Workspace,
  r: Result,
  signal: AbortSignal,
) {
  // Downloads in the microVM must be copied back, not falsely reported as local.
  if (
    !scope ||
    !/^[a-zA-Z0-9._-]{1,64}$/.test(scope) ||
    /^_|_$|^\.{1,2}$/.test(scope)
  )
    throw Error();
  const filename = confirmedDownloadName(r);
  if (!filename) throw Error();
  const data = await boundedRead(s, ROOT + r.savedPath, MAX_FILE, signal);
  if (data.length !== r.bytes) throw Error();
  const { workspaceDir, downloadsDir } = await workspace(scope);
  const dir = await fs.open(
    downloadsDir,
    constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    const dest = "/proc/self/fd/" + dir.fd;
    if ((await fs.realpath(dest)) !== path.resolve(workspaceDir, "downloads"))
      throw Error();
    const {file, out, savedPath} = await reserveDownload(dest, filename);
    let ok = false;
    try {
      signal.throwIfAborted();
      await file.writeFile(data);
      signal.throwIfAborted();
      ok = true;
      return savedPath;
    } finally {
      await file.close();
      if (!ok) await fs.unlink(out).catch(() => {});
    }
  } finally {
    await dir.close();
  }
}
function isOurs(vm: Sandbox, name: string) {
  return (
    vm.name === name && vm.persistent === false && vm.tags?.adapter === INSTALL
  );
}
async function destroy(vm: Sandbox) {
  // Criteria are checked by caller. Only this authenticated thread's nonpersistent VM.
  await vm.delete({ signal: AbortSignal.timeout(7000) });
}
export async function runVercelSandboxBrowser(
  p: ChromiumRequest,
  workspace: Workspace,
  provider?: Provider,
  bootstrap?: (s: Sandbox, signal: AbortSignal) => Promise<void>,
): Promise<Result> {
  if (!p.scope || !/^[a-f0-9]{64}$/.test(p.scope))
    return failure(
      "browser_auth_required",
      "A verified browser workspace is required.",
    );
  if (!isVercelBrowserEnabled()) return unavailable();
  if (!actions.has(p.action))
    return failure("browser_invalid_action", "Unsupported browser action.");
  if(p.action==="watch_start"){try{publicWatchUrl(p.url!);}catch{return failure("browser_watch_target","Use one public HTTPS document URL without query or fragment.");}}
  const startsSession = p.action === "open" || p.action==="new_tab" || p.action==="watch_start" || (p.action === "download" && Boolean(p.url));
  if (startsSession || p.action === "manual_open") {
    try {
      publicUrl(
        /^[a-z][a-z\d+.-]*:/i.test(p.url || "")
          ? p.url!
          : "https://" + (p.url || ""),
      );
    } catch {
      return failure(
        "browser_blocked_url",
        "Use a public HTTP(S) URL on its standard port.",
      );
    }
  }
  const { scope, workspaceScope, signal: clientSignal, ...browserArgs } = p;
  const signal = clientSignal
    ? AbortSignal.any([clientSignal, AbortSignal.timeout(90_000)])
    : AbortSignal.timeout(90_000);
  const name = managedBrowserName(scope);
  const closing = p.action === "close" || p.action === "manual_close";
  let vm: Sandbox | undefined;
  let created = false;
  let dispatched = false;
  try {
    signal.throwIfAborted();
    const sdk = provider ?? (await import("@vercel/sandbox")).Sandbox;
    try {
      vm = await sdk.get({ name, resume: false, signal });
    } catch (e) {
      if (errorStatus(e) !== 404) throw e;
    }
    if (vm && !isOurs(vm, name)) return unavailable(); // never operate on foreign named resources
    if (closing && (!vm || vm.status === "stopped")) {
      if (vm) await destroy(vm);
      return {...closed,action:p.action};
    }
    if (vm && vm.status !== "running") {
      if (
        vm.status === "pending" ||
        vm.status === "stopping" ||
        vm.status === "snapshotting"
      )
        return busy();
      if (!startsSession)
        return p.action === "status" ? {...idle,reason:"expired"} : failure("browser_expired","The previous private browser ended. Open a public page to start a new session.");
      await destroy(vm);
      vm = undefined;
    }
    if (!vm) {
      if (!startsSession)
        return p.action === "status" ? idle : noSession();
      // No source, secrets, managed credentials, drive, paid failover, or open port.
      // The untrusted page runs in Chromium's sandbox AND its own disposable microVM.
      try {
        vm = await sdk.create({
          name,
          signal,
          persistent: false,
          timeout: MANAGED_BROWSER_TTL_MS,
          image: "vercel/sandbox/node:24",
          architecture: "amd64",
          resources: { vcpus: 1 },
          ports: [],
          tags: { adapter: INSTALL },
          env: {},
          networkPolicy: {
            allow: ["*"],
            subnets: {
              // The browser proxy connects to a vetted literal IP before TLS/SNI.
              // Permit raw public IPv4 while keeping all non-public ranges blocked.
              allow: ["0.0.0.0/0"],
              deny: [
                "0.0.0.0/8",
                "10.0.0.0/8",
                "100.64.0.0/10",
                "127.0.0.0/8",
                "169.254.0.0/16",
                "172.16.0.0/12",
                "192.0.0.0/24",
                "192.0.2.0/24",
                "192.31.196.0/24",
                "192.52.193.0/24",
                "192.88.99.0/24",
                "192.168.0.0/16",
                "192.175.48.0/24",
                "198.18.0.0/15",
                "198.51.100.0/24",
                "203.0.113.0/24",
                "224.0.0.0/4",
                "240.0.0.0/4",
              ],
            },
          },
        });
      } catch (e) {
        if (errorStatus(e) === 409) return busy();
        throw e;
      }
      if (!isOurs(vm, name)) return unavailable();
      created = true;
      const install =
        bootstrap ??
        (await import("./vercel-browser-bootstrap")).bootstrapBrowserWorker;
      await install(vm, signal);
    }
    const session = vm.currentSession(); // pinned handle: never auto-resume during commands
    if (!created) {
      const ready = await boundedRead(
        session,
        ROOT + "/ready",
        8,
        signal,
      ).catch(() => null);
      if (!ready || ready.toString() !== "v1") return busy();
    }
    const id = randomUUID();
    const input = Buffer.from(JSON.stringify(browserArgs));
    const cap=p.action==="manual_upload" ? Math.ceil(MAX_BROWSER_UPLOAD_BYTES/3)*4+96*1024 : 96*1024;
    if (input.length > cap || (p.action!=="manual_upload" && p.upload))
      return failure(
        "invalid_browser_arguments",
        "Browser request is too large.",
      );
    await session.writeFiles(
      [{ path: ROOT + "/" + id + ".in", content: input }],
      { signal },
    );
    // Only the generated receipt ID appears in the provider command history.
    dispatched = true; // Transport failure after this point cannot prove the command did not run.
    const cmd = await session.runCommand({
      cmd: "node",
      args: [ROOT + "/worker.mjs", "call", id],
      cwd: ROOT,
      signal,
    });
    if (cmd.exitCode !== 0) throw Error();
    const data = await boundedRead(
      session,
      ROOT + "/" + id + ".out",
      550 * 1024,
      signal,
    );
    const result = JSON.parse(data.toString()) as Result;
    if (result?.engine !== "chromium" || typeof result.ok !== "boolean")
      throw Error();
    if (result.ok && result.action !== p.action) throw Error();
    if (result.ok && p.action === "download") {
      if (!confirmedDownloadName(result)) return uncertainBrowserEffect();
      try { result.savedPath = await storeDownload(
        session,
        workspaceScope ?? scope,
        workspace,
        result,
        signal,
      ); } catch { return partialBrowserDownload(); }
    }
    if (result.ok && closing) await destroy(vm);
    if (created && !result.ok && result.code === "browser_unavailable")
      await destroy(vm);
    if (!result.ok && typeof result.code === "string") console.info("[igseek-browser] failed", result.code, typeof result.diagnostic === "string" && /^ERR_[A-Z_]{1,60}$/.test(result.diagnostic) ? result.diagnostic : "");
    return result;
  } catch {
    if (vm && isOurs(vm, name) && created)
      await destroy(vm).catch(() => {});
    if (dispatched && !isBrowserObservation(p.action)) return uncertainBrowserEffect();
    if (signal.aborted)
      return failure(
        "browser_cancelled",
        "Browser action cancelled or timed out.",
      );
    return unavailable();
  }
}
