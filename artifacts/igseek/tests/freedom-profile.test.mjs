import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";
import { canSelectModelChoice, FREEDOM_PROFILE, resolveModelChoice } from "../src/lib/model-choice.ts";
import { isValidUltraModelId, ULTRA_FLAGSHIP_MODELS } from "../src/lib/deepseek-models.ts";
import { toolNames } from "../src/lib/tool-activity.ts";
import { workspaceOffersTool } from "../src/lib/chat-workspace-tools.ts";
import { GLOBAL_CUSTOM_SYSTEM_PROMPT } from "../src/config/global-system-prompt.ts";

test("Freedom is a device preference, never a provider ID", () => {
  const { id } = FREEDOM_PROFILE;
  assert.equal(isValidUltraModelId(id), false);
  assert.deepEqual(resolveModelChoice(id), { freedomSelected: true, ultraModel: "" });
  for (const isUltra of [false, true]) {
    assert.ok(canSelectModelChoice(id, isUltra));
    assert.ok(canSelectModelChoice("", isUltra));
    assert.equal(canSelectModelChoice("unknown", isUltra), false);
  }
  for (const value of [null, "", "unknown", "IGseek Freedom"]) {
    assert.deepEqual(resolveModelChoice(value), { freedomSelected: false, ultraModel: "" });
  }
  for (const { id } of ULTRA_FLAGSHIP_MODELS) {
    assert.equal(canSelectModelChoice(id, false), false);
    assert.equal(canSelectModelChoice(id, true), true);
    assert.deepEqual(resolveModelChoice(" " + id + " "), { freedomSelected: false, ultraModel: id });
  }
});

const mapUrl = new URL("../../../docs/igseek-project-map.md", import.meta.url);
const guide = readFileSync(mapUrl, "utf8");

test("the project reference covers each activity once and distinguishes Chat's tool list", () => {
  const rows = [...guide.matchAll(/^\| `([a-z_]+)` \| (Да|Нет|Карточка|Режим) \|/gm)];
  assert.deepEqual(rows.map(([, id]) => id).sort(), [...toolNames].sort());
  for (const [, id, chat] of rows) {
    assert.equal(chat === "Да", workspaceOffersTool("chat", id), id);
  }
  for (const role of ["universal", "coder", "hacker", "mentor", "psy", "creative"]) {
    assert.ok(guide.includes("`" + role + "`"), role);
  }
  for (const [, path] of guide.matchAll(/\]\((\.\.\/[^)]+)\)/g)) {
    assert.ok(statSync(new URL(path, mapUrl)).isFile(), path);
  }
});

test("style placeholder stays empty and the standalone reference stays outside the product prompt", () => {
  assert.equal(statSync(new URL("../src/config/freedom-style.txt", import.meta.url)).size, 0);
  assert.ok(!GLOBAL_CUSTOM_SYSTEM_PROMPT.includes(guide.split("\n")[0]));
  assert.doesNotMatch(GLOBAL_CUSTOM_SYSTEM_PROMPT, /freedom-style\.txt|igseek-project-map\.md/);
});
