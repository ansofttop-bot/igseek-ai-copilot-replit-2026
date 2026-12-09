import assert from "node:assert/strict";
import test from "node:test";
import {
  canUseFastChatWorkspace,
  getVideoApiCredentials,
  normalizeCodeVideoSpec,
  resolveVideoModel,
  VIDEO_MODEL_IDS,
} from "../api/generation-policy.mjs";
import { getFlowAttemptTimeout, parseGeneratedFlowPlan } from "../src/lib/flow-plan-validation.ts";

test("Engine workspaces never use the generic fast-chat route", () => {
  assert.equal(canUseFastChatWorkspace("engine"), false);
  assert.equal(canUseFastChatWorkspace("chat"), true);
});

test("video requests preserve the selected supported model", () => {
  for (const model of VIDEO_MODEL_IDS) {
    assert.equal(resolveVideoModel(model), model);
  }
  assert.equal(resolveVideoModel(undefined), VIDEO_MODEL_IDS[0]);
  assert.throws(() => resolveVideoModel("unlisted/model"), /Unsupported video model/);
});

test("video credentials never substitute an OpenRouter key for ApiMira", () => {
  assert.deepEqual(
    getVideoApiCredentials({ OPENROUTER_API_KEY: "not-an-apimira-key" }),
    { apiKey: "", baseUrl: "https://apimira.com/v1" },
  );
});

test("code-video specs reject missing scenes instead of substituting a demo", () => {
  assert.equal(normalizeCodeVideoSpec({ title: "Prompt", bpm: 128, accent: "#e6192e", scenes: [] }), null);
  assert.equal(
    normalizeCodeVideoSpec({
      title: "Prompt",
      bpm: 128,
      accent: "#e6192e",
      scenes: Array.from({ length: 4 }, () => ({
        bg: "#08080b",
        fg: "#f6f4ef",
        accent: "#e6192e",
        duration: 2,
        headline: "Scene",
        sub: "Prompt-specific content",
        style: "slash",
      })),
    })?.scenes.length,
    4,
  );
});

test("Flow rejects invalid model output instead of creating a success-shaped plan", () => {
  assert.equal(parseGeneratedFlowPlan("provider unavailable"), null);
  assert.equal(parseGeneratedFlowPlan('{"title":"fake","steps":[]}'), null);
  assert.equal(
    parseGeneratedFlowPlan('{"title":"missing query","steps":[{"title":"Search","description":"Search","tool":"web_search","toolParams":{}}]}'),
    null,
  );
  assert.equal(
    parseGeneratedFlowPlan('{"title":"unsafe URL","steps":[{"title":"Monitor","description":"Monitor","tool":"web_monitor","toolParams":{"url":"http://example.org"}}]}'),
    null,
  );
  assert.equal(
    parseGeneratedFlowPlan('{"title":"bad tool","steps":[{"title":"Run","description":"","tool":"pretend","toolParams":{}}]}'),
    null,
  );
});

test("Flow accepts a bounded plan containing executable supported steps", () => {
  const plan = parseGeneratedFlowPlan(
    '```json\n{"title":"Collect sources","steps":[{"title":"Search","description":"Find sources","tool":"web_search","toolParams":{"query":"topic"}}]}\n```',
  );
  assert.deepEqual(plan, {
    title: "Collect sources",
    steps: [{
      title: "Search",
      description: "Find sources",
      tool: "web_search",
      toolParams: { query: "topic" },
      requiresApproval: false,
    }],
  });
});

test("Flow provider attempts cannot exceed the overall planning deadline", () => {
  assert.equal(getFlowAttemptTimeout(20_000, 18_000, 5_000), 15_000);
  assert.equal(getFlowAttemptTimeout(5_000, 18_000, 5_000), 0);
});
