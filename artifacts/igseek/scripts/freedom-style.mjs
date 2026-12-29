import { readFileSync } from "node:fs";

// Build-time allowlist. No part of an input line is copied into the output.
const options = new Map([
  ["tone=direct", "Use a direct tone and lead with the answer."],
  ["tone=neutral", "Use a neutral, matter-of-fact tone."],
  ["tone=friendly", "Use a friendly, conversational tone."],
  ["length=short", "Prefer a concise answer with only the necessary details."],
  ["length=balanced", "Balance brevity with enough explanation to be useful."],
  ["length=detailed", "Prefer a fuller explanation with relevant details and examples."],
  ["format=plain", "Prefer plain paragraphs without decorative formatting."],
  ["format=markdown", "Use Markdown headings or lists when they improve readability."],
]);

export function parseFreedomStyle(source) {
  if (typeof source !== "string" || source.length > 256) return "";
  const selected = new Map();
  for (const line of source.split(/\r?\n/)) {
    if (line === "") continue;
    const preference = options.get(line);
    if (!preference) return "";
    const key = line.split("=")[0];
    if (selected.has(key)) return "";
    selected.set(key, preference);
  }
  return ["tone", "length", "format"].map(key => selected.get(key)).filter(Boolean).join(" ");
}

export function readFreedomStyle() {
  return parseFreedomStyle(readFileSync(new URL("../src/config/freedom-style.txt", import.meta.url), "utf8"));
}
