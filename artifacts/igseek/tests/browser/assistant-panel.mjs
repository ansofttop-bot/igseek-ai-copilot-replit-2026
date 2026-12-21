// Optional real-browser regression: install Playwright + Chromium locally, then
// node --test artifacts/igseek/tests/browser/assistant-panel.mjs
// Set IGSEEK_TEST_CHROMIUM to use an existing matching headless browser.
// This starts a loopback-only Vite instance. All provider/API calls are replaced
// locally, including the Assistant client boundary ordinarily requiring Firebase.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("../../", import.meta.url));
const step = { id: "00000000-0000-4000-8000-000000000001", kind: "task", title: "Local task", body: "Draft only", to: "", due: "", start: "", end: "", sourceId: "", listId: "@default", threadId: "", dependsOn: [] };
const plan = { id: "00000000-0000-4000-8000-000000000002", title: "Local plan", steps: [step], results: {}, reviewed: true, reviewRevision: "a".repeat(64), createdAt: "2026-01-01T10:00:00Z" };
const status = { storageReady: true, aiConfigured: true, isPro: true, googleConnected: true, offlineConnected: false, oauthConfigured: false, pushConfigured: false, pushSubscribed: false, backgroundReady: false, backgroundReason: "Fixture", settings: { enabled: false, time: "08:00", timezone: "UTC", style: "" }, latestBriefing: null, plans: [plan], lastDelivery: null, deliveryError: null };
let vite, browser, origin;

before(async () => {
  // No fixed port dependency or connection to a user's existing dev server.
  vite = await createServer({ root, configFile: root + "vite.config.ts", logLevel: "error", server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false } });
  await vite.listen();
  origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined, args: ["--disable-dev-shm-usage", "--disable-gpu", "--disable-background-networking", "--disable-component-update", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
});
after(async () => { await browser?.close(); await vite?.close(); });

async function open(t, options = {}) {
  const context = await browser.newContext({ viewport: options.viewport || { width: 1024, height: 768 }, locale: "en-US", reducedMotion: "reduce", serviceWorkers: "block", hasTouch: !!options.touch });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, [], "uncaught page errors"));
  await context.addInitScript(({ status }) => {
    localStorage.setItem("igseek:local_user", JSON.stringify({ uid: "local_ui_fixture", email: "panel@example.invalid", displayName: "Fixture", token: "local_fixture_only" }));
    for (const [k,v] of Object.entries({"igseek:clean_slate_v6":"1", "igseek:has_logged_in":"1", "igseek:lang":"en"})) localStorage.setItem(k,v);
    window.panelFixture = { status, calls: [] };
  }, { status: { ...status, ...options.status } });
  if (options.controlStream) await context.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (new URL(input instanceof Request ? input.url : input, location.href).pathname !== "/api/chat") return original(input, init);
      const stream = new ReadableStream({ start(controller) {
        window.fixtureFrame = (event, data) => controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        window.endFixtureStream = () => controller.close();
      } });
      return Promise.resolve(new Response(stream, { headers: { "content-type": "text/event-stream" } }));
    };
  });
  const chats = [];
  await context.route("**/*", route => {
    const u = new URL(route.request().url());
    if (u.origin !== origin) return route.abort("blockedbyclient");
    if (u.pathname === "/src/lib/assistant-client.ts") return route.fulfill({ contentType: "application/javascript", body: `
      export const subscribeAssistantPush = () => Promise.reject(new Error('not available in fixture'));
      export async function assistantRequest(action, data = {}) {
        const f = window.panelFixture; f.calls.push({ action, data });
        if (action === 'status') return structuredClone(f.status);
        if (action === 'inbox') return { items:[{sourceId:'missing',priority:'reply',reason:'Local fixture',summary:'No source record'}], sources:[], warnings:[] };
        if (action === 'savePlan') {
          await new Promise(resolve => { f.releaseSave = resolve; });
          const p = {...f.status.plans[0], title:data.title, steps:data.steps, reviewed:true, reviewRevision:"b".repeat(64)};
          f.status.plans[0] = p; return structuredClone(p);
        }
        if (action === 'execute') {
          const p = f.status.plans[0]; if (!data.confirmed || data.reviewRevision !== p.reviewRevision) throw new Error('stale fixture revision'); p.results[p.steps[0].id] = {state:'done',id:'local-only'};
          return structuredClone(p);
        }
        throw new Error('Unexpected fixture action '+action);
      }` });
    if (u.pathname.startsWith("/api/")) {
      if (u.pathname === "/api/chat") {
        chats.push(route.request().postDataJSON());
        const body = options.replies?.[chats.length - 1];
        return body ? route.fulfill({ contentType: "text/event-stream", body }) : route.fulfill({ status: 503, json: { error: "No local chat fixture" } });
      }
      return route.fulfill({ json: { ok: true, data: {}, items: [], files: [], projects: [] } });
    }
    return route.continue();
  });
  await page.goto(origin + (options.route || "/app?assistant=1"), { waitUntil: "domcontentloaded", timeout: 90_000 });
  const dialog = page.getByTestId("dialog-assistant");
  if (!options.route) await dialog.waitFor({ timeout: 90_000 });
  return { page, dialog, chats };
}

async function capture(page, name) {
  const dir = process.env.IGSEEK_TEST_SCREENSHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`), animations: "disabled" });
}

const calls = page => page.evaluate(() => window.panelFixture.calls.map(c => c.action));
const fireFocus = page => page.evaluate(() => window.dispatchEvent(new Event("focus")));

const foxTrigger = page => page.getByRole("button", { name: "Open Assistant menu", exact: true });
const foxMenu = page => page.getByRole("dialog", { name: "Assistant menu", exact: true });
const assistantActions = [
  "Conversation", "Plans", /^Chat history:/, "Assistant settings", "Briefing & Autopilot",
  "Devices", "Run task", "Attach sources", "Plans & key",
];
const action = (scope, name) => scope.getByRole("button", { name, exact: typeof name === "string" });
async function openFoxMenu(page) {
  await foxTrigger(page).click();
  const menu = foxMenu(page);
  await menu.waitFor();
  assert.equal(await menu.getAttribute("data-testid"), "fox-tasks-dialog");
  return menu;
}
async function assertNoStandaloneActions(page) {
  for (const name of assistantActions) {
    assert.equal(await action(page, name).count(), 0, `standalone Assistant control: ${name}`);
  }
}


test("review, edit, save and execute require separate user actions; a pending save protects the edited draft", async t => {
  const { page, dialog } = await open(t);
  const item = dialog.getByTestId(`button-plan-${plan.id}`);
  await dialog.getByTestId("tab-autopilot").click();
  await item.click();
  const review = dialog.getByTestId("button-review-plan");
  const confirm = dialog.getByTestId("button-confirm-execute");
  await review.click(); await confirm.waitFor();
  const heading = dialog.getByRole("heading", { name: "Будет выполнено в Google:" });
  await page.waitForFunction(() => document.activeElement?.textContent === "Будет выполнено в Google:");
  assert.equal(await heading.evaluate(el => {
    const preview = el.closest('[aria-label="Подтверждение"]');
    const box = preview.getBoundingClientRect(); const viewport = preview.parentElement.closest('[role="region"]').getBoundingClientRect();
    return box.top >= viewport.top && box.bottom <= viewport.bottom;
  }), true, "review starts with a visible and focused summary");
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  assert.equal(await review.evaluate(el => el === document.activeElement), true, "cancel returns to its opener");
  assert.equal((await calls(page)).includes("execute"), false);
  await review.click();
  await dialog.getByTestId("input-plan-title").fill("Edited title");
  assert.equal(await confirm.count(), 0);
  assert.equal(await review.isDisabled(), true);
  await dialog.getByTestId("button-save-plan").click();
  await page.waitForFunction(() => !!window.panelFixture.releaseSave);
  for (const control of [item, review, dialog.getByTestId("input-plan-title"), dialog.getByTestId(`input-step-title-${step.id}`)]) assert.equal(await control.isDisabled(), true);
  await page.evaluate(() => window.panelFixture.releaseSave());
  await review.click();
  assert.equal((await calls(page)).includes("execute"), false);
  await confirm.click();
  await dialog.getByTestId("status-step-result").waitFor();
  assert.equal(await review.isDisabled(), true);
  assert.deepEqual((await calls(page)).filter(a => a !== "status"), ["savePlan", "execute"]);
});

test("an open confirmation is withdrawn when a focus refresh discovers a remote receipt", async t => {
  const { page, dialog } = await open(t, { viewport: { width: 360, height: 700 } });
  await dialog.getByTestId("tab-autopilot").click();
  await dialog.getByTestId(`button-plan-${plan.id}`).click();
  const review = dialog.getByTestId("button-review-plan");
  const confirm = dialog.getByTestId("button-confirm-execute");
  await review.click(); await confirm.waitFor();
  await page.evaluate(id => { window.panelFixture.status.plans[0].results[id] = { state: "uncertain" }; window.panelFixture.status.plans[0].reviewRevision = "c".repeat(64); }, step.id);
  await fireFocus(page); await confirm.waitFor({ state: "detached" });
  await dialog.getByText("План обновился. Проверьте последние изменения перед выполнением.", { exact: true }).waitFor({ state: "attached" });
  assert.equal(await review.isDisabled(), true);
  assert.equal((await calls(page)).includes("execute"), false);
  await capture(page, "assistant-mobile-review-invalidated");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "horizontal overflow");
});

test("a review opened before a second device edits the steps cannot confirm those changes", async t => {
  const { page, dialog } = await open(t);
  await dialog.getByTestId("tab-autopilot").click();
  await dialog.getByTestId(`button-plan-${plan.id}`).click();
  const review = dialog.getByTestId("button-review-plan");
  const confirm = dialog.getByTestId("button-confirm-execute");
  await review.click(); await confirm.waitFor();
  await page.evaluate(() => {
    const p = window.panelFixture.status.plans[0]; p.steps[0].body = "Changed on another device"; p.reviewRevision = "c".repeat(64);
  });
  await fireFocus(page); await confirm.waitFor({ state: "detached" });
  await dialog.getByText("План обновился. Проверьте последние изменения перед выполнением.", { exact: true }).waitFor({ state: "attached" });
  assert.equal((await calls(page)).includes("execute"), false);
  await review.click(); await confirm.waitFor();
  assert.match(await dialog.getByRole("region", { name: "Подтверждение" }).innerText(), /Changed on another device/);
  await capture(page, "assistant-desktop-plan-preview");
});

test("missing source metadata never exposes AI drafting in preview-only Inbox", async t => {
  const { page, dialog } = await open(t, { status: { storageReady: false, aiConfigured: false } });
  await dialog.getByTestId("tab-inbox").click();
  await dialog.getByTestId("button-load-inbox").click();
  await dialog.getByTestId("card-inbox-missing").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Черновик ответа" }).count(), 0);
  assert.equal((await calls(page)).includes("draft"), false);
});


test("the Assistant composer keeps drafts across Settings and retries an interrupted stream without duplicating the request", async t => {
  const { page, dialog, chats } = await open(t, {
    route: "/app?tab=assistant", viewport: { width: 390, height: 844 },
    replies: ['event: delta\ndata: "Partial fixture reply"\n\nevent: stream_warning\ndata: {}\n\nevent: done\ndata: {}\n\n', 'event: delta\ndata: "Complete fixture reply"\n\nevent: done\ndata: {}\n\n'],
  });
  const composer = page.getByRole("textbox", { name: "Message text", exact: true });
  const feed = page.getByRole("region", { name: "Assistant conversation" });
  await feed.locator("[data-assistant-welcome]").waitFor({ timeout: 90_000 });
  assert.equal(await feed.getByRole("button").count(), 0, "the greeting has no starter prompt actions");
  assert.equal(await composer.inputValue(), "");
  const draft = "Summarize this local test draft";
  await composer.fill(draft);
  const menu = await openFoxMenu(page);
  await action(menu, "Assistant settings").click();
  assert.equal(await dialog.getByTestId("tab-settings").getAttribute("aria-pressed"), "true");
  await page.keyboard.press("Escape"); await dialog.waitFor({ state: "detached" });
  await menu.waitFor();
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Assistant settings");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.hasAttribute("data-fox-task-trigger"));
  assert.equal(await composer.inputValue(), draft);
  assert.deepEqual(chats, []);
  await capture(page, "assistant-mobile-editable-draft");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await feed.getByText("The response ended before it was complete.", { exact: true }).waitFor();
  await feed.getByText("Partial fixture reply", { exact: true }).waitFor();
  await feed.getByRole("button", { name: "Retry", exact: true }).click();
  await feed.getByText("Complete fixture reply", { exact: true }).waitFor();
  assert.equal(await feed.getByText(draft, { exact: true }).count(), 1);
  assert.equal(await feed.getByText("Partial fixture reply", { exact: true }).count(), 0);
  assert.deepEqual(chats.map(c => c.messages), [1,2].map(() => [{ role: "user", content: draft }]));
  assert.equal(await page.locator(".ig-fox-stage video").count(), 0, "reduced motion");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "horizontal overflow");
});


test("streaming updates leave a reader’s scrolled position alone until Jump to latest", async t => {
  const { page } = await open(t, { route: "/app?tab=assistant", controlStream: true, viewport: { width: 390, height: 844 } });
  const feed = page.getByRole("region", { name: "Assistant conversation" });
  await feed.waitFor({ timeout: 90_000 });
  await page.getByRole("textbox", { name: "Message text" }).fill("Show a long local fixture");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.waitForFunction(() => !!window.fixtureFrame);
  await page.evaluate(() => window.fixtureFrame("delta", Array.from({length: 70}, (_,i) => `Line ${i + 1} of the local test.`).join("\n")));
  await page.waitForFunction(() => {
    const el = document.querySelector('[aria-label="Assistant conversation"]');
    return el.scrollHeight > el.clientHeight + 200 && el.scrollTop > 100;
  });
  await feed.evaluate(el => { el.scrollTop = 30; });
  const jump = page.getByRole("button", { name: "Jump to latest" });
  await jump.waitFor();
  const before = await feed.evaluate(el => el.scrollTop);
  await page.evaluate(() => { window.fixtureFrame("delta", "\nLater fixture line"); window.fixtureFrame("done", {}); window.endFixtureStream(); });
  await feed.getByText(/Later fixture line/).waitFor({ state: "attached" });
  assert.ok(Math.abs((await feed.evaluate(el => el.scrollTop)) - before) <= 1, "streaming must not move the reader");
  await jump.click();
  await jump.waitFor({ state: "detached" });
  assert.ok(await feed.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop < 2), "explicit jump reaches the latest content");
  assert.equal(await feed.evaluate(el => document.activeElement === el), true);
});


test("short touch viewports leave the fox in the header and the composer reachable", async t => {
  const { page, chats } = await open(t, { route: "/app?tab=assistant", viewport: { width: 740, height: 360 }, touch: true });
  const feed = page.getByRole("region", { name: "Assistant conversation" });
  await feed.waitFor({ timeout: 90_000 });
  const fox = foxTrigger(page);
  await fox.waitFor();
  const bounds = await fox.boundingBox(); assert.ok(bounds.width >= 44 && bounds.height >= 44);
  const sidebar = page.locator("header [data-workspace-menu]");
  const sideBounds = await sidebar.boundingBox();
  assert.ok(sideBounds && sideBounds.x + sideBounds.width < bounds.x);
  const composer = page.getByRole("textbox", { name: "Message text" });
  await feed.locator("[data-assistant-welcome]").waitFor();
  assert.equal(await feed.locator(".ig-fox-stage").count(), 0);
  assert.equal(await page.locator("header .ig-fox-stage").count(), 1);
  assert.equal(await composer.inputValue(), "");
  assert.equal(await composer.evaluate(el => {
    const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight;
  }), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await assertNoStandaloneActions(page);
  const menu = await openFoxMenu(page);
  const menuBounds = await menu.boundingBox();
  assert.ok(menuBounds && menuBounds.y >= 0 && menuBounds.y + menuBounds.height <= 361,
    "the menu stays inside the short touch viewport");
  await action(menu, "Devices").click();
  const devices = page.getByRole("dialog", { name: "Device connector", exact: true });
  await devices.waitFor();
  await page.keyboard.press("Escape");
  await devices.waitFor({ state: "hidden" });
  await menu.waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Devices");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.hasAttribute("data-fox-task-trigger"));
  assert.equal(await composer.inputValue(), "");
  assert.deepEqual(chats, []);
  await capture(page, "assistant-landscape-draft");
});

test("an artifact-only Assistant turn presents one downloadable file without executing its contents", async t => {
  const contents = "<h1>Local fixture & notes</h1>";
  const frame = data => "event: artifact\ndata: " + JSON.stringify(data) + "\n\n";
  const item = { id: "art_test", title: "Meeting notes", language: "html", content: contents };
  const { page, chats } = await open(t, {
    route: "/app?tab=assistant", viewport: { width: 390, height: 844 }, touch: true,
    replies: [frame({ id: "invalid" }) + frame(item) + frame(item) + "event: done\ndata: {}\n\n"],
  });
  const feed = page.getByRole("region", { name: "Assistant conversation" });
  await page.getByRole("textbox", { name: "Message text" }).fill("Create a file with meeting notes");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await feed.getByText("Review the card below.", { exact: true }).waitFor();
  assert.equal(await feed.getByText("Meeting notes", { exact: true }).count(), 1);
  assert.equal(await feed.getByRole("heading", { name: "Local fixture & notes" }).count(), 0);
  assert.equal(await feed.getByRole("alert").count(), 0);
  assert.equal(chats[0].workspace, "assistant");
  const downloadWait = page.waitForEvent("download");
  await feed.getByRole("button", { name: "Download", exact: true }).click();
  const download = await downloadWait;
  assert.equal(download.suggestedFilename(), "meeting-notes.html");
  assert.equal(await download.failure(), null);
  const bytes = [];
  for await (const chunk of await download.createReadStream()) bytes.push(chunk);
  assert.equal(Buffer.concat(bytes).toString("utf8"), contents);
});

test("only Assistant has the animated fox menu and it owns every Assistant action on mobile", async t => {
  const { page, chats } = await open(t, { route: "/app?tab=chat", viewport: { width: 390, height: 844 }, touch: true });
  const fox = foxTrigger(page);
  const tasks = foxMenu(page);
  const sidebar = page.locator("header [data-workspace-menu]");
  await page.locator(".seek-welcome .seek-signal > i").waitFor({ timeout: 90_000 });
  assert.equal(await fox.count(), 0, "Chat welcome stays as it was before the fox task shortcut");
  assert.equal(await tasks.count(), 0);
  const oldMenu = await sidebar.boundingBox();
  await capture(page, "chat-restored");

  await page.goto(origin + "/app?tab=assistant", { waitUntil: "domcontentloaded", timeout: 90_000 });
  await fox.waitFor({ timeout: 90_000 });
  assert.equal(await fox.locator("video").count(), 0, "reduced motion uses a still avatar");
  const box = await fox.boundingBox();
  const sidebarBox = await sidebar.boundingBox();
  assert.ok(box.width >= 106 && box.width === box.height, "significantly larger Assistant fox");
  assert.ok(box.y >= oldMenu.y + 16, "Assistant fox sits lower than regular Chat header");
  assert.ok(sidebarBox && sidebarBox.x < 32 && sidebarBox.y < 32 && sidebarBox.x + sidebarBox.width < box.x,
    "Assistant sidebar remains at the upper left and is not mixed with its actions");
  await assertNoStandaloneActions(page);
  await sidebar.tap();
  const navigation = page.getByRole("dialog", { name: "Workspace navigation", exact: true });
  await navigation.waitFor();
  assert.equal(await tasks.isVisible(), false, "sidebar does not open the Assistant menu");
  await page.keyboard.press("Escape");
  await navigation.waitFor({ state: "hidden" });
  assert.deepEqual(await fox.evaluate(el => [el, el.querySelector(".ig-fox-video-orb")].map(node => {
    const css = getComputedStyle(node);
    return [css.outlineStyle, css.borderTopWidth, css.boxShadow];
  })), [["none", "0px", "none"], ["none", "0px", "none"]]);

  const composer = page.getByRole("textbox", { name: "Message text" });
  const draft = "Keep this draft when I switch modes";
  await composer.fill(draft);
  await fox.tap();
  await tasks.waitFor();
  for (const name of assistantActions) await action(tasks, name).waitFor();
  await tasks.getByRole("button", { name: "Sign in", exact: true }).waitFor();

  // Nested tools open independently without sending or clearing the draft.
  await action(tasks, "Attach sources").click();
  const sources = page.getByRole("dialog", { name: "Attach sources", exact: true });
  await sources.getByRole("button", { name: "Back to message", exact: true }).click();
  await sources.waitFor({ state: "hidden" });
  await tasks.waitFor({ state: "hidden" });
  assert.equal(await composer.inputValue(), draft);
  assert.deepEqual(chats, []);

  await openFoxMenu(page);
  await action(tasks, "Plans").click();
  await page.waitForURL(/mode=plans/);
  await tasks.waitFor({ state: "hidden" });
  await fox.waitFor();
  await sidebar.waitFor();
  assert.equal(await composer.isVisible(), false, "the conversation is not visible in Plans");
  await assertNoStandaloneActions(page);
  await openFoxMenu(page);
  await action(tasks, "Conversation").click();
  await composer.waitFor();
  await tasks.waitFor({ state: "hidden" });
  assert.equal(await composer.inputValue(), draft);
  await assertNoStandaloneActions(page);

  await openFoxMenu(page);
  await page.keyboard.press("Escape");
  await tasks.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.hasAttribute("data-fox-task-trigger"));
  await composer.fill("");

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await fox.locator('video[src*="tail-wag"]').waitFor({state:"attached"});
  const blink = fox.locator('video[src*="ear-blink"]');
  await blink.waitFor({state:"attached"});
  await page.waitForFunction(() => document.querySelector('header video[src*="ear-blink"]')?.currentTime > 0);
  await fox.blur();
  await capture(page, "assistant-fox-no-ring");
  await page.evaluate(() => {
    const trigger = document.querySelector("[data-fox-task-trigger]");
    const watcher = new MutationObserver(() => {
      if (trigger?.getAttribute("data-fox-tapped") === "true") {
        document.documentElement.dataset.foxTestSawTap = "true";
        watcher.disconnect();
      }
    });
    if (trigger) watcher.observe(trigger, { attributes: true, attributeFilter: ["data-fox-tapped"] });
  });
  await fox.click();
  await tasks.waitFor();
  assert.equal(await page.locator("html").getAttribute("data-fox-test-saw-tap"), "true");
  assert.deepEqual(chats, [], "opening the task overview never starts a run");
});
