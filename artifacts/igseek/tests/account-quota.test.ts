import { test } from "node:test";
import assert from "node:assert/strict";
import { readImageQuota, reserveImageSlot } from "../src/lib/image-quota-store";
import { DAILY_PHOTO_LIMIT, PRO_HOURLY_PAID_IMAGE_LIMIT } from "../src/lib/photo-limits-server";

test("account views do not consume image slots or mix users and plans", async () => {
  // Isolate this test from the deployed database and quota providers.
  const env = process.env;
  try {
    process.env = { NODE_ENV: "test" };
    const actor = "uid:profile-test";
    for (const kind of ["free", "pro"] as const) {
      const limit = kind === "free" ? DAILY_PHOTO_LIMIT : PRO_HOURLY_PAID_IMAGE_LIMIT;
      assert.deepEqual(await readImageQuota(actor, kind), { kind, limit, used: 0 });
      assert.equal((await reserveImageSlot(actor, kind)).allowed, true);
      for (let view = 0; view < 3; view++) {
        assert.deepEqual(await readImageQuota(actor, kind), { kind, limit, used: 1 });
      }
      assert.equal((await readImageQuota("uid:other", kind)).used, 0);
    }
  } finally {
    process.env = env;
  }
});
