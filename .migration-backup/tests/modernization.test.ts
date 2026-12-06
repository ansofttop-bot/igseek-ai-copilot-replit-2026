import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { verifyFirebaseIdToken } from "../src/lib/auth-server";
import { clearIdempotencyStore, withIdempotentExecution } from "../src/lib/idempotency-server";
import {
  assertObjectKeyBelongsToUser,
  buildUserObjectKey,
  createSigV4PresignedUrl,
} from "../src/lib/object-storage";
import { buildSanitizedSandboxEnv, isWithinDirectory } from "../src/lib/flow-terminal";
import {
  getAiRouterHealthSummary,
  isProviderCircuitOpen,
  recordProviderFailure,
  recordProviderSuccess,
  resetAiCircuitBreakers,
} from "../src/lib/ai-router";
import { GROQ_FREE_MODEL } from "../src/lib/groq-free";
import {
  OPENROUTER_FREE_CHAT,
  OPENROUTER_FREE_F1,
  OPENROUTER_FREE_FALLBACK,
  OPENROUTER_FREE_INSTINCT,
  OPENROUTER_PRO_CHAT,
  OPENROUTER_PRO_F1,
  OPENROUTER_PRO_INSTINCT,
  OPENROUTER_PRO_REASONER,
  getOpenRouterFallbackChain,
  resolveOpenRouterModel,
} from "../src/lib/openrouter-deepseek";
import {
  APIMIRA_DEEPSEEK_CHAT,
  APIMIRA_DEEPSEEK_F1,
  APIMIRA_DEEPSEEK_INSTINCT,
  APIMIRA_DEEPSEEK_REASONER,
  DEEPSEEK_DIRECT_CHAT,
  DEEPSEEK_DIRECT_F1,
  DEEPSEEK_DIRECT_INSTINCT,
  DEEPSEEK_DIRECT_REASONER,
  getApimiraFallbackChain,
} from "../src/lib/deepseek-models";
import {
  PRO_HOURLY_PAID_IMAGE_LIMIT,
  PRO_HOURLY_WINDOW_MS,
  evaluateProHourlyImageRoute,
  recordProHourlyImageGeneration,
  resetProHourlyImageTracker,
} from "../src/lib/photo-limits-server";
import {
  COMPENSATION_45D_KEY_HASHES,
  PRO_LICENSE_KEY_HASHES,
  getLicenseKeyDurationDays,
  hashLicenseKey,
  isValidLicenseKeyFormat,
  normalizeLicenseKey,
} from "../src/lib/license-keys";
import {
  LicenseKeyError,
  PRO_DURATION_DAYS,
  extractProfileFallbackSubscription,
  getUserSubscriptionStatus,
  redeemLicenseKey,
  resetLocalLicenseKeyTestState,
  resolveEffectiveUserTier,
  signSubscriptionProof,
  verifySubscriptionProof,
} from "../src/lib/subscription-server";
import { handleSubscriptionRequest } from "../src/routes/api/subscription";

function signTestJwt(
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject,
  kid = "test-kid-1",
): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signingInput = Buffer.from(`${header}.${body}`, "utf8");
  const signature = crypto.sign("RSA-SHA256", signingInput, privateKey).toString("base64url");
  return `${header}.${body}.${signature}`;
}

test("Auth: verifyFirebaseIdToken accepts valid RS256 token and rejects forged/expired tokens", async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const projectId = "igseek-test-proj";
  const nowSec = Math.floor(Date.now() / 1000);
  const keyMap = new Map<string, crypto.KeyObject>([["test-kid-1", publicKey]]);

  const validToken = signTestJwt(
    {
      sub: "user_abc_123",
      email: "user@igseek.app",
      iss: `https://securetoken.google.com/${projectId}`,
      aud: projectId,
      iat: nowSec - 10,
      exp: nowSec + 3600,
    },
    privateKey,
  );

  const verified = await verifyFirebaseIdToken(validToken, {
    projectId,
    publicKeysOverride: keyMap,
    nowSec,
  });
  assert.equal(verified?.uid, "user_abc_123");
  assert.equal(verified?.email, "user@igseek.app");

  // Tampered payload must be rejected
  const parts = validToken.split(".");
  const tamperedPayload = Buffer.from(
    JSON.stringify({
      sub: "admin_forged",
      iss: `https://securetoken.google.com/${projectId}`,
      aud: projectId,
      iat: nowSec - 10,
      exp: nowSec + 3600,
    }),
  ).toString("base64url");
  const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
  assert.equal(
    await verifyFirebaseIdToken(tamperedToken, { projectId, publicKeysOverride: keyMap, nowSec }),
    null,
  );

  // Expired token must be rejected
  const expiredToken = signTestJwt(
    {
      sub: "user_abc_123",
      iss: `https://securetoken.google.com/${projectId}`,
      aud: projectId,
      iat: nowSec - 7200,
      exp: nowSec - 600,
    },
    privateKey,
  );
  assert.equal(
    await verifyFirebaseIdToken(expiredToken, { projectId, publicKeysOverride: keyMap, nowSec }),
    null,
  );
});

test("Idempotency: concurrent and sequential duplicate payment/API calls execute only once", async () => {
  clearIdempotencyStore();
  let executions = 0;

  const work = async () => {
    executions += 1;
    await new Promise((r) => setTimeout(r, 30));
    return { txnId: `txn_${executions}` };
  };

  const [a, b] = await Promise.all([
    withIdempotentExecution({ scope: "payment", actorId: "u1", key: "pay_001" }, work),
    withIdempotentExecution({ scope: "payment", actorId: "u1", key: "pay_001" }, work),
  ]);

  assert.equal(executions, 1);
  assert.equal(a.value.txnId, "txn_1");
  assert.equal(b.value.txnId, "txn_1");

  const c = await withIdempotentExecution({ scope: "payment", actorId: "u1", key: "pay_001" }, work);
  assert.equal(executions, 1);
  assert.equal(c.replayed, true);
  assert.equal(c.value.txnId, "txn_1");
});

test("Object Storage: S3 SigV4 presigned URLs enforce strict per-user tenant isolation", () => {
  const key = buildUserObjectKey("user_1", "file_99", "../../secret report.pdf");
  assert.ok(key.startsWith("users/user_1/library/"));
  assert.ok(!key.includes(".."));

  const signed = createSigV4PresignedUrl({
    config: {
      endpoint: "https://storage.yandexcloud.net",
      region: "ru-central1",
      bucket: "igseek-bucket",
      accessKeyId: "AKIA_TEST",
      secretAccessKey: "SECRET_TEST",
      forcePathStyle: true,
    },
    method: "PUT",
    ownerId: "user_1",
    objectKey: key,
    contentType: "application/pdf",
    expiresSec: 300,
  });

  assert.ok(signed.url.includes("X-Amz-Algorithm=AWS4-HMAC-SHA256"));
  assert.ok(signed.url.includes("X-Amz-Signature="));

  assert.throws(() => {
    assertObjectKeyBelongsToUser("user_2", key);
  }, /tenant isolation/i);
});

test("Flow Sandbox: strips server secrets from env and blocks prefix-sibling path traversal", () => {
  const env = buildSanitizedSandboxEnv(
    {
      PATH: "/usr/bin:/bin",
      DEEPSEEK_API_KEY: "sk-secret",
      GROQ_API_KEY: "gsk-secret",
      PLATEGA_SECRET_KEY: "platega-secret",
      POSTGRES_URL: "postgres://user:pass@host/db",
      S3_SECRET_ACCESS_KEY: "s3-secret",
      LANG: "en_US.UTF-8",
    },
    "/tmp/ws",
    "/tmp/ws/library",
  );

  assert.equal(env.DEEPSEEK_API_KEY, undefined);
  assert.equal(env.GROQ_API_KEY, undefined);
  assert.equal(env.PLATEGA_SECRET_KEY, undefined);
  assert.equal(env.POSTGRES_URL, undefined);
  assert.equal(env.S3_SECRET_ACCESS_KEY, undefined);
  assert.equal(env.HOME, "/tmp/ws");
  assert.equal(env.FLOW_LIBRARY_DIR, "/tmp/ws/library");

  assert.equal(isWithinDirectory("/tmp/ws/sub/file.txt", "/tmp/ws"), true);
  assert.equal(isWithinDirectory("/tmp/ws-evil/file.txt", "/tmp/ws"), false);
});

test("AI Router & ApiMira DeepSeek: circuit breaker works, Free & Pro use distinct economical ApiMira DeepSeek models", () => {
  resetAiCircuitBreakers();
  recordProviderFailure("deepseek-direct", 402, 1000);
  assert.equal(isProviderCircuitOpen("deepseek-direct", 2000), true);

  recordProviderSuccess("deepseek-direct");
  assert.equal(isProviderCircuitOpen("deepseek-direct", 2000), false);

  assert.equal(GROQ_FREE_MODEL, "openai/gpt-oss-120b");
  const summary = getAiRouterHealthSummary();
  assert.ok(summary && typeof summary === "object");

  const openRouterFreeModels = [
    OPENROUTER_FREE_INSTINCT,
    OPENROUTER_FREE_CHAT,
    OPENROUTER_FREE_F1,
    OPENROUTER_FREE_FALLBACK,
    ...getOpenRouterFallbackChain("free", "instinct", false),
    ...getOpenRouterFallbackChain("free", "chat", false),
    ...getOpenRouterFallbackChain("free", "f1", false),
  ];
  const openRouterProModels = [
    OPENROUTER_PRO_INSTINCT,
    OPENROUTER_PRO_CHAT,
    OPENROUTER_PRO_F1,
    OPENROUTER_PRO_REASONER,
    ...getOpenRouterFallbackChain("pro", "instinct", false),
    ...getOpenRouterFallbackChain("pro", "chat", false),
    ...getOpenRouterFallbackChain("pro", "f1", false),
    ...getOpenRouterFallbackChain("pro", "instinct", true),
  ];

  assert.equal(OPENROUTER_FREE_INSTINCT, "deepseek/deepseek-v4-flash");
  assert.equal(OPENROUTER_PRO_INSTINCT, "deepseek/deepseek-v4.1-flash");
  assert.equal(OPENROUTER_PRO_CHAT, "deepseek/deepseek-v4.1-flash-1017");

  assert.notEqual(
    resolveOpenRouterModel("free", "instinct"),
    resolveOpenRouterModel("pro", "instinct"),
  );
  assert.notEqual(
    resolveOpenRouterModel("free", "chat"),
    resolveOpenRouterModel("pro", "chat"),
  );
  assert.notEqual(
    resolveOpenRouterModel("free", "f1"),
    resolveOpenRouterModel("pro", "f1"),
  );

  for (const modelId of [...openRouterFreeModels, ...openRouterProModels]) {
    assert.match(modelId, /^deepseek\/deepseek-v4/, `Expected ApiMira deepseek/deepseek-v4* model, got ${modelId}`);
    assert.doesNotMatch(modelId, /latest$/i, `Must not use unpinned latest alias, got ${modelId}`);
  }

  const allProDeepSeekModels = [
    DEEPSEEK_DIRECT_INSTINCT,
    DEEPSEEK_DIRECT_CHAT,
    DEEPSEEK_DIRECT_F1,
    DEEPSEEK_DIRECT_REASONER,
    APIMIRA_DEEPSEEK_INSTINCT,
    APIMIRA_DEEPSEEK_CHAT,
    APIMIRA_DEEPSEEK_F1,
    APIMIRA_DEEPSEEK_REASONER,
    ...getApimiraFallbackChain("instinct", false),
    ...getApimiraFallbackChain("instinct", true),
  ];
  assert.ok(allProDeepSeekModels.length >= 8);

  const chatRouteSrc = fs.readFileSync(path.resolve("src/routes/api/chat.ts"), "utf8");
  assert.doesNotMatch(chatRouteSrc, /generateImageWithGptImage2|editImageWithGptImage2/);
  assert.match(chatRouteSrc, /generateImageWithOpenRouter/);

  const aiRouterSrc = fs.readFileSync(path.resolve("src/lib/ai-router.ts"), "utf8");
  assert.doesNotMatch(aiRouterSrc, /callGroqFreeChatStream|callGroqFreeText/);

  const androidApiSrc = fs.readFileSync(
    path.resolve("android-app/app/src/main/java/app/igseek/mobile/data/api/IGseekApiClient.kt"),
    "utf8",
  );
  assert.doesNotMatch(androidApiSrc, /text\.pollinations\.ai/);
  assert.match(androidApiSrc, /\/api\/chat|image\.pollinations\.ai/);
});

test("Pro Image Anti-Abuse: allows 4 GPT Image 2 generations per sliding hour, then falls back to Pollinations and auto-recovers", () => {
  const actor = "pro-user-antiabuse-test";
  resetProHourlyImageTracker(actor);
  const t0 = 1_700_000_000_000;

  assert.equal(PRO_HOURLY_PAID_IMAGE_LIMIT, 4);

  // 4 generations within the hour use GPT Image 2
  for (let i = 0; i < 4; i++) {
    const route = evaluateProHourlyImageRoute(actor, t0 + i * 60_000);
    assert.equal(route.usePollinationsFallback, false);
    assert.equal(route.remainingPaid, 4 - i);
    recordProHourlyImageGeneration(actor, t0 + i * 60_000);
  }

  // 5th generation inside the rolling hour switches to Pollinations with user-facing notice info
  const blocked = evaluateProHourlyImageRoute(actor, t0 + 10 * 60_000);
  assert.equal(blocked.usePollinationsFallback, true);
  assert.equal(blocked.remainingPaid, 0);
  assert.ok(blocked.retryAfterMinutes >= 49 && blocked.retryAfterMinutes <= 51);
  assert.equal(blocked.resetAt, t0 + PRO_HOURLY_WINDOW_MS);

  // Pollinations fallback does NOT record GPT Image 2 timestamps; once oldest timestamp ages past 60m, GPT Image 2 automatically returns
  const recovered = evaluateProHourlyImageRoute(actor, t0 + PRO_HOURLY_WINDOW_MS + 1_000);
  assert.equal(recovered.usePollinationsFallback, false);
  assert.equal(recovered.remainingPaid, 1);

  resetProHourlyImageTracker(actor);
});

test("Subscription HMAC Proof: bound strictly to owner UID and rejects tampering", () => {
  const startedAt = Date.now();
  const expiresAt = startedAt + 86_400_000;
  const proof = signSubscriptionProof({
    uid: "uid_owner_1",
    plan: "pro",
    startedAt,
    expiresAt,
    txnId: "key_test_1",
  });
  assert.equal(verifySubscriptionProof(proof, "uid_owner_1")?.expiresAt, expiresAt);
  assert.equal(verifySubscriptionProof(proof, "uid_attacker_2"), null);
  assert.equal(verifySubscriptionProof(`${proof}x`, "uid_owner_1"), null);
});

test("License Keys: contains 69 unique SHA-256 hashes (65 x 30d + 4 x 45d), activates once, then permanently dies", async () => {
  assert.equal(PRO_LICENSE_KEY_HASHES.size, 69);
  assert.equal(COMPENSATION_45D_KEY_HASHES.size, 4);
  for (const h of PRO_LICENSE_KEY_HASHES) {
    assert.match(h, /^[a-f0-9]{64}$/);
  }
  for (const h of COMPENSATION_45D_KEY_HASHES) {
    assert.equal(PRO_LICENSE_KEY_HASHES.has(h), true);
    assert.equal(getLicenseKeyDurationDays(h), 45);
  }

  // Normalization & format check
  const testKey = "IGSK-ABCD-EFGH-2345";
  assert.equal(normalizeLicenseKey("  igskabcdefgh2345 "), testKey);
  assert.equal(isValidLicenseKeyFormat(testKey), true);
  assert.equal(isValidLicenseKeyFormat("IGSK-0000-1111-OOOO"), false);
  // Regression: duration codes D1 / M1 / Y1 contain "1" and must pass the format check.
  for (const key of ["IGSK-M1AB-CDEF-GH23", "IGSK-D1AB-CDEF-GH23", "IGSK-Y1AB-CDEF-GH23"]) {
    assert.equal(isValidLicenseKeyFormat(key), true);
  }
  // Cyrillic look-alikes typed on a Russian layout are normalized to Latin.
  assert.equal(normalizeLicenseKey("igsk м1ав сdеf gн23"), "IGSK-M1AB-CDEF-GH23");

  const testHash = hashLicenseKey(testKey);
  resetLocalLicenseKeyTestState(testHash);

  const allowedOverride = new Set([testHash]);
  const user1 = { id: "user_buyer_1", client: null, token: "fake.jwt.token", isJwt: true };
  const user2 = { id: "user_buyer_2", client: null, token: "fake.jwt.token", isJwt: true };

  // First activation succeeds -> 30 days of Pro
  const first = await redeemLicenseKey(user1, "  igsk-abcd-efgh-2345  ", {
    skipFirestore: true,
    extraAllowedHashes: allowedOverride,
  });
  assert.equal(first.redeemed, true);
  assert.equal(first.subscription.isPro, true);
  assert.equal(first.subscription.plan, "pro");
  assert.equal(first.subscription.durationDays, PRO_DURATION_DAYS);
  assert.equal(first.subscription.daysLeft, 30);
  assert.ok(first.subscription.proof);

  // Fast-path tier resolution succeeds immediately from signed proof
  const tierFast = await resolveEffectiveUserTier(user1, first.subscription.proof);
  assert.equal(tierFast.isPro, true);
  assert.equal(tierFast.tier, "pro");

  // Second attempt by ANY user fails permanently with 409 (key is dead!)
  await assert.rejects(
    () =>
      redeemLicenseKey(user2, testKey, {
        skipFirestore: true,
        extraAllowedHashes: allowedOverride,
      }),
    (err: unknown) => err instanceof LicenseKeyError && err.status === 409,
  );

  // Unknown key fails with 400
  await assert.rejects(
    () =>
      redeemLicenseKey(user2, "IGSK-ZZZZ-YYYY-9999", {
        skipFirestore: true,
        extraAllowedHashes: allowedOverride,
      }),
    (err: unknown) => err instanceof LicenseKeyError && err.status === 400,
  );

  resetLocalLicenseKeyTestState(testHash);
});

test("License Keys: a client-created redeemed_keys record cannot inflate duration or start date", async () => {
  const key = "IGSK-M2CD-EFGH-2346";
  const keyHash = hashLicenseKey(normalizeLicenseKey(key));
  const uid = `key_tamper_${Date.now()}`;
  const future = new Date(Date.now() + 300 * 86_400_000).toISOString();
  const realFetch = globalThis.fetch;
  let recordFetches = 0;
  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

  resetLocalLicenseKeyTestState(keyHash);
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(typeof input === "string" ? input : input?.url || "");
    if (url.includes("identitytoolkit.googleapis.com")) return json({ users: [] });
    if (url.includes("/redeemed_keys?")) return json({ error: { code: 409 } }, 409);
    if (url.includes("/redeemed_keys/")) {
      recordFetches += 1;
      return json({
        fields: {
          redeemedBy: { stringValue: uid },
          redeemedAt: { stringValue: future },
          durationDays: { integerValue: "45" },
        },
      });
    }
    if (url.includes("/profiles/")) {
      if (String(init?.method || "GET").toUpperCase() === "PATCH") return json({});
      return json({}, 404);
    }
    return json({}, 404);
  }) as typeof fetch;

  try {
    const result = await redeemLicenseKey(
      { id: uid, token: "fake.jwt.token", isJwt: true } as any,
      key,
      { extraAllowedHashes: new Set([keyHash]) },
    );
    assert.ok(recordFetches > 0, "the pre-created record must be inspected");
    assert.equal(result.redeemed, true);
    assert.equal(result.subscription.isPro, true);
    assert.equal(result.subscription.durationDays, PRO_DURATION_DAYS);
    assert.ok(
      result.subscription.daysLeft <= PRO_DURATION_DAYS,
      "future redeemedAt and durationDays=45 must not extend a 30-day key",
    );
  } finally {
    globalThis.fetch = realFetch;
    resetLocalLicenseKeyTestState(keyHash);
  }
});

test("Subscription Sync: GET /api/subscription returns 401 on expired/invalid Bearer token and 200 Free when anonymous", async () => {
  const anonRes = await handleSubscriptionRequest(
    new Request("https://igseek.app/api/subscription", { method: "GET" }),
  );
  assert.equal(anonRes.status, 200);
  const anonBody = (await anonRes.json()) as { isPro: boolean; plan: string };
  assert.equal(anonBody.isPro, false);
  assert.equal(anonBody.plan, "free");

  const expiredRes = await handleSubscriptionRequest(
    new Request("https://igseek.app/api/subscription", {
      method: "GET",
      headers: { Authorization: "Bearer expired.invalid.jwt" },
    }),
  );
  assert.equal(expiredRes.status, 401);
});

test("Subscription Sync: extractProfileFallbackSubscription recovers pro_lifetime and unexpired plan:pro profiles", () => {
  const now = Date.now();
  const lifetime = extractProfileFallbackSubscription("u_life", { pro_lifetime: true }, now);
  assert.equal(lifetime.isLifetime, true);
  assert.ok(lifetime.active && lifetime.active.expiresAt > now);

  const futureExp = new Date(now + 10 * 86_400_000).toISOString();
  const activePro = extractProfileFallbackSubscription(
    "u_pro",
    { plan: "pro", subscription_expires_at: futureExp, subscription_txn_id: "key_abc" },
    now,
  );
  assert.equal(activePro.isLifetime, false);
  assert.ok(activePro.active && activePro.active.expiresAt > now);
  assert.equal(activePro.active.txnId, "key_abc");

  const pastExp = new Date(now - 86_400_000).toISOString();
  const expiredPro = extractProfileFallbackSubscription(
    "u_exp",
    { plan: "pro", subscription_expires_at: pastExp },
    now,
  );
  assert.equal(expiredPro.active, null);
  assert.ok(expiredPro.expired);
});

test("Subscription Security: self-written profile Pro is rejected unless redeemed_keys corroborates it; signed proof still grants Pro", async () => {
  const realFetch = globalThis.fetch;
  const knownHash = [...PRO_LICENSE_KEY_HASHES][0];
  const guessedTxnId = `key_${knownHash.slice(0, 12)}`;
  const profileByUid = new Map<string, Record<string, unknown>>();
  const redeemedByHash = new Map<
    string,
    { redeemedBy: string; redeemedAt: string; durationDays: number }
  >();

  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const toFirestoreFields = (fields: Record<string, unknown>) => ({
    fields: Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key,
        typeof value === "boolean"
          ? { booleanValue: value }
          : typeof value === "number"
            ? { integerValue: String(value) }
            : { stringValue: String(value) },
      ]),
    ),
  });

  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(typeof input === "string" ? input : input?.url || "");
    if (url.includes("identitytoolkit.googleapis.com")) {
      return json({ users: [] });
    }
    const profileMatch = url.match(/\/profiles\/([^?/]+)/);
    if (profileMatch) {
      const uid = decodeURIComponent(profileMatch[1]);
      if (String(init?.method || "GET").toUpperCase() === "PATCH") return json({});
      const fields = profileByUid.get(uid);
      return fields ? json(toFirestoreFields(fields)) : json({}, 404);
    }
    const keyMatch = url.match(/\/redeemed_keys\/([^?/]+)/);
    if (keyMatch) {
      const record = redeemedByHash.get(decodeURIComponent(keyMatch[1]));
      return record ? json(toFirestoreFields(record as any)) : json({}, 404);
    }
    return json({});
  }) as typeof fetch;

  try {
    const now = Date.now();
    const farFuture = new Date(now + 500 * 86_400_000).toISOString();
    const token = "test-firebase-jwt";

    // 1) Owner-writable `pro_lifetime` flag with a guessed key txn, but no
    //    immutable redeemed_keys record -> must stay Free.
    const spoofLifetimeUid = `sec_spoof_life_${now}`;
    profileByUid.set(spoofLifetimeUid, {
      plan: "pro",
      pro_lifetime: true,
      subscription_expires_at: farFuture,
      subscription_txn_id: guessedTxnId,
    });
    const spoofedLifetime = await getUserSubscriptionStatus({
      id: spoofLifetimeUid,
      token,
      isJwt: true,
    } as any);
    assert.equal(
      spoofedLifetime.isPro,
      false,
      "unsigned pro_lifetime/profile plan must not grant Pro",
    );

    // 2) Owner-writable `plan: "pro"` with a far-future expiry, still unsigned
    //    and without a redemption record -> must stay Free.
    const spoofPlanUid = `sec_spoof_plan_${now}`;
    profileByUid.set(spoofPlanUid, {
      plan: "pro",
      subscription_status: "active",
      subscription_expires_at: farFuture,
      subscription_txn_id: guessedTxnId,
    });
    const spoofedPlan = await getUserSubscriptionStatus({
      id: spoofPlanUid,
      token,
      isJwt: true,
    } as any);
    assert.equal(spoofedPlan.isPro, false, "unsigned plan:pro must not grant Pro");

    // 3) A real redeemed_keys record for this user makes the fallback valid,
    //    and the period is rebuilt from redeemedAt/durationDays instead of the
    //    profile's tampered far-future expiry.
    const legitUid = `sec_legit_${now}`;
    const redeemedAt = new Date(now - 2 * 86_400_000).toISOString();
    profileByUid.set(legitUid, {
      plan: "pro",
      subscription_expires_at: farFuture,
      subscription_txn_id: guessedTxnId,
    });
    redeemedByHash.set(knownHash, { redeemedBy: legitUid, redeemedAt, durationDays: 30 });
    const legit = await getUserSubscriptionStatus({
      id: legitUid,
      token,
      isJwt: true,
    } as any);
    assert.equal(legit.isPro, true, "corroborated redemption must grant Pro");
    assert.ok(
      legit.daysLeft <= 30,
      "expiry must be recomputed from the immutable redemption record",
    );

    // 3b) `redeemed_keys` is written through the client Firebase SDK, so a
    //     buyer can pre-write a far-future redeemedAt and an inflated
    //     durationDays. The server must clamp the date and use the canonical
    //     key duration, never the document's values.
    const tamperHash = [...PRO_LICENSE_KEY_HASHES].find(
      (hash) => hash !== knownHash && !COMPENSATION_45D_KEY_HASHES.has(hash),
    );
    assert.ok(tamperHash);
    const tamperUid = `sec_tamper_${now}`;
    profileByUid.set(tamperUid, {
      plan: "pro",
      subscription_expires_at: farFuture,
      subscription_txn_id: `key_${tamperHash!.slice(0, 12)}`,
    });
    redeemedByHash.set(tamperHash!, {
      redeemedBy: tamperUid,
      redeemedAt: new Date(now + 300 * 86_400_000).toISOString(),
      durationDays: 45,
    });
    const tampered = await getUserSubscriptionStatus({
      id: tamperUid,
      token,
      isJwt: true,
    } as any);
    assert.equal(tampered.isPro, true);
    assert.ok(
      tampered.daysLeft <= 30,
      "future redeemedAt and inflated durationDays must not extend Pro",
    );

    // 4) A signed proof stored in the profile is still trusted without a
    //    redeemed_keys lookup (payment providers never write that record).
    const signedUid = `sec_signed_${now}`;
    const proof = signSubscriptionProof({
      uid: signedUid,
      plan: "pro",
      txnId: "key_signed_provider",
      startedAt: now - 86_400_000,
      expiresAt: now + 29 * 86_400_000,
      durationDays: 30,
    });
    profileByUid.set(signedUid, { plan: "pro", subscription_proof: proof });
    const signed = await getUserSubscriptionStatus({
      id: signedUid,
      token,
      isJwt: true,
    } as any);
    assert.equal(signed.isPro, true, "valid signed proof must still grant Pro");
    assert.ok(typeof signed.proof === "string" && signed.proof.includes("."));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("PostgreSQL Migrations: UP and DOWN SQL files contain strict RLS and rollback", () => {
  const upSql = fs.readFileSync(path.resolve("migrations/001_library_and_payments_rls.sql"), "utf8");
  const downSql = fs.readFileSync(path.resolve("migrations/001_library_and_payments_rls.down.sql"), "utf8");

  assert.match(upSql, /ENABLE ROW LEVEL SECURITY/i);
  assert.match(upSql, /FORCE ROW LEVEL SECURITY/i);
  assert.match(upSql, /current_setting\('app\.current_user_id', true\)/i);
  assert.match(downSql, /DROP TABLE IF EXISTS library_files/i);
});
