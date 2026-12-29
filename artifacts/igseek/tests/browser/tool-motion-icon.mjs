// Run from the IGseek workspace with IGSEEK_TEST_CHROMIUM when using system Chromium.
// Tests the actual component and stylesheet; no inference calls or fictitious receipts.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
let server, browser, Icon, names, css;
before(async () => {
  server = await createServer({ root, configFile: false, logLevel: "error", optimizeDeps: {noDiscovery: true}, server: { middlewareMode: true, hmr: false } });
  ({ ToolMotionIcon: Icon } = await server.ssrLoadModule("/src/components/ToolMotionIcon.tsx"));
  ({ toolNames: names } = await server.ssrLoadModule("/src/lib/tool-activity.ts"));
  css = await readFile(new URL("../../src/components/tool-motion-icon.css", import.meta.url), "utf8");
  browser = await chromium.launch({executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined});
});
after(async () => { await browser?.close(); await server?.close(); });

for (const mode of ["no-preference", "reduce"]) test("all real tools and statuses in Chromium: "+mode, async t => {
  const page = await browser.newPage({ reducedMotion: mode });
  t.after(() => page.close());
  const errors = [];
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  const statuses = ["idle","pending","running","success","error","cancelled","unconfirmed"];
  const fixtures = names.flatMap(tool => statuses.map(status => renderToStaticMarkup(h(Icon, {tool,status}))));
  await page.setContent("<style>"+css+"</style>"+fixtures.join(""));
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.includes("engine_infer_json_type") && names.includes("engine_check_contrast"));
  assert.equal(await page.locator("svg.ig-tool-motion-icon").count(), names.length * statuses.length);
  assert.equal(await page.locator(".ig-tool-motion-icon__arc").count(), names.length);
  assert.equal(await page.locator('svg:not([data-status="running"]) .ig-tool-motion-icon__arc').count(), 0);
  assert.equal(await page.locator('svg[aria-hidden="true"][focusable="false"]').count(), fixtures.length);
  const observed = await page.locator("svg").evaluateAll(nodes => nodes.map(svg => {
    const arc = svg.querySelector(".ig-tool-motion-icon__rotor");
    const detail = svg.querySelector(".ig-tool-motion-icon__detail");
    return { status:svg.dataset.status, art:[...svg.querySelectorAll("g[stroke-width] path")].map(p=>p.getAttribute("d")).join("|"),
      validPaths:[...svg.querySelectorAll("path")].every(p => p.getTotalLength() > 0),
      entry:getComputedStyle(svg).animationDuration, rim:arc && getComputedStyle(arc).animationName,
      cycle:arc && getComputedStyle(arc).animationDuration, detail:getComputedStyle(detail).animationName };
  }));
  assert.equal(new Set(observed.map(item => item.art)).size, names.length, "each tool has its own recognizable silhouette or detail");
  assert.ok(observed.every(item => item.validPaths));
  assert.deepEqual(errors, []);
  for (const item of observed) {
    if (item.status === "running" && mode === "no-preference") {
      assert.equal(item.entry,"0.18s"); assert.equal(item.rim,"ig-tool-ink-orbit");
      assert.equal(item.cycle,"1.8s"); assert.notEqual(item.detail,"none");
    } else {
      assert.equal(item.entry,"0s"); assert.equal(item.detail,"none"); assert.ok(!item.rim || item.rim === "none");
    }
  }
});
