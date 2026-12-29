import test from "node:test";
import assert from "node:assert/strict";
import { isFreedom, openingChat, prependOpening, getOpening } from "../src/lib/freedom-opening.ts";

test("only an unambiguous Freedom chat gets an opening", () => {
  const request = { workspace: "chat", replyProfile: "freedom", freedomSessionId: "a" };
  assert.equal(openingChat(request), "a");
  for (const change of [{ workspace: "assistant" }, { workspace: "engine" }, { replyProfile: undefined },
    { replyProfile: "other" }, { ultraModel: "custom" }, { browserChatId: "b" }, { freedomSessionId: undefined }]) {
    assert.equal(openingChat({ ...request, ...change }), undefined);
  }
});

test("one generation per owner, chat and file version even under concurrent sends", async () => {
  let calls = 0;
  const run = (user = "u", chat = "a", text = "start") =>
    getOpening(user, chat, text, () => undefined, async prompt => prompt + ++calls);
  const pair = { question: "start", answer: "start1" };
  assert.deepEqual(await Promise.all([run(), run()]), [pair, pair]);
  assert.deepEqual(await run(), pair);
  await run("v");
  await run("u", "b");
  await run("u", "a", "new");
  assert.equal(calls, 4);
  const visible = [{role:"system",content:"rules"}, {role:"user",content:"hello"}];
  const wire = prependOpening(visible, pair);
  assert.deepEqual(wire.slice(-3), [{role:"user",content:"start"}, {role:"assistant",content:"start1"},visible[1]]);
  assert.equal(visible.length, 2);
  assert.deepEqual(prependOpening(visible), [visible[1]]);
});

test("empty, failed or incomplete setup never inserts a lone prompt and failures can retry", async () => {
  const run = (prompt, ask) => getOpening("test", "retry", prompt, () => undefined, ask);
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
