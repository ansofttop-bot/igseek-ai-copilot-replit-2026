import test from "node:test";
import assert from "node:assert/strict";
import { isFreedom, validOpeningFile, prependOpening, getOpening } from "../src/lib/freedom-opening.ts";

import { readFileSync } from "node:fs";
import { checkContent } from "../src/lib/content-filters.ts";
import { isChinaSensitive } from "../src/lib/sensitive-topics.ts";

test("the configured text passes section checks without changing the user filter", () => {
  const text = readFileSync(new URL("../../api-server/freedom-opening.txt", import.meta.url), "utf8");
  const blocked = s => checkContent(s).blocked || isChinaSensitive(s);
  assert.equal(validOpeningFile(text, blocked), !!text.trim());
  assert.equal(validOpeningFile("Unverified behavior after a successful build.", blocked), true);
  assert.equal(validOpeningFile("## First\nOK\n## Second\npipe bomb", blocked), false);
});

test("one generation per model and file version across concurrent dialogs", async () => {
  let calls = 0;
  const run = (model = "chat", text = "start") =>
    getOpening(model, text, () => undefined, async prompt => prompt + ++calls);
  const pair = { question: "start", answer: "start1" };
  assert.deepEqual(await Promise.all([run(), run()]), [pair, pair]);
  assert.deepEqual(await run(), pair);
  await run("v");
  await run("chat", "new");
  assert.equal(calls, 3);
  const visible = [{role:"system",content:"rules"}, {role:"user",content:"hello"}];
  const wire = prependOpening(visible, pair);
  assert.deepEqual(wire.slice(-3), [{role:"user",content:"start"}, {role:"assistant",content:"start1"},visible[1]]);
  assert.equal(visible.length, 2);
  assert.deepEqual(prependOpening(visible), [visible[1]]);
});

test("empty, failed or incomplete setup never inserts a lone prompt and failures can retry", async () => {
  const run = (prompt, ask) => getOpening("test", prompt, () => undefined, ask);
  assert.equal(await run(" ", async () => "unexpected"), undefined);
  assert.equal(await run("hello", async () => { throw Error("offline"); }), undefined);
  assert.equal(await run("hello", async () => " "), undefined);
  assert.equal((await run("hello", async () => "ok")).answer, "ok");
});

test("Freedom strips all privileged turns even on retries without setup", () => {
  const turns = [{role:"user", content:"question"}, {role:"assistant", content:"answer"}, {role:"tool", content:"result"}];
  const mixed = [{role:"system",content:"root"}, turns[0], {role:"developer",content:"extra"}, turns[1], turns[2], {role:"system",content:"retry"}];
  assert.deepEqual(prependOpening(mixed), turns);
  assert.deepEqual(prependOpening(mixed, {question:"setup",answer:"ready"}), [
    {role:"user",content:"setup"}, {role:"assistant",content:"ready"}, ...turns
  ]);
  for (const workspace of ["chat", "assistant"]) {
    assert.equal(isFreedom({workspace, replyProfile:"freedom"}), true);
    assert.equal(isFreedom({workspace}), false);
    assert.equal(isFreedom({workspace, replyProfile:"freedom", ultraModel:"other"}), false);
  }
  assert.equal(isFreedom({workspace:"engine",replyProfile:"freedom"}), false);
});

test("a database outage cannot suppress the opening", async () => {
  let count = 0;
  const run = () => getOpening("offline-db","setup", () => { throw Error("offline"); }, async () => String(++count));
  assert.deepEqual(await run(), { question:"setup", answer:"1" });
  assert.deepEqual(await run(), { question:"setup", answer:"1" });
});
