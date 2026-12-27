// From artifacts/igseek: build, then node --test tests/browser/linear-public-account.mjs.
// Tests the compiled candidate with a disposable signed-out context; never calls a real account/model.
import assert from "node:assert/strict";
import {before, after, test} from "node:test";
import {fileURLToPath} from "node:url";
import {preview} from "vite";
import {chromium} from "playwright-core";

let server, browser, origin;
before(async () => {
  server = await preview({root:fileURLToPath(new URL("../../", import.meta.url)),configFile:false,logLevel:"error",
    build:{outDir:process.env.IGSEEK_TEST_DIST || "dist/public"},preview:{host:"127.0.0.1",port:0}});
  origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args:["--disable-gpu","--disable-dev-shm-usage","--disable-background-networking"]});
});
after(async () => {await browser?.close(); await server?.close();});

async function setup(t,width,theme) {
  const c = await browser.newContext({viewport:{width,height:800},reducedMotion:"reduce",serviceWorkers:"block",locale:"en-US"});
  t.after(() => c.close());
  await c.route("**/*",r => {
    const u = new URL(r.request().url());
    if (u.origin !== origin || u.pathname.startsWith("/api/")) return r.abort();
    return r.continue();
  });
  await c.addInitScript(choice => {
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:lang","en");
    localStorage.setItem("igseek:theme",choice);
  },theme);
  const p = await c.newPage(); p.setDefaultTimeout(6500);
  const errors = []; p.on("pageerror", e => errors.push(e.message));
  return {p,errors};
}
for(const width of [360,390,768,1440]) for(const theme of ["light","dark"]) test(`public account ${width}px, ${theme}`,async t => {
  const {p,errors} = await setup(t,width,theme);
  await p.goto(origin+"/login"); const card=p.locator(".ig-linear-account"); await card.waitFor();
  await p.waitForFunction(choice=>document.documentElement.classList.contains(choice),theme);
  assert.equal(await card.getByRole("heading",{level:1}).innerText(),"Sign in");
  assert.ok(await card.locator(".ig-account-mark").evaluate(el=>getComputedStyle(el).maskImage!=="none"));
  assert.equal(await card.evaluate(el=>getComputedStyle(el).borderTopLeftRadius),"18px");
  const email=card.getByRole("button",{name:"Sign in with email",exact:true});
  assert.equal(await email.evaluate(el=>getComputedStyle(el).borderTopLeftRadius),"12px");
  const edge=await email.evaluate(el=>{const s=getComputedStyle(el);return [s.borderTopWidth,s.borderTopStyle,s.borderTopColor]});
  assert.equal(edge[0],"1px"); assert.equal(edge[1],"solid"); assert.notEqual(edge[2],"rgba(0, 0, 0, 0)");
  await email.focus(); await p.keyboard.press("Enter");
  await card.getByLabel("Email",{exact:true}).fill("visitor@example.invalid");
  const pass=card.getByLabel("Password",{exact:true}); await pass.fill("fixture-not-a-credential");
  await card.getByRole("button",{name:"Show password",exact:true}).click();
  assert.equal(await pass.getAttribute("type"),"text");
  await card.getByRole("button",{name:"Forgot password?",exact:true}).click();
  assert.equal(await pass.count(),0); await card.getByRole("button",{name:"Reset password",exact:true}).waitFor();
  await card.getByRole("button",{name:"Register",exact:true}).click();
  await card.getByLabel("Confirm password",{exact:true}).waitFor();
  assert.equal(await card.getByRole("checkbox").count(),2);
  assert.equal(await card.getByRole("checkbox").first().isChecked(),false);
  assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(width===360) {
    await p.addStyleTag({content:":root{font-size:200%!important}"});
    assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await p.getByRole("button",{name:"Register",exact:true}).focus(); await p.keyboard.press("Tab");
    assert.ok(await card.evaluate(el=>el.contains(document.activeElement)));
  }
  assert.deepEqual(errors,[]);
});
test("guest About links, topics and navigation",async t=>{
  const {p,errors}=await setup(t,390,"dark"); await p.goto(origin);
  await p.getByRole("button", {name:"Chat demo",exact:true}).click();
  await p.locator(".hero-preview__body").waitFor();
  await p.locator("form textarea").fill("draft kept locally");
  const model=p.locator(".seek-model"); if(await model.isVisible())await model.click(); else {
    await p.getByRole("button",{name:"Menu",exact:true}).first().click();
    await p.getByRole("button",{name:"About IGseek",exact:true}).click();
  }
  await p.locator(".ig-public-details").waitFor();
  const topics=p.getByRole("group",{name:"About IGseek",exact:true});
  for(const name of ["Agents","Engine","Wave","Models"]){await topics.getByRole("button",{name,exact:true}).click();
    assert.equal(await topics.getByRole("button",{name,exact:true}).getAttribute("aria-pressed"),"true");
    assert.ok(await p.locator(".ig-public-rows li").count()>=3);}
  const credit=p.locator(".ig-public-credit"); await credit.scrollIntoViewIfNeeded();
  assert.ok(await credit.getByRole("link",{name:/Goop.so.*Jordy/}).isVisible());
  assert.equal(await credit.getByRole("link",{name:"CC BY 4.0"}).getAttribute("href"),"https://creativecommons.org/licenses/by/4.0/");
  await p.getByRole("button",{name:"Back",exact:true}).first().click();
  assert.equal(await p.locator(".seek-input-area, form.seek-compose, [data-workspace-menu]").count(),0);
  await p.getByRole("button", {name:"Chat demo",exact:true}).click();
  await p.locator(".hero-preview__body").waitFor();
  assert.equal(await p.locator("form textarea").inputValue(),"draft kept locally");
  assert.deepEqual(errors,[]);
});
test("invalid recovery, signed-out tools and provider bridge remain real gates",async t=>{
  const {p,errors}=await setup(t,360,"light"); await p.goto(origin+"/reset-password");
  await p.getByRole("alert").waitFor(); assert.equal(await p.getByLabel("Password",{exact:true}).count(),0);
  await p.getByRole("link",{name:"Sign in",exact:true}).click(); await p.locator(".ig-account-intro").waitFor();
  for(const tab of ["assistant","chat","engine","wave"]) { await p.goto(origin+"/app?tab="+tab);
    await p.getByRole("button",{name:"Sign in with email",exact:true}).waitFor();}
  await p.goto(origin+"/login?mobile_auth=1&state=design-qa&lang=en"); await p.getByRole("button",{name:"Continue with Google",exact:true}).waitFor();
  // Do not open a real provider, register an account, change a password, or send messages here.
  assert.deepEqual(errors,[]);
});
