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

for (const [tab, vw, motion] of [
  ["chat", 360, "reduce"], ["assistant", 320, "reduce"], ["assistant", 1100, "no-preference"],
]) test(`${tab} ${vw}px ${motion}: receipts, details, recovery and explicit retry`, async t => {
  const mobile = vw < 600, lang = mobile ? "ru" : "en";
  const ctx = await browser.newContext({viewport:{width:vw,height:800}, hasTouch:mobile, isMobile:mobile,
    locale:mobile ? "ru-RU" : "en-US", serviceWorkers:"block", reducedMotion:motion});
  t.after(() => ctx.close());
  await ctx.addInitScript(lang => {
    localStorage.setItem("igseek:local_user", JSON.stringify({uid:"receipt_test",email:"test@example.invalid",displayName:"QA",token:"fixture"}));
    localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:clean_slate_v6","1");
    localStorage.setItem("igseek:lang",lang);
    // Opt in for the final request only so a real ReadableStream can remain
    // open while the reader inspects the receipts and events arrive.
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (!window.holdToolStream || url.origin !== location.origin || url.pathname !== "/api/chat") return realFetch(input, init);
      return Promise.resolve(new Response(new ReadableStream({start(controller) {
        const enc = new TextEncoder();
        window.emitToolFrame = (name, data) => {
          controller.enqueue(enc.encode("event: "+name+"\ndata: "+JSON.stringify(data)+"\n\n"));
          if (name === "done") controller.close();
        };
      }}), {headers:{"Content-Type":"text/event-stream"}}));
    };
  }, lang);
  const runs = [
    [["debian_terminal","failed"]],
    [["debian_terminal","failed"], ["debian_terminal","failed"], ["convert_units","complete"]],
    [["convert_units","complete"]],
    [],
    [["find_web_image","running"]],
    [["find_web_image","running"], ["web_search","failed"], ["convert_units","complete"]],
    [["debian_terminal","complete"]], // the explicit retry, never a sheet side effect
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
        event("tool_activity",{id:i+1,tool,state:s, detail:"fixture-command-39cee"}))).join("")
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
  assert.equal(await receipt.locator('svg[data-tool="debian_terminal"][data-status="error"][aria-hidden="true"]').count(),1);
  assert.equal(await receipt.locator(".ig-tool-motion-icon__arc").count(),0);
  await send(2);
  assert.match(await receipt.innerText(), mobile ? /Не все действия удалось выполнить/ : /Some actions failed/);
  assert.doesNotMatch(await receipt.innerText(), /fixture-command-39cee/);
  if (process.env.IGSEEK_RECEIPT_SHOTS) {
    await receipt.scrollIntoViewIfNeeded();
    await page.screenshot({path:process.env.IGSEEK_RECEIPT_SHOTS+"/"+tab+"-"+vw+"-chat.png"});
  }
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
  assert.match(await dialog.locator(".ig-summary-meta-text").innerText(), mobile ? /Ошибка: 2 · Выполнено: 1/ : /Failed: 2 · Done: 1/);
  assert.deepEqual(await dialog.locator(".ig-summary-item-code").allTextContents(), Array(3).fill("fixture-command-39cee"));
  assert.deepEqual(await dialog.locator(".ig-summary-item-status").allTextContents(),
    mobile ? ["Ошибка","Ошибка","Выполнено"] : ["Failed","Failed","Done"]);
  assert.deepEqual(await dialog.locator(".ig-summary-item .ig-tool-motion-icon").evaluateAll(
    icons => icons.map(el => [el.dataset.tool, el.dataset.status])
  ), [["debian_terminal","error"],["debian_terminal","error"],["convert_units","success"]]);
  assert.equal(await dialog.locator(".ig-tool-motion-icon__arc").count(),0);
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
  assert.equal(await dialog.locator('svg[data-tool="find_web_image"][data-status="unconfirmed"]').count(),1);
  assert.equal(await dialog.locator(".ig-tool-motion-icon__arc").count(),0);
  const userNote = dialog.getByRole("note");
  assert.match(await userNote.innerText(), mobile ? /итог не получен.*Проверьте результат/ : /No final result was received.*Check the result/);
  assert.ok(await dialog.getByText(mobile ? /а не проверку достоверности ответа/ : /not verification of the answer/).isVisible());
  if (mobile) await dialog.getByRole("button").tap(); else await page.keyboard.press("Escape");
  await dialog.waitFor({state:"detached"});
  await send(6);
  assert.match(await receipt.innerText(), mobile ? /Не все действия удалось выполнить/ : /Some actions failed/);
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
  await page.keyboard.press("Escape"); await dialog.waitFor({state:"detached"});
  const retry = tab === "assistant" ? page.getByRole("button",{name: mobile ? "Повторить" : "Retry",exact:true}).last()
    : page.locator('button[title^="Ещё раз ("]').last();
  await retry.click();
  await page.getByText("Receipt fixture 7.",{exact:true}).last().waitFor();
  assert.equal(sent,7);
  assert.equal(await receipt.getAttribute("data-state"),"complete");
  assert.doesNotMatch(await receipt.innerText(), /fixture-command-39cee/);

  await page.evaluate(() => {window.holdToolStream=true;});
  await composer.fill("Continue testing the tool receipt"); await composer.locator("xpath=ancestor::form").locator('button[type="submit"]').click();
  await page.waitForFunction(()=>typeof window.emitToolFrame==="function");
  const frame=(name,data)=>page.evaluate(([n,d])=>window.emitToolFrame(n,d),[name,data]);
  const pending = page.locator(".ig-exec-trigger.is-live").last();
  await pending.waitFor();
  assert.equal(await pending.evaluate(el=>el.tagName),"DIV", "no empty dialog before an activity arrives");
  assert.equal(await pending.locator(".ig-tool-motion-icon__arc").count(),0, "waiting for the model is not a running tool");
  await frame("tool_activity",{id:1,tool:"debian_terminal",detail:"fixture-live-only",state:"running"});
  await frame("tool_activity",{id:1,tool:"debian_terminal",state:"failed"});
  await frame("tool_activity",{id:2,tool:"web_search",state:"running"});
  const active = page.locator(".ig-exec-trigger.is-live").last();
  await active.locator(".ig-exec-notice").waitFor();
  assert.match(await active.innerText(), mobile ? /Предыдущее действие не удалось/ : /Earlier action failed/);
  assert.doesNotMatch(await active.innerText(), /fixture-live-only/);
  assert.equal(await active.locator(".ig-exec-label").evaluate(el=>getComputedStyle(el).animationName),"none", "only the active tool glyph loops, not its caption");
  const liveArc = active.locator('svg[data-tool="web_search"][data-status="running"] .ig-tool-motion-icon__rotor');
  assert.equal(await liveArc.count(),1);
  if(motion==="reduce") assert.equal(await liveArc.evaluate(el=>getComputedStyle(el).animationName),"none");
  else assert.equal(await liveArc.evaluate(el=>getComputedStyle(el).animationDuration),"1.8s");
  await active.click(); await dialog.waitFor();
  assert.equal(await dialog.locator(".ig-summary-item-code").first().innerText(),"fixture-live-only");
  await frame("tool_activity",{id:3,tool:"debian_files",state:"running"});
  await dialog.locator('svg[data-tool="debian_files"][data-status="running"]').waitFor();
  assert.equal(await dialog.locator(".ig-tool-motion-icon__arc").count(),2, "independent simultaneous tool calls");
  await frame("tool_activity",{id:3,tool:"debian_files",state:"cancelled"});
  await dialog.locator('svg[data-tool="debian_files"][data-status="cancelled"]').waitFor();
  assert.equal(await dialog.locator(".ig-tool-motion-icon__arc").count(),1);
  await frame("tool_activity",{id:2,tool:"web_search",state:"complete"});
  await dialog.locator('svg[data-tool="web_search"][data-status="success"]').waitFor();
  assert.equal(await dialog.locator(".ig-tool-motion-icon__arc").count(),0, "stop movement at the tool receipt, before the answer finishes");
  await frame("delta","Settled while inspecting."); await frame("done",1);
  await dialog.getByText(mobile ? "Выполнено" : "Done",{exact:true}).waitFor();
  await page.keyboard.press("Escape"); await dialog.waitFor({state:"detached"});
  await page.waitForFunction(()=>document.activeElement?.matches(".ig-exec-trigger.is-done"));
  assert.equal(await receipt.getAttribute("data-state"),"failed");
  assert.ok(await receipt.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1));
  assert.equal(await receipt.evaluate(el=>getComputedStyle(el).animationName),motion==="reduce"?"none":"ig-summary-fade");
});
