// Run after vite build. The fixture never contacts a model or a live account.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
let server, origin, browser;
before(async () => {
  server = await preview({
    root, configFile: root + "vite.config.ts", logLevel: "error",
    preview: { host: "127.0.0.1", port: 0, strictPort: false },
  });
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({
    executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args: ["--disable-gpu", "--disable-dev-shm-usage", "--disable-background-networking"],
  });
});
after(async () => { await browser?.close(); await server?.close(); });

async function open(t, width, lang, theme, reducedMotion, prompt = false) {
  const ctx = await browser.newContext({
    viewport: { width, height: width === 320 ? 568 : 800 },
    isMobile: width < 600, hasTouch: width < 600, reducedMotion, serviceWorkers: "block",
  });
  t.after(() => ctx.close());
  await ctx.addInitScript(({ lang, theme, prompt }) => {
    const uid = "local_ui_test";
    localStorage.setItem("igseek:new-chat-layout:" + uid, "old");
    const history = [{ id: "sample", user_id: uid, title: "Тема_".repeat(34),
      updated_at: "2026-07-12T10:00:00Z", is_saved: false, project_id: null }];
    const user = { uid, email: "layout@example.invalid", displayName: "UI", token: "fixture" };
    for (const [k,v] of Object.entries({
      local_user: JSON.stringify(user), "local_db:chats": JSON.stringify(history),
      clean_slate_v6: "1", has_logged_in: "1", lang, theme, accent: "default",
      notif_prompt_dismissed_at: String(Date.now()),
    })) localStorage.setItem("igseek:" + k, v);
    if (prompt) {
      localStorage.removeItem("igseek:notif_prompt_dismissed_at");
      Object.defineProperty(window, "Notification", { configurable: true, value: {
        permission: "default", requestPermission: async () => { window.promptCalled = true; return "default"; },
      } });
    }
  }, { lang, theme, prompt });
  const errors = [];
  await ctx.route("**/*", route => {
    const u = new URL(route.request().url());
    if (u.origin !== origin) return route.abort();
    if (u.pathname === "/api/chat" || u.pathname === "/api/background-chat") errors.push(u.pathname);
    if (!u.pathname.startsWith("/api/")) return route.continue();
    return route.fulfill({ json: { ok: true, data: {}, items: [], messages: [], projects: [], files: [] } });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(7500);
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(origin + "/app?tab=chat", { waitUntil: "domcontentloaded" });
  await page.locator(".seek-chips").waitFor();
  await page.locator("#ig-launch").waitFor({ state: "detached" });
  t.after(() => assert.deepEqual(errors, []));
  return page;
}

async function frame(page, height) {
  // Exercise the real viewport listener, with the offset of a panned WebView.
  await page.evaluate(h => {
    const vv = window.visualViewport;
    Object.defineProperty(vv, "height", { configurable: true, value: h || innerHeight });
    Object.defineProperty(vv, "offsetTop", { configurable: true, value: h ? 9 : 0 });
    vv.dispatchEvent(new Event("resize"));
  }, height);
  await page.waitForFunction(h => document.documentElement.hasAttribute("data-ig-keyboard-open") === !!h, height);
}

async function fits(window) {
  const problems = await window.evaluate(el => {
    const vv = visualViewport;
    const rect = el.getBoundingClientRect();
    const bad = [];
    if (rect.top < vv.offsetTop - 1 || rect.bottom > vv.offsetTop + vv.height + 1) bad.push("viewport");
    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) bad.push("outer scroll");
    for (const child of el.querySelectorAll("h2, button, [role=status], [data-title], [data-description]")) {
      if (child.clientWidth > 1 && child.scrollWidth > child.clientWidth + 1) bad.push(child.textContent);
    }
    return bad;
  });
  assert.deepEqual(problems, []);
}

for (const [width, lang, theme, motion] of [
  [320, "ru", "light", "reduce"], [360, "ru", "dark", "no-preference"],
  [390, "ar", "dark", "reduce"], [1280, "en", "light", "no-preference"],
]) {
  test("chat shortcuts, picker and editor " + [width, lang, motion].join(" / "), async t => {
    const page = await open(t, width, lang, theme, motion);
    const rail = page.locator(".seek-chips");
    const chips = rail.locator("button:enabled");
    assert.equal(await rail.locator(":scope > button").count(), 8);
    if (width > 600) {
      await page.locator(".ig-tool-next").click();
      await page.locator(".ig-tool-prev").waitFor();
      await page.locator(".ig-tool-prev").click();
      await page.locator(".ig-tool-prev").waitFor({ state: "hidden" });
    }
    await chips.first().focus();
    await page.keyboard.press(lang === "ar" ? "ArrowLeft" : "ArrowRight");
    assert.ok(await chips.nth(1).evaluate(el => el === document.activeElement));
    for (const [key, chip] of [["End", chips.last()], ["Home", chips.first()]]) {
      await page.keyboard.press(key);
      assert.ok(await chip.evaluate(el => {
        const r = el.getBoundingClientRect(), parent = el.parentElement.getBoundingClientRect();
        return el === document.activeElement && r.left >= parent.left - 1 && r.right <= parent.right + 1;
      }), key + " should focus a fully visible tool");
    }

    const libraryChip = rail.locator("button:has(.lucide-library)");
    await libraryChip.press("Enter");
    const picker = page.locator(".ig-library-picker");
    await picker.locator("input[type=search]:focus").waitFor();
    if (width < 600) await frame(page, 330);
    await fits(picker);
    await picker.locator(".ig-library-filters button").last().click();
    assert.equal(await picker.locator(".ig-library-filters [aria-pressed=true]").count(), 1);
    if (width < 600) await frame(page, 0);
    await page.keyboard.press("Escape");
    await picker.waitFor({ state: "detached" });
    await libraryChip.and(page.locator(":focus")).waitFor();

    const field = page.locator("form.seek-compose textarea").first();
    const draft = "Пример без пробелов\n" + "длиннаястрока".repeat(33);
    await field.fill(draft);
    const expand = page.locator("form.seek-compose button:has(.lucide-maximize-2)");
    await expand.press("Enter");
    const editor = page.locator(".ig-reader");
    const area = editor.locator("textarea");
    await area.and(page.locator(":focus")).waitFor();
    if (motion === "reduce") assert.equal(await editor.evaluate(el => getComputedStyle(el).animationName), "none");
    await area.fill(draft + "!");
    if (width < 600) await frame(page, 330);
    await fits(editor);
    assert.ok(await area.evaluate(el => el.clientHeight >= 90 && el.scrollWidth <= el.clientWidth + 1));
    if (width < 600) await frame(page, 0);
    await area.press("Control+Enter");
    await editor.waitFor({ state: "detached" });
    assert.equal(await field.inputValue(), draft + "!");
    await expand.and(page.locator(":focus")).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
}

test("dark canvas matches system chrome, with the reference sidebar and shared chat and Wave panels", async t => {
  const page = await open(t, 390, "ru", "dark", "reduce");
  const background = selector => page.locator(selector).evaluate(el => getComputedStyle(el).backgroundColor);
  const black = "rgb(0, 0, 0)";
  for (const selector of ["html", "body", "#root", ".seek-root", "main.seek-shell"]) {
    assert.equal(await background(selector), black, selector);
  }
  assert.equal(await page.locator('meta[name="theme-color"]').getAttribute("content"), "#000000");
  const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel="manifest"]').href)).json());
  assert.equal(manifest.theme_color, "#000000");
  assert.equal(manifest.background_color, manifest.theme_color);

  const panel = await background("form.seek-compose");
  await page.locator(".seek-head .seek-round").click();
  assert.equal(await background(".seek-drawer"), "rgb(21, 21, 23)");
  await page.keyboard.press("Escape");
  await page.locator(".seek-head .seek-wave").click();
  assert.equal(await background(".ig-wave-page .ig-page-card"), panel);
  assert.equal(await background(".seek-root"), black);
});

test("chat lenses bend only the backdrop and respect accessibility settings", async t => {
  const page = await open(t, 320, "ru", "dark", "no-preference");
  const wave = page.locator(".seek-head .seek-wave");
  const filters = page.locator("filter[id^=seek-glass-rim]");
  const lens = el => getComputedStyle(el, "::before").backdropFilter;
  await filters.first().waitFor({ state: "attached" });
  assert.match(await wave.evaluate(lens), /url\(.*seek-glass-rim-/);
  assert.equal(await wave.locator("svg").evaluate(el => getComputedStyle(el).filter), "none");

  // The same frosted surface, with and without displacement, on a patterned backdrop.
  await page.addStyleTag({ content: ".seek-head { background: repeating-linear-gradient(90deg, teal 0 10px, gold 10px 20px) !important }" });
  const refracted = await wave.screenshot({ animations: "disabled" });
  const flat = await page.addStyleTag({ content: ".seek-head .seek-wave { --seek-glass-refraction: blur(0px) !important }" });
  assert.ok(!refracted.equals(await wave.screenshot({ animations: "disabled" })));
  await flat.evaluate(el => el.remove());
  const surface = el => [getComputedStyle(el, "::before").backgroundImage, getComputedStyle(el, "::after").content];
  assert.deepEqual(await wave.evaluate(surface), ["none", "none"]);
  // The keyboard may be open, so a touch must work even without a native :active state.
  const plus = page.locator("form.seek-compose > .seek-plus");
  await plus.dispatchEvent("pointerdown", { pointerType: "touch", buttons: 1 });
  await page.waitForFunction(() => new DOMMatrix(getComputedStyle(
    document.querySelector(".seek-plus"), "::before").transform).d < .95);
  assert.deepEqual(await plus.evaluate(surface), ["none", "none"]);
  await plus.dispatchEvent("pointercancel", { pointerType: "touch" });
  assert.equal(await plus.getAttribute("data-glass-pressed"), null);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await wave.dispatchEvent("pointerdown", { pointerType: "touch" });
  assert.equal(await wave.getAttribute("data-glass-pressed"), null);

  const form = page.locator("form.seek-compose");
  await form.locator("textarea").fill("Длинный черновик ".repeat(10));
  for (const selector of [".seek-plus", ".seek-model", ".seek-expand", ".seek-mic"]) {
    assert.match(await form.locator(selector).evaluate(lens), /url\(.*seek-glass-rim-/);
  }
  assert.equal(await form.locator(".seek-send").evaluate(lens), "none");
  assert.ok(await form.locator(".seek-model strong").evaluate(el =>
    el.scrollHeight <= 2 * parseFloat(getComputedStyle(el).lineHeight) + 1 && el.scrollWidth <= el.clientWidth + 1));
  await page.emulateMedia({ forcedColors: "active" });
  await filters.first().waitFor({ state: "detached" });
  assert.equal(await wave.evaluate(lens), "none");
  await page.emulateMedia({ forcedColors: "none" });
  await filters.first().waitFor({ state: "attached" });
  await wave.click();
  await page.locator('main[data-page="wave"]').waitFor();
  await filters.first().waitFor({ state: "detached" });
});

test("a glass press only stretches the surface of the targeted control", async t => {
  const page = await open(t, 1280, "en", "light", "no-preference");
  const wave = page.locator(".seek-head .seek-wave");
  const neighbour = page.locator(".seek-head .seek-round");
  const glyph = wave.locator("svg");
  const rect = await wave.boundingBox();
  const icon = await glyph.boundingBox();
  const scale = el => {
    const ref = el.style.getPropertyValue("--seek-glass-refraction").match(/#([\w-]+)/)[1];
    return document.getElementById(ref).querySelector("feDisplacementMap").scale.baseVal;
  };
  const idle = await wave.evaluate(scale);
  const other = await neighbour.evaluate(scale);
  await page.mouse.move(rect.x + 8, rect.y + 13);
  await page.waitForFunction(() => new DOMMatrix(getComputedStyle(
    document.querySelector(".seek-wave"), "::before").transform).a > 1.03);
  assert.ok(await wave.evaluate(scale) > idle);
  // Wait for both the CSS lift and the independently animated refraction.
  await wave.evaluate(async el => {
    await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished));
    const ref = el.style.getPropertyValue("--seek-glass-refraction").match(/#([\w-]+)/)[1];
    const lens = document.getElementById(ref).querySelector("feDisplacementMap");
    let previous;
    do {
      previous = lens.scale.baseVal;
      await new Promise(resolve => requestAnimationFrame(resolve));
    } while (previous !== lens.scale.baseVal);
  });
  // Moving across an already lifted button must not paint a travelling highlight.
  const left = await wave.screenshot();
  await page.mouse.move(rect.x + rect.width - 8, rect.y + rect.height - 13);
  assert.ok(left.equals(await wave.screenshot()));
  await page.mouse.down();
  await page.waitForFunction(() => {
    const m = new DOMMatrix(getComputedStyle(document.querySelector(".seek-wave"), "::before").transform);
    return m.a > 1.04 && m.d < .95;
  });
  assert.deepEqual(await wave.boundingBox(), rect);
  assert.deepEqual(await glyph.boundingBox(), icon);
  assert.equal(await neighbour.evaluate(scale), other);
  await page.mouse.move(1, 150);
  await page.mouse.up();
  await page.waitForFunction(value => [...document.querySelectorAll("filter[id^=seek-glass-rim] feDisplacementMap")]
    .every(node => node.scale.baseVal <= value + .001), idle);
  assert.equal(await wave.evaluate(scale), idle);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(rect.x + 8, rect.y + 13);
  assert.equal(await wave.evaluate(el => getComputedStyle(el, "::before").transform), "none");
  assert.equal(await wave.evaluate(scale), idle);
});

test("long push title and confirmation on a narrow phone", async t => {
  const page = await open(t, 320, "ru", "dark", "reduce");
  await page.evaluate(() => {
    for (const title of ["Событие", "Срок сдачи контрольной по математике приближается"]) {
      window.dispatchEvent(new CustomEvent("igseek:inapp-push", {
        detail: { id: "sample", title, source: "calendar", body: "Напоминание".repeat(6) },
      }));
    }
  });
  const notice = page.locator(".ig-notices [data-sonner-toast]").filter({ hasText: "контрольной" });
  await notice.waitFor();
  await fits(notice);
  assert.equal(await page.locator(".ig-notices [data-sonner-toast]").count(), 1);
  assert.equal(await notice.evaluate(el => {
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--ig-ui-panel)";
    el.append(probe);
    const matches = getComputedStyle(probe).backgroundColor === getComputedStyle(el).backgroundColor;
    probe.remove();
    return matches;
  }), true);
  await notice.getByRole("button", { name: "Закрыть" }).click();
  await notice.waitFor({ state: "detached" });
  const menu = page.locator("main > .seek-head .seek-round");
  await menu.press("Enter");
  await page.locator(".seek-drawer .seek-history [aria-haspopup]").first().press("Enter");
  await page.locator(".seek-menu button:has(.lucide-trash-2)").click();
  const confirm = page.getByRole("alertdialog");
  await confirm.getByRole("button", { name: "Отменить" }).waitFor();
  await fits(confirm);
  assert.ok(await confirm.locator(".ig-window-actions button").first().evaluate(el => el === document.activeElement));
  await page.keyboard.press("Escape");
  await confirm.waitFor({ state: "detached" });
  await menu.and(page.locator(":focus")).waitFor();
});

test("permission prompt yields to dialogs and can be dismissed without requesting access", async t => {
  const page = await open(t, 320, "ru", "light", "reduce", true);
  const prompt = page.getByRole("dialog", { name: "Включить уведомления?" });
  await prompt.waitFor();
  await fits(prompt);
  await page.locator(".seek-model-trigger").click();
  await page.locator(".ig-model-sheet").waitFor();
  assert.equal(await page.locator(".ig-notification-prompt").isVisible(), false);
  await page.keyboard.press("Escape");
  await prompt.getByRole("button", { name: "Не сейчас" }).click();
  await prompt.waitFor({ state: "detached" });
  assert.ok(await page.evaluate(() => !window.promptCalled && Number(localStorage.getItem("igseek:notif_prompt_dismissed_at")) > 0));
});

test("attachment menu, back navigation and @ tools fit above the keyboard", async t => {
  const page = await open(t, 320, "ru", "dark", "reduce");
  const plus = page.locator("form.seek-compose .seek-plus");
  const attachment = page.locator(".seek-attach");
  const tools = page.locator(".seek-plugins");
  const disclosure = attachment.locator("[data-disclosure]");
  const first = tools.locator(".seek-option button:enabled").first();
  const focus = page.locator(":focus");
  await plus.press("Enter");
  await attachment.locator("button").first().and(focus).waitFor();
  await page.keyboard.press("End");
  await disclosure.and(focus).waitFor();
  await page.keyboard.press("Enter");
  await first.and(focus).waitFor();
  await page.keyboard.press("ArrowUp");
  await tools.getByRole("button", { name: "Назад" }).and(focus).waitFor();
  await page.keyboard.press("Enter");
  await disclosure.and(focus).waitFor();
  await page.keyboard.press("Escape");
  await plus.and(focus).waitFor();
  assert.equal(await plus.getAttribute("aria-expanded"), "false");

  const field = page.locator("form.seek-compose textarea").first();
  await field.fill("@");
  await tools.waitFor();
  assert.equal(await tools.locator("header button").count(), 0);
  await frame(page, 330);
  await page.keyboard.press("ArrowDown");
  await first.and(focus).waitFor();
  await page.keyboard.press("End");
  const last = tools.locator("button:enabled").last();
  await last.and(focus).waitFor();
  assert.ok(await last.evaluate(el => {
    const row = el.getBoundingClientRect();
    const box = el.closest(".seek-picker").getBoundingClientRect();
    return box.top >= visualViewport.offsetTop && box.bottom <= visualViewport.offsetTop + visualViewport.height &&
      row.top >= box.top && row.bottom <= box.bottom && box.left >= 0 && box.right <= innerWidth;
  }));
  await page.keyboard.press("Escape");
  await field.and(focus).waitFor();
  assert.equal(await field.inputValue(), "@");

  const draft = "Длинный черновик\n".repeat(12);
  await field.fill(draft);
  await frame(page, 365);
  await plus.click();
  await disclosure.click();
  await tools.waitFor();
  assert.ok(await tools.locator(".seek-picker-items").evaluate(el => el.clientHeight >= 3 * 44));
  await page.keyboard.press("End");
  assert.ok(await tools.locator("header button").evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.top >= visualViewport.offsetTop && rect.bottom < visualViewport.offsetTop + visualViewport.height;
  }));
  await page.keyboard.press("Escape");
  assert.equal(await field.inputValue(), draft);
});

test("desktop history actions return focus and support keyboard renaming", async t => {
  const page = await open(t, 1280, "ru", "light", "reduce");
  const entry = page.locator(".ig-rail-entry").first();
  const trigger = entry.locator("[aria-haspopup]");
  const menu = page.locator(".seek-menu");
  const focus = page.locator(":focus");
  await trigger.press("Enter");
  await menu.locator("button").first().and(focus).waitFor();
  await page.keyboard.press("ArrowUp");
  await menu.locator("button[data-danger]").and(focus).waitFor();
  await page.keyboard.press("Escape");
  await trigger.and(focus).waitFor();
  await page.emulateMedia({ forcedColors: "active" });
  await trigger.press("Enter");
  await menu.waitFor();
  assert.equal(await menu.evaluate(e => getComputedStyle(e).backdropFilter), "none");
  await menu.getByRole("button", { name: "Переименовать" }).press("Enter");
  const editor = entry.locator("input");
  await editor.and(focus).waitFor();
  await editor.fill("Новый заголовок");
  await editor.press("Enter");
  await entry.getByText("Новый заголовок", { exact: true }).waitFor();
});
