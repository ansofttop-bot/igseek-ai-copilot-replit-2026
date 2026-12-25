// Run as the API service account, in its actual container/VM. No internet,
// provider key or user session is required for this local binary/sandbox check.
import { access, mkdtemp, rm } from "node:fs/promises";
import { constants } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";

async function check() {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    throw new Error("Use a persistent Linux API worker, not a serverless function.");
  }
  if (process.platform !== "linux" || process.getuid?.() === 0) {
    throw new Error("Run this check as the non-root Linux account that runs the API.");
  }
  if (process.env.IGSEEK_BROWSER_ENABLED !== "1") {
    throw new Error("Browser is off. Set IGSEEK_BROWSER_ENABLED=1 for this command.");
  }
  const executablePath = process.env.IGSEEK_CHROMIUM_PATH || "/usr/bin/chromium";
  if (!isAbsolute(executablePath)) throw new Error("IGSEEK_CHROMIUM_PATH must be absolute.");
  await access(executablePath, constants.X_OK).catch(() => {
    throw new Error("Chromium is missing or not executable. Check IGSEEK_CHROMIUM_PATH in the worker.");
  });
  const { chromium } = await import("playwright-core");
  const home = await mkdtemp(join(tmpdir(), "igseek-browser-check-"));
  let browser;
  try {
    browser = await chromium.launch({
      executablePath,
      chromiumSandbox: true,
      headless: true,
      timeout: 15_000,
      env: { PATH: "/usr/bin:/bin", HOME: home, LANG: "C.UTF-8", TMPDIR: home },
      args: ["--disable-background-networking", "--disable-quic", "--host-resolver-rules=MAP * ~NOTFOUND"],
    });
    const ctx = await browser.newContext({ offline: true, serviceWorkers: "block", acceptDownloads: false });
    await ctx.route("**/*", route => route.abort());
    const page = await ctx.newPage();
    await page.setContent('<button onclick="this.textContent=42">Compute</button>');
    await page.getByRole("button", { name: "Compute" }).click({ timeout: 5000 });
    if (await page.getByRole("button").textContent() !== "42") throw new Error("DOM check failed.");
    console.log("OK: sandboxed Chromium " + browser.version() + " executed the offline JavaScript interaction.");
  } finally {
    try { await browser?.close(); } finally { await rm(home, { recursive: true, force: true }); }
  }
}

check().catch(error => {
  // Don't print launch options, inherited environment or full driver stacks.
  const reason = String(error?.message || error).split("\n")[0].slice(0, 240);
  console.error("Browser preflight failed: " + reason);
  console.error("Check the executable, Linux dependencies and OS sandbox support. Do not disable Chromium's sandbox.");
  process.exitCode = 1;
});
