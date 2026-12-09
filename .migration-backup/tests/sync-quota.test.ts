import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Resolve the temporary data directory before importing modules that capture
// getWritableDataDir() at module load time.
const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "igseek-sync-quota-"));
process.env.DATA_DIR = TEMP_DATA_DIR;
delete process.env.SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.VITE_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.SUPABASE_SECRET_KEY;
delete process.env.SUPABASE_ANON_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
delete process.env.VITE_SUPABASE_ANON_KEY;
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.SUPABASE_DB_URL;

const { deleteSyncedDocs, listSyncedDocs, upsertSyncedDoc } = await import(
  "../src/lib/sync-server"
);
const { createMemory, deleteMemory, listAllMemories } = await import(
  "../src/lib/memory-server"
);
const photoLimits = await import("../src/lib/photo-limits-server");

test("Sync delete by field/value removes matching docs only for the authenticated tenant", async () => {
  const u1 = "sync_tenant_u1";
  const u2 = "sync_tenant_u2";

  await upsertSyncedDoc(u1, "chat_messages", "m1", {
    chat_id: "chat_1",
    content: "one",
    updated_at: "2026-01-01T10:00:00.000Z",
  });
  await upsertSyncedDoc(u1, "chat_messages", "m2", {
    chat_id: "chat_1",
    content: "two",
    updated_at: "2026-01-01T10:01:00.000Z",
  });
  await upsertSyncedDoc(u1, "chat_messages", "m3", {
    chat_id: "chat_2",
    content: "three",
    updated_at: "2026-01-01T10:02:00.000Z",
  });
  await upsertSyncedDoc(u2, "chat_messages", "m1", {
    chat_id: "chat_1",
    content: "other tenant",
    updated_at: "2026-01-01T10:03:00.000Z",
  });

  const removed = await deleteSyncedDocs(u1, "chat_messages", {
    field: "chat_id",
    value: "chat_1",
  });
  assert.equal(removed, 2);

  const u1Left = await listSyncedDocs(u1, "chat_messages");
  assert.deepEqual(u1Left.map((d) => d.id), ["m3"]);

  const u2Left = await listSyncedDocs(u2, "chat_messages");
  assert.deepEqual(u2Left.map((d) => d.id), ["m1"]);
  assert.equal(u2Left[0].content, "other tenant");
});

test("Free photo quota: server counts every generation, blocks the 6th and ignores spoofed client hints", () => {
  assert.equal(photoLimits.DAILY_PHOTO_LIMIT, 5);

  const actor = `uid:quota-test-${Date.now()}`;
  const initial = photoLimits.checkServerPhotoQuota(actor, undefined);
  assert.equal(initial.allowed, true);
  assert.equal(initial.used, 0);

  for (let i = 1; i <= 5; i += 1) {
    const consumed = photoLimits.consumeServerPhotoQuota(actor, undefined);
    assert.equal(consumed.used, i);
    assert.equal(consumed.limit, 5);
  }

  const blocked = photoLimits.checkServerPhotoQuota(actor, undefined);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.used, 5);
  assert.ok(blocked.resetAt > Date.now());

  // A client that clears local storage cannot reset the server-side counter.
  const spoofed = photoLimits.checkServerPhotoQuota(actor, { used: 0, resetAt: 0 });
  assert.equal(spoofed.used, 5);
  assert.equal(spoofed.allowed, false);
});

test("Free photo quota: legitimate client hint can migrate older local usage", () => {
  const actor = `uid:quota-migrate-${Date.now()}`;
  const migrated = photoLimits.checkServerPhotoQuota(actor, { used: 3, resetAt: 0 });
  assert.equal(migrated.used, 3);
  assert.equal(migrated.allowed, true);

  const next = photoLimits.consumeServerPhotoQuota(actor, { used: 3, resetAt: 0 });
  assert.equal(next.used, 4);
});

test("Free photo quota: failed generation releases the reserved slot", () => {
  const actor = `uid:quota-release-${Date.now()}`;
  photoLimits.consumeServerPhotoQuota(actor, undefined);
  photoLimits.consumeServerPhotoQuota(actor, undefined);
  const reserved = photoLimits.consumeServerPhotoQuota(actor, undefined);
  assert.equal(reserved.used, 3);

  const released = photoLimits.releaseServerPhotoQuota(actor);
  assert.equal(released.used, 2);
  assert.equal(released.resetAt, 0);

  const afterRelease = photoLimits.checkServerPhotoQuota(actor, undefined);
  assert.equal(afterRelease.allowed, true);
  assert.equal(afterRelease.used, 2);
});

test("Free photo quota: anonymous actor keys are IP-anchored and cannot be rotated via device fingerprints", () => {
  const makeRequest = (fp: string) =>
    new Request("https://igseek.app/api/chat", {
      headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1", "x-device-fp": fp },
    });
  const fp1 = "a".repeat(24);
  const fp2 = "b".repeat(24);
  const key1 = photoLimits.resolvePhotoQuotaActorKey(makeRequest(fp1), null, fp1);
  const key2 = photoLimits.resolvePhotoQuotaActorKey(makeRequest(fp2), null, fp2);
  assert.equal(key1, "ip:203.0.113.9");
  assert.equal(key2, key1, "rotating the fingerprint must not mint a new quota bucket");

  const authedKey = photoLimits.resolvePhotoQuotaActorKey(makeRequest(fp1), "uid_quota_user", fp1);
  assert.equal(authedKey, "uid:uid_quota_user");

  const localOnly = photoLimits.resolvePhotoQuotaActorKey(
    new Request("https://igseek.app/api/chat"),
    null,
    fp1,
  );
  assert.equal(localOnly, `dev:${fp1}`);
});

test("Memory delete is tenant-scoped and cannot erase another user's memory", async () => {
  const tokenA = `local_tenant_a_${Date.now()}`;
  const tokenB = `local_tenant_b_${Date.now()}`;

  const memoryA = await createMemory(tokenA, tokenA, { content: "secret A" });
  const memoryB = await createMemory(tokenB, tokenB, { content: "secret B" });

  // A caller can only delete by id; ids are not an authorization boundary.
  await deleteMemory(tokenA, memoryB.id);
  const bRows = await listAllMemories(null, tokenB, tokenB);
  assert.ok(
    bRows.some((row) => row.id === memoryB.id),
    "user B memory must survive a delete issued by user A",
  );

  await deleteMemory(tokenA, memoryA.id);
  const aRows = await listAllMemories(null, tokenA, tokenA);
  assert.equal(aRows.some((row) => row.id === memoryA.id), false);
});

test("Memory delete rejects unauthenticated callers", async () => {
  await assert.rejects(() => deleteMemory("", "loc_missing"), /авторизация/i);
  await assert.rejects(() => deleteMemory("not-a-valid-token", "loc_missing"), /авторизация/i);
});
