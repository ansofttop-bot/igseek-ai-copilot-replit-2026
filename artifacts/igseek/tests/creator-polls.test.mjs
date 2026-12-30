import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  parseCreatorPoll,
  parsePollInput,
  aggregateClosed,
  responseBucket,
  voterDigest,
  voteKeyTag,
} from "../src/lib/creator-poll-contract.ts";
import { createCreatorPollHandlers } from "../src/lib/creator-poll-handlers.ts";
import {
  aggregateProofs,
  collectCreatorStats,
} from "../src/lib/creator-stats.ts";
const id = randomUUID(),
  draft = {
    title: "Какие инструменты улучшить?",
    kind: "choice",
    options: ["Файлы", "Браузер"],
  };
function poll(p = {}) {
  return {
    id,
    ...draft,
    status: "closed",
    createdAt: new Date(0).toISOString(),
    publishedAt: null,
    closedAt: new Date(0).toISOString(),
    ...p,
  };
}
test("strict input, explicit reviewed publication, optional skip, no injected creator UID", () => {
  assert.deepEqual(parseCreatorPoll({ action: "draft", ...draft }), {
    action: "draft",
    ...draft,
  });
  assert.throws(() =>
    parseCreatorPoll({ action: "draft", ...draft, creator_id: "spoof" }),
  );
  assert.throws(() =>
    parseCreatorPoll({ action: "publish", id, confirmed: false }),
  );
  assert.throws(() =>
    parseCreatorPoll({ action: "publish", id, confirmed: true }),
  );
  assert.deepEqual(
    parseCreatorPoll({
      action: "publish",
      id,
      confirmed: true,
      expected: draft,
    }),
    { action: "publish", id, confirmed: true, expected: draft },
  );
  assert.throws(() =>
    parseCreatorPoll({
      action: "draft",
      title: "Укажите пароль",
      kind: "text",
    }),
  );
  assert.throws(() =>
    parseCreatorPoll({ action: "draft", ...draft, options: ["one", "ONE"] }),
  );
  assert.throws(() => parsePollInput({ id, action: "skip", choice: 0 }));
  assert.throws(() =>
    parsePollInput({ id, action: "vote", text: "x".repeat(1001) }),
  );
  assert.throws(() =>
    parsePollInput({ id, action: "vote", text: "x", choice: 0 }),
  );
  assert.equal(parsePollInput({ id, action: "vote", choice: 0 }).choice, 0);
  assert.equal(
    parsePollInput({ id, action: "vote", text: "foo\nbar" }).text,
    "foo bar",
  );
});
test("poll-local digests do not link voters or expose UID", () => {
  const a = voterDigest("secret-a", id, "firebase-user-example");
  assert.equal(a.length, 64);
  assert.equal(a, voterDigest("secret-a", id, "firebase-user-example"));
  assert.notEqual(a, voterDigest("secret-b", id, "firebase-user-example"));
  assert.notEqual(
    a,
    voterDigest("secret-a", randomUUID(), "firebase-user-example"),
  );
  assert.notEqual(a, voteKeyTag("secret-a"));
});
test("no live results, small cohorts hidden, percentages use valid votes only", () => {
  const b = (bucket, count) => ({ disposition: "vote", bucket, count });
  assert.equal(
    aggregateClosed(poll({ status: "published" }), [b(0, 10)]),
    null,
  );
  assert.deepEqual(
    aggregateClosed(poll(), [b(0, 1)]).choices.map((x) => x.count),
    [null, null],
  );
  assert.equal(aggregateClosed(poll(), [b(0, 5), b(1, 1)]).suppressed, true);
  const r = aggregateClosed(poll(), [
    b(0, 6),
    b(1, 9),
    { disposition: "skip", bucket: null, count: 5 },
  ]);
  assert.equal(r.voted, 15);
  assert.equal(r.skipped, 5);
  assert.deepEqual(
    r.choices.map((x) => x.percent),
    [40, 60],
  );
  assert.equal(r.suppressed, false);
});
test("free text becomes fixed broad topic, summary retains neither raw text nor rare topic", () => {
  const sensitive = "person@example.com +1 234 567 890, интерфейс тормозит";
  const r = responseBucket("text", [], { action: "vote", id, text: sensitive });
  assert.deepEqual(r, { disposition: "vote", bucket: 0 });
  assert.deepEqual(responseBucket("text", [], { action: "skip", id }), {
    disposition: "skip",
    bucket: null,
  });
  assert.throws(() =>
    responseBucket("choice", draft.options, {
      action: "vote",
      id,
      text: "foo",
    }),
  );
  const result = aggregateClosed(poll({ kind: "text", options: [] }), [
    { ...r, count: 5 },
    { disposition: "vote", bucket: 2, count: 1 },
  ]);
  assert.match(result.summary, /Интерфейс и оформление/);
  assert.doesNotMatch(
    JSON.stringify(result),
    /person@example|1234|Качество ответов/,
  );
});
test("server requires verified role before accessing storage; no error leaks", async () => {
  const actions = [];
  const deny = (status) => Object.assign(Error("sensitive"), { status });
  const handlers = createCreatorPollHandlers({
    authorize: async (r, c) => {
      if (r.headers.get("authorization") !== "Bearer owner") throw deny(403);
      actions.push(c);
      return { id: "owner" };
    },
    participant: async (r) => {
      if (r.headers.get("authorization") !== "Bearer user") throw deny(401);
      return { id: "verified-user" };
    },
    store: {
      mutate: async (uid, v) => {
        actions.push([uid, v]);
        return poll({ status: "draft", result: null });
      },
      unseen: async (uid) => {
        actions.push(uid);
        return null;
      },
      submit: async (uid, input) => {
        actions.push([uid, input]);
        return { submitted: input.action, alreadyHandled: false };
      },
    },
    stats: async () => ({ subscriptions: { available: false } }),
  });
  const req = (url, auth, body) =>
    new Request("https://fixture.invalid/" + url, {
      method: body ? "POST" : "GET",
      headers: { authorization: auth },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  let result = await handlers.creator(
    req("creator/polls", "Bearer user", { action: "draft", ...draft }),
  );
  assert.equal(result.status, 403);
  assert.equal(actions.length, 0);
  assert.doesNotMatch(await result.text(), /sensitive/);
  result = await handlers.stats(req("creator/stats", "Bearer user"));
  assert.equal(result.status, 403);
  result = await handlers.participant(req("polls", "Bearer anon"));
  assert.equal(result.status, 401);
  result = await handlers.creator(
    req("creator/polls", "Bearer owner", { action: "draft", ...draft }),
  );
  assert.equal(result.status, 200);
  assert.equal(actions[1][0], "owner");
  result = await handlers.participant(
    req("polls", "Bearer user", { id, action: "skip" }),
  );
  assert.equal(result.status, 200);
  assert.equal(actions.at(-1)[0], "verified-user");
  assert.equal(result.headers.get("cache-control"), "private,no-store");
});
test("aggregate stats count only verified, active unique PG entitlements, never disclose proof or uid", async () => {
  const rows = [
    { user_id: "u1", proof: "valid-pro" },
    { user_id: "u2", proof: "valid-ultra" },
    { user_id: "u3", proof: "expired" },
    { user_id: "u4", proof: "bad" },
    { user_id: "u2", proof: "valid-ultra" },
  ];
  const verified = (t) =>
    t === "valid-pro"
      ? { plan: "pro", startedAt: 1, expiresAt: 200 }
      : t === "valid-ultra"
        ? { plan: "ultra", startedAt: 1, expiresAt: 200 }
        : t === "expired"
          ? { plan: "ultra", startedAt: 1, expiresAt: 3 }
          : null;
  const out = aggregateProofs(rows, verified, 100);
  assert.deepEqual([out.pro, out.ultra, out.total], [1, 1, 2]);
  assert.equal(out.source, "verified_pg_entitlements");
  assert.doesNotMatch(JSON.stringify(out), /u1|valid-ultra/);
  const stats = await collectCreatorStats(async () => {
    throw Error("offline");
  });
  assert.equal(stats.totalUsers.value, null);
  assert.equal(stats.activeUsers.value, null);
  assert.equal(stats.subscriptions.total, null);
  assert.equal(stats.subscriptions.available, false);
});

test("required answers and acknowledgement have disjoint contracts",()=>{
  assert.throws(()=>parseCreatorPoll({action:"draft",...draft,delivery:"notice"}));
  assert.throws(()=>parseCreatorPoll({action:"draft",...draft,delivery:true}));
  assert.throws(()=>parsePollInput({id,action:"ack",text:"injected"}));
  for (const kind of ["choice","text"]) {
    assert.throws(()=>responseBucket(kind,[],{id,action:"skip"},"required"),e=>e.code==="answer_required");
    assert.throws(()=>responseBucket(kind,[],{id,action:"ack"},"required"));
  }
  assert.equal(responseBucket("text",[],{id,action:"vote",text:"дизайн"},"required").bucket,0);
  assert.throws(()=>responseBucket("text",[],{id,action:"vote",text:"no"},"notice"));
  assert.equal(responseBucket("text",[],{id,action:"ack"},"notice").disposition,"vote");
});
