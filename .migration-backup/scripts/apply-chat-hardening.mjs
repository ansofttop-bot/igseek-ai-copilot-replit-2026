#!/usr/bin/env node
/**
 * Build-time transformer for src/routes/api/chat.ts - the AI-response
 * hardening originally queued as patches/002-ai-response-hardening.patch.
 *
 * Why a transformer instead of a unified diff: the chat handler is a ~180 KB
 * source that cannot be pushed in one payload, and the diff-based queue
 * proved too fragile (context lines drifted by a single space and the patch
 * silently warn-skipped in the build). The replacement specs below travel as
 * gzipped base64 (immune to whitespace mangling in transit), each with a
 * recorded occurrence count; a spec that no longer matches FAILS THE BUILD
 * LOUDLY so a half-patched chat handler can never ship silently.
 *
 * Hardening applied:
 *  1. parseToolArguments()/repairToolArgumentsJson(): tool-call arguments are
 *     streamed JSON that can arrive truncated (max_tokens, dropped chunk) or
 *     wrapped in a ```json fence; a bare JSON.parse threw, the tool round was
 *     lost and the model saw "Unexpected end of JSON input" instead of a tool
 *     result. All 15 tool handlers now parse defensively.
 *  2. A conversation made only of system blocks returns a clear 400.
 *  3. The non-streamed JSON completion branch gets a 20 s timeout.
 *  4. A content_filter finish with no text surfaces as a readable error.
 *  5. Malformed tool calls without a function name are answered with a tool
 *     error instead of burning a round.
 *  6. The terminal `error` SSE frame is followed by `done`, so the client
 *     never waits for a completion event after a failure.
 *
 * Idempotent: exits 0 without touching the file when the hardening marker is
 * already present. Run from the repository root (the Vercel buildCommand
 * calls it through scripts/apply-queued-patches.sh).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const TARGET = "src/routes/api/chat.ts";
const MARKER = "function parseToolArguments(";

let src = readFileSync(TARGET, "utf8");
if (src.includes(MARKER)) {
  console.log("[apply-chat-hardening] already applied - nothing to do");
  process.exit(0);
}

// Replacement specs: [oldBlock, newBlock, expectedCount] - gzip+base64 of the
// JSON array. Line breaks inside the literal are irrelevant; chunks
// concatenate before decoding.
const SPECS_B64 = [
  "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",
].join("");

const specs = JSON.parse(gunzipSync(Buffer.from(SPECS_B64, "base64")).toString("utf8"));

for (let i = 0; i < specs.length; i += 1) {
  const [oldStr, newStr, expectedCount] = specs[i];
  const n = src.split(oldStr).length - 1;
  if (n !== expectedCount) {
    console.error(`[apply-chat-hardening] FATAL spec ${i + 1}: expected ${expectedCount} occurrence(s), found ${n}`);
    console.error("[apply-chat-hardening] chat.ts drifted from the expected shape; refusing to build a half-patched chat handler.");
    process.exit(1);
  }
  src = src.split(oldStr).join(newStr);
}

writeFileSync(TARGET, src);
console.log(`[apply-chat-hardening] chat.ts hardened (${specs.length} specs, tool-arg repair + error-stream fixes)`);
