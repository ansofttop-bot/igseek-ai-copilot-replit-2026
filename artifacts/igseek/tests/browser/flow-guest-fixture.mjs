// Check the shipped Flow transport with no credentials. Never contact providers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let attempted = 0;
globalThis.fetch = async () => { attempted++; throw new Error("Offline Flow fixture"); };
const { POST } = await import("../../api/index.mjs");
const body = JSON.parse(readFileSync(0, "utf8"));
assert.equal(body.action, "run_step");
assert.equal(body.step.tool, "library");
const response = await POST(new Request("http://127.0.0.1/api/index?__path=flow", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
}));
assert.equal(attempted, 0, "unauthenticated execution must not call a provider");
assert.equal(response.status, 401);
console.log("GATE:" + JSON.stringify({ status: response.status, json: await response.json() }));
