// CSS integration smoke test on account/landing markup fixtures. No auth or API calls.
// IGSEEK_TEST_CHROMIUM=/path/to/chromium node --test tests/browser/motion-settings.mjs
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

let browser;
const getCSS = name => readFile(new URL("../../src/styles/" + name + ".css", import.meta.url), "utf8");
const sheets = await Promise.all(["workspace", "linear-system", "linear-landing", "linear-settings", "motion-settings"].map(getCSS));
before(async () => { browser = await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined}); });
after(async () => { await browser?.close(); });

const markup = `
<div class="ig-public"><i class="ig-account-mark" id="fox"></i><div class="ig-public-details"><ul class="ig-public-rows">
<li>A</li><li>B</li><li>C</li><li>D</li></ul></div></div>
<div class="seek-settings" role="dialog"><div class="seek-scroll"><section><button>Account</button></section></div></div>
<main class="ig-settings-mobile"><div class="apk-settings-scroll"><section class="apk-settings-section">
<button class="ig-switch" role="switch" aria-checked="false" onclick="this.setAttribute('aria-checked',this.getAttribute('aria-checked')==='false')">
<span class="ig-switch-thumb"></span></button><button class="apk-theme-preview" aria-pressed="true"><svg class="lucide-check"></svg></button>
</section></div></main>
<div class="ig-license"><details class="ig-tier"><summary>Pro</summary><ul><li>Feature</li></ul></details></div>
<div class="ig-linear-account"><form><label class="ig-auth-field">Email<input type="email"></label></form><div role="status">Saved</div></div>`;

for (const mode of ["no-preference", "reduce"]) test("settings motion: " + mode, async t => {
  const page = await browser.newPage({viewport:{width:360,height:800},reducedMotion:mode});
  t.after(() => page.close());
  await page.route("**/*",route=>route.abort());
  await page.setContent('<html class="apk-shell"><head></head><body>' + markup + '</body></html>');
  for(const css of sheets) await page.addStyleTag({content:css});
  const style = (selector,prop) => page.locator(selector).first().evaluate((e,p)=>getComputedStyle(e).getPropertyValue(p),prop);
  const rows = ".ig-public-rows > li", thumb = ".ig-switch-thumb";
  assert.equal(await style(rows,"animation-name"),mode==="reduce"?"none":"ig-account-arrive");
  assert.equal(await style("#fox","animation-name"),"none");
  if(mode==="no-preference") {
    assert.equal(await style(rows+":nth-child(4)","animation-delay"),"0.056s");
    assert.equal(await style(".apk-theme-preview svg","animation-name"),"ig-account-ack");
  }
  await page.locator(".seek-settings button").focus();
  assert.equal(await style(".seek-settings section","animation-name"),"none");
  await page.locator(".ig-switch").focus();
  const loc=()=>page.locator(".ig-switch").evaluate(el=>[el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight]);
  const before=await loc();
  await page.keyboard.press("Space");
  assert.equal(await page.locator(".ig-switch").getAttribute("aria-checked"),"true");
  await page.waitForFunction(()=>getComputedStyle(document.querySelector(".ig-switch-thumb")).transform==="matrix(1, 0, 0, 1, 20, 0)");
  assert.deepEqual(await loc(),before);
  if(mode==="reduce") assert.equal(await style(thumb,"transition-duration"),"0s");
  await page.locator("summary").focus();
  await page.keyboard.press("Enter");
  assert.ok(await page.locator("details").evaluate(el=>el.open));
  assert.equal(await style(".ig-tier > ul","animation-name"),mode==="reduce"?"none":"ig-account-ink");
  await page.locator("input").fill("visitor@example.invalid");
  assert.equal(await style(".ig-linear-account form","animation-name"),"none");
  if(mode==="reduce") {
    await page.locator("[role=status]").evaluate(el=>el.setAttribute("style","opacity:0;transform:translateY(-6px)"));
    assert.equal(await style("[role=status]","opacity"),"1");
    assert.equal(await style("[role=status]","transform"),"none");
  }
});
