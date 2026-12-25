// Build @workspace/igseek first (or pass IGSEEK_TEST_DIST). All API results are local fixtures.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, origin;
before(async () => {
  server = await preview({ root, configFile: false, logLevel: "error", build: {
    outDir: process.env.IGSEEK_TEST_DIST || "dist/public" }, preview: { host: "127.0.0.1", port: 0 } });
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({ executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args: ["--disable-gpu", "--disable-dev-shm-usage", "--disable-background-networking"] });
});
after(async () => { await browser?.close(); await server?.close(); });

for (const mobile of [true, false]) test((mobile ? "Android-size touch" : "desktop mouse") + ": select part of a Chat reply without losing message actions", async t => {
  const ctx = await browser.newContext({ viewport: mobile ? { width: 360, height: 800 } : { width: 1180, height: 820 },
    isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce", serviceWorkers: "block" });
  t.after(() => ctx.close());
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await ctx.addInitScript(() => {
    localStorage.setItem("igseek:local_user", JSON.stringify({ uid: "local_selection", displayName: "Local", email: "local@example.invalid", token: "fixture" }));
    localStorage.setItem("igseek:clean_slate_v6", "1"); localStorage.setItem("igseek:has_logged_in", "1"); localStorage.setItem("igseek:lang", "en");
  });
  const answer = "Copy just **Seaglass** here.\n\n[Reference](" + origin + "/selection-example)\n\n| Colour | Count |\n| --- | --- |\n| Blue | 2 |";
  await ctx.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/chat") return route.fulfill({ contentType: "text/event-stream",
      body: "event: delta\ndata: " + JSON.stringify(answer) + "\n\nevent: done\ndata: 1\n\n" });
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: { ok: true, data: {}, items: [], messages: [], projects: [], files: [] } });
    if (url.pathname === "/selection-example") return route.fulfill({ contentType: "text/html", body: "<title>Local selection fixture</title>" });
    return route.continue();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(7500);
  await page.goto(origin + "/app?tab=chat", { waitUntil: "domcontentloaded" });
  await page.getByRole("textbox", { name: "Message text" }).fill("Show a short report.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const reply = page.locator('[data-role="assistant"]').last();
  const word = reply.getByText("Seaglass", { exact: true });
  const more = reply.getByRole("button", { name: "More", exact: true });
  await more.waitFor();
  await word.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await word.boundingBox();
  const hold = async locator => {
    await locator.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(100);
    const box = await locator.boundingBox(), point = { x: box.x + box.width/2, y: box.y + box.height/2 };
    assert.ok(await locator.evaluate((el,p) => el.contains(document.elementFromPoint(p.x,p.y)), point), "target must be under the finger");
    const cdp = await ctx.newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      await page.waitForTimeout(750);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally { await cdp.detach(); }
  };
  if (mobile) {
    const wholeMessageActions = page.getByRole("button", { name: "Copy", exact: true });
    const beforeHold = await wholeMessageActions.count();
    await hold(word);
    assert.equal(await wholeMessageActions.count(), beforeHold, "hold must not open the app's whole-message menu");
    // Headless Linux emulates touch but has no Android system text-selection toolbar.
    // Verify that the browser's selection/menu is allowed; native mouse selection is exercised below.
    assert.equal(await word.evaluate(el => getComputedStyle(el).userSelect), "text");
    assert.ok(await word.evaluate(el => el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))));
  } else {
    await page.mouse.move(x + 0.3, y + height / 2);
    await page.mouse.down();
    // Holding before dragging used to clear the selection and steal focus even with a mouse.
    await new Promise(resolve => setTimeout(resolve, 600));
    await page.mouse.move(x + width - 0.3, y + height / 2, { steps: 12 });
    await page.mouse.up();
    await page.waitForFunction(() => window.getSelection()?.toString().trim() === "Seaglass");
    await page.keyboard.press("Control+c");
    await page.waitForFunction(() => navigator.clipboard.readText().then(s => s.trim() === "Seaglass"));
  }

  // The explicit More menu still copies the whole answer, not the current selection.
  await more.click();
  await page.getByRole("button", { name: "Copy", exact: true }).last().click();
  await page.waitForFunction(expected => navigator.clipboard.readText().then(s => s === expected), answer);
  await reply.getByRole("button", { name: "Copy table", exact: true }).click();
  await page.waitForFunction(() => navigator.clipboard.readText().then(s => s === "Colour\tCount\nBlue\t2"));
  const [reference] = await Promise.all([ctx.waitForEvent("page"), reply.getByRole("link", { name: "Reference" }).click()]);
  await reference.waitForLoadState();
  assert.equal(await reference.title(), "Local selection fixture");
  await reference.close();
  await page.bringToFront();
  if (mobile) {
    // User messages keep their existing long-press actions.
    const userText = page.locator('[data-role="user"]').getByText("Show a short report.", { exact: true });
    await hold(userText);
    await page.getByRole("button", { name: "Edit", exact: true }).last().waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Menu", exact: true }).tap();
    const nav = page.getByRole("dialog", { name: "Workspace navigation" });
    await nav.waitFor(); await nav.getByRole("button", { name: "Close", exact: true }).tap();
    await more.waitFor();
  }
});
