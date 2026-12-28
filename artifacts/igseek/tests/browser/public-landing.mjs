// Verify the production bundle, not the Vite dev shell. No external accounts or model calls.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

const publicUrl = "https://igseekai.vercel.app/";
const title = "IGseek AI: chat, assistant, code and voice";
const description = "AI chat with IGseek AIR response tools, Assistant plans and PowerPoint, local CSV comparison, Engine code and Wave voice. Preview a chat before signing in.";
async function checkLandingMetadata(page) {
  assert.equal(await page.title(), title);
  for (const selector of ['meta[name="description"]','meta[property="og:description"]','meta[name="twitter:description"]']) {
    assert.equal(await page.locator(selector).count(),1);
    assert.equal(await page.locator(selector).getAttribute("content"),description);
  }
  for (const selector of ['meta[property="og:title"]','meta[name="twitter:title"]']) {
    assert.equal(await page.locator(selector).count(),1);
    assert.equal(await page.locator(selector).getAttribute("content"),title);
  }
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), publicUrl);
  assert.equal(await page.locator('meta[property="og:url"]').getAttribute("content"), publicUrl);
}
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
  await checkLandingMetadata(page);
  const capabilities = page.getByRole("region", {name:"What you can do after signing in"});
  assert.match(await capabilities.innerText(), /IGseek AIR.*Adaptive Intelligence Runtime/s);
  assert.match(await capabilities.innerText(), /Playbook.*Teachback.*PowerPoint.*Living Conclusion.*CSV/s);
  assert.match(await capabilities.innerText(), /not a separately trained language model/);
  assert.match(await capabilities.innerText(), /locally without sending tables to the model/);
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

test("mobile Russian guest sees updated tools and can open the workspace", async t => {
  const ctx = await mobile(t, { locale: "ru-RU" });
  const page = await ctx.newPage(); await page.goto(origin);
  await page.getByRole("heading", { name: "От вопроса до проекта.", level:1 }).waitFor();
  assert.equal(await page.getByText(/Задавайте вопросы в Chat,.*Assistant.*Engine.*Wave/).count(), 1);
  await checkLandingMetadata(page);
  const capabilities = page.getByRole("region", {name:"Возможности после входа"});
  assert.match(await capabilities.innerText(), /IGseek AIR.*Adaptive Intelligence Runtime/s);
  assert.match(await capabilities.innerText(), /Playbook.*Ученик.*PowerPoint.*Живой вывод.*CSV/s);
  assert.match(await capabilities.innerText(), /не отдельно обученная языковая модель/);
  assert.match(await capabilities.innerText(), /без отправки таблиц модели/);
  assert.ok(await page.locator("#root").evaluate(el => el.scrollWidth <= document.documentElement.clientWidth + 1));
  assert.ok(await page.locator(".ig-fl-root").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  const link = page.getByRole("link", { name: "Начать", exact: true });
  const rect = await link.boundingBox();
  assert.ok(rect && rect.height >= 44 && rect.x >= 0 && rect.x + rect.width <= 361 && rect.y + rect.height <= 800);
  assert.equal(await page.locator(".seek-input-area, form.seek-compose, [data-workspace-menu]").count(), 0);
  const sample = await page.locator(".seek-start article strong").innerText();
  await page.getByRole("button", {name:"Вставить запрос", exact:true}).tap();
  await page.waitForURL(u => u.pathname === "/app");
  assert.equal(await page.evaluate(()=>sessionStorage.getItem("igseek:welcome-draft")),sample);
  await page.waitForFunction(() => document.querySelector('meta[name=robots]')?.content === "noindex");
  assert.equal(await page.locator('link[rel="canonical"]').count(), 0);
  assert.equal(await page.locator("[data-igseek-public-features]").count(), 0);
});

test("returning signed-in session enters the app and stays in the offline PWA workspace", async t => {
  const ctx = await mobile(t, { serviceWorkers: "allow" });
  await ctx.addInitScript(() => {
    localStorage.setItem("igseek:local_user", JSON.stringify({uid:"local_landing_fixture", email:"landing@example.invalid", displayName:"Landing",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1"); localStorage.setItem("igseek:has_logged_in","1");
    if (!sessionStorage.getItem("fixture_seeded")) { sessionStorage.setItem("fixture_seeded","1"); sessionStorage.setItem("igseek:welcome-draft","unsent authenticated launch draft"); }
  });
  const page = await ctx.newPage(); await page.goto(origin);
  await page.waitForURL(u => u.pathname === "/app");
  await page.waitForFunction(() => document.querySelector('meta[name=robots]')?.content === "noindex");
  assert.equal(await page.locator("[data-igseek-public-features]").count(), 0);
  await page.waitForFunction(()=>document.querySelector("form textarea")?.value.includes("unsent authenticated launch draft"));
  assert.equal(await page.evaluate(()=>sessionStorage.getItem("igseek:welcome-draft")),null);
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


for (const [lang, width, scale, heading] of [
  ["en",1280,100,"What you can do after signing in"],
  ["ru",360,200,"Возможности после входа"],
  ["es",360,100,"Qué puedes hacer tras iniciar sesión"],
  ["fr",360,100,"Ce que vous pouvez faire après connexion"],
  ["ar",360,100,"ما يمكنك فعله بعد تسجيل الدخول"],
]) {
  test(`visible localized public product overview: ${lang}/${width}/${scale}%`, async t => {
    const ctx = await mobile(t,{viewport:{width,height:800},isMobile:width<400,hasTouch:width<400});
    await ctx.addInitScript(lang => { localStorage.setItem("igseek:clean_slate_v6","1"); localStorage.setItem("igseek:lang",lang); },lang);
    const page = await ctx.newPage(), requests = [], errors = [];
    page.on("pageerror",error => errors.push(error.message));
    page.on("request",request => {
      if(new URL(request.url()).pathname === "/api/chat") requests.push(request.method());
    });
    await page.goto(origin);
    const overview = page.getByRole("region",{name:heading,exact:true});
    await overview.waitFor({timeout:8000});
    if(scale === 200) await page.addStyleTag({content:":root{font-size:200%!important}"});
    const details = overview.locator("dd");
    assert.equal(await details.count(),4);
    assert.ok((await overview.innerText()).includes("Adaptive Intelligence Runtime"));
    assert.ok((await overview.innerText()).includes("PPTX"));
    assert.ok((await overview.innerText()).includes("CSV"));
    await checkLandingMetadata(page);
    assert.equal(await page.locator("html").getAttribute("lang"),lang);
    assert.equal(await page.locator("html").getAttribute("dir"),lang==="ar"?"rtl":"ltr");
    assert.ok(await overview.evaluate(el => el.scrollWidth <= el.clientWidth + 2));
    assert.ok(await page.locator("#root").evaluate(el=>el.scrollWidth <= document.documentElement.clientWidth+1));
    await overview.locator("dd").last().scrollIntoViewIfNeeded();
    assert.ok(await overview.locator("dd").last().isVisible());
    assert.equal(await page.locator(".seek-input-area, form.seek-compose, [data-workspace-menu]").count(),0);
    if(lang==="ru"||lang==="en"){
      const guestDemo = page.getByRole("button",{name:lang==="ru"?"Демо чата":"Chat demo",exact:true});
      const draft = page.locator("form textarea");
      await guestDemo.click();
      await page.locator(".hero-preview__body").waitFor();
      await draft.fill("unsent public fixture");
      assert.equal(await page.locator("[data-igseek-public-features]").count(),0);
      assert.equal(await draft.inputValue(),"unsent public fixture");
      await page.getByRole("button",{name:lang==="ru"?"Закрыть":"Close",exact:true}).click();
      await overview.waitFor();
      assert.equal(await page.locator(".seek-input-area, form.seek-compose, [data-workspace-menu]").count(),0);
      await guestDemo.click();
      await page.locator(".hero-preview__body").waitFor();
      assert.equal(await draft.inputValue(),"unsent public fixture");
    }
    assert.deepEqual(requests,[]);
    assert.deepEqual(errors,[]);
  });
}
