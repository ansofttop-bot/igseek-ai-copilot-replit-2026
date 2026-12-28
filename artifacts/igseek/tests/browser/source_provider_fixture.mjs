// Offline adapter: run the actual bundled Vercel /api/chat dispatcher and
// substitute only the model transport. All other outbound fetches fail closed.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
process.env.AIKEYS_API_KEY = "fixture-only";
process.env.AIKEYS_BASE_URL = "http://127.0.0.1:1/fixture";
const {body, fail, expectStatus=200} = JSON.parse(readFileSync(0,"utf8"));
let calls = 0;
globalThis.fetch = async (url, opts) => {
  calls++;
  assert.equal(String(url), "http://127.0.0.1:1/fixture/chat/completions");
  assert.equal(new Headers(opts.headers).get("authorization"), "Bearer fixture-only");
  const payload = JSON.parse(opts.body);
  assert.equal(payload.tools, undefined);
  assert.equal(payload.tool_choice, undefined);
  assert.equal(payload.stream, false);
  assert.equal(payload.messages.length, 2);
  assert.equal(payload.messages[0].role, "system");
  assert.equal(payload.messages[1].role, "user");
  assert.ok(!payload.messages[0].content.includes("SOURCE_FIXTURE"));
  assert.equal(payload.model, "deepseek-v4.1-flash"); // free credentials cannot select Ultra
  const prompt = JSON.parse(payload.messages[1].content);
  assert.deepEqual(prompt.sources, body.assistantSources);
  assert.equal(prompt.question, body.messages[0].content);
  const choice = fail ? {finish_reason:"length", message:{content:"Incomplete"}} :
    {finish_reason:"stop", message:{content:"Fixture answer: " + prompt.sources.map(s=>s.text.slice(0,42)).join(" / ")}};
  return Response.json({choices:[choice]});
};
const {POST} = await import("../../api/index.mjs");
const res = await POST(new Request("http://127.0.0.1/api/index?__path=chat", {
  method:"POST", headers:{"content-type":"application/json", authorization:"Bearer local_fixture_only"},
  body:JSON.stringify(body),
}));
assert.equal(res.status, expectStatus);
const text = await res.text();
assert.equal(calls, expectStatus===200 ? 1 : 0);
if (expectStatus === 200) {
  const events = Array.from(text.matchAll(/^event: (.+)$/gm), m=>m[1]);
  assert.deepEqual(events, fail ? ["error"] : ["delta","done"]);
}
process.stdout.write("FIXTURE_REPLY:"+JSON.stringify({status:res.status,text})+"\n");
