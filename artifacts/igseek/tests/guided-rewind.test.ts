import test from "node:test";
import assert from "node:assert/strict";
import { readArtifactFrame } from "../src/lib/artifact-payload";
import { parseGuidedStep, type GuidedStep } from "../src/lib/guided-choices";
import { buildGuidedTurn } from "../src/lib/guided-draft";
import {
  attachGuidedChild,
  forgetGuided,
  guidedChild,
  guidedSlot,
  loadGuidedTree,
  MAX_GUIDED_NODES,
  mergeGuidedPaths,
  parseGuidedTree,
  registerGuidedRoot,
  rootTree,
  saveGuidedTree,
  guidedTreeIsDurable,
} from "../src/lib/guided-tree";
import {
  readGuidedResponse,
  guidedHistoryText,
  isGuidedHistoryText,
  requestGuidedRoot,
  requestGuidedStep,
} from "../src/lib/guided-client";
const options = [
  { label: "Story first", impact: "Show the goal through a character." },
  { label: "Question first", impact: "Invite the audience to answer." },
];
const root = parseGuidedStep({
  version: 1,
  goal: "Rehearse the opening",
  decisions: [],
  draft: "The room falls quiet.",
  question: "How will you start?",
  options,
  final: false,
})!;
const frame = (step: GuidedStep) => ({
  id: "guided_fixture",
  title: "Decision Rewind",
  language: "igseek_guided_choices",
  kind: "guided_choices",
  content: JSON.stringify(step),
});
const artifactLine = (s: GuidedStep) =>
  "event: artifact\ndata: " + JSON.stringify(frame(s)) + "\n\n";
const done = "event: done\ndata: 1\n\n";
const sse = (body: string) =>
  new Response(body, {
    headers: { "content-type": "text/event-stream; charset=utf-8" },
  });
const signal = () => new AbortController().signal;
const expected = { goal: root.goal, decisions: [], finish: false };
const context = {
  ownerId: "accountA",
  scopeId: "thread",
  workspace: "chat" as const,
  model: "instinct" as const,
  freeBasic: true,
  getToken: async () =>
    "x." +
    Buffer.from(JSON.stringify({ sub: "accountA" })).toString("base64url") +
    ".y",
};
const next = (step: GuidedStep, input: string): GuidedStep => {
  const t = buildGuidedTurn(step, input, false, null)!;
  return parseGuidedStep({
    version: 1,
    goal: t.goal,
    decisions: t.decisions,
    draft: "A new text: " + input,
    question: t.finish ? "" : "Question " + t.decisions.length + "?",
    options: t.finish ? [] : options,
    final: t.finish,
  })!;
};

test("rehearsing A → A1, back, B preserves both choices; each request includes its ancestry only", () => {
  let t = rootTree(root);
  t = attachGuidedChild(
    t,
    "n0",
    "Story first",
    next(root, "Story first"),
    true,
  )!;
  const a = t.nodes[1].step;
  t = attachGuidedChild(t, "n1", "Pause there", next(a, "Pause there"), true)!;
  t = { ...t, activeId: "n0" };
  t = attachGuidedChild(
    t,
    "n0",
    "Question first",
    next(root, "Question first"),
    true,
  )!;
  assert.equal(t.activeId, "n3");
  assert.deepEqual(t.nodes[0].children, ["n1", "n3"]);
  assert.deepEqual(t.nodes[1].children, ["n2"]);
  assert.equal(guidedChild(t, "n0", "Story first")?.id, "n1");
  const bturn = buildGuidedTurn(t.nodes[3].step, "Ask them", false, null)!;
  assert.equal(bturn.previousDraft, t.nodes[3].step.draft);
  assert.doesNotMatch(JSON.stringify(bturn), /Story first|Pause there/);
  const reopened = parseGuidedTree(
    JSON.stringify({ ...t, chosenId: "n2" }),
    root,
  )!;
  assert.deepEqual(reopened.nodes, t.nodes);
  assert.equal(reopened.chosenId, "n2");
});
test("late response appends to captured parent without selecting it; no duplicate sibling or cross-branch response", () => {
  let t = attachGuidedChild(rootTree(root), "n0", "A", next(root, "A"), true)!;
  t = attachGuidedChild(t, "n0", "B", next(root, "B"), false)!;
  assert.equal(t.activeId, "n1");
  assert.equal(t.nodes[2].parentId, "n0");
  assert.equal(attachGuidedChild(t, "n0", "A", next(root, "A"), true), null);
  assert.equal(
    attachGuidedChild(t, "n1", "C", next(t.nodes[2].step, "C"), true),
    null,
  );
});
test("bounded tree rejects corrupt storage, topology, history grafts, or wrong root", () => {
  const raw = attachGuidedChild(
    rootTree(root),
    "n0",
    "one",
    next(root, "one"),
    true,
  )!;
  for (const bad of [
    { ...raw, version: 2 },
    { ...raw, activeId: "x" },
    { ...raw, chosenId: "bad" },
    { ...raw, nodes: [] },
    { ...raw, nodes: [raw.nodes[0], { ...raw.nodes[1], parentId: "n1" }] },
    { ...raw, nodes: [{ ...raw.nodes[0], children: [] }, raw.nodes[1]] },
    { ...raw, nodes: [raw.nodes[0], { ...raw.nodes[1], input: "different" }] },
  ]) {
    assert.equal(parseGuidedTree(JSON.stringify(bad), root), null);
  }
  assert.equal(
    parseGuidedTree(JSON.stringify(raw), { ...root, draft: "different" }),
    null,
  );
  assert.equal(parseGuidedTree("x".repeat(310_000), root), null);
  let bounded = rootTree(root);
  for (let n = 1; n < MAX_GUIDED_NODES; n++)
    bounded = attachGuidedChild(
      bounded,
      "n0",
      "branch " + n,
      next(root, "branch " + n),
      false,
    )!;
  assert.equal(
    attachGuidedChild(bounded, "n0", "one more", next(root, "one more"), true),
    null,
  );
});
test("private root receipt binds owner, workspace, thread, assistant message and artifact; delete does not touch other scopes", async () => {
  const slot = guidedSlot(context, "msg", "artifact")!;
  assert.equal(loadGuidedTree(slot, root), null);
  assert.equal(await registerGuidedRoot(slot, root), true);
  assert.equal(loadGuidedTree(slot, root)?.activeId, "n0");
  for (const c of [
    { ...context, ownerId: null },
    { ...context, ownerId: "accountB" },
    { ...context, scopeId: "other" },
    { ...context, workspace: "assistant" as const },
  ]) {
    assert.equal(loadGuidedTree(guidedSlot(c, "msg", "artifact")!, root), null);
  }
  for (const ids of [
    ["other", "artifact"],
    ["msg", "other"],
  ]) {
    assert.equal(
      loadGuidedTree(guidedSlot(context, ids[0], ids[1])!, root),
      null,
    );
  }
  assert.equal(guidedSlot(context, undefined, "artifact"), null);
  const other = guidedSlot(context, "another", "artifact")!;
  await registerGuidedRoot(other, root);
  await forgetGuided(context.ownerId, "chat", "thread", "msg");
  assert.equal(loadGuidedTree(slot, root), null);
  assert.ok(loadGuidedTree(other, root));
});
test("generic and background artifact parser never enables a model supplied native card", () => {
  const f = frame(root);
  assert.equal(readArtifactFrame(JSON.stringify(f)), null);
  for (const change of [
    { kind: undefined },
    { kind: "other" },
    { language: "json" },
    { content: "{}" },
    { other: true },
  ]) {
    assert.equal(
      readArtifactFrame(JSON.stringify({ ...f, ...change }), "guided-turn"),
      null,
    );
  }
  assert.equal(
    readArtifactFrame(JSON.stringify(f), "guided-turn")?.kind,
    "guided_choices",
  );
});
test("requires a single matching artifact followed by exact done and EOF; never activates partial/extra events", async () => {
  assert.deepEqual(
    (
      await readGuidedResponse(
        sse(artifactLine(root) + done),
        signal(),
        true,
        expected,
      )
    ).step,
    root,
  );
  for (const body of [
    artifactLine(root),
    done,
    artifactLine(root) + artifactLine(root) + done,
    'event: delta\ndata: "text"\n\n' + done,
    artifactLine(root) + "event: done\ndata: false\n\n",
    artifactLine(root) + done + 'event: delta\ndata: "after"\n\n',
    artifactLine(next(root, "A")) + done,
    artifactLine(root) + "event: stream_warning\ndata: 1\n\n" + done,
    "x".repeat(100_000),
  ]) {
    await assert.rejects(
      readGuidedResponse(sse(body), signal(), true, expected),
    );
  }
});
test("aborting after receipt before terminator leaves no actionable draft", async () => {
  let feed!: ReadableStreamDefaultController<Uint8Array>;
  const s = new ReadableStream<Uint8Array>({
    start(c) {
      feed = c;
    },
  });
  const ctl = new AbortController();
  const result = readGuidedResponse(
    new Response(s, { headers: { "content-type": "text/event-stream" } }),
    ctl.signal,
    true,
    expected,
  );
  feed.enqueue(new TextEncoder().encode(artifactLine(root)));
  ctl.abort();
  await assert.rejects(result);
});
test("root and two approved branches = exactly 3 requests; local operations, empty instruction and retry are not automatic", async (t) => {
  const calls: Record<string, any>[] = [];
  t.mock.method(globalThis, "fetch", async (u: unknown, init: RequestInit) => {
    assert.equal(u, "/api/chat?purpose=guided");
    const b = JSON.parse(String(init.body));
    calls.push(b);
    const step = b.guidedTurn
      ? next(root, b.guidedTurn.decisions[0].answer)
      : root;
    return sse(artifactLine(step) + done);
  });
  const entry = await requestGuidedRoot(
    context,
    "Decision rewind: " + root.goal,
    signal(),
    true,
  );
  assert.deepEqual(entry.step, root);
  const tree = rootTree(root);
  const slot = guidedSlot(context, "test-request", "id")!;
  for (const input of ["A", "B"]) {
    const turn = buildGuidedTurn(root, input, false, null)!;
    const step = await requestGuidedStep(context, turn, signal());
    const expanded = attachGuidedChild(tree, "n0", input, step, true)!;
    await saveGuidedTree(slot, expanded);
    loadGuidedTree(slot, root);
  }
  await requestGuidedRoot(
    { ...context, ownerId: null },
    "Decision rewind",
    signal(),
    true,
  );
  assert.equal(calls.length, 3);
  assert.equal(calls[0].messages.length, 1);
  assert.equal(calls[0].guidedTurn, undefined);
  assert.ok(
    calls
      .slice(1)
      .every(
        (b) =>
          b.messages === undefined &&
          b.guidedTurn.previousDraft === root.draft &&
          b.tools === undefined &&
          b.workspace === "chat",
      ),
  );
});
test("initial and continuation verify owner before sending; late identity loss does not return the draft", async (t) => {
  let sent = 0,
    alive = true;
  t.mock.method(globalThis, "fetch", async () => {
    sent++;
    alive = false;
    return sse(artifactLine(root) + done);
  });
  await assert.rejects(
    requestGuidedRoot(
      { ...context, ownerId: "wrong" },
      "Decision rewind: " + root.goal,
      signal(),
      true,
    ),
  );
  assert.equal(sent, 0);
  await assert.rejects(
    requestGuidedStep(
      { ...context, ownerId: null },
      buildGuidedTurn(root, "A", false, null)!,
      signal(),
    ),
  );
  assert.equal(sent, 0);
  await assert.rejects(
    requestGuidedRoot(
      { ...context, isCurrentOwner: () => alive },
      "Decision rewind: " + root.goal,
      signal(),
      true,
    ),
  );
  assert.equal(sent, 1);
});

test("two tabs extending independently from the same parent retain both branches; conflicting drafts never overwrite", () => {
  const a = attachGuidedChild(
    rootTree(root),
    "n0",
    "A",
    next(root, "A"),
    true,
  )!;
  const b = attachGuidedChild(
    rootTree(root),
    "n0",
    "B",
    next(root, "B"),
    true,
  )!;
  const merged = mergeGuidedPaths(b, a)!;
  assert.equal(merged.nodes.find((n) => n.id === merged.activeId)?.input, "B");
  assert.deepEqual(
    merged.nodes.filter((n) => n.parentId === "n0").map((n) => n.input),
    ["B", "A"],
  );
  assert.deepEqual(parseGuidedTree(JSON.stringify(merged), root), merged);
  const aDifferent = attachGuidedChild(
    rootTree(root),
    "n0",
    "A",
    { ...next(root, "A"), draft: "Independent alternate response" },
    true,
  )!;
  assert.equal(mergeGuidedPaths(a, aDifferent), null);
});

test("cancellation settles a hung token request without contacting a provider", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    throw Error("unexpected");
  });
  const slow = { ...context, getToken: () => new Promise<string>(() => {}) },
    ctl = new AbortController();
  const result = requestGuidedRoot(
    slow,
    "Decision rewind: " + root.goal,
    ctl.signal,
    true,
  );
  ctl.abort(new Error("left dialog"));
  await assert.rejects(result, /left dialog/);
  const wake = setTimeout(() => {}, 500);
  try {
    await assert.rejects(
      requestGuidedStep(
        slow,
        buildGuidedTurn(root, "A", false, null)!,
        AbortSignal.timeout(10),
      ),
    );
  } finally {
    clearTimeout(wake);
  }
  assert.equal(calls, 0);
});
test("root answer remains plain, useful text without a device-scoped receipt; contains no other versions", async () => {
  for (const en of [true, false]) {
    const { text } = await readGuidedResponse(
      sse(artifactLine(root) + done),
      signal(),
      en,
      expected,
    );
    assert.equal(text, guidedHistoryText(root, en));
    assert.ok(isGuidedHistoryText(text));
    assert.ok(text.startsWith(root.draft + "\n\n"));
    assert.ok(!text.includes(root.question));
    assert.equal(
      loadGuidedTree(
        guidedSlot({ ...context, scopeId: "newdevice" }, "msg", "artifact")!,
        root,
      ),
      null,
    );
  }
});
test("transactional writers preserve concurrent sibling saves and explicit choice; deleted durable receipt cannot be recreated from a stale view", async (t) => {
  const data = new Map<string, string>();
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i],
  };
  let queue = Promise.resolve<unknown>(null),
    transactions = 0;
  const manager = {
    request: (_name: string, opts: any, fn?: () => unknown) => {
      const callback = fn ?? opts;
      transactions++;
      const next = queue.then(() => callback());
      queue = next.catch(() => {});
      return next;
    },
  };
  t.mock.getter(
    globalThis,
    "navigator",
    () => ({ locks: manager }) as unknown as Navigator,
  );
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: store },
  });
  t.after(() =>
    original
      ? Object.defineProperty(globalThis, "window", original)
      : Reflect.deleteProperty(globalThis, "window"),
  );
  const slot = guidedSlot(context, "transaction", "artifact")!;
  const base = rootTree(root),
    a = attachGuidedChild(base, "n0", "A", next(root, "A"), true)!,
    b = attachGuidedChild(base, "n0", "B", next(root, "B"), true)!;
  assert.equal(await saveGuidedTree(slot, a), false);
  assert.equal(store.getItem(slot.key), null);
  assert.ok(await registerGuidedRoot(slot, root));
  assert.ok(guidedTreeIsDurable(slot));
  const results = await Promise.all([
    saveGuidedTree(slot, { ...a, chosenId: a.activeId }, true),
    saveGuidedTree(slot, b),
  ]);
  assert.deepEqual(results, [true, true]);
  const merged = parseGuidedTree(store.getItem(slot.key), root)!;
  assert.equal(merged.nodes.length, 3);
  assert.equal(merged.nodes.find((n) => n.id === merged.chosenId)?.input, "A");
  assert.ok(transactions >= 3);
  store.removeItem(slot.key);
  assert.equal(loadGuidedTree(slot, root), null);
  assert.equal(await saveGuidedTree(slot, b), false);
  assert.equal(store.getItem(slot.key), null);
  assert.ok(await registerGuidedRoot(slot, root));
  await Promise.all([
    forgetGuided(context.ownerId, "chat", context.scopeId, "transaction"),
    saveGuidedTree(slot, b),
  ]);
  assert.equal(store.getItem(slot.key), null);
});
test("unsupported lock manager keeps new branches memory-only, never overwriting another tab", async (t) => {
  const data = new Map<string, string>(),
    slot = guidedSlot(context, "unsupported", "artifact")!;
  const orig = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => data.set(k, v),
      },
    },
  });
  t.after(() =>
    orig
      ? Object.defineProperty(globalThis, "window", orig)
      : Reflect.deleteProperty(globalThis, "window"),
  );
  t.mock.getter(globalThis, "navigator", () => ({}) as Navigator);
  assert.ok(await registerGuidedRoot(slot, root));
  const a = attachGuidedChild(
    rootTree(root),
    "n0",
    "A",
    next(root, "A"),
    true,
  )!;
  assert.equal(await saveGuidedTree(slot, a), false);
  assert.equal(data.size, 0);
  assert.equal(guidedTreeIsDurable(slot), false);
  assert.equal(loadGuidedTree(slot, root)?.nodes.length, 2);
});
