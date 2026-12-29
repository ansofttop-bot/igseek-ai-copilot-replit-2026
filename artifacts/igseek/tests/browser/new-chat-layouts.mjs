// Run after vite build. Only the local preview origin is allowed.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
const uid = "local_new_chat_preview";
let server, browser, origin;
before(async () => {
  server = await preview({
    root,
    configFile: root + "vite.config.ts",
    logLevel: "error",
    preview: { host: "127.0.0.1", port: 0, strictPort: false },
  });
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({
    executablePath: process.env.IGSEEK_TEST_CHROMIUM,
    args: ["--disable-gpu", "--disable-dev-shm-usage", "--disable-background-networking"],
  });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function openChat(t, width, height, theme) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  t.after(() => context.close());
  await context.addInitScript(
    ({ uid, theme }) => {
      if (localStorage.getItem("igseek:local_user")) return;
      const user = { uid, email: "layout@example.invalid", displayName: "Демо", token: "fixture" };
      const chats = [0, 1, 5].map((days) => {
        const date = new Date();
        date.setDate(date.getDate() - days);
        return {
          id: "fixture" + days,
          title: "Демо " + days,
          user_id: uid,
          updated_at: date.toISOString(),
          is_saved: false,
          project_id: null,
        };
      });
      for (const [key, value] of Object.entries({
        clean_slate_v6: "1",
        has_logged_in: "1",
        lang: "ru",
        theme,
        accent: "default",
        local_user: JSON.stringify(user),
        "local_db:chats": JSON.stringify(chats),
      }))
        localStorage.setItem("igseek:" + key, value);
    },
    { uid, theme },
  );
  const errors = [];
  await context.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== origin) return r.abort();
    if (url.pathname === "/api/chat") errors.push("Unexpected chat request");
    return url.pathname.startsWith("/api/")
      ? r.fulfill({ json: { ok: true, items: [], data: {}, files: [], messages: [] } })
      : r.continue();
  });
  const p = await context.newPage();
  t.after(() => assert.deepEqual(errors, []));
  p.setDefaultTimeout(12000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(origin + "/app?tab=chat", { waitUntil: "domcontentloaded" });
  await p.locator("#ig-launch").waitFor({ state: "detached" });
  await p.locator('main[data-chat-layout="new"] .ig-start').waitFor();
  return p;
}
async function sidebar(p, mobile) {
  if (mobile) await p.locator("[data-workspace-menu]").first().click();
  const panel = p.locator(mobile ? ".seek-drawer" : ".ig-chat-rail");
  await panel.waitFor();
  return panel;
}

for (const [width, height, theme] of [
  [390, 844, "light"],
  [390, 844, "dark"],
  [1536, 974, "dark"],
]) {
  test("new chat variants, drafts, navigation and account setting · " + width + " " + theme, async (t) => {
    const mobile = width < 600;
    const p = await openChat(t, width, height, theme);
    const start = p.locator(".ig-start"),
      field = p.locator("form.seek-compose textarea");
    const checkFits = async () => {
      const overflow = await p.evaluate(() =>
        Array.from(
          document.querySelectorAll("body,main,.ig-start,.ig-sidebar,.ig-side-title,.ig-connections,.ig-service-row"),
        )
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => e.className),
      );
      assert.deepEqual(overflow, []);
    };
    async function checkBlack(...selectors) {
      if (theme !== "dark") return;
      for (const selector of selectors) {
        const bg = await p
          .locator(selector)
          .first()
          .evaluate((e) => getComputedStyle(e).backgroundColor);
        assert.equal(bg, "rgb(0, 0, 0)", selector);
      }
    }
    const composer = await p.locator("form.seek-compose").boundingBox();
    assert.ok(await p.locator(".seek-chips").isVisible());
    await p.locator(".seek-model-trigger").click();
    await p.locator(".ig-model-sheet").waitFor();
    await p.keyboard.press("Escape");
    for (const [seed, layout, n] of [
      [0.15, "landscape", 1],
      [0.51, "origami", 0],
      [0.92, "plan", 3],
    ]) {
      const panel = await sidebar(p, mobile);
      // Cover the three equal random intervals deterministically, only in the test browser.
      await p.evaluate((seed) => {
        window.originalRandom = Math.random;
        Math.random = () => seed;
      }, seed);
      await panel.locator(".ig-side-new").click();
      await p.locator('.ig-start[data-layout="' + layout + '"]').waitFor();
      await p.evaluate(() => {
        Math.random = window.originalRandom;
        delete window.originalRandom;
      });
      if (layout !== "plan") {
        const img = start.locator("img");
        await img.evaluate((e) => e.decode());
        assert.equal(
          await img.getAttribute("src"),
          layout === "landscape" ? "/new-chat/landscape-" + theme + ".png" : "/new-chat/origami.png",
        );
        assert.equal(await img.evaluate((e) => e.naturalWidth), layout === "landscape" ? 2048 : 1254);
      }
      await checkFits();
      await checkBlack("main.seek-shell", ".ig-start", ".seek-head");
      assert.deepEqual(await p.locator("form.seek-compose").boundingBox(), composer);
      assert.equal(await start.locator("button").count(), n);
      await field.fill("Черновик");
      for (const button of await start.locator("button").all()) {
        await button.click();
        assert.ok((await field.inputValue()).startsWith("Черновик\n"));
        assert.ok(await field.evaluate((e) => document.activeElement === e));
        await field.fill("Черновик");
      }
      assert.equal(await start.getAttribute("data-layout"), layout);
      await field.fill("");
      await field.blur();
    }
    const panel = await sidebar(p, mobile);
    await checkFits();
    assert.deepEqual(await panel.locator(".seek-history-head h2").allTextContents(), ["Сегодня", "Вчера", "Ранее"]);
    await panel.locator("nav button").filter({ hasText: "Плагины" }).click();
    await p.locator(".ig-connections").waitFor();
    await checkBlack(
      "main.seek-shell",
      ".ig-connections",
      ".ig-plugins-header",
      "#ig-provider-google",
      "#ig-provider-github",
      ".ig-github-heading",
    );
    await checkFits();
    assert.equal(await p.locator("#ig-provider-google .ig-service-row").count(), 4);
    assert.ok(await p.locator("#ig-provider-github .ig-gh-connect").isVisible());
    for (const action of [".ig-google-login", ".ig-service-row button", ".ig-gh-connect"]) {
      await p.locator(action).first().click();
      const card = p.locator(".igseek-auth-card");
      await card.waitFor();
      await card.getByRole("button", { name: "Закрыть", exact: true }).click();
      await card.waitFor({ state: "hidden" });
    }
    await p.locator(".ig-plugin-settings").click();
    await p.locator(".seek-settings").waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".ig-plugin-back").click();
    await start.waitFor();
    for (const mode of ["old", "new"]) {
      const side = await sidebar(p, mobile);
      await side.locator(mobile ? ".seek-config" : ".ig-chat-rail-settings").click();
      await p.locator(".seek-settings button").filter({ hasText: "Интерфейс" }).first().click();
      const option = p.locator("[data-chat-layout-option=" + mode + "]");
      await option.waitFor();
      await checkBlack(".ig-profile-panel", ".ig-profile-panel div:has(> .ig-start-setting)", ".ig-start-setting");
      await option.click();
      assert.equal(await option.getAttribute("aria-pressed"), "true");
      await p.locator(".ig-profile-panel").getByRole("button", { name: "Сохранить", exact: true }).click();
      await p.locator(".ig-profile-panel").waitFor({ state: "hidden" });
      const stored = await p.evaluate((uid) => {
        const profiles = JSON.parse(localStorage.getItem("igseek:local_db:profiles"));
        return [
          localStorage.getItem("igseek:new-chat-layout:" + uid),
          profiles[uid].new_chat_layout,
          profiles[uid].theme,
        ];
      }, uid);
      assert.deepEqual(stored, [mode, mode, theme]);
      // Drop just the fallback, then confirm the profile alone restores each option.
      await p.evaluate((uid) => localStorage.removeItem("igseek:new-chat-layout:" + uid), uid);
      await p.reload({ waitUntil: "domcontentloaded" });
      await p.locator("#ig-launch").waitFor({ state: "detached" });
      await p.locator(mode === "old" ? ".seek-signal" : ".ig-start").waitFor();
      assert.equal(await p.locator(".seek-signal path").count(), mode === "old" ? 16 : 0);
      assert.equal(await p.locator("main").first().getAttribute("data-chat-layout"), mode);
      const restored = await sidebar(p, mobile);
      await checkBlack("main.seek-shell", mobile ? ".seek-drawer" : ".ig-chat-rail");
      assert.equal(await restored.locator(".ig-side-title").count(), mode === "new" ? 1 : 0);
      assert.equal(
        await restored.locator(mobile ? ".seek-drawer-head .seek-identity" : ".ig-chat-rail-brand").count(),
        mode === "old" ? 1 : 0,
      );
      if (mobile) {
        await p.keyboard.press("Escape");
        await restored.waitFor({ state: "hidden" });
      }
    }
    await p.locator(".seek-head .seek-wave").click();
    await p.locator("main[data-page=wave]").waitFor();
  });
}
