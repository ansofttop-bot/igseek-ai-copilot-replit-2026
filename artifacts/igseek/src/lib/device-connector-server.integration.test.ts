import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Pool } from "pg";
import { createDeviceConnectorHandler } from "./device-connector-server";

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
