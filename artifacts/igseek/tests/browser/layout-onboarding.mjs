// Run with node --test. Only the local Vite origin is reachable.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
const uid = "local_layout_test";
let server, browser, origin;

before(async () => {
  // Keep the signup service and its profile payload, substituting only its external dependencies.
  server = await createServer({
    root,
    configFile: root + "vite.config.ts",
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false },
    plugins: [
      {
        name: "local-signup",
        enforce: "pre",
        resolveId(source, importer) {
          if (importer?.endsWith("/src/lib/firebase-service.ts") && source === "./firebase")
            return "\0local-signup";
        },
        load(id) {
          if (id !== "\0local-signup") return;
          return `
          export * from "/src/lib/firebase.ts";
          const user = { uid: "${uid}", email: "layout@example.invalid", displayName: "Demo", token: "fixture" };
          export async function createUserWithEmailAndPassword() { return { user }; }
          export async function updateProfile() {}
          export async function setDoc(ref, data) {
            if (ref.path !== "profiles/" + user.uid) return;
            localStorage.setItem("igseek:local_db:profiles", JSON.stringify({[user.uid]: data}));
            localStorage.setItem("igseek:local_user", JSON.stringify(user));
          }
        `;
        },
      },
    ],
  });
  await server.listen();
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({ executablePath: process.env.IGSEEK_TEST_CHROMIUM });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function open(t, width, height, theme, lang, profile) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: width < 600,
    isMobile: width < 600,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  t.after(() => context.close());
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/"))
      return route.fulfill({ json: { ok: true, items: [], data: {}, messages: [] } });
    return route.continue();
  });
  await context.addInitScript(
    ({ uid, theme, lang, profile }) => {
      if (localStorage.getItem("igseek:clean_slate_v6")) return;
      const user = { uid, email: "layout@example.invalid", token: "fixture" };
      const settings = { clean_slate_v6: "1", theme, lang, ["pro_reg_offer_shown:" + uid]: "1" };
      if (profile) {
        settings.has_logged_in = "1";
        settings.local_user = JSON.stringify(user);
        settings["local_db:profiles"] = JSON.stringify({
          [uid]: { id: uid, theme, lang, accent: "default", defaults_v2_migrated: true, ...profile },
        });
      }
      for (const [k, v] of Object.entries(settings)) localStorage.setItem("igseek:" + k, v);
    },
    { uid, theme, lang, profile },
  );
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  page.setDefaultTimeout(15000);
  await page.goto(origin + (profile ? "/app?tab=chat" : "/"), { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.locator("#ig-launch").waitFor({ state: "detached", timeout: 60000 });
  return page;
}

async function fits(locator) {
  assert.ok(await locator.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), String(locator));
}

async function choose(page, layout, lang, theme) {
  const picker = page.locator(".ig-layout-picker");
  const form = page.locator("form:has(.ig-layout-picker)");
  const submit = form.locator("button[type=submit]");
  await picker.waitFor();
  await fits(picker);
  assert.equal(await picker.evaluate((el) => getComputedStyle(el).direction), lang === "ar" ? "rtl" : "ltr");
  assert.ok(await submit.isDisabled());
  await form.locator(".grid-cols-3 > button").nth(2).click();
  assert.ok(await picker.locator("input[value=new]").isChecked());
  const trigger = picker.locator(".ig-layout-preview").first();
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog").filter({ has: page.locator(".ig-layout-page") });
  await dialog.waitFor();
  await dialog.locator(".ig-layout-close").focus();
  await page.keyboard.press("Shift+Tab");
  assert.ok(
    await dialog
      .locator(".ig-layout-page")
      .last()
      .evaluate((el) => el === document.activeElement),
  );
  assert.equal(
    await dialog.evaluate((el) => getComputedStyle(el).backgroundColor),
    theme === "dark" ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)",
  );
  for (const [index, name] of ["landscape", "origami", "plan"].entries()) {
    await dialog.locator(".ig-layout-page").nth(index).click();
    await dialog.locator(".ig-start[data-layout=" + name + "]").waitFor();
    await fits(dialog);
    await fits(dialog.locator(".seek-head"));
    if (process.env.IGSEEK_VISUAL_DIR)
      await page.screenshot({ path: process.env.IGSEEK_VISUAL_DIR + "/" + lang + name + ".png" });
  }
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement.matches(".ig-layout-preview"));
  await picker.locator(".ig-layout-preview").last().click();
  await page.locator(".ig-layout-dialog .ig-welcome-card").waitFor();
  if (process.env.IGSEEK_VISUAL_DIR)
    await page.screenshot({ path: process.env.IGSEEK_VISUAL_DIR + "/" + lang + "classic.png" });
  await page.locator(".ig-layout-dialog .ig-layout-close").click();
  assert.ok(await picker.locator("input[value=new]").isChecked());
  if (layout === "old") {
    await picker.locator("input[value=new]").focus();
    await page.keyboard.press("ArrowDown");
    assert.ok(await picker.locator("input[value=old]").isChecked());
  }
  await submit.scrollIntoViewIfNeeded();
  if (process.env.IGSEEK_VISUAL_DIR)
    await page.screenshot({ path: process.env.IGSEEK_VISUAL_DIR + "/" + lang + "step.png" });
  await submit.click();
  await page.locator("main[data-chat-layout=" + layout + "]").waitFor();
  const result = await page.evaluate((uid) => {
    const profile = JSON.parse(localStorage.getItem("igseek:local_db:profiles"))[uid];
    return [
      profile.new_chat_layout,
      profile.accent,
      profile.theme,
      profile.lang,
      profile.needs_accent_onboarding,
      localStorage.getItem("igseek:new-chat-layout:" + uid),
    ];
  }, uid);
  assert.deepEqual(result, [layout, "blue", theme, lang, false, layout]);
  if (layout === "old") await page.locator(".ig-signature-notice").waitFor();
  assert.equal(await page.locator(".ig-signature-notice").count(), layout === "old" ? 1 : 0);
}

for (const [width, height, theme, lang, layout] of [
  [390, 844, "light", "ru", "old"],
  [1440, 900, "dark", "en", "new"],
  [320, 568, "dark", "ar", "old"],
]) {
  test("Welcome → email signup " + lang, async (t) => {
    const p = await open(t, width, height, theme, lang);
    await p.locator(".ig-fl-actions").waitFor();
    assert.equal(await p.locator(".ig-fl-signin").count(), 0);
    await p.locator(".ig-fl-nav-links a").first().click();
    await p.locator(".ig-fl-signin").waitFor();
    await p.locator(".ig-fl-brand").click();
    await p.locator('.ig-fl-actions a[href^="/login"]').click();
    await p.locator(".ig-auth-switch button").click();
    await p.locator("input[type=email]").fill("layout@example.invalid");
    for (const input of await p.locator("input[type=password]").all()) await input.fill("fixture-only");
    await p.locator("#signup-accept-terms").check();
    await p.locator("#signup-accept-privacy").check();
    await p.locator(".ig-auth-primary").click();
    await choose(p, layout, lang, theme);
  });
}

for (const [width, height, theme, lang, layout] of [
  [360, 640, "dark", "fr", "new"],
  [1366, 768, "light", "es", "old"],
]) {
  test("First sign-in color modal " + lang, async (t) => {
    const page = await open(t, width, height, theme, lang, { needs_accent_onboarding: true });
    const modal = page.getByRole("dialog").filter({ has: page.locator(".ig-layout-picker") });
    await modal.waitFor();
    await modal.locator(".grid-cols-3 > button").first().focus();
    await page.keyboard.press("Shift+Tab");
    assert.ok(
      await modal
        .locator(".ig-layout-preview")
        .last()
        .evaluate((el) => el === document.activeElement),
    );
    await choose(page, layout, lang, theme);
  });
}

test("Classic notice previews without switching and stays dismissed for that account", async (t) => {
  const page = await open(t, 390, 844, "dark", "ar", { new_chat_layout: "old" });
  const notice = page.locator(".ig-signature-notice");
  await notice.waitFor();
  await fits(notice);
  assert.match(await notice.innerText(), /جرّب Signature/);
  if (process.env.IGSEEK_VISUAL_DIR)
    await page.screenshot({ path: process.env.IGSEEK_VISUAL_DIR + "/notice.png" });
  await notice.locator(".ig-layout-preview").click();
  await page.locator(".ig-layout-enable").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("main[data-chat-layout=old]").waitFor();
  await notice.locator(".ig-layout-close").click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("main[data-chat-layout=old] .seek-signal").waitFor();
  assert.equal(await notice.count(), 0);
  await page.evaluate((uid) => {
    const other = uid + "_other";
    const profile = JSON.parse(localStorage.getItem("igseek:local_db:profiles"))[uid];
    localStorage.setItem(
      "igseek:local_user",
      JSON.stringify({ uid: other, email: "other@example.invalid", token: "fixture" }),
    );
    localStorage.setItem("igseek:local_db:profiles", JSON.stringify({ [other]: { ...profile, id: other } }));
    localStorage.setItem("igseek:new-chat-layout:" + other, "old");
  }, uid);
  await page.reload({ waitUntil: "domcontentloaded" });
  await notice.locator(".ig-layout-preview").click();
  await page.locator(".ig-layout-enable").click();
  await page.locator("main[data-chat-layout=new] .ig-start").waitFor();
  assert.equal(await notice.count(), 0);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("main[data-chat-layout=new] .ig-start").waitFor();
  assert.equal(await notice.count(), 0);
});
