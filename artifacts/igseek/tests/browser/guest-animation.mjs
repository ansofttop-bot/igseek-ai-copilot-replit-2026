// Run against a local production build. No credentials, real APIs or providers allowed.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { chromium } from "playwright-core";

let server, browser, origin;
before(async () => {
  server = await preview({ root: fileURLToPath(new URL("../../", import.meta.url)), configFile: false, logLevel: "error",
    build: { outDir: process.env.IGSEEK_TEST_DIST || "dist/public" }, preview: { host: "127.0.0.1", port: 0 } });
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({ executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args: ["--disable-gpu", "--disable-dev-shm-usage", "--disable-background-networking"] });
});
after(async () => { await browser?.close(); await server?.close(); });

for (const mobile of [false, true]) {
  test(mobile ? "360px Russian guest opens demo from simplified welcome" : "direct English guest link with reduced motion", async t => {
    const ctx = await browser.newContext({ locale: mobile ? "ru-RU" : "en-US", isMobile: mobile, hasTouch: mobile, serviceWorkers: "block",
      viewport: mobile ? { width: 360, height: 800 } : { width: 1280, height: 800 }, reducedMotion: mobile ? "no-preference" : "reduce" });
    t.after(() => ctx.close());
    await ctx.addInitScript(() => {
      window.demoCspErrors = [];
      window.addEventListener("securitypolicyviolation", e => window.demoCspErrors.push([e.violatedDirective,e.blockedURI,e.sourceFile,e.lineNumber,e.columnNumber]));
    });
    const blocked = [], errors = [];
    let landing;
    // Deny every external or API request. Count the demo separately from the original homepage.
    await ctx.route("**/*", route => {
      const u = new URL(route.request().url());
      if (u.origin === origin && !u.pathname.startsWith("/api/") && route.request().method() === "GET") return route.continue();
      if ((!landing || route.request().frame().page() !== landing)) blocked.push(u.origin === origin ? u.pathname : u.hostname);
      return route.abort();
    });
    let page = await ctx.newPage();
    page.on("pageerror", e => errors.push(e.message));
    const name = mobile ? "Попробовать анимацию" : "Try the animation";
    if (mobile) {
      landing = page;
      await page.goto(origin);
      assert.equal(await page.locator(".seek-input-area, form.seek-compose, [data-workspace-menu]").count(),0);
      const popup = ctx.waitForEvent("page");
      await page.getByRole("link", { name, exact: true }).tap();
      page = await popup;
      page.on("pageerror", e => errors.push(e.message));
    } else assert.equal((await page.goto(origin + "/animation-demo.html")).status(), 200);

    await page.getByRole("heading", { name, exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/animation-demo.html");
    assert.equal(await page.locator("form textarea").count(), 0);
    const play = page.getByRole("button", { name: mobile ? "Воспроизвести" : "Play", exact: true });
    const pause = page.getByRole("button", { name: mobile ? "Пауза" : "Pause", exact: true });
    const slider = page.getByRole("slider"), ball = page.getByRole("img", {name:mobile?"Прыжок мяча":"Bouncing ball"}).locator('circle[fill="#e84343"]');
    const storage = () => page.evaluate(() => JSON.stringify([localStorage, sessionStorage], (_key, value) =>
      value === localStorage || value === sessionStorage ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value.getItem(k)])) : value));
    await play.waitFor(); await page.waitForTimeout(140);
    assert.equal(await slider.inputValue(), "0");
    assert.equal(await ball.getAttribute("cy"), "149");
    const storageBefore = await storage();
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute("href"), "https://igseekai.vercel.app/animation-demo.html");
    // A real native range event; an arbitrary time has matching visual position and metric.
    await slider.fill("150");
    assert.equal(await ball.getAttribute("cy"), "29");
    await page.getByText(mobile ? "120 ед." : "120 units", {exact:true}).waitFor();
    const tAtPeak = await slider.getAttribute("aria-valuetext");
    assert.equal(tAtPeak, mobile ? "0.9 с" : "0.9 s");
    const lighting = page.getByRole("combobox", { name: mobile ? /Освещение/ : /Lighting/ });
    await lighting.selectOption(mobile ? "Ночь" : "Night");
    assert.equal(await page.locator('svg rect[fill="#252c46"]').count(), 1);
    assert.equal(await ball.getAttribute("cy"), "29");
    await lighting.selectOption(mobile ? "День" : "Day");
    assert.equal(await page.locator('svg rect[fill="#252c46"]').count(), 0);
    assert.equal(await slider.getAttribute("aria-valuetext"), tAtPeak);
    await slider.focus(); await slider.press("End"); assert.equal(await slider.inputValue(), "1000");
    await slider.press("Home"); assert.equal(await slider.inputValue(), "0");
    await slider.press("ArrowRight"); assert.ok(Number(await slider.inputValue()) > 0);
    await slider.press("ArrowLeft"); assert.equal(await slider.inputValue(), "0");
    await play.click(); await pause.waitFor();
    await page.waitForFunction(() => Number(document.querySelector('input[type="range"]').value) > 10);
    await pause.click(); const frozen = await slider.inputValue();
    await page.waitForTimeout(140); assert.equal(await slider.inputValue(), frozen);
    await play.click(); await slider.fill("500"); await play.waitFor();
    await page.waitForTimeout(140); assert.equal(await slider.inputValue(), "500");
    await page.getByRole("button", { name: mobile ? "Сбросить анимацию" : "Reset animation" }).click();
    assert.equal(await slider.inputValue(), "0"); assert.equal(await ball.getAttribute("cy"), "149");
    await play.waitFor();
    assert.ok(await page.locator("main").evaluate(el => el.scrollWidth <= el.clientWidth && [...el.querySelectorAll("input,button,select,svg[role=img]")].every(e => e.getBoundingClientRect().right <= innerWidth+1)));
    assert.equal(await storage(), storageBefore, "the demo must not persist a run or write history");
    assert.deepEqual(await page.evaluate(() => window.demoCspErrors), []);
    if (mobile) {
      assert.equal(await page.getByRole("link", { name: "На главную" }).getAttribute("href"), "/");
      await page.close();
      assert.equal(await landing.locator(".seek-input-area, form.seek-compose, [data-workspace-menu]").count(),0);
      await landing.getByRole("button", { name: "Демо чата", exact: true }).tap();
      await landing.locator(".hero-preview__body").waitFor();
    }
    assert.deepEqual(blocked, []); assert.deepEqual(errors, []);
  });
}

test("a shared fixture link does not open or modify an existing account", async t => {
  const ctx = await browser.newContext({locale:"en-US", serviceWorkers:"block"}); t.after(() => ctx.close());
  const account = JSON.stringify({uid:"local_demo_fixture",email:"demo@example.invalid",displayName:"Private fixture",token:"fixture"});
  await ctx.addInitScript(account => {
    localStorage.setItem("igseek:local_user", account);
    localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:clean_slate_v6","1");
    localStorage.setItem("igseek:lang","en");
  }, account);
  const api = [];
  await ctx.route("**/*",route => {
    const u = new URL(route.request().url());
    if (u.origin !== origin || u.pathname.startsWith("/api/")) {
      api.push(u.host + u.pathname);
      return route.abort();
    }
    return route.continue();
  });
  const page = await ctx.newPage(); await page.goto(origin+"/animation-demo.html");
  await page.getByRole("heading",{name:"Try the animation"}).waitFor();
  assert.equal(new URL(page.url()).pathname,"/animation-demo.html");
  assert.equal(await page.getByText("Private fixture").count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem("igseek:local_user")), account);
  assert.equal(await page.evaluate(()=>localStorage.getItem("igseek:has_logged_in")),"1");
  assert.deepEqual(api,[]);
});

test("an installed offline worker never substitutes the signed-in workspace for the public demo", async t => {
  const ctx=await browser.newContext({serviceWorkers:"allow", reducedMotion:"reduce"}); t.after(()=>ctx.close());
  await ctx.addInitScript(()=> {
    localStorage.setItem("igseek:local_user", JSON.stringify({uid:"local_demo_fixture",email:"demo@example.invalid",displayName:"Private fixture",token:"fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1"); localStorage.setItem("igseek:has_logged_in","1");
  });
  async function filter(route) {
    const u=new URL(route.request().url());
    if(u.origin !== origin)return route.abort();
    if(u.pathname.startsWith("/api/"))return route.fulfill({ json:{ ok:true,data:{},items:[],messages:[],projects:[] } });
    return route.continue();
  }
  await ctx.route("**/*",filter);
  const page=await ctx.newPage(); await page.goto(origin+"/");
  await page.waitForURL(u=>u.pathname==="/app");
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:20000});
  await ctx.setOffline(true);
  const response=await page.goto(origin+"/animation-demo.html", {waitUntil:"domcontentloaded"});
  assert.ok(response.fromServiceWorker()); assert.equal(response.status(),503);
  assert.match(response.headers()["content-type"],/text\/plain/);
  assert.match(await page.locator("body").innerText(),/Animation demo is offline.*Нет сети/);
  assert.equal(await page.locator("form textarea").count(),0);
  assert.equal(await page.getByText("Private fixture").count(),0);
});
