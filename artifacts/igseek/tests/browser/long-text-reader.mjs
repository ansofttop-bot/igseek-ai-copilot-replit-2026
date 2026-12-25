// Use the real mobile Chat UI. Only the API replies are fixtures; no model or external hosts.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("mobile Chat and Engine: Full text formats replies, while Copy and user drafts keep their source", async (t) => {
  const server = await createServer({ root, configFile: root + "vite.config.ts", logLevel: "error", cacheDir: "node_modules/.vite-reader-test",
    server: { host: "127.0.0.1", port: 0, hmr: false } });
  t.after(() => server.close());
  await server.listen();
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  const browser = await chromium.launch({ executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args: ["--disable-gpu", "--disable-dev-shm-usage", "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
  t.after(() => browser.close());
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 360, height: 800 },
    isMobile: true, hasTouch: true, reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await ctx.addInitScript(() => {
    localStorage.setItem("igseek:local_user", JSON.stringify({ uid: "local_reader", email: "reader@example.invalid", displayName: "Reader", token: "fixture" }));
    localStorage.setItem("igseek:clean_slate_v6", "1");
    localStorage.setItem("igseek:has_logged_in", "1");
    localStorage.setItem("igseek:lang", "en");
  });
  const reply = ["## Итоги", "", "Здесь **важное** слово.", "", "- Первая строка", "- Вторая строка", "",
    "| День | План |", "| --- | --- |", "| Среда | Каток |", "", "```text", "a ** b", "```", "",
    "<button>Not a reader button</button>", "", "![example](https://example.invalid/frame.png)"].join("\n");
  const frame = (type, value) => "event: " + type + "\ndata: " + JSON.stringify(value) + "\n\n";
  await ctx.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/chat") return route.fulfill({ contentType: "text/event-stream",
      body: frame("delta", reply) + frame("done", 1) });
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: { ok: true, data: {}, items: [], messages: [], projects: [], files: [] } });
    return route.continue();
  });
  const page = await ctx.newPage();
  await page.goto(origin + "/app?tab=chat", { waitUntil: "domcontentloaded", timeout: 90_000 });
  const input = page.getByRole("textbox", { name: "Message text", exact: true });
  await input.waitFor({ timeout: 90_000 });
  const userDraft = Array.from({ length: 7 }, (_, i) => "## Draft " + (i + 1) + " **literal**").join("\n");
  await input.fill("Show the report.");
  await page.getByRole("button", { name: "Send", exact: true }).tap();
  const fullText = page.locator('[data-role="assistant"]').getByRole("button", { name: "Full text", exact: true });
  await fullText.waitFor({ timeout: 20_000 }).catch(async error => {
    throw new Error("Missing Chat replies: " + (await page.locator("body").innerText()).slice(-1800), { cause: error });
  });
  await fullText.tap();
  const reader = page.getByRole("region", { name: "Assistant reply", exact: true });
  await reader.getByRole("heading", { name: "Итоги", level: 2 }).waitFor();
  assert.equal(await reader.locator("strong").innerText(), "важное");
  assert.equal(await reader.getByRole("listitem").count(), 2);
  assert.equal(await reader.getByRole("cell", { name: "Каток" }).count(), 1);
  assert.equal((await reader.locator("pre code").innerText()).trim(), "a ** b");
  assert.equal(await reader.locator("script,iframe,img").count(), 0);
  assert.equal(await reader.getByRole("button", { name: "Not a reader button" }).count(), 0);
  assert.equal(await reader.getByRole("link", { name: "example" }).getAttribute("rel"), "noopener noreferrer");
  assert.equal(await reader.evaluate(el => getComputedStyle(el).userSelect), "text");
  assert.ok(await reader.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  // Use the reader footer, not the original chat's copy button.
  await page.getByRole("button", { name: "Copy", exact: true }).last().tap();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), reply);
  await page.getByRole("button", { name: "Close", exact: true }).last().tap();
  // The composer's Full text button opens this same modal, but in draft-edit mode.
  await input.fill(userDraft);
  await page.locator("form").filter({ has: input }).getByRole("button", { name: "Full text", exact: true }).tap();
  const editor = page.getByPlaceholder("Type or edit text…");
  assert.equal(await editor.inputValue(), userDraft);
  await page.getByRole("button", { name: "Preview", exact: true }).last().tap();
  const preview = page.getByRole("region", { name: "Message text", exact: true });
  assert.equal(await preview.innerText(), userDraft);
  assert.equal(await preview.getByRole("heading").count(), 0);

  await page.goto(origin + "/app?tab=engine", { waitUntil: "domcontentloaded" });
  const prompt = page.getByPlaceholder("Build something with IGseek…");
  await prompt.fill("Show the report.");
  await prompt.press("Enter");
  const heading = page.getByRole("heading", { name: "Итоги", level: 2 });
  await heading.waitFor({ timeout: 20_000 });
  await page.getByRole("button", { name: /^Full text/ }).last().tap();
  const engineReader = page.getByRole("region", { name: "Engine reply", exact: true });
  await engineReader.getByRole("heading", { name: "Итоги", level: 2 }).waitFor();
  assert.equal(await engineReader.locator("strong").innerText(), "важное");
  assert.equal(await engineReader.getByRole("cell", { name: "Каток" }).count(), 1);
});
