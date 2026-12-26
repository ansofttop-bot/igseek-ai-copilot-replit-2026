// Actual shared Chat/Kitsun Markdown renderer; explicit deltas, no provider or account.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, origin, cacheDir;
before(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), "igseek-stream-ink-"));
  server = await createServer({ root, cacheDir, configFile: false, logLevel: "error",
    resolve:{alias:{"@":root+"src"}}, optimizeDeps: {entries: []}, server: {host: "127.0.0.1", port: 0, hmr: false},
    plugins: [{ name: "stream-ink-fixture", resolveId(id) { return id === "/test-ink-entry.js" ? "\0ig-ink" : null; },
      load(id) { if (id !== "\0ig-ink") return; return `
        import React from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
        import { AssistantMarkdown } from '/src/components/workspace/AssistantMarkdown.tsx';
        import '/src/styles/motion-chat.css';
        const root = createRoot(document.querySelector('main'));
        window.reply = (content, streaming = true) => flushSync(() =>
          root.render(React.createElement(AssistantMarkdown, {content, streaming, bare: location.search === '?bare'})));
      `; }
    }] });
  await server.listen();
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined});
});
after(async () => { await browser?.close(); await server?.close(); if (cacheDir) await rm(cacheDir,{recursive:true,force:true}); });

for (const mode of ["no-preference", "reduce"]) for (const style of ["?bare", "?wrapped"]) {
  test("append-only ink / " + mode + " / " + style, async t => {
    const page = await browser.newPage({reducedMotion: mode, viewport: {width: 390, height: 844}});
    t.after(() => page.close());
    await page.route("**/ink-fixture*", r => r.fulfill({contentType: "text/html",
      body: '<!doctype html><meta charset="utf-8"><main></main><script type="module" src="/test-ink-entry.js"></script>'}));
    await page.goto(origin+"/ink-fixture"+style); await page.waitForFunction(()=>typeof window.reply==="function");
    const result = await page.evaluate(() => {
      const flashes = () => [...CSS.highlights].filter(([key]) => key.startsWith("ig-ink-"))
        .flatMap(([,items]) => [...items].map(r=>r.startContainer.data.slice(r.startOffset,r.endOffset)));
      window.reply("Первая", false); const saved = document.querySelector("p"); const history = flashes();
      window.reply("Первая"); const restored = flashes();
      const whole = "Первая **живая** фраза"; window.reply(whole);
      const styled = document.querySelector("strong")?.textContent;
      window.reply(whole+" готова"); const fresh = flashes();
      const same = saved === document.querySelector("p"); const immediate = saved.textContent;
      const selection = getSelection(); selection.selectAllChildren(saved); const copy = selection.toString(); selection.removeAllRanges();
      window.reply(whole+" готова\n\n`код`");
      window.reply(whole+" готова\n\n`код + 1`");
      const codeClear = flashes().every(text => !text.includes("код") && !text.includes("1"));
      window.reply(whole+" готова\n\n`код + 1`",false);
      return {history,restored,styled,fresh,same,immediate,copy,codeClear};
    });
    assert.deepEqual(result.history,[]); assert.deepEqual(result.restored,[]);
    assert.equal(result.styled,"живая"); assert.ok(result.same); assert.ok(result.codeClear);
    assert.equal(result.immediate,"Первая живая фраза готова"); assert.equal(result.copy,result.immediate);
    assert.deepEqual(result.fresh.includes(" готова"),mode==="no-preference");
    assert.ok(!result.fresh.some(s=>s.includes("Первая")));
    await page.waitForFunction(()=>![...CSS.highlights.keys()].some(k=>k.startsWith("ig-ink-")));
  });
}

test("ink preserves dark/light/custom theme hue without compounding through nested prose", async t => {
  const page = await browser.newPage({ reducedMotion: "no-preference" });
  t.after(() => page.close());
  await page.route("**/ink-fixture*", r => r.fulfill({ contentType:"text/html",
    body:'<!doctype html><main></main><script type="module" src="/test-ink-entry.js"></script>' }));
  await page.goto(origin+"/ink-fixture"); await page.waitForFunction(()=>typeof window.reply==="function");
  const results = await page.evaluate(() => {
    window.reply("Normal **bold** and [link](https://example.org).", false);
    return [
      ["#f7f7f8","#8caaff"], ["#181818","#1642d0"], ["#d9f6b6","#c8adea"]
    ].flatMap(([fg, link]) => {
      const root = document.documentElement;
      root.style.setProperty("--ig-ui-text", fg);
      root.style.setProperty("--ig-ui-link", link);
      const canvas = document.createElement("canvas").getContext("2d");
      function pixel(css) {
        canvas.clearRect(0,0,1,1); canvas.fillStyle=css; canvas.fillRect(0,0,1,1);
        return [...canvas.getImageData(0,0,1,1).data];
      }
      return ["p","strong","a"].map(tag => {
        const color = getComputedStyle(document.querySelector(tag),"::highlight(ig-ink-a)").color;
        return [pixel(color), pixel((tag==="a" ? link : fg)+"C4")];
      });
    });
  });
  for (const [actual,expected] of results) {
    for(let i=0;i<4;i++) assert.ok(Math.abs(actual[i]-expected[i])<=2,
      "stage one should be the originating theme color at 77%: " +actual+" vs "+expected);
  }
});
