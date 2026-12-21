// Integration test. Requires installed project dependencies, PostgreSQL's initdb and
// pg_ctl on PATH (or IGSEEK_TEST_PG_BIN), and optional test tools playwright, pngjs, jsqr.
// Run as a non-root user: node --test artifacts/igseek/tests/browser/device-connector.mjs
// Set IGSEEK_TEST_CHROMIUM when using an already installed Chromium. No cloud DB or
// provider account is used. An authenticated loopback listener and a fresh DB are created for this run.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { createServer as tcpServer } from "node:net";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer } from "vite";
import pg from "pg";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const jsQR = require("jsqr"), { PNG } = require("pngjs");
const exec = promisify(execFile);
const root = fileURLToPath(new URL("../../", import.meta.url));
const now = Math.floor(Date.now()/1000);
const b64 = v => Buffer.from(JSON.stringify(v)).toString("base64url");
const testToken = uid => b64({ alg: "none", typ: "JWT" }) + "." + b64({ sub: uid, user_id: uid, iat: now, exp: now + 3600, auth_time: now }) + ".local-fixture";
const accounts = new Map(["fixture_mobile", "fixture_desktop", "fixture_other"].map(uid => [testToken(uid),uid]));
const otherToken = testToken("fixture_other");
// Cases run sequentially but use independent owners and independent production rate limits.
let uid, token;
const endpoint = "/api/device-connector";
let temp, data, pool, pgRunning = false, vite, browser, origin, connector;
const pgCmd = cmd => process.env.IGSEEK_TEST_PG_BIN ? join(process.env.IGSEEK_TEST_PG_BIN, cmd) : cmd;
const take = r => r.data ?? r;
async function api(auth, action, params = {}, device = false) {
  const response = await fetch(origin + endpoint, { method: "POST",
    headers: { "content-type": "application/json", ...(device ? { "X-IGseek-Device-Token": auth } : { Authorization: "Bearer " + auth }) },
    body: JSON.stringify({ action, ...params }) });
  return { status: response.status, body: take(await response.json()) };
}
async function ok(...args) {
  const res = await api(...args);
  assert.ok(res.status >= 200 && res.status < 300, args[1] + " failed with " + res.status);
  return res.body;
}
async function until(label, f, timeout = 20_000, interval = 160) {
  const deadline = Date.now() + timeout;
  do { const value = await f(); if (value) return value; await sleep(interval); } while (Date.now() < deadline);
  throw Error("Timed out: " + label);
}
async function waitAvailability(deviceId, online) {
  return until(online ? "receiver polled recently" : "receiver presence expired", async () =>
    (await ok(token,"device_list")).devices.find(d => d.id === deviceId)?.online === online, 18_000, 850);
}
async function state(deviceId, id, status) {
  return until("stored state: " + status, async () => {
    const { rows } = await pool.query("SELECT status,detail FROM igseek_connector_tasks WHERE id=$1 AND device_id=$2", [id, deviceId]);
    const task = rows[0];
    return task?.status === status && task;
  });
}
before(async () => {
  temp = await mkdtemp(join(tmpdir(), "igseek-connector-"));
  data = join(temp, "data");
  const password = randomBytes(32).toString("base64url"), pwfile = join(temp,"bootstrap-secret");
  await writeFile(pwfile,password,{mode:0o600});
  await exec(pgCmd("initdb"), ["-D", data, "-U", "igseek_test", "--auth=scram-sha-256", "--pwfile=" + pwfile, "--no-locale", "-E", "UTF8"]);
  await rm(pwfile);
  const probe = tcpServer();
  await new Promise((ok,fail) => { probe.once("error",fail); probe.listen(0,"127.0.0.1",ok); });
  const port = probe.address().port;
  await new Promise((ok,fail) => probe.close(e => e ? fail(e) : ok()));
  await exec(pgCmd("pg_ctl"), ["-D", data, "-l", join(temp, "postgres.log"), "-o", "-h 127.0.0.1 -p " + port + " -k ''", "-w", "start"])
    .catch(async e => { throw new Error("Cannot start isolated PostgreSQL: " + await readFile(join(temp,"postgres.log"),"utf8"),{cause:e}); });
  pgRunning = true;
  pool = new pg.Pool({ host:"127.0.0.1", port, user:"igseek_test", password, database:"postgres", ssl:false, max:5 });
  await pool.query("SELECT 1");
  vite = await createServer({ root, configFile: root + "vite.config.ts", cacheDir: join(temp, "vite"),
    logLevel: "error", server: { host: "127.0.0.1", port: 0, strictPort: false, hmr: false },
    plugins: [{ name: "test-device-connector-handler", configureServer(server) {
      // The exact production Fetch handler processes real network requests. Only
      // external Firebase ID verification is replaced by local fixture identities.
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split("?")[0] !== endpoint) return next();
        try {
          const chunks = []; for await (const chunk of req) chunks.push(chunk);
          const request = new Request("http://127.0.0.1" + endpoint, { method: req.method,
            headers: new Headers(Object.entries(req.headers).filter(([,v]) => v !== undefined).map(([k,v]) => [k, String(v)])),
            body: req.method === "POST" ? Buffer.concat(chunks) : undefined });
          const response = await connector(request);
          res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
        } catch (e) { next(e); }
      });
    } }] });
  const { createDeviceConnectorHandler } = await vite.ssrLoadModule("/src/lib/device-connector-server.ts");
  connector = createDeviceConnectorHandler({ pool: () => pool, verifyOwner: async t => accounts.get(t) ?? null,
    codeSecret: () => "disposable-device-connector-test-secret-not-for-production" });
  await vite.listen(); origin = "http://127.0.0.1:" + vite.httpServer.address().port;
  browser = await chromium.launch({ executablePath: process.env.IGSEEK_TEST_CHROMIUM || undefined,
    args: ["--disable-dev-shm-usage","--disable-gpu","--disable-background-networking","--disable-component-update","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
}, { timeout: 120_000 });
after(async () => {
  try { await browser?.close(); } finally { try { await vite?.close(); } finally { try { await pool?.end(); } finally {
    if (pgRunning) await exec(pgCmd("pg_ctl"), ["-D", data, "-w", "-m", "fast", "stop"]);
    if (temp) await rm(temp, { recursive: true, force: true });
  } } }
});

async function session(t, mode) {
  const ctx = await browser.newContext({ ...(mode === "mobile" ? devices["Pixel 7"] : { viewport: { width: 1200, height: 900 } }),
    locale: "en-US", acceptDownloads: true, serviceWorkers: "block", reducedMotion: "reduce" });
  t.after(() => ctx.close());
  await ctx.addInitScript(({token, mode}) => {
    localStorage.setItem("igseek:clean_slate_v6","1"); localStorage.setItem("igseek:has_logged_in","1"); localStorage.setItem("igseek:lang","en");
    if (mode === "mobile") Object.defineProperty(window,"showSaveFilePicker",{ value:undefined, configurable:true });
    if (mode === "desktop") Object.defineProperty(window,"showSaveFilePicker",{ configurable:true, value:async ({suggestedName}) => {
      if (!navigator.userActivation.isActive) throw new DOMException("A user gesture is required", "NotAllowedError");
      // Chromium's native dialog cannot be selected in headless mode. The chooser
      // alone is adapted; write/close use a real browser file handle in isolated OPFS.
      const dir = await navigator.storage.getDirectory();
      return dir.getFileHandle(suggestedName, { create: true });
    } });
  }, {token,mode});
  await ctx.route("**/*",route => {
    const u = new URL(route.request().url());
    // The test uses the app's normal Firebase SDK state observer, backed only by
    // loopback synthetic credentials. These requests never leave the browser.
    if (u.hostname === "identitytoolkit.googleapis.com") {
      const headers = { "access-control-allow-origin":origin, "access-control-allow-methods":"POST,GET,OPTIONS", "access-control-allow-headers":route.request().headers()["access-control-request-headers"] || "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status:204, headers });
      const who = { localId:uid, email:"connector@example.invalid", displayName:"Fixture", emailVerified:true, providerUserInfo:[{ providerId:"password", rawId:"connector@example.invalid", email:"connector@example.invalid" }] };
      if (u.pathname.endsWith("accounts:signInWithPassword")) return route.fulfill({ headers, json:{ ...who, idToken:token, refreshToken:"fixture_refresh", expiresIn:"3600", registered:true } });
      if (u.pathname.endsWith("accounts:lookup")) return route.fulfill({ headers, json:{ users:[who] } });
      if (u.pathname.endsWith("/recaptchaConfig")) return route.fulfill({ headers, json:{ recaptchaEnforcementState:[] } });
      return route.fulfill({ status:400, headers, json:{ error:{ message:"UNSUPPORTED_TEST_PROVIDER_OPERATION" } } });
    }
    if (u.origin !== origin) return route.abort("blockedbyclient");
    if (u.pathname === "/__connector_test_login") return route.fulfill({contentType:"text/html", body:"<!doctype html><title>Local test sign-in</title>"});
    if (u.pathname.startsWith("/api/") && u.pathname !== endpoint)
      return route.fulfill({ json:{ ok:true, data:{}, items:[], files:[], projects:[] } });
    return route.continue();
  });
  const p = await ctx.newPage(); p.setDefaultTimeout(22_000);
  await p.goto(origin + "/__connector_test_login");
  await p.evaluate(async () => { const m = await import("/src/lib/firebase.ts");
    await m.signInWithEmailAndPassword(m.auth, "connector@example.invalid", "synthetic-only"); });
  return p;
}
const tid = (p,id) => p.getByTestId(id);
async function openConnector(p) {
  await p.getByRole("button", { name: /^(Open Assistant menu|Открыть меню ассистента)$/ }).click();
  const menu = p.getByRole("dialog", { name: /^(Assistant menu|Меню ассистента)$/ });
  await menu.getByTestId("connector-open").click();
}
async function go(p, hash = "") {
  await p.goto(origin + "/app?tab=assistant" + hash, { waitUntil: "domcontentloaded", timeout: 90_000 });
}
async function qrValue(p) {
  const el = tid(p, "device-pair-qr"); await el.waitFor();
  return until("QR has readable source pixels", async () => {
    const {width,height,data} = PNG.sync.read(await el.screenshot());
    return jsQR(new Uint8ClampedArray(data), width, height)?.data;
  });
}
async function responseOn(p, action, click, expectedStatus = null) {
  const wait = p.waitForResponse(r => r.url() === origin + endpoint && r.request().postDataJSON()?.action === action);
  await click(); const r = await wait;
  if (expectedStatus === null) assert.ok(r.ok(), action + " returned " + r.status());
  else assert.equal(r.status(), expectedStatus, action + " returned " + r.status());
  return take(await r.json());
}
async function startPair(p, label) {
  await go(p);
  await openConnector(p);
  await tid(p,"connector-local").click();
  await tid(p,"device-name").fill(label);
  const started = await responseOn(p,"pair_start", () => tid(p,"device-pair-start").click());
  const code = (await tid(p,"device-pair-code").innerText()).trim();
  assert.match(code, /^\d{8}$/); assert.equal(code, started.code);
  return { ...started, code };
}
async function queue(owner, receiver, deviceId, filename, content) {
  await tid(owner,"connector-devices").selectOption(deviceId);
  await tid(owner,"connector-filename").fill(filename);
  await tid(owner,"connector-text").fill(content);
  await tid(owner,"connector-send").click();
  const prior = await pool.query("SELECT count(*)::int AS n FROM igseek_connector_tasks WHERE device_id=$1 AND filename=$2",[deviceId,filename]);
  assert.equal(prior.rows[0].n,0,"preview alone may not queue a fresh file");
  await waitAvailability(deviceId,true);
  const { task } = await responseOn(owner,"task_create", () => tid(owner,"connector-send-confirm").click());
  assert.equal(task.status,"queued");
  if (receiver) {
    await tid(receiver,"device-task-preview").waitFor();
    assert.equal(await tid(receiver,"device-task-preview").textContent(), content);
    await state(deviceId,task.id,"awaiting_confirmation");
  }
  return task.id;
}
for (const mode of ["mobile","desktop"]) test(mode + " pairs from separate account context, previews, stores exact UTF-8 bytes only after approval and revokes", {timeout:180_000}, async t => {
  uid = "fixture_" + mode; token = testToken(uid);
  const receiver = await session(t, mode), owner = await session(t, "owner");
  const pair = await startPair(receiver, mode === "mobile" ? "My Android" : "My Linux PC");
  const decoded = new URL(await qrValue(receiver));
  assert.equal(decoded.origin,origin); assert.equal(decoded.pathname,"/app"); assert.equal(decoded.searchParams.get("tab"),"assistant");
  assert.equal(decoded.hash,"#device-pair=" + pair.code);
  assert.equal((await api(otherToken,"pair_confirm",{code:pair.code})).status,404);
  assert.equal((await ok(token,"device_list")).devices.some(d => d.id === pair.deviceId),false);

  if (mode === "mobile") {
    await go(owner, decoded.hash); await tid(owner,"connector-code").waitFor();
    assert.equal(await tid(owner,"connector-code").inputValue(),pair.code);
    assert.equal(new URL(owner.url()).hash,"","pairing fragment must be consumed");
  } else {
    await go(owner); await openConnector(owner);
    await tid(owner,"connector-code").fill(pair.code);
  }
  assert.equal((await ok(token,"device_list")).devices.length,0,"viewing the code must not enroll");
  const enrolled = await responseOn(owner,"pair_confirm",() => tid(owner,"connector-pair").click());
  assert.equal(enrolled.deviceId,pair.deviceId); await tid(receiver,"device-ready").waitFor();
  assert.equal((await api(token,"pair_confirm",{code:pair.code})).status,404);
  const filename = mode + "-заметка.md", content = "  Первая строка\n🛰️ München 漢字\n\nКонец.\n";
  const downloadEvents = [];
  receiver.on("download",d => downloadEvents.push(d));
  const taskId = await queue(owner,receiver,pair.deviceId,filename,content);
  assert.equal(downloadEvents.length,0,"no download before receiver approval");
  if (mode === "mobile") {
    const started = receiver.waitForEvent("download");
    await tid(receiver,"device-task-save").click();
    const download = await started;
    assert.equal(download.suggestedFilename(),filename);
    const out = join(temp,"received-mobile.md"); await download.saveAs(out);
    assert.deepEqual(await readFile(out),Buffer.from(content,"utf8"));
    await tid(receiver,"device-task-user-confirm").waitFor();
    await state(pair.deviceId,taskId,"awaiting_confirmation");
    await tid(receiver,"device-task-user-confirm").click();
    assert.equal((await state(pair.deviceId,taskId,"saved")).detail,"user_confirmed");
  } else {
    async function fileBytes() { return receiver.evaluate(async name => {
      const dir = await navigator.storage.getDirectory();
      try { return Array.from(new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer())); }
      catch (e) { if (e.name === "NotFoundError") return null; throw e; }
    },filename); }
    assert.equal(await fileBytes(),null,"unapproved task cannot write a file");
    await tid(receiver,"device-task-save").click();
    assert.equal((await state(pair.deviceId,taskId,"saved")).detail,"system_write");
    assert.deepEqual(Buffer.from(await fileBytes()), Buffer.from(content,"utf8"));
  }
  await tid(receiver,"device-task-preview").waitFor({state:"detached"});
  await tid(owner,"connector-refresh").click();
  const history = tid(owner,"connector-tasks");
  await history.getByText(mode === "mobile" ? /confirmed the download|подтвердили скачивание/i : /saved on the device|файл записан на устройстве/i).first().waitFor();
  assert.equal((await api(pair.deviceToken,"task_progress",{taskId,status:"cancelled"},true)).status,409);
  const denied = await queue(owner,receiver,pair.deviceId,mode+"-declined.txt","Do not write");
  const previousDownloads = downloadEvents.length;
  await tid(receiver,"device-task-decline").click(); await state(pair.deviceId,denied,"cancelled");
  assert.equal(downloadEvents.length,previousDownloads);
  await tid(receiver,"device-task-preview").waitFor({state:"detached"});
  await tid(owner,"connector-refresh").click();
  if (mode === "mobile") {
    const missing = await queue(owner,receiver,pair.deviceId,"unconfirmed.txt","Download is not a receipt");
    const downloading = receiver.waitForEvent("download");
    await tid(receiver,"device-task-save").click(); await downloading;
    await tid(receiver,"device-task-user-cancel").click();
    await state(pair.deviceId,missing,"error");
  }
  // Closing the actual browser receiver lets its presence lapse. Sender must get
  // a definitive error without an API-created task or a receiver-side action.
  await receiver.close();
  await waitAvailability(pair.deviceId,false);
  const offlineName = mode+"-offline.txt";
  await tid(owner,"connector-devices").selectOption(pair.deviceId);
  await tid(owner,"connector-filename").fill(offlineName);
  await tid(owner,"connector-text").fill("No receiver");
  await tid(owner,"connector-send").click();
  const refused = await responseOn(owner,"task_create",()=>tid(owner,"connector-send-confirm").click(),409);
  assert.equal(refused.code,"DEVICE_OFFLINE");
  const error = tid(owner,"connector-send-offline");
  await error.waitFor();
  assert.match(await error.textContent(), /unavailable|недоступно/i);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM igseek_connector_tasks WHERE device_id=$1 AND filename=$2",[pair.deviceId,offlineName])).rows[0].n,0);
  await owner.getByRole("button",{name:/^(Edit|Изменить)$/i}).click();
  await tid(owner,"connector-revoke").click(); await responseOn(owner,"device_revoke",()=>tid(owner,"connector-revoke-confirm").click());
  assert.equal((await api(pair.deviceToken,"task_next",{},true)).status,401);
  assert.equal((await ok(token,"device_list")).devices.some(d => d.id === pair.deviceId),false);
  assert.equal((await api(token,"task_create",{deviceId:pair.deviceId, filename:"none.txt",text:"no"})).status,404);
});
test("typed browser tasks require receiver consent, carry no file bytes or connector secrets", {timeout: 150_000}, async t => {
  uid = "fixture_browser_actions"; token = testToken(uid); accounts.set(token,uid);
  const receiver = await session(t, "mobile"), owner = await session(t, "owner");
  const pair = await startPair(receiver, "Typed Android browser");
  await go(owner); await openConnector(owner);
  await tid(owner,"connector-code").fill(pair.code);
  await responseOn(owner,"pair_confirm",()=>tid(owner,"connector-pair").click());
  await tid(receiver,"device-ready").waitFor();
  await tid(owner,"connector-devices").selectOption(pair.deviceId);

  let externalRequests = 0, targetHeaders;
  const target = "https://example.org/igseek-review-fixture";
  await receiver.context().route(target, async route => {
    externalRequests++;
    targetHeaders = await route.request().allHeaders();
    await route.fulfill({ contentType:"text/html", body:"<!doctype html><p>Local review fixture</p>" });
  });
  async function createTask(kind, prepare=async()=>{}) {
    await tid(owner,"connector-kind").selectOption(kind);
    await prepare();
    await tid(owner,"connector-send").click();
    const before = await ok(token,"task_list",{deviceId:pair.deviceId});
    assert.ok(!before.tasks.some(task=>task.kind===kind),"sender preview cannot queue a task");
    await waitAvailability(pair.deviceId,true);
    const { task } = await responseOn(owner,"task_create",()=>tid(owner,"connector-send-confirm").click());
    assert.equal(task.kind,kind); assert.equal(task.status,"queued");
    await state(pair.deviceId,task.id,"awaiting_confirmation");
    return task.id;
  }
  async function serverTask(id) {
    return (await ok(token,"task_list",{deviceId:pair.deviceId})).tasks.find(t=>t.id===id);
  }

  const open = await createTask("open_https_link",()=>tid(owner,"connector-url").fill(target));
  const link = tid(receiver,"device-task-open-link");
  await link.waitFor();
  assert.equal(externalRequests,0,"preview must not fetch target");
  await receiver.evaluate(()=>{
    const actual=window.open.bind(window); window.fixtureOpenCalls=[];
    window.open=(...args)=>{window.fixtureOpenCalls.push(args);return actual(...args);};
  });
  const tabOpened = receiver.context().waitForEvent("page");
  await link.click();
  const opened = await tabOpened;
  const offer = (await receiver.evaluate(()=>window.fixtureOpenCalls))[0];
  assert.deepEqual(offer.slice(0,2),[target,"_blank"]);
  assert.match(offer[2],/\bnoopener\b/);
  assert.match(offer[2],/\bnoreferrer\b/);
  await until("browser requested only the approved target",()=>externalRequests===1);
  assert.equal(targetHeaders.authorization,undefined);
  assert.equal(targetHeaders["x-igseek-device-token"],undefined);
  assert.equal(targetHeaders.referer,undefined);
  assert.equal((await state(pair.deviceId,open,"completed")).detail,"browser_open_requested");
  assert.equal((await serverTask(open)).result,undefined);
  await opened.close(); await receiver.bringToFront();
  await link.waitFor({state:"detached"});
  await tid(owner,"connector-refresh").click();

  const files = await createTask("choose_text_files");
  const selected = {name:"share-fixture.md",mimeType:"text/plain",buffer:Buffer.from("BYTES-MUST-STAY-LOCAL-843991 🌱")};
  const ignored = {name:"not-shared.txt",mimeType:"text/plain",buffer:Buffer.from("NOT-SHARED-843991")};
  const sent = [];
  receiver.on("request",r=>{if(r.url()===origin+endpoint) sent.push(r.postData()??"");});
  const input = tid(receiver,"device-task-choose-files");
  await input.waitFor({state:"attached"});
  assert.equal(await input.getAttribute("multiple"),"");
  await input.setInputFiles([selected,ignored]);
  const preview=tid(receiver,"device-task-chosen-files");
  await preview.waitFor();
  await preview.getByRole("checkbox",{name:/share-fixture\.md/}).check();
  await preview.getByRole("checkbox",{name:/not-shared\.txt/}).uncheck();
  assert.equal((await serverTask(files)).status,"awaiting_confirmation");
  assert.ok(sent.every(data=>!data.includes("BYTES-MUST-STAY-LOCAL-843991")&&!data.includes("NOT-SHARED-843991")));
  await tid(receiver,"device-task-share-files").click();
  assert.equal((await state(pair.deviceId,files,"completed")).detail,"user_shared");
  assert.deepEqual((await serverTask(files)).result,{files:[{name:selected.name,size:selected.buffer.length}]});
  assert.ok(sent.every(data=>!data.includes("BYTES-MUST-STAY-LOCAL-843991")&&!data.includes("NOT-SHARED-843991")&&!data.includes("not-shared.txt")));
});

test("terminal disk space is a parameter-free capability, and only its reviewed receipt reaches the owner", {timeout: 100_000}, async t => {
  uid = "fixture_terminal_disk"; token = testToken(uid); accounts.set(token,uid);
  const owner = await session(t, "owner");
  const pair = await ok(token,"pair_start",{name:"Disk-only terminal",platform:"linux",capabilities:["disk_space"]});
  await ok(token,"pair_confirm",{code:pair.code});
  await go(owner); await openConnector(owner);
  await tid(owner,"connector-devices").selectOption(pair.deviceId);
  const type = tid(owner,"connector-kind");
  const kinds = await type.locator("option").evaluateAll(opts=>opts.map(o=>o.value));
  assert.ok(kinds.includes("disk_space"));
  assert.ok(!kinds.includes("git_status")&&!kinds.includes("open_https_link"));
  await type.selectOption("disk_space");
  await tid(owner,"connector-send").click();
  assert.equal((await ok(token,"task_list",{deviceId:pair.deviceId})).tasks.length,0);
  assert.equal((await ok(pair.deviceToken,"task_next",{},true)).task,null);
  await waitAvailability(pair.deviceId,true);
  const { task }=await responseOn(owner,"task_create",()=>tid(owner,"connector-send-confirm").click());
  assert.equal(task.kind,"disk_space"); assert.equal(task.status,"queued");
  const pending=(await ok(pair.deviceToken,"task_next",{},true)).task;
  assert.deepEqual(Object.keys(pending).sort(),["expiresAt","id","kind","status"]);
  assert.equal(pending.kind,"disk_space");
  await ok(pair.deviceToken,"task_progress",{taskId:task.id,status:"awaiting_confirmation"},true);
  assert.equal((await ok(token,"task_list",{deviceId:pair.deviceId})).tasks[0].result,undefined);
  await ok(pair.deviceToken,"task_progress",{taskId:task.id,status:"completed",detail:"terminal_exit",result:{output:"Fixture filesystem 12G available\n"}},true);
  assert.equal((await ok(token,"task_list",{deviceId:pair.deviceId})).tasks[0].result.output,"Fixture filesystem 12G available\n");
  assert.equal((await ok(otherToken,"task_list",{})).tasks.length,0);

  // The receiver's most recent heartbeat can be fresh when sending, even if it
  // has just stopped. A short in-flight delivery must report failure rather
  // than wait for the next reconnection or falsely show this task as delivered.
  await tid(owner,"connector-refresh").click();
  await tid(owner,"connector-send").click();
  assert.equal((await ok(pair.deviceToken,"task_next",{},true)).task,null);
  const { task:raced }=await responseOn(owner,"task_create",()=>tid(owner,"connector-send-confirm").click());
  assert.equal(raced.kind,"disk_space");
  assert.ok(Date.parse(raced.claimExpiresAt) > Date.now());
  await tid(owner,"connector-tasks").getByText(/Not delivered|Не доставлено/i).waitFor();
  const expired=(await ok(token,"task_list",{deviceId:pair.deviceId})).tasks.find(x=>x.id===raced.id);
  assert.equal(expired.status,"expired");
  assert.equal(expired.deliveryError,"DEVICE_OFFLINE");
  assert.equal((await ok(pair.deviceToken,"task_next",{},true)).task,null,"a late reconnect must not get the expired task");
});

test("Windows pairs from the app with disk-space only and never executes the check in the browser", {timeout: 110_000}, async t => {
  uid = "fixture_windows_disk"; token = testToken(uid); accounts.set(token,uid);
  const setup = await session(t, "owner"), owner = await setup.context().newPage();
  const browserActions = [];
  setup.on("request", r => {
    if (new URL(r.url()).pathname === endpoint) browserActions.push(r.postDataJSON());
  });
  await go(setup);
  await openConnector(setup);
  await tid(setup,"connector-local").click();
  await tid(setup,"device-terminal-mode").selectOption("windows");
  await tid(setup,"device-windows-scope").waitFor();
  assert.equal(await setup.getByRole("checkbox").count(), 0, "Windows must not inherit Linux/Git capability checkboxes");
  await tid(setup,"device-name").fill("My Windows PC");
  const pair = await responseOn(setup,"pair_start", () => tid(setup,"device-pair-start").click());
  assert.deepEqual(browserActions.find(a => a.action === "pair_start"), {
    action:"pair_start", name:"My Windows PC", platform:"windows", capabilities:["disk_space"],
  });
  const pairingUrl = new URL(await qrValue(setup));
  assert.equal(pairingUrl.hash, "#device-pair=" + pair.code);
  assert.ok(!pairingUrl.href.includes(pair.deviceToken), "QR must not include the native credential");
  await go(owner, pairingUrl.hash);
  assert.equal((await ok(token,"device_list")).devices.some(d => d.id === pair.deviceId), false);
  await responseOn(owner,"pair_confirm", ()=>tid(owner,"connector-pair").click());
  await setup.bringToFront();
  await tid(setup,"device-terminal-ready").waitFor();
  const invocation = await tid(setup,"device-windows-invocation").textContent();
  assert.equal(invocation, ".\\IGseek-Connector-Windows-x64.exe --origin " + origin);
  assert.equal(await tid(setup,"device-terminal-secret").count(), 0);
  await tid(setup,"device-terminal-reveal").click();
  assert.equal(await tid(setup,"device-terminal-secret").inputValue(), pair.deviceToken);
  await tid(setup,"connector-send-mode").click();
  assert.equal(await tid(setup,"device-terminal-secret").count(), 0);
  await tid(setup,"connector-local").click();
  assert.equal(await tid(setup,"device-terminal-secret").count(), 0, "returning to Receive must not restore a revealed secret");
  assert.ok(!setup.url().includes(pair.deviceToken));
  const select = tid(owner,"connector-devices");
  await select.selectOption(pair.deviceId);
  assert.deepEqual(await tid(owner,"connector-kind").locator("option").evaluateAll(opts => opts.map(o => o.value)), ["disk_space"]);
  await tid(owner,"connector-send").click();
  assert.equal((await ok(token,"task_list",{deviceId:pair.deviceId})).tasks.length, 0);
  const refused = await responseOn(owner,"task_create",()=>tid(owner,"connector-send-confirm").click(),409);
  assert.equal(refused.code,"DEVICE_OFFLINE");
  assert.equal((await ok(token,"task_list",{deviceId:pair.deviceId})).tasks.length,0);
  await sleep(2800);
  assert.ok(browserActions.every(a => a.action !== "task_next" && a.action !== "task_progress"));
  assert.equal(await tid(setup,"device-ready").count(), 0);
});

test("same phone: one visible panel switches Send and Receive, keeps the real receiver live, and shows its receipt", {timeout: 110_000}, async t => {
  uid = "fixture_same_device"; token = testToken(uid); accounts.set(token,uid);
  const phone = await session(t, "mobile");
  const pair = await startPair(phone, "Receiver on this phone");
  await tid(phone,"connector-send-mode").click();
  await tid(phone,"connector-code").fill(pair.code);
  await responseOn(phone,"pair_confirm",()=>tid(phone,"connector-pair").click());
  await tid(phone,"connector-devices").selectOption(pair.deviceId);
  await tid(phone,"connector-kind").selectOption("choose_text_files");
  await tid(phone,"connector-send").click();
  await waitAvailability(pair.deviceId,true);
  assert.equal(await tid(phone,"device-task-choose-files").isVisible(),false);
  const { task } = await responseOn(phone,"task_create",()=>tid(phone,"connector-send-confirm").click());
  await state(pair.deviceId,task.id,"awaiting_confirmation");
  assert.equal(await tid(phone,"device-task-choose-files").isVisible(),false,"receiver must run but be hidden in Send");
  await tid(phone,"connector-local").click();
  const source = Buffer.from("The original bytes stay on this device.");
  await tid(phone,"device-task-choose-files").setInputFiles({name:"same-device.md",mimeType:"text/plain",buffer:source});
  await tid(phone,"device-task-chosen-files").getByRole("checkbox",{name:/same-device\.md/}).check();
  await responseOn(phone,"task_progress",()=>tid(phone,"device-task-share-files").click());
  assert.equal((await state(pair.deviceId,task.id,"completed")).detail,"user_shared");
  await tid(phone,"connector-send-mode").click();
  const receipt = tid(phone,"connector-file-result");
  await receipt.waitFor();
  assert.match(await receipt.textContent(), /same-device\.md/);
  assert.ok(!(await receipt.textContent()).includes(source.toString()));
  const saved = (await ok(token,"task_list",{deviceId:pair.deviceId})).tasks.find(t=>t.id===task.id);
  assert.deepEqual(saved.result,{files:[{name:"same-device.md",size:source.length}]});
  await phone.getByRole("dialog",{name:/^(Device connector|Коннектор устройств)$/}).getByRole("button",{name:"Close",exact:true}).click();
  await waitAvailability(pair.deviceId,false);
});

test("same Linux device: IGseek assistant UI sends a task to the local foreground connector and renders real disk result", { timeout: 125_000, skip: !process.env.IGSEEK_SAME_DEVICE_CLI || !process.env.IGSEEK_SAME_DEVICE_DRIVER }, async t => {
  const { spawn } = await import('node:child_process');
  const { once } = await import('node:events');
  uid = 'fixture_same_linux'; token = testToken(uid); accounts.set(token,uid);
  const setup = await session(t, 'owner');
  const owner = await setup.context().newPage();
  owner.setDefaultTimeout(22_000);
  await go(setup); await openConnector(setup); await tid(setup,'connector-local').click();
  await tid(setup,'device-terminal-mode').selectOption('terminal');
  await tid(setup,'device-name').fill('This Linux PC');
  const pair = await responseOn(setup,'pair_start',()=>tid(setup,'device-pair-start').click());
  await go(owner,'#device-pair=' + pair.code);
  await responseOn(owner,'pair_confirm',()=>tid(owner,'connector-pair').click());
  await tid(setup,'device-terminal-ready').waitFor(); await tid(setup,'device-terminal-reveal').click();
  const sameDeviceToken = await tid(setup,'device-terminal-secret').inputValue();
  assert.equal(sameDeviceToken, pair.deviceToken);
  await tid(owner,'connector-devices').selectOption(pair.deviceId);
  await tid(owner,'connector-kind').selectOption('disk_space');
  await tid(owner,'connector-send').click();
  const cli=spawn('python3',[process.env.IGSEEK_SAME_DEVICE_DRIVER, process.env.IGSEEK_SAME_DEVICE_CLI,origin],{stdio:['pipe','pipe','pipe']});
  t.after(()=>{if(cli.exitCode===null)cli.kill('SIGTERM');});
  let out='', err=''; cli.stdout.on('data',x=>{out+=x;}); cli.stderr.on('data',x=>{err+=x;});
  const done=once(cli,'close'); cli.stdin.write(JSON.stringify({token:sameDeviceToken})+'\n');
  await waitAvailability(pair.deviceId,true);
  const { task }=await responseOn(owner,'task_create',()=>tid(owner,'connector-send-confirm').click());
  await until('real local df output preview',()=>{
    if(cli.exitCode!==null) throw Error(err||'local cli exited');
    return out.includes('local-df-ready');
  },35_000);
  const before = (await ok(token,'task_list',{deviceId:pair.deviceId})).tasks.find(x=>x.id===task.id);
  assert.equal(before.status,'awaiting_confirmation'); assert.equal(before.result,undefined);
  cli.stdin.end('send\n');
  assert.equal((await done)[0],0,err);
  await tid(owner,'connector-refresh').click();
  const result = tid(owner,'connector-disk-output'); await result.waitFor();
  assert.match(await result.innerText(),/Filesystem/);
});

test("Docs iPhone installation button shows Safari steps without downloading a file", {timeout: 100_000}, async t => {
  uid = 'fixture_docs_iphone'; token = testToken(uid); accounts.set(token,uid);
  const page = await session(t,'mobile');
  await page.addInitScript(()=>localStorage.setItem('igseek:lang','ru'));
  await page.goto(origin+'/app?tab=docs',{ waitUntil:'domcontentloaded', timeout:90_000 });
  const button = tid(page,'docs-install-iphone');
  await button.waitFor();
  assert.match(await button.textContent(), /Скачать на iPhone/);
  const steps=page.locator('#docs-iphone-setup');
  assert.equal(await steps.isVisible(),false);
  let downloads=0; page.on('download',()=>{downloads++;});
  await button.click();
  assert.equal(await button.getAttribute('aria-expanded'),'true');
  assert.equal(await steps.isVisible(),true);
  assert.match(await steps.textContent(), /Safari.*Поделиться.*На экран.*Домой/);
  await button.click();
  assert.equal(await steps.isVisible(),false);
  assert.equal(downloads,0);
});
