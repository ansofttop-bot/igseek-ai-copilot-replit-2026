import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
const opening = readFileSync(new URL("../../../api-server/freedom-opening.txt", import.meta.url), "utf8").trim();
import { GLOBAL_CUSTOM_SYSTEM_PROMPT } from "../../src/config/global-system-prompt.ts";

// Exercise the production entry point in either a default or a configured build.
const url = "http://127.0.0.1:1/style-fixture";
process.env.AIKEYS_BASE_URL = url;
process.env.AIKEYS_API_KEY = "fixture-only";
const { POST } = await import("../../api/index.mjs");
const send = body => POST(new Request("http://127.0.0.1/api/index?__path=chat", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
}));
const basic = { model: "chat", agent: "universal", reasoningEffort: "low",
  messages: [{ role: "user", content: "Explain the difference between a lake and a pond." }] };

for (const [workspace, extra] of [
  ["chat", { aiLength: "medium", aiStyle: "" }],
  ["chat", { aiLength: "long", aiStyle: "Custom user tone" }],
  ["assistant", {}],
  ["assistant", { assistantPresentation: "kitsun" }],
  ["engine", {}],
]) test("compiled " + workspace + " reply defaults · " + JSON.stringify(extra), async t => {
  const seen = [];
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 29, 12) });
  t.mock.method(globalThis, "fetch", async (target, init) => {
    assert.equal(String(target), url + "/chat/completions");
    const payload = JSON.parse(init.body);
    if (payload.stream === false && payload.messages[0]?.content === opening)
      return Response.json({choices:[{finish_reason:"stop", message:{role:"assistant",content:"Ready."}}]});
    seen.push(payload);
    const message = { role: "assistant", content: "Offline response." };
    return payload.stream === false ? Response.json({ choices: [{ finish_reason: "stop", message }] })
      : new Response("data: " + JSON.stringify({ choices: [{ finish_reason: "stop", delta: message }] }) +
        "\n\ndata: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
  });
  const request = async fields => {
    const start = seen.length;
    const response = await send({ ...basic, workspace, ...extra, ...fields });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /event: done/);
    assert.ok(seen.length > start);
    return seen.slice(start);
  };
  const [auto, ...auxiliary] = await request({});
  const calls = await request({ replyProfile: "freedom" });
  assert.ok(auto.messages[0].content.startsWith(GLOBAL_CUSTOM_SYSTEM_PROMPT));
  const expected = structuredClone([auto, ...auxiliary]);
  if (workspace !== "engine") {
    for (const turn of expected) turn.messages = turn.messages.filter(m => !["system","developer"].includes(m.role));
  }
  if (workspace === "chat" && opening) {
    for (const turn of expected) turn.messages.unshift({role:"user",content:opening},{role:"assistant",content:"Ready."});
  }
  assert.deepEqual(calls, expected);
  const conflicting = await request({ replyProfile: "freedom", ultraModel: "qwen4-max" });
  assert.deepEqual(conflicting, [auto, ...auxiliary]);
  assert.deepEqual(await request({}), [auto, ...auxiliary]);
});

test("the API accepts no client style text or object through the profile selector", async t => {
  const network = t.mock.method(globalThis, "fetch", async () => assert.fail("unexpected provider call"));
  for (const replyProfile of [true, "direct", "freedom\nextra", { tone: "friendly" }, null]) {
    const res = await send({ ...basic, workspace: "chat", replyProfile });
    assert.equal(res.status, 400);
  }
  assert.equal(network.mock.callCount(), 0);
});
