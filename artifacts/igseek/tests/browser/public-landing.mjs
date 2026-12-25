// Verify the production bundle, not the Vite dev shell. No external accounts or model calls.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

const publicUrl = "https://igseekai.vercel.app/";
const title = "IGseek AI: chat, code and voice";
let server, origin, browser;
before(async () => {
  server = await preview({ root: fileURLToPath(new URL("../../", import.meta.url)), configFile: false, logLevel: "error",
    build: { outDir: process.env.IGSEEK_TEST_DIST || "dist/public" }, preview: { host: "127.0.0.1", port: 0, cors: false } });
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({ executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args: ["--disable-gpu", "--disable-dev-shm-usage", "--disable-background-networking"] });
});
after(async () => { await browser?.close(); await server?.close(); });

async function mobile(t, options = {}) {
  const ctx = await browser.newContext({ isMobile: true, hasTouch: true, reducedMotion: "reduce",
    viewport: { width: 360, height: 800 }, serviceWorkers: "block", ...options });
  t.after(() => ctx.close());
  await ctx.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: { ok: true, data: {}, items: [], messages: [], projects: [] } });
    return route.continue();
  });
  return ctx;
}

test("no-JS root is readable and crawlable, with first-party share artwork and just one public sitemap entry", async t => {
  const ctx = await mobile(t, { javaScriptEnabled: false });
  const page = await ctx.newPage(), response = await page.goto(origin);
  assert.equal(response.status(), 200);
  const raw = await response.text();
  assert.ok(raw.includes(title) && raw.includes('href="/app"'));
  await page.getByRole("heading", { name: title }).waitFor();
  assert.equal(await page.locator("#ig-launch").isVisible(), false);
  const link = page.getByRole("link", { name: "Open IGseek", exact: true });
  assert.equal(await link.getAttribute("href"), "/app");
  const box = await link.boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44 && box.x >= 0 && box.y + box.height <= 800);
  const note = page.locator("noscript main small");
  assert.ok(await note.isVisible()); assert.equal(await note.innerText(), "Turn on JavaScript to use the workspace.");
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), publicUrl);
  assert.equal(await page.locator('meta[property="og:url"]').getAttribute("content"), publicUrl);
  const image = new URL(await page.locator('meta[property="og:image"]').getAttribute("content"));
  assert.equal(image.href, publicUrl + "pwa-512x512.png");
  const picture = await ctx.request.get(origin + image.pathname);
  assert.equal(picture.status(), 200); assert.match(picture.headers()["content-type"], /image\/png/);
  assert.deepEqual([...((await picture.body()).subarray(0, 8))], [137,80,78,71,13,10,26,10]);
  const robots = await ctx.request.get(origin + "/robots.txt");
  assert.equal(robots.status(), 200); assert.match(robots.headers()["content-type"], /text\/plain/);
  assert.ok((await robots.text()).split(/\r?\n/).includes("Sitemap: " + publicUrl + "sitemap.xml"));
  const sitemap = await ctx.request.get(origin + "/sitemap.xml");
  assert.equal(sitemap.status(), 200); assert.match(sitemap.headers()["content-type"], /xml/);
  const links = await page.evaluate(xml => {
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    if (doc.documentElement.namespaceURI !== "http://www.sitemaps.org/schemas/sitemap/0.9" || doc.querySelector("parsererror")) throw Error("invalid sitemap");
    return [...doc.querySelectorAll("urlset > url > loc")].map(x => x.textContent);
  }, await sitemap.text());
  assert.deepEqual(links, [publicUrl]);
});

test("mobile Russian guest sees all three tools and can open the workspace", async t => {
  const ctx = await mobile(t, { locale: "ru-RU" });
  const page = await ctx.newPage(); await page.goto(origin);
  await page.getByRole("heading", { name: "IGseek AI: чат, код и голос" }).waitFor();
  assert.equal(await page.getByText(/Задайте вопрос в Chat,.*в Engine.*Wave/).count(), 1);
  assert.ok(await page.locator("#root").evaluate(el => el.scrollWidth <= document.documentElement.clientWidth + 1));
  const link = page.getByRole("link", { name: "Открыть IGseek", exact: true });
  const rect = await link.boundingBox();
  assert.ok(rect && rect.height >= 44 && rect.x >= 0 && rect.x + rect.width <= 361 && rect.y + rect.height <= 800);
  await link.tap();
  await page.waitForURL(u => u.pathname === "/app");
  await page.waitForFunction(() => document.querySelector('meta[name=robots]')?.content === "noindex");
  assert.equal(await page.locator('link[rel="canonical"]').count(), 0);
});

test("returning signed-in session enters the app and stays in the offline PWA workspace", async t => {
  const ctx = await mobile(t, { serviceWorkers: "allow" });
  await ctx.addInitScript(() => {
    localStorage.setItem("igseek:local_user", JSON.stringify({uid:"local_landing_fixture", email:"landing@example.invalid", displayName:"Landing",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1"); localStorage.setItem("igseek:has_logged_in","1");
  });
  const page = await ctx.newPage(); await page.goto(origin);
  await page.waitForURL(u => u.pathname === "/app");
  await page.waitForFunction(() => document.querySelector('meta[name=robots]')?.content === "noindex");
  assert.equal(await page.getByRole("link", { name: "Open IGseek", exact: true }).count(), 0);
  const manifest = await ctx.request.get(origin + "/manifest.webmanifest");
  assert.equal(manifest.status(), 200); assert.equal((await manifest.json()).display, "standalone");
  const worker = await ctx.request.get(origin + "/sw.js"); assert.equal(worker.status(), 200);
  assert.match(await worker.text(), /IGSEEK_SHELL/);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {timeout: 20000});
  const failures = [];
  page.on("pageerror", e => failures.push(e.message));
  page.on("requestfailed", r => {if(r.url().startsWith(origin)) failures.push(new URL(r.url()).pathname + " " + r.failure()?.errorText);});
  await ctx.setOffline(true);
  const offline = await page.reload({waitUntil:"domcontentloaded"});
  assert.ok(offline?.fromServiceWorker(), "offline navigation must use the installed application shell");
  await page.locator("form textarea").first().waitFor({timeout:5000}).catch(async cause => {
    throw new Error("Offline shell " + offline.status() + ": " + (await page.locator("body").innerText()).slice(0,250) + ", " + failures.join("; "), {cause});
  });
  assert.equal(new URL(page.url()).pathname, "/app");
  assert.equal(await page.getByRole("link", { name: "Open IGseek", exact: true }).count(), 0);
});
