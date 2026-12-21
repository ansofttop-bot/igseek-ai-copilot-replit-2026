import { strict as assert } from "node:assert";
import test from "node:test";
import {
  detectDevicePlatform, devicePairUrl, deviceRequest, readDevicePair, readDevicePairStatus, readDeviceTokenExpiry, readBrowserTask, readDeviceTask, writeDeviceTask,
  type DeviceSavePicker,
} from "../src/lib/device-companion.ts";

import { MAX_SHARED_FILES, MAX_SHARED_FILE_SIZE, publicHttpsDestination, selectedTextFileMetadata } from "../src/lib/device-task-browser.ts";

const pair = { deviceId: "device_fixture", code: "01230001", deviceToken: "a".repeat(43), expiresAt: "2030-01-01T10:00:00Z" };
const fixture = { id: "task_fixture", filename: "заметка.md", text: "# Тест\r\nHello", status: "awaiting_confirmation", expiresAt: "2030-01-01T10:00:00Z" };
const task = readDeviceTask({ task: fixture })!;
const signal = () => new AbortController().signal;

test("pair URL contains only the code, stays at the same origin, and rejects insecure remote URLs", () => {
  assert.equal(devicePairUrl("https://igseek.example", pair.code), "https://igseek.example/app?tab=assistant#device-pair=01230001");
  assert.doesNotThrow(() => devicePairUrl("http://127.0.0.1:3010", pair.code));
  assert.throws(() => devicePairUrl("http://remote.example", pair.code));
  assert.throws(() => devicePairUrl("https://igseek.example", pair.deviceToken));
  assert.equal(readDevicePair(pair).expiresAt, Date.parse(pair.expiresAt));
  assert.equal(readDevicePairStatus({ state: "pending", deviceId: pair.deviceId }, pair.deviceId), "pending");
  assert.throws(() => readDevicePairStatus({ state: "paired", deviceId: "other" }, pair.deviceId));
  assert.equal(detectDevicePlatform("Android Linux"), "android");
  assert.equal(detectDevicePlatform("X11; Linux x86_64"), "linux");
});

test("task validation rejects unsafe basenames/status/text and counts UTF-8 bytes", () => {
  assert.equal(readDeviceTask({ task: null }), null);
  assert.equal(task.text, fixture.text);
  for (const filename of ["run.sh", "file..txt", "file.txt.html", "../test.txt", ".env.txt", "a\\test.md", "a\u202E.txt", "con.txt", "a".repeat(101) + ".txt"])
    assert.throws(() => readDeviceTask({ task: { ...fixture, filename } }));
  for (const text of ["", "\u0000", "\ud800", "雪".repeat(33_000)]) assert.throws(() => readDeviceTask({ task: { ...fixture, text } }));
  assert.throws(() => readDeviceTask({ task: { ...fixture, status: "saved" } }));
  assert.throws(() => readDeviceTask({ task: { ...fixture, expiresAt: "unknown" } }));
});

test("fixed endpoint sends credentials only in the appropriate nonredirecting header", async () => {
  const seen: RequestInit[] = [];
  const send: typeof fetch = async (target, options) => {
    assert.equal(target, "/api/device-connector");
    assert.ok(options);
    seen.push(options);
    return Response.json({});
  };
  await deviceRequest({ payload: { action: "pair_start", name: "Linux", platform: "linux" }, ownerToken: "test-owner" }, send);
  await deviceRequest({ payload: { action: "task_next" }, deviceToken: pair.deviceToken }, send);
  for (const r of seen) assert.deepEqual([r.redirect, r.credentials, r.cache], ["error", "omit", "no-store"]);
  assert.deepEqual(seen.map(r => [new Headers(r.headers).get("Authorization"), new Headers(r.headers).get("X-IGseek-Device-Token")]), [
    ["Bearer test-owner", null], [null, pair.deviceToken],
  ]);
  assert.doesNotMatch(JSON.stringify(seen.map(r => r.body)), /test-owner|a{43}/);
});

test("native flow invokes picker, rechecks offer, writes plain text then confirms only after close", async () => {
  const calls: string[] = [];
  const picker: DeviceSavePicker = async opt => {
    assert.equal(opt.suggestedName, fixture.filename);
    calls.push("picker");
    return { async createWritable() {
      calls.push("writable");
      return { async write(data) { calls.push("write"); assert.equal(data.type, "text/plain;charset=utf-8"); assert.equal(await data.text(), fixture.text); },
        async close() { calls.push("close"); }, async abort() { calls.push("abort"); } };
    } };
  };
  assert.equal(await writeDeviceTask(task, picker, signal(), async () => { calls.push("recheck"); }), "saved");
  assert.deepEqual(calls, ["picker", "recheck", "writable", "write", "close"]);
  calls.length = 0;
  await assert.rejects(writeDeviceTask(task, picker, signal(), async () => { throw Error("revoked"); }), /revoked/);
  assert.deepEqual(calls, ["picker"]);
});

test("cancel or blocked picker never opens/writes a file; failed close isn't a saved receipt", async () => {
  const check = () => { throw Error("unexpected check"); };
  assert.equal(await writeDeviceTask(task, async () => { throw new DOMException("cancel", "AbortError"); }, signal(), check), "cancelled");
  assert.equal(await writeDeviceTask(task, async () => { throw new DOMException("blocked", "SecurityError"); }, signal(), check), "unavailable");
  let aborted = false;
  await assert.rejects(writeDeviceTask(task, async () => ({
    async createWritable() { return { async write(){}, async close() { throw Error("disk"); }, async abort() { aborted = true; } }; },
  }), signal(), async () => {}), /disk/);
  assert.equal(aborted, true);
});

test("browser only accepts its scoped task kinds and public-looking HTTPS destinations", () => {
  const block = {id: fixture.id, status: fixture.status, expiresAt: fixture.expiresAt};
  assert.equal(readBrowserTask({task: fixture})?.kind, "save_text");
  assert.equal(readBrowserTask({task: {...block, kind: "choose_text_files"}})?.kind, "choose_text_files");
  assert.throws(() => readBrowserTask({task: {...block, kind: "git_status"}}));
  assert.throws(() => readBrowserTask({task: {...block, kind: "disk_space"}}));
  const eligible = publicHttpsDestination("https://openai.com:443/research");
  assert.equal(eligible, "https://openai.com/research");
  assert.equal(readBrowserTask({task: {...block, kind: "open_https_link", url: eligible}})?.kind, "open_https_link");
  for (const url of ["https://127.0.0.1/a", "https://[::1]/a", "https://printer.local", "https://example.com:8443",
    "https://foo@example.com", "https://openai.com?secret=x", "https://openai.com#private", "http://openai.com"]) {
    assert.equal(publicHttpsDestination(url), null);
    assert.throws(() => readBrowserTask({task: {...block, kind: "open_https_link", url}}));
  }
  assert.equal(readDeviceTokenExpiry({tokenExpiresAt: pair.expiresAt}), Date.parse(pair.expiresAt));
  assert.equal(readDeviceTokenExpiry({expiresAt: pair.expiresAt}), undefined);
});

test("file input handling retains bounded safe metadata only and never reads content or paths", () => {
  const forbidden = () => { throw Error("not needed for metadata"); };
  const sensitive: Pick<File, "name" | "size"> & Partial<File> = {
    name: "заметка.md", size: 125, get webkitRelativePath() { return forbidden(); },
    get arrayBuffer() { return forbidden(); }, get text() { return forbidden(); },
  };
  assert.deepEqual(selectedTextFileMetadata([sensitive, {name: "malware.exe", size: 7},
    {name: ".secret.txt", size: 9}, {name: "unbounded.txt", size: MAX_SHARED_FILE_SIZE + 1}]),
  [{name: "заметка.md", size: 125}]);
  assert.equal(selectedTextFileMetadata(Array.from({length: 100}, (_, i) => ({name: "file" + i + ".txt", size: 0}))).length, MAX_SHARED_FILES);
});
