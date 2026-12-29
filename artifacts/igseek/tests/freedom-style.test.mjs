import assert from "node:assert/strict";
import test from "node:test";
import { parseFreedomStyle } from "../scripts/freedom-style.mjs";

test("only the eight exact settings compile to fixed presentation preferences", () => {
  for (const line of ["tone=direct", "tone=neutral", "tone=friendly", "length=short",
    "length=balanced", "length=detailed", "format=plain", "format=markdown"]) {
    assert.ok(parseFreedomStyle(line).length > 0);
    assert.ok(!parseFreedomStyle(line).includes(line));
  }
  assert.equal(parseFreedomStyle("format=markdown\r\n\r\nlength=short\r\ntone=direct\r\n"),
    "Use a direct tone and lead with the answer. Prefer a concise answer with only the necessary details. Use Markdown headings or lists when they improve readability.");
  assert.equal(parseFreedomStyle("tone=friendly\n"), "Use a friendly, conversational tone.");
});

test("empty files and malformed or mixed content have no effect", () => {
  for (const text of ["", "\n\n", null, {}, " ", "Tone=direct", "tone= direct", "tone=direct ", "tone=direct\r",
    "tone=direct\u0000", "format=HTML", "length=long", "tone=friendly\ntone=neutral", "tone=direct\ntone=direct",
    "tone=neutral\n# comment", "tone=direct\nother=value", "tone=direct\nfree text", "tone=direct\u2028text",
    "length=detailed\nrole=system", "__proto__=plain", "format=plain\n".padEnd(257, "\n")]) {
    assert.equal(parseFreedomStyle(text), "");
  }
});
