import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/**
 * Function-calling (tool use) wiring regression net.
 *
 * The chat handler registers 15 tools in its schema array and executes each
 * one in the streamed tool_calls loop. Both halves live in
 * src/routes/api/chat.ts, which scripts/build-vercel-api.mjs bundles into
 * api/_handlers.mjs. These tests assert that every advertised tool has a
 * schema definition AND an executor branch in the source, and that the
 * checked-in bundle still carries the same wiring — so a regeneration that
 * silently drops a tool cannot pass CI.
 */

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const CHAT_SOURCE = path.join(REPO_ROOT, "src", "routes", "api", "chat.ts");
const BUNDLE = path.join(REPO_ROOT, "api", "_handlers.mjs");

const TOOLS = [
  "create_artifact",
  "generate_image",
  "edit_image",
  "web_search",
  "find_web_image",
  "manage_calendar_event",
  "manage_google_task",
  "manage_gmail",
  "send_push_notification",
  "search_and_read_library",
  "translate_file_with_deepseek",
  "search_and_read_memory",
  "manage_memory",
  "refuse_unsupported_request",
  "suggest_tab_transition",
] as const;

test("Function calling: every advertised tool has a schema definition in the chat source", () => {
  const source = fs.readFileSync(CHAT_SOURCE, "utf-8");
  for (const tool of TOOLS) {
    assert.ok(
      source.includes(`name: "${tool}"`),
      `tool schema missing in src/routes/api/chat.ts: ${tool}`,
    );
  }
});

test("Function calling: every advertised tool has an executor branch in the chat source", () => {
  const source = fs.readFileSync(CHAT_SOURCE, "utf-8");
  const dispatchCount = source.split("tc.function.name ===").length - 1;
  assert.ok(
    dispatchCount >= TOOLS.length,
    `expected at least ${TOOLS.length} executor branches, found ${dispatchCount}`,
  );
  for (const tool of TOOLS) {
    assert.ok(
      source.includes(`tc.function.name === "${tool}"`),
      `tool executor missing in src/routes/api/chat.ts: ${tool}`,
    );
  }
});

test("Function calling: streamed tool_calls are accumulated by index and fed back as role:tool", () => {
  const source = fs.readFileSync(CHAT_SOURCE, "utf-8");
  assert.ok(source.includes("toolAcc.get(idx)"), "tool_calls delta accumulator missing");
  assert.ok(source.includes('role: "tool"'), "role:tool result feedback missing");
  assert.ok(
    source.includes("type: \"function\""),
    "tool definitions must be OpenAI-compatible function tools",
  );
});

test("Function calling: push notification executor clamps title/body and supports scheduling", () => {
  const source = fs.readFileSync(CHAT_SOURCE, "utf-8");
  const start = source.indexOf('tc.function.name === "send_push_notification"');
  assert.ok(start >= 0, "send_push_notification executor missing");
  const end = source.indexOf('tc.function.name === "web_search"', start);
  assert.ok(end > start, "unexpected executor ordering");
  const branch = source.slice(start, end);
  assert.match(branch, /slice\(0, 80\)/, "push title must be clamped to 80 chars");
  assert.match(branch, /slice\(0, 240\)/, "push body must be clamped to 240 chars");
  assert.match(branch, /delay_seconds/, "push scheduling delay_seconds must be handled");
  assert.match(branch, /scheduled_at/, "push scheduling scheduled_at must be handled");
});

test("Function calling: the checked-in Vercel bundle still carries every tool", () => {
  const bundlePath = BUNDLE;
  assert.ok(fs.existsSync(bundlePath), "api/_handlers.mjs is not committed");
  const bundle = fs.readFileSync(bundlePath, "utf-8");
  for (const tool of TOOLS) {
    assert.ok(
      bundle.includes(`name:"${tool}"`),
      `tool schema missing in bundled api/_handlers.mjs: ${tool}`,
    );
    assert.ok(
      bundle.includes(`function.name==="${tool}"`),
      `tool executor missing in bundled api/_handlers.mjs: ${tool}`,
    );
  }
});
