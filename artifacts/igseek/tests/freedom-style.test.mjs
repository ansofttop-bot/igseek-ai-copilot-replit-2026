import assert from "node:assert/strict";
import test from "node:test";
import { parseFreedomStyle, MAX_FREEDOM_PERSONA_LENGTH } from "../scripts/freedom-style.mjs";

test("ordinary free-text persona is preserved in any language", () => {
  assert.equal(MAX_FREEDOM_PERSONA_LENGTH, 20000);
  const prompt = "Ты дружелюбный наставник.\nОбъясняй сложное на примерах.\nAnswer in the user's language.";
  assert.equal(parseFreedomStyle(prompt), prompt);
  assert.equal(parseFreedomStyle("\uFEFF  " + prompt.replaceAll("\n", "\r\n") + "\n"), prompt);
  assert.equal(parseFreedomStyle("x".repeat(MAX_FREEDOM_PERSONA_LENGTH)), "x".repeat(MAX_FREEDOM_PERSONA_LENGTH));
});

test("empty, binary and oversized values have no effect", () => {
  for (const value of ["", "  \n\n", null, {}, "example\u0000", "hello\u001b", "x".repeat(MAX_FREEDOM_PERSONA_LENGTH+1)]) {
    assert.equal(parseFreedomStyle(value), "");
  }
});
