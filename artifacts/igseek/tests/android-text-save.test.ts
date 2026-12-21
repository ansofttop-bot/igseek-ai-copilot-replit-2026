import test from "node:test";
import assert from "node:assert/strict";
import { saveAndroidText } from "../src/lib/save-android-text.ts";

class Port extends EventTarget {
  requests: { id: string; name: string; text: string }[] = [];
  postMessage(raw: string) { this.requests.push(JSON.parse(raw)); }
  reply(id: string, status: string) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ id, status }) }));
  }
}
function host(port?: Port, active = true, old = false) {
  const instance = Object.assign(new EventTarget(), {
    navigator: { userAgent: old ? "IGseekAndroidApp" : "Chrome", userActivation: { isActive: active } },
    IGseekSaveText: port,
  });
  Object.defineProperty(globalThis, "window", { value: instance, configurable: true });
  return instance;
}
test("browser keeps its download path, old installations give a real update instruction", async () => {
  host();
  assert.equal(saveAndroidText("x.txt", "a"), null);
  host(undefined, true, true);
  await assert.rejects(saveAndroidText("x.txt", "a")!, /Update the Android app/);
});
test("waits for its own native acknowledgement, preserves UTF-8/newlines, sanitizes lone surrogates", async () => {
  const port = new Port(); host(port);
  let settled = false;
  const text = "Заметка 📱\n\uFEFF\u0000\r\n";
  const promise = saveAndroidText("note.md", text + "\uD800")!.then(v => { settled = true; return v; });
  assert.equal(port.requests[0].text, text + "\uFFFD");
  port.reply("other-request", "saved");
  await Promise.resolve();
  assert.equal(settled, false);
  port.reply(port.requests[0].id, "saved");
  assert.equal(await promise, "saved");
});
test("cancel/navigation do not produce success; correlated errors are surfaced", async () => {
  const port = new Port(); const window = host(port);
  const a = saveAndroidText("a.txt", "")!;
  port.reply(port.requests[0].id, "cancelled");
  assert.equal(await a, "cancelled");
  const b = saveAndroidText("b.txt", "x")!;
  port.reply(port.requests[1].id, "error");
  await assert.rejects(b, /Could not save/);
  const c = saveAndroidText("c.txt", "x")!;
  window.dispatchEvent(new Event("pagehide"));
  port.reply(port.requests[2].id, "saved");
  assert.equal(await c, "cancelled");
});
test("rejects oversized UTF-8 and missing user activation before contacting Android", async () => {
  const port = new Port(); host(port);
  await assert.rejects(saveAndroidText("a.txt", "😀".repeat(24577))!, /96 KiB/);
  host(port, false);
  await assert.rejects(saveAndroidText("a.txt", "hi")!, /Tap Save/);
  assert.equal(port.requests.length, 0);
});
