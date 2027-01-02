import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { readFileSync as readOpeningFile } from "node:fs";
const style = readOpeningFile(new URL("../../../api-server/freedom-opening.txt", import.meta.url), "utf8").trim();

// Run after the production build. Only loopback assets and fixture replies.
const root = fileURLToPath(new URL("../../", import.meta.url));
const out = process.env.IGSEEK_VISUAL_DIR;
let server, browser, origin;
before(async () => {
  server = await preview({
    root, configFile: root + "vite.config.ts", logLevel: "error",
    preview: { host: "127.0.0.1", port: 0, strictPort: false },
  });
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({
    executablePath: process.env.IGSEEK_TEST_CHROMIUM,
    args: ["--disable-gpu", "--disable-dev-shm-usage", "--disable-background-networking"],
  });
});
after(async () => { await browser?.close(); await server?.close(); });

async function fixture(t, layout, width, height, theme, lang = "ru", plan = "ultra") {
  const mobile = width < 600;
  const ctx = await browser.newContext({
    viewport: { width, height }, hasTouch: mobile, isMobile: mobile, colorScheme: theme,
    reducedMotion: "reduce", serviceWorkers: "block",
  });
  t.after(() => ctx.close());
  const subscription = { plan, status: plan === "free" ? "free" : "active", expiresAt: new Date(Date.now() + 86400000).toISOString() };
  await ctx.addInitScript(({ layout, theme, lang, subscription }) => {
    if (localStorage.getItem("igseek:local_user")) return;
    const uid = "freedom_fixture";
    const user = { uid, email: "fixture@example.invalid", displayName: "Демо", token: "fixture" };
    const profile = { id: uid, theme, accent: "default", lang, defaults_v2_migrated: true, new_chat_layout: layout };
    for (const [k,v] of Object.entries({
      clean_slate_v6: "1", has_logged_in: "1", lang, theme, accent: "default",
      local_user: JSON.stringify(user), "local_db:profiles": JSON.stringify({ [uid]: profile }),
      ["new-chat-layout:" + uid]: layout, ["pro_reg_offer_shown:" + uid]: "1",
      ["sub_cache_v1:" + uid]: JSON.stringify({ subscription, cachedAt: Date.now() }),
      ultra_model: subscription.plan === "free" ? "" : "qwen4-max",
      effort: "medium",
    })) localStorage.setItem("igseek:" + k, v);
  }, { layout, theme, lang, subscription });
  const errors = [], calls = [];
  await ctx.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/subscription") return route.fulfill({ json: subscription });
    if (url.pathname === "/api/background-chat")
      return route.fulfill({ status: 503, json: { code: "background_unavailable" } });
    if (url.pathname === "/api/chat" && url.searchParams.get("purpose") === "freedom-init") {
      assert.deepEqual(req.postDataJSON(), {replyProfile:"freedom"});
      return route.fulfill({status:204});
    }
    if (url.pathname === "/api/chat") {
      calls.push(req.postDataJSON());
      return route.fulfill({ contentType: "text/event-stream", body: 'event: delta\ndata: "OK"\n\nevent: done\ndata: {}\n\n' });
    }
    return url.pathname.startsWith("/api/") ? route.fulfill({ json: { ok: true, data: {}, messages: [], items: [], files: [] } }) : route.continue();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  page.on("pageerror", e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  const style = layout === "new" ? "signature" : "classic";
  const open = async (tab = "chat") => {
    await page.goto(origin + "/app?tab=" + tab, { waitUntil: "domcontentloaded" });
    await page.locator('#ig-launch').waitFor({ state: "detached" });
    await page.locator('.seek-root[data-workspace-interface="' + style + '"]').waitFor();
    await page.locator('main[data-page="' + tab + '"] form.seek-compose textarea').waitFor();
  };
  const sheet = page.locator(".ig-model-sheet");
  const trigger = page.locator(".seek-head .seek-model-trigger");
  const more = sheet.locator(".seek-choice-link").first();
  const freedom = sheet.getByRole("button", { name: /IGseek Freedom/ });
  const auto = sheet.getByRole("button", { name: /IGseek Core/ });
  const saved = () => page.evaluate(() => localStorage.getItem("igseek:ultra_model"));
  const capture = async view => {
    if (!out) return;
    await page.mouse.move(1,1);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(out, "Freedom-" + plan + "-" + style + "-" + width + "-" + theme + "-" + view + ".png"), animations: "disabled" });
  };
  const send = async () => {
    const request = page.waitForRequest(r => new URL(r.url()).pathname === "/api/chat" && !new URL(r.url()).searchParams.has("purpose"));
    await page.locator("form.seek-compose textarea").fill("What is a rainbow?");
    await page.locator("form.seek-compose button[type=submit]").click();
    return (await request).postDataJSON();
  };
  await open();
  return { page, open, sheet, trigger, more, freedom, auto, saved, capture, calls, send };
}

function assertProfile(payload, selected) {
  const { replyProfile, freedomSessionId, ...rest } = payload;
  assert.equal(replyProfile, selected ? "freedom" : undefined);
  if (style) assert.ok(!JSON.stringify(payload).includes(JSON.stringify(style)));
  return rest;
}

for (const plan of ["free", "pro", "ultra"]) test("Assistant style follows live selection · " + plan, async t => {
  const { page, open, sheet, more, freedom, auto, send } = await fixture(t, "new", 390, 844, "dark", "en", plan);
  await open("assistant");
  const assistant = page.locator(".ig-assistant-view .seek-model");
  const select = async row => {
    await assistant.click();
    if (plan === "ultra") await more.click();
    await row.click();
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
  };
  await select(freedom);
  const first = assertProfile(await send(), true);
  assert.equal(first.workspace, "assistant");
  assert.ok(!first.ultraModel);
  assert.equal(first.reasoningEffort, plan === "free" ? "low" : "medium");
  await select(auto);
  const second = assertProfile(await send(), false);
  assert.equal(second.workspace, "assistant");
  assert.equal(second.model, first.model);
  assert.equal(second.reasoningEffort, first.reasoningEffort);
  assert.ok(!second.ultraModel);
  if (plan === "ultra") {
    await select(sheet.getByRole("button", {name:/DeepSeek V4 Pro/}));
    const paid = assertProfile(await send(), false);
    assert.equal(paid.ultraModel, "deepseek-v4-pro");
  }
});

const routing = ({ messages, clientTimeIso, clientLocalTime, browserChatId, imageQuota, ...rest }) => rest;

for (const [layout, width, height, theme, lang] of [
  ["new", 390, 844, "dark", "ru"], ["old", 390, 844, "light", "ru"],
  ["new", 1360, 900, "light", "ru"], ["old", 1360, 900, "dark", "ru"],
  ["new", 320, 640, "light", "ar"], ["old", 360, 720, "dark", "fr"],
  ["new", 768, 1024, "light", "es"],
]) test(`Freedom · ${layout} ${width} ${theme} ${lang}`, async t => {
  const { page, open, sheet, trigger, more, freedom, auto, saved, capture, calls, send } = await fixture(t, layout, width, height, theme, lang);
  await trigger.click();
  assert.match(await more.innerText(), /Qwen 4 Max/);
  await sheet.getByRole("button", {name:/IGseek Chat/}).click();
  await more.click();
  await freedom.click();
  assert.match(await more.innerText(), /IGseek Freedom/);
  assert.equal(await saved(), "freedom");
  await page.keyboard.press("Escape");
  assert.match(await trigger.innerText(), /Freedom/);
  await open();
  await trigger.click();
  await more.click();
  assert.equal(await freedom.getAttribute("aria-pressed"), "true");
  assert.equal(await auto.getAttribute("aria-pressed"), "false");
  assert.equal(await sheet.locator('button[aria-pressed="true"]').count(), 1);
  assert.equal(await sheet.locator("button:disabled").count(), 8);
  assert.equal(await freedom.locator(".ig-freedom-logo").evaluate(el => getComputedStyle(el).maskImage), 'url("' + origin + '/fox/fox-logo.png")');
  assert.equal(await sheet.evaluate(el => el.scrollWidth > el.clientWidth || el.getBoundingClientRect().bottom > innerHeight || document.documentElement.scrollWidth > innerWidth), false);
  assert.ok((await freedom.boundingBox()).height >= 44);
  assert.notEqual(await freedom.locator("small").innerText(), "Same routing as Auto");
  assert.equal(await auto.locator("img").getAttribute("src"), "/fox/fox-logo.png");
  assert.ok(await auto.locator("img").evaluate(el => el.complete && el.naturalWidth > 0));
  await capture("models");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await sheet.waitFor({state:"detached"});
  await capture("chat");
  if (lang === "ru") {
    await page.locator("form.seek-compose button.seek-plus").click();
    await page.locator(".seek-attach [data-disclosure]").click();
    await page.locator('.seek-plugins [data-more-plugins]').click();
    await page.locator(".seek-plugins").getByRole("button", { name: "IGseek Playbook" }).click();
    const studio = page.getByTestId("playbook-studio");
    assert.match(await studio.innerText(), /IGseek Freedom/);
    await page.keyboard.press("Escape");
    await studio.waitFor({ state: "hidden" });
  }
  assert.equal(calls.length, 0);
  const selectedPayload = await send();
  assert.equal(selectedPayload.freedomSessionId, undefined);
  const freedomRequest = assertProfile(selectedPayload, true);
  assert.equal(freedomRequest.model, "chat");
  assert.equal(freedomRequest.reasoningEffort, "medium");
  assert.ok(!("ultraModel" in freedomRequest));
  assert.doesNotMatch(JSON.stringify(freedomRequest), /freedom/i);
  await open("assistant");
  const assistant = page.locator(".ig-assistant-view .seek-model");
  assert.match(await assistant.innerText(), /Freedom/);
  await assistant.click();
  await more.click();
  await auto.click();
  assert.equal(await saved(), "");
  await page.keyboard.press("Escape");
  await open();
  assert.doesNotMatch(await trigger.innerText(), /Freedom/);
  const autoRequest = assertProfile(await send(), false);
  assert.deepEqual(routing(freedomRequest), routing(autoRequest));
  await trigger.click();
  await more.click();
  await sheet.getByRole("button", {name:/DeepSeek V4 Pro/}).click();
  assert.equal(await saved(), "deepseek-v4-pro");
  assert.match(await more.innerText(), /DeepSeek V4 Pro/);
});

for (const [plan, layout, width, height, theme, lang] of [
  ["free", "new", 390, 844, "dark", "ru"], ["free", "old", 390, 844, "light", "ru"],
  ["free", "new", 1360, 900, "light", "ru"], ["free", "old", 1360, 900, "dark", "ru"],
  ["free", "new", 320, 640, "light", "ar"], ["pro", "old", 360, 720, "dark", "en"],
]) test(`Profile on ${plan} · ${layout} ${width} ${theme} ${lang}`, async t => {
  const { page, open, sheet, trigger, more, freedom, auto, saved, calls, capture, send } =
    await fixture(t, layout, width, height, theme, lang, plan);
  const checkProfile = async selected => {
    await trigger.click();
    assert.equal(await sheet.locator("header small").innerText(), plan === "free" ? "Free" : "Pro");
    const root = sheet.locator('[data-level="root"] [role="group"]');
    assert.equal(await root.locator('button[aria-pressed="true"]').count(), 1);
    assert.equal(await root.locator('svg[aria-label="Ultra"], button:disabled').count(), 0);
    assert.equal(await auto.getAttribute("aria-pressed"), String(!selected));
    assert.equal(await freedom.getAttribute("aria-pressed"), String(selected));
    assert.ok(await freedom.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.height >= 44 && rect.bottom <= el.closest(".seek-choice-body").getBoundingClientRect().bottom
        && rect.left >= 0 && rect.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
    }));
    if (lang === "en") assert.equal(await freedom.locator("small").innerText(), "Same routing as Auto");
  };
  const dismiss = async () => {
    await page.keyboard.press("Escape");
    await sheet.waitFor({state:"detached"});
  };
  const reload = async () => {
    await page.reload({waitUntil:"domcontentloaded"});
    await page.locator('#ig-launch').waitFor({state:"detached"});
    await trigger.waitFor();
  };
  await checkProfile(false);
  await freedom.click();
  assert.equal(await saved(), "freedom");
  await dismiss();
  await reload();
  assert.match(await trigger.innerText(), /Freedom/);
  await checkProfile(true);
  await capture("models");
  await dismiss();
  await capture("chat");
  assert.equal(calls.length, 0);
  const freedomRequest = assertProfile(await send(), true);
  assert.equal(freedomRequest.model, "instinct");
  assert.equal(freedomRequest.reasoningEffort, plan === "free" ? "low" : "medium");
  assert.ok(!("ultraModel" in freedomRequest));
  assert.doesNotMatch(JSON.stringify(freedomRequest), /freedom/i);
  await open("assistant");
  const assistant = page.locator(".ig-assistant-view .seek-model");
  assert.match(await assistant.innerText(), /Freedom/);
  await assistant.click();
  await auto.click();
  assert.equal(await saved(), "");
  await dismiss();
  await open();
  await reload();
  assert.doesNotMatch(await trigger.innerText(), /Freedom/);
  await checkProfile(false);
  await dismiss();
  const autoRequest = assertProfile(await send(), false);
  assert.deepEqual(routing(freedomRequest), routing(autoRequest));
  await trigger.click();
  await more.click();
  assert.equal(await sheet.locator('svg[aria-label="Ultra"]').count(), 3);
  assert.equal(await auto.getAttribute("aria-pressed"), "true");
  await freedom.click();
  assert.equal(await saved(), "freedom");
  await more.click();
  await sheet.getByRole("button", {name:/DeepSeek V4 Pro/}).click();
  await sheet.waitFor({state:"detached"});
  assert.equal(await saved(), "freedom");
  assert.equal(calls.length, 2);
});

// UI tests use local subscription fixtures. The real server here
// receives no credentials, so it must independently enforce ordinary Chat scope.
test("Freedom keeps tools and routing without system instructions", async t => {
  const base = "http://127.0.0.1:1/model-fixture";
  process.env.AIKEYS_BASE_URL = base;
  process.env.AIKEYS_API_KEY = "local-fixture";
  const { POST } = await import("../../api/index.mjs");
  const { GLOBAL_CUSTOM_SYSTEM_PROMPT } = await import("../../src/config/global-system-prompt.ts");
  const { resolveModelChoice } = await import("../../src/lib/model-choice.ts");
  const { AIKEYS_MODEL_ID } = await import("../../src/lib/deepseek-models.ts");
  // The route embeds the current server clock in each call.
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 29, 12) });
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), base + "/chat/completions");
    const payload = JSON.parse(init.body);
    if (payload.stream === false && payload.messages[0]?.content === style)
      return Response.json({choices:[{finish_reason:"stop", message:{role:"assistant",content:"Ready."}}]});
    requests.push(payload);
    const artifact = { index: 0, id: "fixture", type: "function", function: { name: "create_artifact",
      arguments: JSON.stringify({ title: "rainbow.txt", language: "text", content: "Light" }) } };
    const next = payload.messages.some(m => m.role === "tool")
      ? { finish_reason: "stop", delta: { content: "OK" } }
      : { finish_reason: "tool_calls", delta: { tool_calls: [artifact] } };
    return new Response("data: " + JSON.stringify({ choices: [next] }) + "\n\ndata: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } });
  });
  const call = async (choice, model, overrides = {}) => {
    const { ultraModel, freedomSelected } = resolveModelChoice(choice);
    const body = { messages: [{ role: "user", content: "Create a text file called rainbow.txt about light." }],
      model, workspace: "chat", reasoningEffort: "low", agent: "mentor", ...(ultraModel ? { ultraModel } : {}),
      ...(freedomSelected ? { replyProfile: "freedom" } : {}), ...overrides };
    const count = requests.length;
    const res = await POST(new Request("http://127.0.0.1/api/index?__path=chat", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }));
    assert.equal(res.status, 200);
    assert.match(await res.text(), /event: done/);
    const turns = requests.slice(count);
    assert.ok(turns.length >= 1);
    const payload = turns[0];
    assert.equal(payload.model, AIKEYS_MODEL_ID);
    if (freedomSelected && !body.ultraModel) {
      for (const turn of turns) assert.ok(turn.messages.every(m => !["system","developer"].includes(m.role)));
    } else {
      assert.ok(payload.messages[0].content.startsWith(GLOBAL_CUSTOM_SYSTEM_PROMPT));
      assert.equal(payload.messages.filter(m => m.role === "system").length, 1);
    }
    const names = payload.tools.map(tool => tool.function.name);
    assert.ok(names.includes("create_artifact"));
    for (const name of ["spawn_subagent", "debian_browser", "debian_terminal", "debian_files"]) assert.ok(!names.includes(name));
    return turns;
  };
  for (const model of ["instinct", "chat", "f1"]) {
    const auto = await call("", model);
    const expected = structuredClone(auto);
    for (const turn of expected) turn.messages = turn.messages.filter(m => !["system","developer"].includes(m.role));
    if (style) for (const turn of expected) turn.messages.unshift({role:"user",content:style},{role:"assistant",content:"Ready."});
    assert.deepEqual(await call("freedom", model), expected);
    // A stale paid setting must not elevate a Free request on the server.
    assert.deepEqual(await call("freedom", model, { ultraModel: "deepseek-v4-pro", reasoningEffort: "xhigh" }), auto);
  }
});
