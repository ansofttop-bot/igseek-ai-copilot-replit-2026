import test from "node:test";
import assert from "node:assert/strict";
import { trimRetrySystemBlock } from "../src/lib/retry-system-message.ts";

const marker = "Use plain language. Example text. ".repeat(520) + "Benign anchor.";
const contract = "\n\nReturn JSON.";

test("emergency retry drops a cut inside an exact long server-built shared block", () => {
  const rootAndTask = marker + contract;
  assert.equal(trimRetrySystemBlock(rootAndTask, marker, 12_000), "");
});

test("preserves complete root and existing task text within a larger budget", () => {
  const rootAndTask = marker + contract;
  for (const limit of [marker.length, marker.length + 7, 45_000, 60_000]) {
    assert.equal(trimRetrySystemBlock(rootAndTask, marker, limit), rootAndTask.slice(0, limit));
  }
});

test("does not mistake independently supplied protocol text for a cut root", () => {
  const independent = "Use plain language. Return a JSON object.";
  assert.equal(trimRetrySystemBlock(independent, marker, 24), independent.slice(0, 24));
  const shortPrefix = marker.slice(0, 1000);
  assert.equal(trimRetrySystemBlock(shortPrefix, marker, 500), shortPrefix.slice(0, 500));
});

test("does not alter blocks whose exact root occurs later rather than at the start", () => {
  const separateTask = "Return JSON. " + marker;
  assert.equal(trimRetrySystemBlock(separateTask, marker, 12_000), separateTask.slice(0, 12_000));
});

test("no canonical block and zero-limit behave exactly as ordinary slicing", () => {
  assert.equal(trimRetrySystemBlock(contract, "", 5), contract.slice(0, 5));
  assert.equal(trimRetrySystemBlock(marker + contract, marker, 0), "");
});
