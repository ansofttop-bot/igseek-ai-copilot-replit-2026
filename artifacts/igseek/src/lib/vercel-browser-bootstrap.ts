// Host only. The API build injects trusted source, not a public asset URL or
// anything supplied by the user/model. No private local files enter the VM.
import type { Sandbox } from "@vercel/sandbox";
import { setTimeout as sleep } from "node:timers/promises";
declare const __IGSEEK_SANDBOX_WORKER__: string;
declare const __IGSEEK_SANDBOX_INSTALLER__: string;
const DIR = "/tmp/igseek-browser";
const cleanNode = 'exec /usr/bin/env -i HOME=/tmp/igseek-browser LANG=C.UTF-8 PATH=/usr/local/bin:/usr/bin:/bin IGSEEK_BROWSER_ENABLED=1 IGSEEK_CHROMIUM_PATH=/tmp/igseek-browser/chromium "$(command -v node)" "$@"';
export async function bootstrapBrowserWorker(vm: Sandbox, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  if (typeof __IGSEEK_SANDBOX_WORKER__ !== "string" || typeof __IGSEEK_SANDBOX_INSTALLER__ !== "string")
    throw new Error("Vercel browser worker missing from this build.");
  // A pre-existing path (including a symlink) means this is not a fresh VM.
  const mk = await vm.runCommand({cmd:"/bin/mkdir",args:["-m","0700",DIR],timeoutMs:3000,signal});
  if (mk.exitCode !== 0) throw new Error("Vercel browser requires an empty temporary workspace.");
  await vm.writeFiles([
    {path:DIR+"/worker.mjs",content:Buffer.from(__IGSEEK_SANDBOX_WORKER__)},
    {path:DIR+"/install.mjs",content:Buffer.from(__IGSEEK_SANDBOX_INSTALLER__)}
  ],{signal});
  // Headless Chromium initially launches without NSS, then loads its SQLite
  // database library on the first HTTPS navigation. Install only the distro's
  // signed runtime package when the base VM lacks it, before untrusted browsing.
  const sqlite = await vm.runCommand({cmd:"/bin/sh",args:["-c",'if /sbin/ldconfig -p 2>/dev/null | grep -q "libsqlite3.so.0"; then exit 0; elif command -v apt-get >/dev/null 2>&1; then apt-get update -qq && apt-get install -y --no-install-recommends libsqlite3-0; elif command -v dnf >/dev/null 2>&1; then dnf -q -y --setopt=install_weak_deps=False install sqlite-libs; else exit 1; fi'],sudo:true,timeoutMs:30_000,signal});
  if (sqlite.exitCode !== 0) throw new Error("SQLite runtime dependency setup failed.");
  const args = ["-c",cleanNode,"igseek"];
  const installed = await vm.runCommand({cmd:"/bin/sh",args:[...args,"--use-system-ca",DIR+"/install.mjs"],
    cwd:DIR,timeoutMs:55_000,signal});
  if (installed.exitCode !== 0) throw new Error("Verified Chromium preparation failed.");
  await vm.runCommand({cmd:"/bin/sh",args:[...args,DIR+"/worker.mjs","serve"],cwd:DIR,detached:true,signal});
  // No port or remote debugger is exposed. Verify readiness in the same VM.
  const readySignal = AbortSignal.any([signal,AbortSignal.timeout(6500)]);
  do {
    const marker = await vm.readFileToBuffer({path:DIR+"/ready"},{signal:readySignal});
    if (marker?.toString("utf8") === "v1") return;
    await sleep(140,undefined,{signal:readySignal});
  } while (!readySignal.aborted);
  throw new Error("Vercel browser worker did not become ready.");
}
