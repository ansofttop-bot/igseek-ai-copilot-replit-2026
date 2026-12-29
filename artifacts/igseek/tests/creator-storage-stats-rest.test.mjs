import test from "node:test";
import assert from "node:assert/strict";
import {
  creatorStorageMode,
  creatorStorageAvailable,
} from "../src/lib/creator-storage.ts";
import { readRestSubscriptionCounts } from "../src/lib/creator-stats.ts";
test("creator DB selection is deliberate and never silently falls back", () => {
  const space = { SPACE_POSTGRES_URL: "postgresql://fixture.invalid/test" };
  assert.equal(creatorStorageMode(space), "main");
  assert.equal(creatorStorageAvailable(space), false);
  assert.equal(
    creatorStorageMode({ ...space, IGSEEK_CREATOR_STORAGE: "space" }),
    "space",
  );
  assert.equal(
    creatorStorageAvailable({ ...space, IGSEEK_CREATOR_STORAGE: "space" }),
    true,
  );
  assert.equal(
    creatorStorageAvailable({
      IGSEEK_CREATOR_STORAGE: "space",
      DATABASE_URL: "postgresql://fixture.invalid/main",
    }),
    false,
  );
  assert.equal(
    creatorStorageAvailable({
      IGSEEK_CREATOR_STORAGE: "bogus",
      ...space,
      DATABASE_URL: "postgresql://fixture.invalid/main",
    }),
    false,
  );
  assert.equal(
    creatorStorageAvailable({
      DATABASE_URL: "postgresql://fixture.invalid/main",
    }),
    true,
  );
});
const cfg = { url: "https://fixture.invalid", key: "test-service-key" };
const verify = (proof) =>
  proof === "pro"
    ? { plan: "pro", startedAt: 1, expiresAt: 200 }
    : proof === "ultra"
      ? { plan: "ultra", startedAt: 1, expiresAt: 200 }
      : null;
const data = Array.from({ length: 501 }, (_, n) => ({
  user_id: "synthetic-" + n.toString().padStart(3, "0"),
  proof: n === 0 ? "pro" : n === 500 ? "ultra" : "invalid",
}));
const make = (rows, range, opts = {}) =>
  Response.json(rows, {
    status: opts.status || 200,
    headers: range ? { "content-range": range } : {},
  });
const read = (fetcher) => readRestSubscriptionCounts(cfg, verify, fetcher, 100);
test("exact paginated main REST entitlement counts include final page, not rows of other stores", async () => {
  const offsets = [];
  const out = await read(async (url, init) => {
    assert.equal(url.origin, "https://fixture.invalid");
    assert.equal(url.pathname, "/rest/v1/igseek_user_subscriptions");
    assert.equal(init.headers.authorization, "Bearer test-service-key");
    assert.equal(init.redirect, "error");
    assert.equal(init.method, "GET");
    assert.equal(url.searchParams.get("select"), "user_id,proof");
    assert.equal(url.searchParams.get("order"), "user_id.asc");
    assert.equal(init.headers.prefer, "count=exact");
    const off = Number(url.searchParams.get("offset"));
    offsets.push(off);
    const rows = data.slice(off, off + 250);
    return make(rows, `${off}-${off + rows.length - 1}/501`);
  });
  assert.deepEqual(offsets, [0, 250, 500]);
  assert.equal(out.source, "verified_rest_entitlements");
  assert.deepEqual([out.pro, out.ultra, out.total], [1, 1, 2]);
  assert.doesNotMatch(JSON.stringify(out), /test-service-key|synthetic-000/);
});
test("empty exact count is zero; a server error, absent count, count change or repeated row makes all metrics unavailable", async () => {
  const empty = await read(async () => make([], "*/0"));
  assert.equal(empty.available, true);
  assert.equal(empty.total, 0);
  const fixtures = [
    async () => make([], null),
    async () => make([], null, { status: 500 }),
    async () => make(data.slice(0, 250), "0-249/*"),
    async (url) =>
      Number(url.searchParams.get("offset")) === 0
        ? make(data.slice(0, 250), "0-249/501")
        : make(data.slice(250, 500), "250-499/502"),
    async (url) =>
      Number(url.searchParams.get("offset")) === 0
        ? make(data.slice(0, 250), "0-249/501")
        : make(data.slice(0, 250), "250-499/501"),
    async () => make(data.slice(0, 1), "0-249/501"),
    async () => make(data.slice(0, 250), "0-249/10001"),
  ];
  for (const mock of fixtures) {
    const r = await read(mock);
    assert.equal(r.available, false);
    assert.equal(r.total, null);
    assert.equal(r.pro, null);
  }
});
test("transport only accepts verified HTTPS destination and bounded results", async () => {
  await assert.doesNotReject(async () => {
    const r = await readRestSubscriptionCounts(
      { url: "http://fixture.invalid", key: "test" },
      verify,
      async () => assert.fail("no request"),
    );
    assert.equal(r.available, false);
  });
  const r = await read(async () =>
    Response.json(data.slice(0, 250), {
      headers: {
        "content-range": "0-249/501",
        "content-length": String(3 * 1024 * 1024),
      },
    }),
  );
  assert.equal(r.available, false);
});
