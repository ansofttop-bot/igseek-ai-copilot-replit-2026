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

async function setup(t,width,theme,accent="default") {
  const c = await browser.newContext({viewport:{width,height:800},reducedMotion:"reduce",serviceWorkers:"block",locale:"en-US"});
  t.after(() => c.close());
  await c.route("**/*",r => {
    const u = new URL(r.request().url());
    if (u.origin !== origin || u.pathname.startsWith("/api/")) return r.abort();
    return r.continue();
  });
  await c.addInitScript(({choice,accent}) => {
    localStorage.setItem("igseek:clean_slate_v6","1");localStorage.setItem("igseek:lang","en");
    localStorage.setItem("igseek:theme",choice);localStorage.setItem("igseek:accent",accent);
  },{choice:theme,accent});
  const p = await c.newPage(); p.setDefaultTimeout(6500);
  const errors = []; p.on("pageerror", e => errors.push(e.message));
  return {p,errors};
}
for(const width of [360,390,768,1440]) for(const theme of ["light","dark"]) test(`public account ${width}px, ${theme}`,async t => {
  const {p,errors} = await setup(t,width,theme);
  await p.goto(origin+"/login"); const card=p.locator(".ig-public-auth-form"); await card.waitFor();
  await p.waitForFunction(choice=>document.documentElement.classList.contains(choice),theme);
  assert.equal(await card.getByRole("heading",{level:1}).innerText(),"Sign in to IGseek AI");
  if(theme==="dark") assert.equal(await p.locator(".ig-login-redesign").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(0, 0, 0)");
  assert.ok(await p.locator(".ig-auth-brand .ig-account-mark").evaluate(el=>getComputedStyle(el).maskImage!=="none"));
  assert.equal(await card.evaluate(el=>getComputedStyle(el).borderTopLeftRadius),"0px");
  assert.ok(await p.locator(".ig-auth-art img").evaluate(el=>el.complete&&el.naturalWidth>0));
  const google=card.getByRole("button",{name:"Continue with Google",exact:true});
  assert.ok(await google.evaluate(el=>parseFloat(getComputedStyle(el).borderTopLeftRadius)>=el.clientHeight/2));
  const email=card.getByLabel("Email address",{exact:true});
  const edge=await email.evaluate(el=>{const s=getComputedStyle(el);return [s.borderTopWidth,s.borderTopStyle,s.borderTopColor]});
  assert.equal(edge[0],"1px"); assert.equal(edge[1],"solid"); assert.notEqual(edge[2],"rgba(0, 0, 0, 0)");
  await email.fill("visitor@example.invalid");
  const pass=card.getByLabel("Password",{exact:true}); await pass.fill("fixture-not-a-credential");
  await card.getByRole("button",{name:"Show password",exact:true}).click();
  assert.equal(await pass.getAttribute("type"),"text");
  await card.getByRole("button",{name:"Forgot password?",exact:true}).click();
  assert.equal(await pass.count(),0); await card.getByRole("button",{name:"Reset password",exact:true}).waitFor();
  await card.getByRole("button",{name:"Back",exact:true}).click();
  await card.getByRole("button",{name:"Register",exact:true}).click();
  await card.getByLabel("Confirm password",{exact:true}).waitFor();
  assert.equal(await card.getByRole("checkbox").count(),2);
  assert.equal(await card.getByRole("checkbox").first().isChecked(),false);
  assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.ok(await p.locator("main.ig-login-redesign").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(width===360) {
    await p.addStyleTag({content:":root{font-size:200%!important}"});
    assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await p.getByRole("button",{name:"Sign in",exact:true}).focus(); await p.keyboard.press("Tab");
    assert.ok(await card.evaluate(el=>el.contains(document.activeElement)));
  }
  assert.deepEqual(errors,[]);
});
test("registration deep link validates confirmation and legal consent before accent onboarding",async t=>{
  const {p,errors}=await setup(t,390,"light");
  await p.goto(origin+"/login?mode=signup"); const card=p.locator(".ig-public-auth-form");
  await card.waitFor();
  assert.equal(await card.getByRole("heading",{level:1}).innerText(),"Register");
  await card.getByLabel("Email address",{exact:true}).fill("visitor@example.invalid");
  await card.getByLabel("Password",{exact:true}).fill("fixture-not-a-credential");
  const confirm=card.getByLabel("Confirm password",{exact:true});
  await confirm.fill("mismatch");
  assert.equal(await confirm.getAttribute("aria-invalid"),"true");
  await card.getByRole("button",{name:"Create account",exact:true}).click();
  await card.getByRole("alert").waitFor();
  await confirm.fill("fixture-not-a-credential");
  await card.getByRole("button",{name:"Create account",exact:true}).click();
  assert.match(await card.getByRole("alert").innerText(),/must accept/i);
  await card.getByRole("checkbox").first().check();
  await card.getByRole("checkbox").nth(1).check();
  await card.getByRole("button",{name:"Create account",exact:true}).click();
  await card.locator(".ig-accent-step").waitFor();
  assert.equal(await card.getAttribute("data-registration"),"accent");
  // No real Firebase account creation is attempted.
  await card.getByRole("button",{name:"Back",exact:true}).click();
  assert.equal(await card.getAttribute("data-registration"),"credentials");
  assert.deepEqual(errors,[]);
});
test("guest reference navigation and original About/demo",async t=>{
  const {p,errors}=await setup(t,390,"dark"); await p.goto(origin);
  const nav=p.getByRole("navigation",{name:"Main navigation"});
  for(const [name,heading] of [["Features","What IGseek AI can do"],["Products","Choose your plan"],["Overview","Interface overview"]]){
    await nav.getByRole("link",{name,exact:true}).click();
    await p.getByRole("heading",{name:heading,level:1}).waitFor();
    assert.equal(await nav.getByRole("link",{name,exact:true}).getAttribute("aria-current"),"page");
    assert.ok(await p.locator(".ig-fl-root").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await p.getByRole("button",{name:/^Chat reply/}).click();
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
  await p.getByRole("button",{name:/^Chat reply/}).click();
  await p.locator(".hero-preview__body").waitFor();
  assert.equal(await p.locator("form textarea").inputValue(),"draft kept locally");
  await p.getByRole("button",{name:"Close",exact:true}).click();
  await p.getByRole("link",{name:"IGseek AI",exact:true}).click();
  await p.getByRole("heading",{name:"From a question to a project.",level:1}).waitFor();
  assert.equal(await p.getByRole("link",{name:"Get started",exact:true}).getAttribute("href"),"/app");
  assert.deepEqual(errors,[]);
});
for(const width of [360,1440]) test(`confirmed public prices and neutral black canvas at ${width}px`, async t=>{
  const {p,errors}=await setup(t,width,"dark","blue");
  await p.goto(origin);const root=p.locator(".ig-fl-root");await root.waitFor();
  const nav=p.getByRole("navigation",{name:"Main navigation"});
  const black=()=>root.evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.equal(await black(),"rgb(0, 0, 0)");
  for(const name of ["Features","Products","Overview"]){
    await nav.getByRole("link",{name,exact:true}).click();
    assert.equal(await black(),"rgb(0, 0, 0)");
    if(name==="Products"){
      assert.deepEqual(await root.locator(".ig-fl-plan-price").allTextContents(),["0 ₽","100 ₽","400 ₽"]);
      assert.match(await root.locator(".ig-fl-plan-free").innerText(),/5 image generations/);
      assert.match(await root.locator(".ig-fl-plan-pro").innerText(),/4 studio requests\/hour/);
      assert.match(await root.locator(".ig-fl-plan-ultra").innerText(),/DeepSeek V4 Pro, Qwen 4 Max, GLM 5.4/);
    }
  }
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

for (const runtime of ["browser", "apk"]) test(`public Welcome scrolls to the footer on a short mobile screen: ${runtime}`, async t => {
  const ctx = await browser.newContext({viewport:{width:360,height:640}, isMobile:true, hasTouch:true,
    reducedMotion:"reduce", serviceWorkers:"block", locale:"en-US"});
  t.after(() => ctx.close());
  await ctx.route("**/*",r => {
    const u=new URL(r.request().url());
    return u.origin===origin && !u.pathname.startsWith("/api/") ? r.continue() : r.abort();
  });
  const p=await ctx.newPage();
  await p.goto(origin+"?runtime="+runtime);
  const root=p.locator(".ig-fl-root");
  await root.waitFor();
  const cdp=await ctx.newCDPSession(p);
  for (const page of ["home","features","products","overview"]) {
    if(page!=="home") await p.locator(`nav a[href="#${page}"]`).click();
    await p.waitForFunction(page=>document.querySelector(".ig-fl-root")?.getAttribute("data-page")===page,page);
    assert.ok(await root.evaluate(el=>el.clientHeight<=innerHeight+1 && el.scrollHeight>el.clientHeight),page);
    // A real emulated touch drag must move the public scroller, not the locked outer root.
    await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:170,y:540}]});
    for(const y of [500,450,400,350,300,250]) {
      await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:170,y}]});
    }
    await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await p.waitForFunction(()=>document.querySelector(".ig-fl-root").scrollTop>0);
    // Check that the last content is reachable and the viewport has no horizontal clipping.
    await root.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    assert.ok(await root.evaluate(el=>{
      const bottom=el.querySelector("footer").getBoundingClientRect().bottom;
      return bottom<=el.getBoundingClientRect().bottom+1 && el.scrollWidth<=el.clientWidth+1;
    }),page);
    await root.evaluate(el=>{el.scrollTop=0;});
  }
});
