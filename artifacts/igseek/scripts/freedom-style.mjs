import { readFileSync } from "node:fs";

// Owner-editable persona text; only the backend receives the text itself.
// The frontend uses a boolean to enable the profile selector.
export const MAX_FREEDOM_PERSONA_LENGTH = 20000;

export function parseFreedomStyle(source) {
  if (typeof source !== "string" || source.length > MAX_FREEDOM_PERSONA_LENGTH) return "";
  // Reject binary/control characters; allow ordinary paragraphs in any language.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(source)) return "";
  return source.replace(/^\uFEFF/u, "").replace(/\r\n?/g, "\n").trim();
}

export function readFreedomStyle() {
  return parseFreedomStyle(readFileSync(new URL("../src/config/freedom-style.txt", import.meta.url), "utf8"));
}
