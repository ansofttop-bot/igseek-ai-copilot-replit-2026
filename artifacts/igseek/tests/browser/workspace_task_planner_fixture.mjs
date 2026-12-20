// Feed the actual production API the browser's submitted task. The only stub is
// the planner model; tool steps, validation, receipts and the artifact are real.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.AIKEYS_API_KEY = "fixture-only";
process.env.AIKEYS_BASE_URL = "http://127.0.0.1:1/workspace-test";
const body = JSON.parse(readFileSync(0, "utf8"));
let calls = 0;
globalThis.fetch = async (url, opts) => {
  assert.equal(String(url), "http://127.0.0.1:1/workspace-test/chat/completions");
  assert.equal(++calls, 1);
  const request = JSON.parse(opts.body);
  assert.equal(request.tools, undefined);
  const manifest = JSON.parse(request.messages.at(-1).content);
  assert.equal(manifest.goal, body.messages[0].content);
  assert.deepEqual(manifest.sources, [{index: 0, name: "sales-sample.csv", format: "csv"}]);
  assert.ok(!JSON.stringify(request.messages).includes("Acme,120"));
  const steps = [{tool: "csv_summary", source: 0}, {tool: "literal_matches", source: 0, query: "renewal"}, {tool: "write_report"}];
  return Response.json({choices: [{finish_reason: "stop", message: {content: JSON.stringify({steps})}}]});
};
const {POST} = await import("../../api/index.mjs");
const res = await POST(new Request("http://127.0.0.1/api/index?__path=chat", {
  method: "POST",
  headers: {"content-type": "application/json", authorization: "Bearer local_fixture_only"},
  body: JSON.stringify(body),
}));
const response = {status: res.status, text: await res.text()};
assert.equal(calls, 1);
assert.equal(response.status, 200);
process.stdout.write("FIXTURE_REPLY:" + JSON.stringify(response) + "\n");
