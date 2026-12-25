// Builds a local production preview unless IGSEEK_TEST_DIST or a loopback IGSEEK_TEST_ORIGIN is supplied.
// Uses real Chromium clipboard, downloaded workbook bytes and Chat/Assistant/Engine entry points.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as XLSX from "xlsx";

let origin = process.env.IGSEEK_TEST_ORIGIN || "";
if (origin && !["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname)) throw Error("Local test only");
const answer = [
  "| Имя | Материал | Заметка |", "| --- | --- | --- |",
  "| **Анна** | [Глава](https://example.invalid/chapter) | |", "| 00123 | 2026-01-03 | |", "",
  "| Проверка | Число |", "| --- | --- |", "| =1+1 | -12 |",
].join("\n");
const expected = ["Имя\tМатериал\tЗаметка\nАнна\tГлава\t\n00123\t2026-01-03\t", "Проверка\tЧисло\n'=1+1\t-12"];
const frame = (name, data) => "event: " + name + "\ndata: " + JSON.stringify(data) + "\n\n";
let browser, server, ownedBuild;
before(async () => {
  if (!origin) {
    const { build, preview } = await import("vite");
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const common = {root,configFile:root+"vite.config.ts",logLevel:"error"};
    const http = {host:"127.0.0.1",port:0,strictPort:false};
    let outDir = process.env.IGSEEK_TEST_DIST;
    if (!outDir) {
      ownedBuild = await mkdtemp(join(tmpdir(),"igseek-table-"));
      outDir = ownedBuild;
      await build({...common,build:{outDir}});
    }
    server = await preview({...common,build:{outDir},preview:http});
    origin = "http://127.0.0.1:"+server.httpServer.address().port;
  }
  browser = await chromium.launch({
  executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined,
  args: ["--disable-dev-shm-usage","--disable-background-networking"],
}); });
after(async () => {
  await browser?.close(); await server?.close();
  if (ownedBuild) await rm(ownedBuild,{recursive:true,force:true});
});

for (const tab of ["chat", "assistant", "engine"]) test(tab + ": copy and download two independent tables at 360 px; keyboard, cancel, error and limits", async t => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, reducedMotion: "reduce",
    deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: "block" });
  t.after(() => ctx.close());
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await ctx.addInitScript(({ answer, tab }) => {
    const uid = "local_table_qa";
    localStorage.setItem("igseek:local_user", JSON.stringify({ uid, email: "local@example.invalid", displayName: "Local", token: "fixture" }));
    localStorage.setItem("igseek:clean_slate_v6", "1"); localStorage.setItem("igseek:has_logged_in", "1");
    localStorage.setItem("igseek:lang", tab === "assistant" ? "ru" : "en");
    localStorage.setItem("igseek:assistant-chat:v1:" + uid, JSON.stringify([{id:"m1",role:"assistant",content:answer,createdAt:"2026-01-01T00:00:00Z"}]));
  }, { answer, tab });
  let modelCalls = 0;
  await ctx.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/chat") { modelCalls++; return route.fulfill({ contentType: "text/event-stream",
      body: frame("delta", answer) + frame("done", 1) }); }
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: { ok: true, data: {}, items: [], messages: [], projects: [], files: [] } });
    return route.continue();
  });
  const page = await ctx.newPage();
  await page.goto(origin + "/app?tab=" + tab, {waitUntil:"domcontentloaded"});
  if (tab !== "assistant") {
    const input = tab === "chat" ? page.getByRole("textbox", { name: "Message text", exact: true })
      : page.getByPlaceholder("Build something with IGseek…");
    await input.waitFor({ timeout: 90000 });
    await input.fill("Show two tables");
    if (tab === "chat") await page.getByRole("button", {name:"Send",exact:true}).click();
    else await input.press("Enter");
  }
  const ru = tab === "assistant";
  const buttons = page.getByRole("button", {name:ru ? "Скопировать таблицу" : "Copy table", exact:true});
  await buttons.nth(1).waitFor({ timeout: 60000 });
  assert.equal(await buttons.count(), 2);
  assert.equal(await page.locator("table").first().getByRole("link", {name:"Глава"}).count(), 1);
  for (const i of [1, 0]) {
    const button = buttons.nth(i);
    await button.focus();
    await button.press(i ? "Space" : "Enter");
    await page.waitForFunction(expected => navigator.clipboard.readText().then(s => s === expected), expected[i], { timeout: 3000 });
    const box = await button.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x + box.width <= 361, "mobile target is fully visible");
  }
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new DOMException("Denied", "NotAllowedError"); }; });
  await buttons.nth(1).click();
  await page.getByText(ru ? "Не удалось скопировать таблицу" : "Couldn’t copy the table", {exact:true}).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected[0]);

  const callsBefore = modelCalls;
  const exports = page.getByRole("button", {name:ru ? "Скачать Excel (.xlsx)" : "Download Excel (.xlsx)", exact:true});
  assert.equal(await exports.count(), 2);
  if (ru) {
    // Exercise native sharing's cold first tap and genuine second-tap activation.
    // The OS sheet is mocked; physical iOS is not part of this test.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "userAgent", {configurable:true, value:navigator.userAgent + " iPhone"});
      Object.defineProperty(navigator, "canShare", {configurable:true, value:() => true});
      Object.defineProperty(navigator, "share", {configurable:true, value:async ({files}) => {
        window.shareState = [navigator.userActivation.isActive, files[0].name, files[0].type];
        throw new DOMException("cancelled", "AbortError");
      }});
    });
    await exports.first().click();
    await page.getByText("Файл готов. Нажмите «Скачать Excel» ещё раз, чтобы сохранить.", {exact:true}).waitFor();
    assert.equal(await page.evaluate(() => window.shareState), undefined);
    await exports.first().click();
    await page.waitForFunction(() => !!window.shareState);
    assert.deepEqual(await page.evaluate(() => window.shareState), [true, "IGseek-table.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]);
    await page.waitForFunction(() => [...document.querySelectorAll('[role="status"]')].every(el => !el.textContent.includes("Файл готов")));
    assert.equal(await page.getByText("Не удалось скачать таблицу. Попробуйте её скопировать.", {exact:true}).count(), 0);
  }
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", {configurable:true, value:undefined});
    // Hidden text cannot echo into an export of a rendered table.
    const extra = document.createElement("span");
    extra.hidden = true; extra.textContent = "not-in-the-workbook";
    document.querySelector("tbody td").append(extra);
  });
  const matrix = [
    [["Имя","Материал","Заметка"], ["Анна","Глава",""], ["00123","2026-01-03",""]],
    [["Проверка","Число"], ["=1+1","-12"]],
  ];
  for (const i of [1, 0]) {
    const button = exports.nth(i);
    const downloadReady = page.waitForEvent("download", {timeout: 20000});
    await button.focus();
    await button.press(i ? "Enter" : "Space");
    const download = await downloadReady;
    assert.equal(download.suggestedFilename(), "IGseek-table.xlsx");
    const parts = [];
    for await (const part of await download.createReadStream()) parts.push(part);
    const bytes = Buffer.concat(parts);
    assert.equal(bytes.subarray(0, 4).toString("hex"), "504b0304", "real zipped Office workbook");
    const book = XLSX.read(bytes, {type:"buffer", cellFormula:true, bookVBA:true});
    assert.deepEqual(book.SheetNames, ["Table"]);
    assert.equal(book.vbaraw, undefined);
    const sheet = book.Sheets.Table;
    assert.equal(sheet["!ref"], i ? "A1:B2" : "A1:C3");
    matrix[i].forEach((row,r) => row.forEach((value,c) => {
      const cell = sheet[XLSX.utils.encode_cell({r,c})];
      assert.deepEqual([cell?.t, cell?.v, cell?.f, cell?.l], ["s", value, undefined, undefined]);
    }));
    const box = await button.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.x+box.width <= 361);
  }
  // An unavailable browser download, then an oversized cell, produce readable local errors.
  await page.evaluate(() => { window.realCreateURL = URL.createObjectURL; URL.createObjectURL = () => { throw Error("unavailable"); }; });
  await exports.nth(1).click();
  await page.getByText(ru ? "Не удалось скачать таблицу. Попробуйте её скопировать." : "Couldn’t download the table. Try Copy table instead.", {exact:true}).waitFor();
  await page.evaluate(() => { URL.createObjectURL = window.realCreateURL; document.querySelector("tbody td").textContent = "x".repeat(32768); });
  await exports.first().click();
  await page.getByText(ru ? "Таблица превышает ограничения Excel. Скопируйте её вместо скачивания." : "This table exceeds an Excel limit. Use Copy table instead.", {exact:true}).waitFor();
  assert.equal(modelCalls, callsBefore);
});
