// Bundle only for the disposable VM. No host SDK, cloud credentials, shell or listening port.
// Commands, arguments and stdout never contain URLs, form input, page text or screenshots.
import fs from "node:fs/promises";
import { MAX_BROWSER_UPLOAD_BYTES } from "./workspace-browser-upload";
import { watch } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  runChromiumBrowser,
  MANUAL_BROWSER_ACTIONS,
  type ChromiumRequest,
} from "./chromium-workspace-browser";

const ROOT = "/tmp/igseek-browser";
const UUID =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const NORMAL_INPUT = 96 * 1024, MAX_INPUT = Math.ceil(MAX_BROWSER_UPLOAD_BYTES/3)*4 + NORMAL_INPUT,
  MAX_OUTPUT = 550 * 1024;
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

async function workspace() {
  const workspaceDir = path.join(ROOT, "workspace"),
    downloadsDir = path.join(workspaceDir, "downloads");
  await fs.mkdir(downloadsDir, { recursive: true, mode: 0o700 });
  return { workspaceDir, downloadsDir };
}
const cleanup = (name: string) => fs.unlink(name).catch(() => {});
async function execute(id: string) {
  const prefix = ROOT + "/" + id;
  // Claim exactly once. A duplicate watch event after the claim must never overwrite
  // a successful receipt with an ENOENT error.
  try {
    await fs.rename(prefix + ".req", prefix + ".work");
  } catch {
    return;
  }
  let result: unknown;
  try {
    const file = await fs.open(prefix + ".work", "r");
    const buf = await (async () => {
      try {
        const { size } = await file.stat();
        if (size < 2 || size > MAX_INPUT) throw Error();
        return await file.readFile();
      } finally {
        await file.close();
        await cleanup(prefix + ".work");
      }
    })();
    if (buf.length > MAX_INPUT) throw Error();
    const p = JSON.parse(buf.toString()) as ChromiumRequest;
    if (!p || typeof p !== "object" || !actions.has(p.action) || (p.action!=="manual_upload" && (buf.length>NORMAL_INPUT || p.upload))) throw Error();
    // Scope and all control flags belong to the VM, not the transported request.
    result = await runChromiumBrowser(
      {
        ...p,
        scope: "isolated",
        workspaceScope: "isolated",
        signal: AbortSignal.timeout(27_000),
      },
      workspace,
    );
  } catch {
    result = {
      ok: false,
      engine: "chromium",
      code: "browser_action_failed",
      error: "The private browser request failed.",
    };
  }
  const out = JSON.stringify(result);
  if (Buffer.byteLength(out) > MAX_OUTPUT) throw Error();
  await fs.writeFile(prefix + ".part", out, { mode: 0o600, flag: "wx" });
  await fs.rename(prefix + ".part", prefix + ".out"); // Publish only the whole bounded receipt.
  setTimeout(() => void cleanup(prefix + ".out"), 45_000).unref();
}
async function serve() {
  process.umask(0o077);
  const processing = new Set<string>();
  // File IPC also works on hosts that disable AF_UNIX sockets. watch() provides
  // low latency; the occasional scan handles coalesced/lost notification events.
  function enqueue(filename: string) {
    if (!filename.endsWith(".req")) return;
    const id = filename.slice(0, -4);
    if (!UUID.test(id) || processing.has(id) || processing.size >= 8) return;
    processing.add(id);
    void execute(id)
      .catch(() => {})
      .finally(() => processing.delete(id));
  }
  async function scan() {
    for (const file of await fs.readdir(ROOT)) enqueue(file);
  }
  const watcher = watch(ROOT, (_event, file) => {
    if (typeof file === "string") enqueue(file);
  });
  watcher.on("error", () => {}); // The recovery scan stays active.
  setInterval(() => void scan().catch(() => {}), 1500);
  await scan();
  await fs.writeFile(ROOT + "/ready", "v1", { mode: 0o600, flag: "wx" });
}
async function call(id: string) {
  if (!UUID.test(id)) throw Error();
  const base = ROOT + "/" + id;
  await fs.rename(base + ".in", base + ".req"); // input upload finished before publish
  const deadline = Date.now() + 32_000;
  do {
    const stat = await fs.stat(base + ".out").catch(() => undefined);
    if (stat && stat.isFile() && stat.size > 0 && stat.size <= MAX_OUTPUT)
      return;
    await delay(110);
  } while (Date.now() < deadline);
  throw Error();
}
const [mode, id] = process.argv.slice(2);
(mode === "serve"
  ? serve()
  : mode === "call" && id
    ? call(id)
    : Promise.reject(new Error())
).catch(() => {
  process.exitCode = 1;
});
