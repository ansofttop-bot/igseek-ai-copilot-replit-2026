// SQL/transaction fixture only. Optional module path points to an independent
// @electric-sql/pglite install: no real DB URL, network or credentials.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createPostgresPollStore } from "../src/lib/creator-poll-store.ts";
import {
  parseCreatorPoll,
  parsePollInput,
} from "../src/lib/creator-poll-contract.ts";
const fixture = process.env.IGSEEK_PGLITE_TEST_MODULE;
test(
  "real PostgreSQL schema: isolated creator, atomic answer/skip, confirmation, close, anonymized counts",
  {
    skip: !fixture && "supply standalone PGlite module for disposable SQL test",
  },
  async (t) => {
    const { PGlite } = await import(fixture);
    const pg = new PGlite();
    t.after(() => pg.close());
    await pg.exec(
      await readFile(
        new URL(
          "../../../docs/migrations/creator-polls-v1.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    let secret = "synthetic poll secret used only for testing";
    const store = createPostgresPollStore(
      (fn) => pg.transaction(fn),
      () => secret,
    );
    const creator = "test-creator",
      other = "test-other",
      draft = {
        kind: "choice",
        title: "Какие инструменты?",
        options: ["Поиск", "Файлы"],
      };
    const id = randomUUID(),
      create = () =>
        store.mutate(
          creator,
          parseCreatorPoll({ action: "draft", requestId: id, ...draft }),
        );
    const p = await create();
    assert.equal((await create()).id, p.id);
    assert.equal(p.status, "draft");
    await assert.rejects(
      store.get(other, id),
      (e) => e.code === "poll_not_found",
    );
    assert.equal(await store.unseen("participant"), null);
    const edit = { ...draft, title: "Новый вопрос" };
    await store.mutate(
      creator,
      parseCreatorPoll({ action: "edit", id, ...edit }),
    );
    const publish = (expected) =>
      store.mutate(
        creator,
        parseCreatorPoll({ action: "publish", id, confirmed: true, expected }),
      );
    await assert.rejects(
      publish(draft),
      (e) => e.code === "poll_review_changed",
    );
    assert.equal(await store.unseen("participant"), null);
    assert.equal((await publish(edit)).status, "published");
    assert.equal((await publish(edit)).status, "published");
    assert.equal((await store.unseen("participant")).title, edit.title);
    await assert.rejects(
      store.mutate(
        other,
        parseCreatorPoll({ action: "close", id, confirmed: true }),
      ),
      (e) => e.code === "poll_not_found",
    );
    const otherDraft = await store.mutate(
      other,
      parseCreatorPoll({ action: "draft", ...draft }),
    );
    await assert.rejects(
      store.mutate(
        other,
        parseCreatorPoll({
          action: "publish",
          id: otherDraft.id,
          confirmed: true,
          expected: draft,
        }),
      ),
      (e) => e.code === "poll_already_active",
    );
    await assert.rejects(
      store.submit(
        "participant",
        parsePollInput({ id, action: "vote", choice: 7 }),
      ),
      (e) => e.code === "invalid_poll_arguments",
    );
    const submit = (uid, v) => store.submit(uid, parsePollInput({ id, ...v }));
    const x = await Promise.all([
      submit("participant", { action: "vote", choice: 0 }),
      submit("participant", { action: "skip" }),
    ]);
    assert.equal(x[0].submitted, x[1].submitted);
    assert.equal(x.filter((a) => a.alreadyHandled).length, 1);
    assert.equal(await store.unseen("participant"), null);
    // Secret rotation must not allow repeat voting.
    const original = secret;
    secret = "different but long enough testing-only secret";
    await assert.rejects(
      submit("participant", { action: "skip" }),
      (e) => e.code === "poll_key_unavailable",
    );
    secret = original;
    for (let i = 0; i < 5; i++) {
      await submit("left" + i, { action: "vote", choice: 0 });
      await submit("right" + i, { action: "vote", choice: 1 });
      await submit("skip" + i, { action: "skip" });
    }
    assert.equal((await store.get(creator, id)).result, null);
    const closed = await store.mutate(
      creator,
      parseCreatorPoll({ action: "close", id, confirmed: true }),
    );
    assert.equal(closed.status, "closed");
    assert.equal(closed.result.suppressed, false);
    assert.equal(
      closed.result.choices[0].count +
        closed.result.choices[1].count +
        closed.result.skipped,
      16,
    );
    assert.equal(await store.unseen("newuser"), null);
    await assert.rejects(
      submit("newuser", { action: "skip" }),
      (e) => e.code === "poll_closed",
    );
    assert.equal(
      (await submit("participant", { action: "skip" })).alreadyHandled,
      true,
    );
    const rows = (await pg.query("SELECT * FROM igseek_creator.poll_responses"))
      .rows;
    assert.equal(rows.length, 16);
    assert.equal(rows[0].voter_digest.length, 64);
    assert.doesNotMatch(JSON.stringify(rows), /participant|left|right|newuser/);
    assert.equal((await store.list(other)).length, 1);
    assert.equal((await store.list(creator)).length, 1);
  },
);
