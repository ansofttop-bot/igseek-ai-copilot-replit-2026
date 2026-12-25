// Exercise the real chat composers, stream parser, shared receipt and dialog.
// Local transport fixtures; no model, production account, or browser sandbox used.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

let browser, server, origin;
before(async () => {
  server = await preview({
    root: fileURLToPath(new URL("../../", import.meta.url)), configFile: false, logLevel: "error",
    build: {outDir: process.env.IGSEEK_TEST_DIST || "dist/public"}, preview: {host: "127.0.0.1", port: 0},
  });
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args: ["--disable-gpu", "--disable-dev-shm-usage"]});
});
after(async () => { await browser?.close(); await server?.close(); });

for (const tab of ["chat", "assistant"]) test(tab + ": single failure, partial success, keyboard/touch details and focus return", async t => {
  const mobile = tab === "chat", lang = mobile ? "ru" : "en", vw = mobile ? 360 : 1100;
  const ctx = await browser.newContext({viewport:{width:vw,height:800}, hasTouch:mobile, isMobile:mobile,
    locale:mobile ? "ru-RU" : "en-US", serviceWorkers:"block", reducedMotion:"reduce"});
  t.after(() => ctx.close());
  await ctx.addInitScript(lang => {
    localStorage.setItem("igseek:local_user", JSON.stringify({uid:"receipt_test",email:"test@example.invalid",displayName:"QA",token:"fixture"}));
    localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:clean_slate_v6","1");
    localStorage.setItem("igseek:lang",lang);
  }, lang);
  const runs = [
    [["debian_terminal","failed"]],
    [["debian_terminal","failed"], ["debian_terminal","failed"], ["convert_units","complete"]],
    [["convert_units","complete"]],
    [],
    [["find_web_image","running"]],
    [["find_web_image","running"], ["web_search","failed"], ["convert_units","complete"]],
  ];
  let sent = 0;
  const event = (name,data) => "event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n";
  await ctx.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/background-chat" && route.request().method()==="POST")
      return route.fulfill({status:503,json:{code:"background_unavailable"}});
    if (url.pathname === "/api/chat") {
      const steps = runs[sent++];
      const body = steps.flatMap(([tool, state], i) => (state === "running" ? ["running"] : ["running",state]).map(s =>
        event("tool_activity",{id:i+1,tool,state:s}))).join("")
        + event("delta","Receipt fixture "+sent+".") + event("done",1);
      return route.fulfill({contentType:"text/event-stream",body});
    }
    if (url.pathname === "/api/subscription") return route.fulfill({json:{plan:"free",status:"free",expiresAt:null}});
    if (url.pathname.startsWith("/api/")) return route.fulfill({json:{ok:true,data:{},messages:[],items:[],projects:[],files:[]}});
    return route.continue();
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  await page.goto(origin+"/app?tab="+tab, {waitUntil:"domcontentloaded"});
  const composer = page.locator("form textarea").last();
  const send = async (n) => {
    await composer.fill("Receipt fixture request "+n);
    await composer.locator("xpath=ancestor::form").locator('button[type="submit"]').click();
    await page.getByText("Receipt fixture "+n+".",{exact:true}).last().waitFor();
    assert.equal(sent,n);
  };
  const receipt = page.locator(".ig-exec-trigger.is-done").last();
  await send(1);
  assert.match(await receipt.innerText(), mobile ? /Терминал Debian · Ошибка/ : /Debian terminal · Failed/);
  await send(2);
  assert.match(await receipt.innerText(), mobile ? /Ошибка: 2 · Выполнено: 1/ : /Failed: 2 · Done: 1/);
  assert.equal(await receipt.getAttribute("aria-haspopup"),"dialog");
  assert.equal(await receipt.getAttribute("aria-expanded"),"false");
  await receipt.scrollIntoViewIfNeeded();
  const box = await receipt.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= vw + 1);
  if (mobile) { assert.ok(box.height >= 44 && box.width >= 44); await receipt.tap(); }
  else { await receipt.focus(); await page.keyboard.press("Enter"); }
  const dialog = page.getByRole("dialog",{name:mobile ? "Действия инструментов" : "Tool activity"});
  await dialog.waitFor();
  assert.equal(await receipt.getAttribute("aria-controls"), await dialog.getAttribute("id"));
  assert.deepEqual(await dialog.locator(".ig-summary-item-status").allTextContents(),
    mobile ? ["Ошибка","Ошибка","Выполнено"] : ["Failed","Failed","Done"]);
  if (mobile) await dialog.getByRole("button").tap();
  else await page.keyboard.press("Escape");
  await dialog.waitFor({state:"detached"});
  await page.waitForFunction(() => document.activeElement?.matches(".ig-exec-trigger.is-done"));
  assert.equal(await receipt.evaluate(node => document.activeElement === node),true);
  await send(3);
  assert.equal(await receipt.getAttribute("data-state"),"complete");
  const count = await page.locator(".ig-exec-trigger.is-done").count();
  await send(4);
  assert.equal(await page.locator(".ig-exec-trigger.is-done").count(),count);
  // A started tool without a terminal receipt is not a reported failure.
  await send(5);
  await page.waitForFunction(() => document.querySelectorAll(".ig-exec-trigger.is-done").length >= 4);
  assert.equal(await receipt.getAttribute("data-state"),"unconfirmed");
  assert.match(await receipt.innerText(), mobile ? /Поиск фотографий · Не подтверждено/ : /Photo search · Unconfirmed/);
  if (mobile) {
    // Dismiss composer focus before opening from an already settled reply.
    // The IME resize on initial touch can retarget Chromium's synthesized click.
    await receipt.focus();
    await receipt.scrollIntoViewIfNeeded();
    await receipt.tap();
  } else { await receipt.focus(); await page.keyboard.press("Enter"); }
  await dialog.waitFor();
  assert.equal(await dialog.locator(".ig-summary-item-status").innerText(), mobile ? "Не подтверждено" : "Unconfirmed");
  const userNote = dialog.getByRole("note");
  assert.match(await userNote.innerText(), mobile ? /итог не получен.*Проверьте результат/ : /No final result was received.*Check the result/);
  assert.ok(await dialog.getByText(mobile ? /а не проверку достоверности ответа/ : /not verification of the answer/).isVisible());
  if (mobile) await dialog.getByRole("button").tap(); else await page.keyboard.press("Escape");
  await dialog.waitFor({state:"detached"});
  await send(6);
  assert.match(await receipt.innerText(), mobile ? /Ошибка: 1 · Не подтверждено: 1 · Выполнено: 1/ : /Failed: 1 · Unconfirmed: 1 · Done: 1/);
  if (mobile) {
    // Dismiss composer focus before opening from an already settled reply.
    // The IME resize on initial touch can retarget Chromium's synthesized click.
    await receipt.focus();
    await receipt.scrollIntoViewIfNeeded();
    await receipt.tap();
  } else { await receipt.focus(); await page.keyboard.press("Enter"); }
  await dialog.waitFor();
  assert.deepEqual(await dialog.locator(".ig-summary-item-status").allTextContents(), mobile ? ["Не подтверждено","Ошибка","Выполнено"] : ["Unconfirmed","Failed","Done"]);
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.equal(sent,6); // opening receipts never sends a request or automatically retries
});
