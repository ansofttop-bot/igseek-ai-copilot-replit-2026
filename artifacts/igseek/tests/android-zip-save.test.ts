import { test } from "node:test";
import assert from "node:assert/strict";
import { saveAndroidZip } from "../src/lib/save-android-zip.ts";

class Port extends EventTarget {
  calls: { action: string; id: string; size?: number; data?: string; offset?: number }[] = [];
  postMessage(raw: string) { this.calls.push(JSON.parse(raw)); }
  reply(id: string, status: string) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ id, status }) }));
  }
}
function host(port?: Port, active = true, old = false) {
  const instance = Object.assign(new EventTarget(), {
    navigator: { userAgent: old ? "IGseekAndroidApp" : "Chrome", userActivation: { isActive: active } },
    IGseekSaveZip: port,
  });
  Object.defineProperty(globalThis, "window", { value: instance, configurable: true });
  return instance;
}
const sample = new Blob([new Uint8Array(22)], { type: "application/zip" });
const processStart = () => new Promise(resolve => setImmediate(resolve));

test("ordinary browsers fall back, old IGseek APKs receive an actionable error", async () => {
  host();
  assert.equal(await saveAndroidZip("report.zip", sample), null);
  host(undefined, true, true);
  await assert.rejects(saveAndroidZip("report.zip", sample), /Update the Android app/);
});

test("pieces reassemble byte for byte and success only follows native confirmation", async () => {
  const port = new Port(); host(port);
  const bytes = Uint8Array.from({ length: 60_000 }, (_, i) => (i * 13 + 19) & 255);
  const blob = new Blob([bytes], { type: "application/zip" });
  let settled = false;
  const save = saveAndroidZip("report.zip", blob).then(status => { settled = true; return status; });
  await processStart();
  const id = port.calls[0].id;
  assert.equal(port.calls[0].size, bytes.length);
  port.reply("wrong-id", "ready");
  assert.equal(port.calls.length, 1);
  port.reply(id, "ready");
  assert.deepEqual(port.calls.slice(1).map(call => call.offset), [0, 24576, 49152]);
  assert.deepEqual(Buffer.concat(port.calls.slice(1).map(call => Buffer.from(call.data!, "base64"))), Buffer.from(bytes));
  port.reply(id, "awaiting-user");
  await Promise.resolve();
  assert.equal(settled, false);
  port.reply(id, "saved");
  assert.equal(await save, "saved");
});

test("cancellation follows the native answer; rejection isn't misreported", async () => {
  const port = new Port(); const instance = host(port);
  const saved = saveAndroidZip("report.zip", sample);
  await processStart();
  port.reply(port.calls[0].id, "ready");
  port.reply(port.calls[0].id, "awaiting-user");
  port.reply(port.calls[0].id, "cancelled");
  assert.equal(await saved, "cancelled");

  const invalid = saveAndroidZip("report.zip", sample);
  await processStart();
  port.reply(port.calls.at(-1)!.id, "invalid");
  await assert.rejects(invalid, /ZIP file is invalid/);
  const abandoned = saveAndroidZip("report.zip", sample);
  await processStart();
  instance.dispatchEvent(new Event("pagehide"));
  assert.equal(await abandoned, "cancelled");
});

test("rejects oversized payloads, paths, and synthetic activation before crossing the bridge", async () => {
  const port = new Port(); host(port);
  await assert.rejects(saveAndroidZip("report.zip", new Blob([new Uint8Array(1024 * 1024 + 1)])), /1 MiB/);
  await assert.rejects(saveAndroidZip("../report.zip", sample), /invalid/);
  host(port, false);
  await assert.rejects(saveAndroidZip("report.zip", sample), /Tap Download/);
  assert.equal(port.calls.length, 0);
});
