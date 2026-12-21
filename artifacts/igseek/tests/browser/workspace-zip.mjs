// Build the shipped handlers first: node artifacts/api-server/build.mjs --vercel-only
// Then run: node --test artifacts/igseek/tests/browser/workspace-zip.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { makeFixture } from "./workspace-zip-api-fixture.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("../../", import.meta.url));
let vite, browser, origin;

before(async () => {
  vite = await createServer({ root, configFile: root+"vite.config.ts", logLevel:"error",
    server:{host:"127.0.0.1",port:0,strictPort:false,hmr:false} });
  await vite.listen();
  origin = "http://127.0.0.1:"+vite.httpServer.address().port;
  browser = await chromium.launch({executablePath:process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args:["--disable-dev-shm-usage","--disable-gpu","--disable-background-networking","--disable-component-update",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]});
});
after(async () => { await browser?.close(); await vite?.close(); });

const platforms = [
  ["desktop",{viewport:{width:1280,height:800}}],
  ["Android Chrome",{viewport:{width:390,height:844},hasTouch:true,isMobile:true,
    userAgent:"Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36"}],
  ["IGseek APK without ZIP bridge",{viewport:{width:390,height:844},hasTouch:true,isMobile:true,
    userAgent:"Mozilla/5.0 (Linux; Android 13) Chrome/145.0.0.0 Mobile Safari/537.36 IGseekAndroidApp",apkCase:"old"}],
  ["IGseek APK with ZIP bridge",{viewport:{width:390,height:844},hasTouch:true,isMobile:true,
    userAgent:"Mozilla/5.0 (Linux; Android 13) Chrome/145.0.0.0 Mobile Safari/537.36 IGseekAndroidApp",apkCase:"new"}],
];
for (const [platform,{apkCase,...options}] of platforms) test(platform + " ordinary Chat produces an explicit byte-exact ZIP download", async t => {
  const zip = await makeFixture(t);
  const context = await browser.newContext({...options,locale:"en-US",reducedMotion:"reduce",serviceWorkers:"block"});
  t.after(() => context.close());
  await context.addInitScript(uid => {
    localStorage.setItem("igseek:local_user", JSON.stringify({uid,email:"zip@example.invalid",displayName:"ZIP fixture",token:"local_zip_fixture"}));
    localStorage.setItem("igseek:clean_slate_v6","1");
    localStorage.setItem("igseek:has_logged_in","1");
    localStorage.setItem("igseek:lang","en");
  },zip.owner);
  if (apkCase === "new") await context.addInitScript(() => {
    const port = new EventTarget();
    window.zipTestBridgeCalls = [];
    port.postMessage = raw => {
      const call = JSON.parse(raw);
      window.zipTestBridgeCalls.push(call);
      const send = status => queueMicrotask(() => port.dispatchEvent(new MessageEvent("message", {
        data: JSON.stringify({ id: call.id, status }),
      })));
      if (call.action === "start") send("ready");
      else if (call.action === "chunk") send("awaiting-user");
      window.zipTestConfirmWrite = () => send("saved");
    };
    window.IGseekSaveZip = port;
  });
  const page = await context.newPage();
  const chats = [], pageErrors = [], downloads = [];
  page.on("pageerror", e => pageErrors.push(e.message));
  page.on("download", d => downloads.push(d.suggestedFilename()));
  t.after(() => assert.deepEqual(pageErrors, []));
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort("blockedbyclient");
    if (url.pathname === "/api/chat") {
      const body = route.request().postDataJSON();
      chats.push(body);
      const response = await zip.send({body});
      return route.fulfill({ contentType:"text/event-stream",body:response.text });
    }
    if (url.pathname.startsWith("/api/")) return route.fulfill({
      json:{ok:true,data:{},items:[],files:[],messages:[],projects:[]},
    });
    return route.continue();
  });
  await page.goto(origin+"/app?tab=chat",{waitUntil:"domcontentloaded",timeout:90_000});
  const composer = page.getByRole("textbox",{name:"Message text",exact:true});
  await composer.waitFor({timeout:90_000});
  await composer.fill("Attach the ZIP from the Chat terminal.");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  const card = page.getByTestId("workspace-zip-card");
  await card.waitFor({timeout:40_000});
  assert.equal(chats.length,1);
  assert.equal(chats[0].workspace ?? "chat","chat"); // the shipped default is ordinary Chat
  assert.match(await card.innerText(),/Проект Ёж 你好\.zip/);
  if (apkCase === "old") {
    assert.equal(await card.getByRole("button").count(),0);
    assert.match(await card.innerText(),/This APK cannot save ZIP files/);
    assert.deepEqual(downloads,[]);
    return;
  }
  if (apkCase === "new") {
    const button = card.getByRole("button",{name:"Download ZIP",exact:true});
    await button.click();
    await page.waitForFunction(() => window.zipTestBridgeCalls.some(call => call.action === "chunk"));
    const calls = await page.evaluate(() => window.zipTestBridgeCalls);
    assert.equal(calls[0].filename,zip.file);
    assert.deepEqual(Buffer.concat(calls.slice(1).map(call => Buffer.from(call.data,"base64"))),zip.bytes);
    assert.equal(await button.isDisabled(),true,"waits for Android's actual write result");
    assert.equal(await card.getByText("ZIP saved.",{exact:true}).count(),0);
    await page.evaluate(() => window.zipTestConfirmWrite());
    await card.getByText("ZIP saved.",{exact:true}).waitFor();
    assert.equal(await button.isEnabled(),true);
    assert.deepEqual(downloads,[],"no unsupported WebView blob download");
    return;
  }
  assert.equal(await card.getByRole("button").count(),1,"not an auto-saved plaintext Library item");
  assert.deepEqual(downloads,[],"never downloads automatically");
  const started = page.waitForEvent("download");
  await card.getByRole("button",{name:"Download ZIP",exact:true}).click();
  const download = await started;
  assert.equal(download.suggestedFilename(),zip.file);
  const output = [];
  for await (const chunk of await download.createReadStream()) output.push(chunk);
  assert.deepEqual(Buffer.concat(output),zip.bytes);
  const opaque = zip.bytes.toString("base64");
  assert.equal((await page.locator("body").innerText()).includes(opaque),false);
  assert.equal(await page.evaluate(data=>JSON.stringify(localStorage).includes(data),opaque),false);
});
