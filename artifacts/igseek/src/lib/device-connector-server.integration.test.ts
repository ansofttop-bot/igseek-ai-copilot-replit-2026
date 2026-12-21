import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createDeviceConnectorHandler } from "./device-connector-server";
import { normalizeConnectorHttpsLink } from "./device-connector-link";
import { pilotSchema } from "./device-connector-v1.test-fixture";

// These tests never read the application's database settings. Use a disposable loopback cluster.
const port = Number(process.env.IGSEEK_CONNECTOR_TEST_PORT);
const password = process.env.IGSEEK_CONNECTOR_TEST_PASSWORD;
const pool = password && Number.isInteger(port) && port >= 49152 && port <= 65535
  ? new Pool({ host: "127.0.0.1", port, password, user: "igseek_fixture", database: "postgres" }) : null;
const handle = createDeviceConnectorHandler({
  pool: () => { if (!pool) throw new Error("Local disposable PostgreSQL fixture required"); return pool; },
  codeSecret: () => "local test key - never production",
  verifyOwner: async token => /^test-[a-z][-a-z0-9]*$/.test(token) ? token : null,
});
const legacyOwner = "test-pilot";
const legacyDevice = randomUUID();
const legacyTask = randomUUID();
const legacyReceipt = randomUUID();
const legacyToken = randomBytes(32).toString("base64url");
before(async () => {
  if (!pool) return;
  await pool.query(pilotSchema);
  await pool.query(`
    INSERT INTO igseek_connector_devices(id,owner_id,name,platform,token_hash,pair_expires_at,paired_at,token_expires_at)
    VALUES($1,$2,'Pre-upgrade browser','browser',$3,now()+interval '10 min',now(),now()+interval '12 hours')`,
    [legacyDevice, legacyOwner, createHash("sha256").update(legacyToken).digest("hex")]);
  await pool.query(`
    INSERT INTO igseek_connector_tasks(id,owner_id,device_id,filename,status,detail,text_data,expires_at,finished_at)
    VALUES($1,$2,$3,'old.md','queued',NULL,'old bytes',now()+interval '10 min',NULL),
      ($4,$2,$3,'prior.txt','saved','system_write',NULL,now()+interval '10 min',now())`,
    [legacyTask, legacyOwner, legacyDevice, legacyReceipt]);
});
after(async () => { await pool?.end(); });

type Payload = { action: string; [key: string]: unknown };
async function call(data: Payload, identity = "test-alpha", device = false, extra?: Record<string, string>) {
  const request = new Request("https://test.invalid/api/device-connector", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(device ? { "x-igseek-device-token": identity } : { authorization: `Bearer ${identity}` }),
      ...extra,
    },
    body: JSON.stringify(data),
  });
  const reply = await handle(request);
  assert.equal(reply.headers.get("cache-control"), "no-store");
  return { status: reply.status, data: await reply.json() };
}

test("isolated PG: single-use pairing, cross-account isolation, scoped offers and recorded saves", { skip: !pool }, async () => {
  const a = await call({ action: "pair_start", name: "Linux test", platform: "linux" });
  assert.equal(a.status, 200);
  assert.match(a.data.code, /^\d{8}$/);
  assert.match(a.data.deviceToken, /^[\w-]{43}$/);
  const aId: string = a.data.deviceId, aToken: string = a.data.deviceToken;
  const stored = await pool!.query("SELECT code_hash,token_hash FROM igseek_connector_devices WHERE id=$1", [aId]);
  assert.match(stored.rows[0].code_hash, /^[\da-f]{64}$/);
  assert.match(stored.rows[0].token_hash, /^[\da-f]{64}$/);
  assert.notEqual(stored.rows[0].token_hash, aToken);
  assert.deepEqual((await call({ action: "pair_status" }, aToken, true)).data, { state: "pending", deviceId: aId });
  assert.equal((await call({ action: "task_next" }, aToken, true)).status, 403);
  assert.equal((await call({ action: "pair_confirm", code: a.data.code }, "test-alien")).status, 404);
  const claims = await Promise.all([
    call({ action: "pair_confirm", code: a.data.code }), call({ action: "pair_confirm", code: a.data.code }),
  ]);
  assert.deepEqual(claims.map(r => r.status).sort(), [200, 404]);
  assert.equal((await pool!.query("SELECT code_hash FROM igseek_connector_devices WHERE id=$1", [aId])).rows[0].code_hash, null);
  const devices = await call({ action: "device_list" });
  assert.equal(devices.data.devices[0].id, aId);
  assert.deepEqual((await call({ action: "device_list" }, "test-alien")).data.devices, []);
  const content = "Привет 📱\n\uFEFFстрока\r\n";
  const request = { action: "task_create", deviceId: aId, filename: "note.md", text: content };
  assert.equal((await call(request, "test-alien")).status, 404);
  for (const filename of ["../wrong.txt", "C:\\wrong.txt", "evil.sh", "CON.txt", "http://example.test/a.txt"]) {
    assert.equal((await call({ ...request, filename })).status, 400);
  }
  assert.equal((await call({ ...request, text: "📱".repeat(24577) })).status, 400);
  assert.equal((await call({ ...request, text: "a\0b" })).status, 400);
  assert.equal((await call({ ...request, url: "https://forbidden.invalid" })).status, 400);
  const [created, concurrent] = (
    await Promise.all([call(request), call(request)])
  ).sort((x, y) => x.status - y.status);
  assert.equal(created.status, 200);
  assert.equal(concurrent.status, 409);
  assert.equal(created.data.task.status, "queued");
  assert.equal(created.data.task.text, undefined);
  const taskId: string = created.data.task.id;
  const progress = (status: string, detail?: string, token = aToken) =>
    call({ action: "task_progress", taskId, status, ...(detail ? { detail } : {}) }, token, true);
  assert.equal((await progress("awaiting_confirmation")).status, 409);
  const b = await call({ action: "pair_start", name: "Browser test", platform: "browser" });
  assert.equal((await call({ action: "pair_confirm", code: b.data.code })).status, 200);
  assert.deepEqual((await call({ action: "task_next" }, b.data.deviceToken, true)).data, { task: null });
  assert.equal((await progress("awaiting_confirmation", undefined, b.data.deviceToken)).status, 404);
  const offered = (await call({ action: "task_next" }, aToken, true)).data.task;
  assert.equal(offered.id, taskId);
  assert.equal(offered.text, content);
  assert.equal((await progress("saved", "system_write")).status, 409);
  assert.equal((await progress("awaiting_confirmation")).status, 200);
  assert.equal((await progress("saved", "bogus")).status, 400);
  assert.equal((await progress("saved")).status, 400);
  assert.equal((await progress("saved", "system_write")).status, 200);
  assert.equal((await progress("saved", "system_write")).status, 200);
  assert.equal((await progress("cancelled")).status, 409);
  assert.equal((await pool!.query("SELECT text_data FROM igseek_connector_tasks WHERE id=$1", [taskId])).rows[0].text_data, null);
  assert.deepEqual((await call({ action: "task_next" }, aToken, true)).data, { task: null });
  const receipt = (await call({ action: "task_list", deviceId: aId })).data.tasks[0];
  assert.equal(receipt.detail, "system_write");
  assert.equal(receipt.text, undefined);
  assert.equal((await call({ action: "task_list", deviceId: aId }, "test-alien")).status, 404);

  const queued = (await call(request)).data.task;
  assert.equal((await call({ action: "device_revoke", deviceId: aId }, "test-alien")).status, 404);
  assert.equal((await call({ action: "device_revoke", deviceId: aId })).status, 200);
  assert.equal((await call({ action: "task_next" }, aToken, true)).status, 401);
  assert.deepEqual((await pool!.query("SELECT status,text_data FROM igseek_connector_tasks WHERE id=$1", [queued.id])).rows[0],
    { status: "revoked", text_data: null });
  const bTask = await call({ ...request, deviceId: b.data.deviceId });
  await pool!.query("UPDATE igseek_connector_devices SET token_expires_at=now()-interval '1 second' WHERE id=$1", [b.data.deviceId]);
  assert.equal((await call({ action: "pair_status" }, b.data.deviceToken, true)).status, 401);
  assert.deepEqual((await call({ action: "device_list" })).data.devices, []);
  assert.deepEqual((await pool!.query("SELECT status,text_data FROM igseek_connector_tasks WHERE id=$1", [bTask.data.task.id])).rows[0],
    { status: "expired", text_data: null });
});

test("isolated PG: invalid codes are rate-limited, expiry cannot be bypassed", { skip: !pool }, async () => {
  const owner = "test-expiry";
  let pair = (await call({ action: "pair_start", name: "Expires", platform: "android" }, owner)).data;
  await pool!.query("UPDATE igseek_connector_devices SET pair_expires_at=now()-interval '1 second' WHERE id=$1", [pair.deviceId]);
  assert.equal((await call({ action: "pair_confirm", code: pair.code }, owner)).status, 404);
  assert.equal((await call({ action: "pair_status" }, pair.deviceToken, true)).status, 401);
  pair = (await call({ action: "pair_start", name: "New", platform: "android" }, owner)).data;
  assert.equal((await call({ action: "pair_confirm", code: pair.code }, owner)).status, 200);
  const task = (await call({ action: "task_create", deviceId: pair.deviceId, filename: "x.txt", text: "gone" }, owner)).data.task;
  await call({ action: "task_next" }, pair.deviceToken, true);
  await pool!.query("UPDATE igseek_connector_tasks SET expires_at=now()-interval '1 second' WHERE id=$1", [task.id]);
  assert.equal((await call({ action: "task_progress", taskId: task.id, status: "awaiting_confirmation" }, pair.deviceToken, true)).status, 409);
  assert.deepEqual((await call({ action: "task_next" }, pair.deviceToken, true)).data.task, null);
  assert.deepEqual((await pool!.query("SELECT status,text_data FROM igseek_connector_tasks WHERE id=$1", [task.id])).rows[0],
    { status: "expired", text_data: null });
  for (let i = 0; i < 12; i++)
    assert.equal((await call({ action: "pair_confirm", code: "12345678" }, "test-limited")).status, 404);
  assert.equal((await call({ action: "pair_confirm", code: "12345678" }, "test-limited")).status, 429);
});

test("request validation without a database", async () => {
  assert.equal((await handle(new Request("https://test.invalid", { method: "GET" }))).status, 405);
  assert.equal((await call({ action: "device_list" }, "invalid-token")).status, 401);
  assert.equal((await call({ action: "device_list" }, "test-alpha", false, { "content-length": "700000" })).status, 413);
  assert.equal((await call({ action: "task_create", deviceId: "123", filename: "x.md", text: "x" })).status, 400);
  assert.equal((await call({ action: "device_list" }, "test-alpha", false, { "x-igseek-device-token": "mixed-auth" })).status, 401);
});

test("pilot migration preserves old active and finished save_text rows across repeated initialization", { skip: !pool }, async () => {
  const { data: { devices } } = await call({ action: "device_list" }, legacyOwner);
  assert.deepEqual(devices.find((row: { id: string }) => row.id === legacyDevice)?.capabilities, ["save_text"]);
  const before = (await call({ action: "task_list", deviceId: legacyDevice }, legacyOwner)).data.tasks;
  assert.equal(before.find((row: { id: string }) => row.id === legacyReceipt)?.detail, "system_write");
  assert.deepEqual((await call({ action: "task_next" }, legacyToken, true)).data.task, {
    id: legacyTask, kind: "save_text", filename: "old.md", text: "old bytes", status: "queued",
    expiresAt: before.find((row: { id: string }) => row.id === legacyTask).expiresAt,
  });
  assert.equal((await call({ action: "task_progress", taskId: legacyTask, status: "awaiting_confirmation" }, legacyToken, true)).status, 200);
  assert.equal((await call({ action: "task_progress", taskId: legacyTask, status: "saved", detail: "system_write" }, legacyToken, true)).status, 200);
  assert.equal((await call({ action: "task_create", deviceId: legacyDevice, filename: "again.md", text: "legacy request" }, legacyOwner)).status, 200);
  assert.equal((await call({ action: "task_create", deviceId: legacyDevice, kind: "choose_text_files" }, legacyOwner)).status, 409);
  const cold = createDeviceConnectorHandler({
    pool: () => pool!, verifyOwner: async () => legacyOwner,
  });
  const reply = await cold(new Request("https://test.invalid/api/device-connector", {
    method: "POST", headers: { "content-type": "application/json", authorization: "Bearer fixture" },
    body: '{"action":"task_list"}',
  }));
  assert.equal(reply.status, 200);
  assert.equal((await reply.json()).tasks.length, 3);
});

test("typed tasks deliver only allowed parameters and accept kind-specific consent receipts", { skip: !pool }, async () => {
  const owner = "test-typed";
  const pair = async (platform: string, capabilities?: string[]) => {
    const start = await call({ action: "pair_start", name: platform, platform, ...(capabilities ? { capabilities } : {}) }, owner);
    assert.equal(start.status, 200);
    const confirmed = await call({ action: "pair_confirm", code: start.data.code }, owner);
    assert.equal(confirmed.status, 200);
    const { data: paired } = await call({ action: "pair_status" }, start.data.deviceToken, true);
    assert.equal(confirmed.data.tokenExpiresAt, paired.tokenExpiresAt);
    assert.ok(Date.parse(paired.tokenExpiresAt) > Date.now() + (11 * 3_600_000));
    return { id: start.data.deviceId, token: start.data.deviceToken, capabilities: paired.capabilities };
  };
  const b = await pair("browser");
  const a = await pair("linux", ["git_status", "disk_space"]);
  assert.deepEqual(a.capabilities, ["git_status", "disk_space"]);
  assert.deepEqual(b.capabilities, ["save_text", "choose_text_files", "open_https_link"]);
  assert.equal((await call({ action: "pair_start", name: "bad", platform: "android", capabilities: ["git_status"] }, owner)).status, 400);
  const create = (kind: string, id: string, more: Record<string, unknown> = {}) =>
    call({ action: "task_create", deviceId: id, kind, ...more }, owner);
  const next = (token: string) => call({ action: "task_next" }, token, true);
  const progress = (token: string, taskId: string, status: string, more: Record<string, unknown> = {}) =>
    call({ action: "task_progress", taskId, status, ...more }, token, true);

  for (const kind of ["terminal", "shell", "execute", "read_path", "fetch_url"])
    assert.equal((await create(kind, a.id)).status, 400);
  assert.equal((await create("git_status", a.id, { path: "/tmp", command: "git status" })).status, 400);
  assert.equal((await create("git_status", b.id)).status, 409);
  assert.equal((await create("disk_space", b.id)).status, 409);
  assert.equal((await create("disk_space", a.id, { path: "/" })).status, 400);
  assert.equal((await call({ action: "pair_start", name: "mixed", platform: "linux", capabilities: ["disk_space", "save_text"] }, owner)).status, 400);
  assert.equal((await create("choose_text_files", a.id)).status, 409);
  const git = (await create("git_status", a.id)).data.task;
  assert.deepEqual((await next(b.token)).data, { task: null });
  assert.equal((await progress(b.token, git.id, "awaiting_confirmation")).status, 404);
  assert.equal((await progress(a.token, git.id, "awaiting_confirmation")).status, 409);
  const offered = (await next(a.token)).data.task;
  assert.deepEqual(offered, { id: git.id, kind: "git_status", status: "queued", expiresAt: git.expiresAt });
  const res = { detail: "terminal_exit", result: { output: "## main\n M src/file.ts\n" } };
  assert.equal((await progress(a.token, git.id, "completed", res)).status, 409);
  assert.equal((await progress(a.token, git.id, "awaiting_confirmation")).status, 200);
  assert.equal((await progress(a.token, git.id, "saved", { detail: "system_write" })).status, 400);
  assert.equal((await progress(a.token, git.id, "completed", { detail: "user_shared", result: { files: [{ name: "p.md", size: 2 }] } })).status, 400);
  assert.equal((await progress(a.token, git.id, "completed", { detail: "terminal_exit", result: { output: "😀".repeat(4097) } })).status, 400);
  assert.equal((await progress(a.token, git.id, "completed", { detail: "terminal_exit", result: { output: "\u001b[0m" } })).status, 400);
  assert.equal((await progress(a.token, git.id, "completed", res)).status, 200);
  assert.equal((await progress(a.token, git.id, "completed", res)).status, 200);
  assert.equal((await progress(a.token, git.id, "completed", { ...res, result: { output: "other" } })).status, 409);
  assert.deepEqual((await call({ action: "task_list", deviceId: a.id }, owner)).data.tasks[0].result, res.result);
  assert.deepEqual((await call({ action: "task_list" }, "test-alien")).data.tasks, []);
  await pool!.query("UPDATE igseek_connector_tasks SET result_expires_at=now()-interval '1 second' WHERE id=$1", [git.id]);
  assert.equal((await call({ action: "task_list", deviceId: a.id }, owner)).data.tasks[0].result, undefined);
  assert.equal((await pool!.query("SELECT result_data FROM igseek_connector_tasks WHERE id=$1", [git.id])).rows[0].result_data, null);

  const disk = (await create("disk_space", a.id)).data.task;
  assert.equal((await next(a.token)).data.task.kind, "disk_space");
  assert.equal((await progress(a.token, disk.id, "awaiting_confirmation")).status, 200);
  assert.equal((await progress(a.token, disk.id, "completed", { detail: "terminal_exit", result: { output: "50% /" } })).status, 200);

  const file = (await create("choose_text_files", b.id)).data.task;
  await next(b.token);
  assert.equal((await progress(b.token, file.id, "awaiting_confirmation")).status, 200);
  for (const name of ["folder/a.txt", "C:\\a.txt", "run.sh"]) {
    assert.equal((await progress(b.token, file.id, "completed", { detail: "user_shared", result: { files: [{ name, size: 2 }] } })).status, 400);
  }
  assert.equal((await progress(b.token, file.id, "completed", { detail: "user_shared", result: { files: [{ name: "p.md", size: 2, content: "private" }] } })).status, 400);
  assert.equal((await progress(b.token, file.id, "completed", { detail: "user_shared", result: { files: [{ name: "p.md", size: 2 }] } })).status, 200);

  const link = (await create("open_https_link", b.id, { url: "HTTPS://example.COM:443/read" })).data.task;
  assert.equal(link.url, undefined);
  assert.equal((await next(b.token)).data.task.url, "https://example.com/read");
  assert.equal((await progress(b.token, link.id, "awaiting_confirmation")).status, 200);
  assert.equal((await progress(b.token, link.id, "completed", { detail: "browser_open_requested", result: { output: "wrong" } })).status, 400);
  assert.equal((await progress(b.token, link.id, "completed", { detail: "browser_open_requested" })).status, 200);
  assert.equal((await pool!.query("SELECT target_url FROM igseek_connector_tasks WHERE id=$1", [link.id])).rows[0].target_url, null);

  const revokedLink = (await create("open_https_link", b.id, { url: "https://example.com/forget" })).data.task;
  await next(b.token);
  assert.equal((await call({ action: "device_revoke", deviceId: b.id }, owner)).status, 200);
  assert.equal((await next(b.token)).status, 401);
  assert.deepEqual((await pool!.query("SELECT status,target_url FROM igseek_connector_tasks WHERE id=$1", [revokedLink.id])).rows[0],
    { status: "revoked", target_url: null });
  assert.equal((await pool!.query("SELECT result_data FROM igseek_connector_tasks WHERE id=$1", [file.id])).rows[0].result_data, null);
});

test("HTTPS validation is lexical; executable, local, nonstandard, and credential URLs are not accepted", () => {
  assert.equal(normalizeConnectorHttpsLink(" HTTPS://Example.COM:443/docs "), "https://example.com/docs");
  for (const url of ["https://", "ftp://example.com", "javascript:alert(1)", "https://a.example", "https://private.internal",
    "https://example.com./", "https://127.0.0.1", "https://[::1]/", "https://0x7f000001", "https://2130706433",
    "https://example.com:8443/", "https://someone@example.com/", "https://example.com/?token=help",
    "https://example.com/#fragment", "https://example.com\\evil", "https://example.com//a b", "https://localhost"]) {
    assert.equal(normalizeConnectorHttpsLink(url), null, url);
  }
});

test("Windows disk-only pairing upgrades a v2 database without widening terminal scopes", { skip: !pool }, async () => {
  const who = "test-windows-disk";
  // Simulate an existing v2 database; its old CHECK rejected Windows disk_space.
  await pool!.query("ALTER TABLE igseek_connector_devices DROP CONSTRAINT igseek_connector_devices_v3_capabilities");
  await pool!.query("ALTER TABLE igseek_connector_devices ADD CONSTRAINT igseek_connector_devices_v2_capabilities CHECK (capabilities <@ ARRAY['save_text','choose_text_files','open_https_link']::text[] OR (platform='linux' AND capabilities <@ ARRAY['git_status','disk_space']::text[]))");
  const cold = createDeviceConnectorHandler({ pool: () => pool!, verifyOwner: async token => token === who ? who : null,
    codeSecret: () => "local test key - never production" });
  const api = async (data: Payload, token = who) => {
    const reply = await cold(new Request("https://test.invalid/api/device-connector", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token === who ? { authorization: "Bearer " + who } : { "x-igseek-device-token": token }) },
      body: JSON.stringify(data),
    }));
    return { status: reply.status, data: await reply.json() };
  };
  for (const caps of [["git_status"], ["disk_space", "save_text"], ["git_status", "disk_space"]])
    assert.equal((await api({ action: "pair_start", name: "Windows", platform: "windows", capabilities: caps })).status, 400);
  const started = await api({ action: "pair_start", name: "Windows PC", platform: "windows", capabilities: ["disk_space"] });
  assert.equal(started.status, 200);
  const { deviceId, deviceToken, code } = started.data;
  assert.equal((await api({ action: "pair_confirm", code })).status, 200);
  const receiver = (await api({ action: "pair_status" }, deviceToken)).data;
  assert.equal(receiver.platform, "windows");
  assert.deepEqual(receiver.capabilities, ["disk_space"]);
  assert.equal((await api({ action: "task_create", deviceId, kind: "git_status" })).status, 409);
  assert.equal((await api({ action: "task_create", deviceId, kind: "disk_space", path: "D:" })).status, 400);
  const job = await api({ action: "task_create", deviceId, kind: "disk_space" });
  assert.equal(job.status, 200);
  const taskId = job.data.task.id;
  assert.equal((await api({ action: "task_next" }, deviceToken)).data.task.kind, "disk_space");
  assert.equal((await api({ action: "task_progress", status: "awaiting_confirmation", taskId }, deviceToken)).status, 200);
  assert.equal((await api({ action: "task_progress", status: "completed", taskId, detail: "terminal_exit", result: { output: "Available: 100 bytes" } }, deviceToken)).status, 200);
  assert.deepEqual((await api({ action: "task_list", deviceId })).data.tasks[0].result, { output: "Available: 100 bytes" });
  assert.equal((await api({ action: "device_revoke", deviceId })).status, 200);
  assert.equal((await api({ action: "task_next" }, deviceToken)).status, 401);
});
