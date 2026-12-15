import test from "node:test";
import assert from "node:assert/strict";
import { ApiResponseError, readApiError, readApiJson, apiErrorMessage } from "../src/lib/api-response.ts";
import { skillRequestLine, requestedSkillId } from "../src/lib/skill-request.ts";
import { MAX_CHAT_MESSAGES, recentTurns } from "../src/lib/chat-window.ts";

test("long chats fit the API window and keep the latest request and Engine instructions", () => {
  const turns = Array.from({ length: 101 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", id: i }));
  for (const withSystem of [true, false]) {
    const sent = recentTurns(turns, withSystem);
    assert.ok(sent.length + Number(withSystem) <= MAX_CHAT_MESSAGES);
    assert.equal(sent[0].role, "user");
    assert.equal(sent.at(-1), turns.at(-1));
    assert.deepEqual(sent, turns.slice(-49));
  }
  assert.equal(turns.length, 101);
  assert.deepEqual(recentTurns(turns.slice(0, 3)), turns.slice(0, 3));
});

test("JSON responses are decoded without changing payload", async () => {
  assert.deepEqual(await readApiJson(Response.json({items:[1,2]})), {items:[1,2]});
});
test("HTTP status and retry-after are preserved; requests are not replayed", async () => {
  const err = await readApiError(Response.json({error:{message:"rate limit"}}, {status:429,headers:{"retry-after":"20"}}));
  assert.equal(err.status,429); assert.equal(err.retryAfter,"20"); assert.equal(err.message,"rate limit");
});
test("HTML errors do not display upstream markup", async () => {
  const err = await readApiError(new Response("<html>internal data</html>",{status:503,headers:{"content-type":"text/html"}}));
  assert.equal(err.message,"HTTP 503");
  await assert.rejects(readApiJson(new Response("<html>login</html>", {headers:{"content-type":"text/html"}})), ApiResponseError);
});
test("invalid JSON is surfaced as a typed response failure", async () => {
  await assert.rejects(readApiJson(new Response("{", {headers:{"content-type":"application/json"}})), ApiResponseError);
});
test("skills use a visible marker and only valid ids are recognized", () => {
  assert.equal(requestedSkillId("Help me\n"+skillRequestLine("project-map")), "project-map");
  assert.equal(requestedSkillId("[IGseek skill: ../secret]"), null);
  assert.equal(requestedSkillId("ordinary project-map text"), null);
  assert.equal(requestedSkillId("[IGseek skill: project-map] other"), null);
  assert.equal(requestedSkillId("[IGseek skill: project-map]\n\nQuestion"), "project-map");
});

test("transport messages distinguish quota, rate limits, offline and cancellation", () => {
  const t = (key: string) => key;
  assert.match(apiErrorMessage(new ApiResponseError(402, "secret"), t), /not a subscription requirement/);
  assert.match(apiErrorMessage(new ApiResponseError(429, "secret", "10"), t), /10 s/);
  assert.match(apiErrorMessage(new TypeError("fetch failed"), t), /connection/);
  assert.equal(apiErrorMessage(new DOMException("cancelled", "AbortError"), t), "");
  assert.doesNotMatch(apiErrorMessage(new ApiResponseError(500, "secret"), t), /secret/);
});


// Synthetic examples only: no issued or redeemable plaintext keys in tests.
test("license normalization supports legacy and long formats", async () => {
  const { normalizeLicenseKey, isValidLicenseKeyFormat } = await import("../src/lib/license-key-format.ts");
  const legacy = "IGSK-ABCD-EFGH-JKLM";
  const long = "IGSK-D1ABCD-EFGH-JKLM-NPQR-STUV";
  for (const [input, expected] of [
    ["  «igsk—abcd—efgh—jklm»  ", legacy],
    ["IGSKABCDЕFGHJKLM", legacy],
    ["IGSK D1ABCD EFGH JKLM NPQR STUV", long],
    ["igskd1abcdefghjklmnpqrstuv", long],
    ["IGSK-D1ABCD-EFGH-JKLM-NPQR-STUV\u200b", long],
  ]) {
    assert.equal(normalizeLicenseKey(input), expected);
    assert.equal(isValidLicenseKeyFormat(expected), true);
  }
  for (const input of ["", "IGSK-ABCD", "IGSK-ABCD-EFGH-JKLO", long.slice(0, 24), legacy + "-ABCD"]) {
    assert.equal(isValidLicenseKeyFormat(normalizeLicenseKey(input)), false);
  }
});
