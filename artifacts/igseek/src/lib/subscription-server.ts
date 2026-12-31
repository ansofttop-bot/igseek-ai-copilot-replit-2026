import { OWNER_MANAGED_TXN_PREFIX, isManagedSubscriptionTxn, readManagedSubscription } from "./owner-management-store";
import crypto from "node:crypto";
import { NEWYEAR_KEY_HASH, NEWYEAR_TXN_PREFIX, NEWYEAR_LIMIT, PromoSoldOutError, calculateNewYearReward, newYearStore } from "./newyear-promo";
import { TEN_YEAR_TERM, LIFETIME_TERM, addSubscriptionTerm, isLifetimeTerm } from "./subscription-term";
import fs from "node:fs";
import path from "node:path";
import firebaseConfig from "../../firebase-applet-config.json";
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import { getWritableDataDir } from "./server-data-dir";
import {
  isSupabaseRestConfigured,
  supabaseRestInsertAtomic,
  supabaseRestSelect,
  supabaseRestUpsert,
} from "./supabase-rest";
import type { AuthedUser } from "./memory-server";
import {
  findKnownLicenseHashesByPrefix,
  getLicenseKeyDurationDays,
  getLicenseKeyTier,
  hashLicenseKey,
  isKnownLicenseKeyHash,
  isOwnerBoundLifetimeUltraKey,
  matchesOwnerBoundLifetimeUltraUid,
  isOwnerBoundLifetimeUltraTxn,
  isValidLicenseKeyFormat,
  normalizeLicenseKey,
  type LicenseKeyTier,
} from "./license-keys";

export const PRO_DURATION_DAYS = 30;
export const PRO_DURATION_MS = PRO_DURATION_DAYS * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const LIFETIME_DURATION_DAYS = LIFETIME_TERM;
const LIFETIME_DISPLAY_DAYS = 9999;

const REDEEMED_KEYS_FILE = path.join(getWritableDataDir(), "redeemed-license-keys.json");

const PROJECT_ID = (
  process.env.FIREBASE_PROJECT_ID ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  (firebaseConfig as any).projectId ||
  ""
).trim();
const DATABASE_ID =
  (
    process.env.FIREBASE_DATABASE_ID ||
    process.env.VITE_FIREBASE_DATABASE_ID ||
    (firebaseConfig as any).firestoreDatabaseId ||
    "(default)"
  ).trim() || "(default)";
const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${encodeURIComponent(DATABASE_ID)}/documents`;

export type SubscriptionPlan = "free" | "pro" | "ultra";

export interface SubscriptionState {
  plan: SubscriptionPlan;
  isPro: boolean;
  isUltra: boolean;
  status: "active" | "expired" | "free";
  startedAt: string | null;
  expiresAt: string | null;
  daysLeft: number;
  lastKeyId: string | null;
  durationDays: number;
  proof?: string;
}

interface SignedProofPayload {
  uid: string;
  plan: "pro" | "ultra";
  txnId: string;
  startedAt: number;
  expiresAt: number;
  durationDays?: number;
}

interface LocalRedeemedRecord {
  redeemedBy: string;
  redeemedAt: string;
  durationDays: number;
  plan?: "pro" | "ultra";
}

function planRank(plan: SubscriptionPlan | string | null | undefined): number {
  if (plan === "ultra") return 2;
  if (plan === "pro") return 1;
  return 0;
}

function pickBestActivePayload(
  candidates: Array<SignedProofPayload | null | undefined>,
  now = Date.now(),
): SignedProofPayload | null {
  let best: SignedProofPayload | null = null;
  for (const c of candidates) {
    if (!c || c.expiresAt <= now) continue;
    if (!best) {
      best = c;
      continue;
    }
    const rC = planRank(c.plan);
    const rB = planRank(best.plan);
    if (rC > rB || (rC === rB && c.expiresAt > best.expiresAt)) {
      best = c;
    }
  }
  return best;
}

export class LicenseKeyError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "LicenseKeyError";
    this.status = status;
  }
}

// SUBSCRIPTION_SIGNING_SECRET (>= 32 bytes) must be set in environment; no public fallback secrets.

const TIER_CACHE = new Map<
  string,
  {
    plan: SubscriptionPlan;
    isPro: boolean;
    isUltra: boolean;
    expiresAtMs: number;
    startedAtMs?: number;
    durationDays?: number;
    txnId?: string;
    proof?: string;
    checkedAt: number;
  }
>();
const TIER_CACHE_TTL_MS = 120_000;
const PROMO_CACHE=new Map<string,{checkedAt:number;proof:SignedProofPayload|null}>();
const SELF_HEAL_COOLDOWN = new Map<string, number>();
const SELF_HEAL_COOLDOWN_MS = 15 * 60 * 1000;

// In-memory lock set + failed-attempt sliding window limiter (10 failures / 15 min)
const IN_MEMORY_REDEEMED = new Set<string>();
const IN_FLIGHT_KEYS = new Set<string>();
const FAILED_ATTEMPTS = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 10;

let pgTablesInitPromise: Promise<void> | null = null;

async function ensurePostgresSubTables(): Promise<boolean> {
  if (!isPostgresConfigured()) return false;
  if (!pgTablesInitPromise) {
    pgTablesInitPromise = (async () => {
      const pool = getPostgresPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS igseek_redeemed_keys (
          key_hash TEXT PRIMARY KEY,
          redeemed_by TEXT NOT NULL,
          redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          duration_days INTEGER NOT NULL DEFAULT 30
        );
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS igseek_user_subscriptions (
          user_id TEXT PRIMARY KEY,
          plan TEXT NOT NULL DEFAULT 'free',
          status TEXT NOT NULL DEFAULT 'free',
          started_at TIMESTAMPTZ,
          expires_at TIMESTAMPTZ,
          txn_id TEXT,
          duration_days INTEGER NOT NULL DEFAULT 30,
          proof TEXT,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
    })().catch((err) => {
      pgTablesInitPromise = null;
      throw err;
    });
  }
  try {
    await pgTablesInitPromise;
    return true;
  } catch (err) {
    console.warn("[subscription-pg] Schema init skipped:", err);
    return false;
  }
}

function deriveFallbackSigningSecret(): string {
  const seed = [
    (process.env.LICENSE_KEY_SIGNING_SECRET || "").trim(),
    (process.env.AIKEYS_API_KEY || "").trim(),
    (process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || (firebaseConfig as any).apiKey || "").trim(),
    PROJECT_ID || "igseek-ai",
    "igseek-sub-proof-signing-v2",
  ]
    .filter(Boolean)
    .join(":");
  return crypto.createHash("sha256").update(seed, "utf8").digest("hex");
}

function getSigningSecret(): string {
  const explicit = (process.env.SUBSCRIPTION_SIGNING_SECRET || "").trim();
  if (Buffer.byteLength(explicit, "utf8") >= 32) {
    return explicit;
  }
  return deriveFallbackSigningSecret();
}

function getVerificationSecrets(): string[] {
  const out: string[] = [];
  const explicit = (process.env.SUBSCRIPTION_SIGNING_SECRET || "").trim();
  if (Buffer.byteLength(explicit, "utf8") >= 32) {
    out.push(explicit);
  }
  const fallback = deriveFallbackSigningSecret();
  if (!out.includes(fallback)) out.push(fallback);
  return out;
}

export function signSubscriptionProof(payload: SignedProofPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySubscriptionProof(token:string|null|undefined,expectedUid:string):SignedProofPayload|null {
  return verifyProof(token,expectedUid,false);
}
// Owner grants are valid only when the online private store confirms the
// current version. Never accept these proofs as bearer/profile/cache proof.
export function verifyManagedSubscriptionProof(token:string|null|undefined,expectedUid:string):SignedProofPayload|null {
  const p=verifyProof(token,expectedUid,true);
  if(!p||!/^owner-managed:[a-f0-9-]{36}$/.test(p.txnId)||
    !Number.isSafeInteger(p.startedAt)||!Number.isSafeInteger(p.expiresAt)||
    !Number.isSafeInteger(p.durationDays)||p.durationDays!<1||p.durationDays!>36500||
    p.expiresAt!==addSubscriptionTerm(p.startedAt,p.durationDays!))return null;
  return p;
}
function verifyProof(
  token: string | null | undefined,
  expectedUid: string,
  managed:boolean,
): SignedProofPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const sigBuf = Buffer.from(sig);
  let signatureMatched = false;
  const explicit=(process.env.SUBSCRIPTION_SIGNING_SECRET||"").trim();
  const verificationSecrets=managed?(Buffer.byteLength(explicit)>=32?[explicit]:[]):getVerificationSecrets();
  for (const secret of verificationSecrets) {
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(encoded)
      .digest("base64url");
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      signatureMatched = true;
      break;
    }
  }
  if (!signatureMatched) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as SignedProofPayload;
    if (
      !parsed ||
      (parsed.plan !== "pro" && parsed.plan !== "ultra") ||
      parsed.uid !== expectedUid ||
      typeof parsed.expiresAt !== "number" ||
      typeof parsed.startedAt !== "number" ||
      typeof parsed.txnId !== "string" || !parsed.txnId ||
      isManagedSubscriptionTxn(parsed.txnId)!==managed ||
      (isOwnerBoundLifetimeUltraTxn(parsed.txnId) && !matchesOwnerBoundLifetimeUltraUid(expectedUid, parsed.txnId))
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function resolveDurationDays(
  startedAtIso: string | null,
  expiresAtIso: string | null,
  explicitDays?: number | null,
): number {
  if (explicitDays && Number.isFinite(explicitDays) && explicitDays >= 1) {
    return Math.round(explicitDays);
  }
  if (startedAtIso && expiresAtIso) {
    const diffMs = Date.parse(expiresAtIso) - Date.parse(startedAtIso);
    if (Number.isFinite(diffMs) && diffMs > 0) {
      if (diffMs >= LIFETIME_DURATION_DAYS * DAY_MS) return LIFETIME_DURATION_DAYS;
      if (Date.parse(expiresAtIso) === addSubscriptionTerm(Date.parse(startedAtIso), TEN_YEAR_TERM)) return TEN_YEAR_TERM;
      if (diffMs >= TEN_YEAR_TERM * DAY_MS) return Math.round(diffMs / DAY_MS);
      if (diffMs >= 40 * DAY_MS) return 45;
      const exactDays = Math.round(diffMs / DAY_MS);
      if (exactDays >= 1) return exactDays;
    }
  }
  return PRO_DURATION_DAYS;
}

function isLifetimePayload(payload: Pick<SignedProofPayload, "txnId" | "durationDays" | "expiresAt">, _now = Date.now()): boolean {
  return isLifetimeTerm({ lastKeyId: payload.txnId, durationDays: payload.durationDays });
}

export function extractProfileFallbackSubscription(
  uid: string,
  profile: Record<string, any> | null | undefined,
  now = Date.now(),
): { active: SignedProofPayload | null; expired: SignedProofPayload | null; isLifetime: boolean } {
  if (!profile) return { active: null, expired: null, isLifetime: false };

  const lifetime = profile.pro_lifetime === true || profile.proLifetime === true;
  const rawPlan = String(profile.plan || "").trim().toLowerCase();
  const rawStatus = String(
    profile.subscription_status ?? profile.subscriptionStatus ?? "",
  )
    .trim()
    .toLowerCase();
  const rawStarted = profile.subscription_started_at ?? profile.subscriptionStartedAt ?? null;
  const rawExpires = profile.subscription_expires_at ?? profile.subscriptionExpiresAt ?? null;
  const rawTxnId = String(
    profile.subscription_txn_id ?? profile.subscriptionTxnId ?? "",
  ).trim();

  if(isManagedSubscriptionTxn(rawTxnId))return {active:null,expired:null,isLifetime:false};
  const parsedStarted = rawStarted ? Date.parse(String(rawStarted)) : NaN;
  const startedAt = Number.isFinite(parsedStarted) && parsedStarted > 0 ? parsedStarted : now;
  const parsedExpires = rawExpires ? Date.parse(String(rawExpires)) : NaN;

  if (lifetime) {
    const expiresAt =
      Number.isFinite(parsedExpires) && parsedExpires > now + 3650 * DAY_MS
        ? parsedExpires
        : now + LIFETIME_DURATION_DAYS * DAY_MS;
    return {
      active: {
        uid,
        plan: "pro",
        txnId: rawTxnId || "pro_lifetime",
        startedAt,
        expiresAt,
        durationDays: LIFETIME_DURATION_DAYS,
      },
      expired: null,
      isLifetime: true,
    };
  }

  if (rawPlan === "pro" || rawPlan === "ultra") {
    const resolvedPlan: "pro" | "ultra" = rawPlan === "ultra" ? "ultra" : "pro";
    if (Number.isFinite(parsedExpires) && parsedExpires > 0) {
      const durationDays = resolveDurationDays(
        rawStarted ? String(rawStarted) : null,
        String(rawExpires),
        null,
      );
      const payload: SignedProofPayload = {
        uid,
        plan: resolvedPlan,
        txnId: rawTxnId || `${resolvedPlan}_account`,
        startedAt: Math.min(startedAt, parsedExpires - DAY_MS),
        expiresAt: parsedExpires,
        durationDays,
      };
      if (parsedExpires > now) {
        return { active: payload, expired: null, isLifetime: false };
      }
      return { active: null, expired: payload, isLifetime: false };
    }

    if (rawStatus === "active" || rawTxnId.length > 0) {
      const baseStart = Number.isFinite(parsedStarted) && parsedStarted > 0 ? parsedStarted : now;
      const expiresAt = baseStart + PRO_DURATION_MS;
      const payload: SignedProofPayload = {
        uid,
        plan: resolvedPlan,
        txnId: rawTxnId || `${resolvedPlan}_account`,
        startedAt: baseStart,
        expiresAt,
        durationDays: PRO_DURATION_DAYS,
      };
      if (expiresAt > now) {
        return { active: payload, expired: null, isLifetime: false };
      }
      return { active: null, expired: payload, isLifetime: false };
    }
  }

  return { active: null, expired: null, isLifetime: false };
}

// ---------- Sliding-window brute-force protection ----------
function checkRateLimit(actorKey: string, now = Date.now()): void {
  const existing = FAILED_ATTEMPTS.get(actorKey) || [];
  const recent = existing.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_FAILURES) {
    FAILED_ATTEMPTS.set(actorKey, recent);
    throw new LicenseKeyError(
      "Слишком много неудачных попыток ввода ключа. Повторите через 15 минут.",
      429,
    );
  }
  if (recent.length !== existing.length) {
    FAILED_ATTEMPTS.set(actorKey, recent);
  }
}

function recordFailedAttempt(actorKey: string, now = Date.now()): void {
  const existing = FAILED_ATTEMPTS.get(actorKey) || [];
  const recent = existing.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  recent.push(now);
  FAILED_ATTEMPTS.set(actorKey, recent);
}

// ---------- Local single-use key persistence (fast cache + test/local store) ----------
function readLocalRedeemedStore(): Record<string, LocalRedeemedRecord> {
  try {
    if (!fs.existsSync(REDEEMED_KEYS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(REDEEMED_KEYS_FILE, "utf-8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalRedeemedStore(store: Record<string, LocalRedeemedRecord>): void {
  try {
    const dir = path.dirname(REDEEMED_KEYS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${REDEEMED_KEYS_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), "utf-8");
    fs.renameSync(tmp, REDEEMED_KEYS_FILE);
  } catch {
    // Non-fatal on read-only serverless FS; Postgres / Firestore remains authoritative.
  }
}

function isRedeemedLocally(keyHash: string): boolean {
  if (IN_MEMORY_REDEEMED.has(keyHash)) return true;
  const store = readLocalRedeemedStore();
  if (store[keyHash]) {
    IN_MEMORY_REDEEMED.add(keyHash);
    return true;
  }
  return false;
}

function markRedeemedLocally(
  keyHash: string,
  uid: string,
  redeemedAt: string,
  durationDays = PRO_DURATION_DAYS,
  plan: LicenseKeyTier = getLicenseKeyTier(keyHash),
): void {
  IN_MEMORY_REDEEMED.add(keyHash);
  const store = readLocalRedeemedStore();
  store[keyHash] = {
    redeemedBy: uid,
    redeemedAt,
    durationDays,
    plan,
  };
  writeLocalRedeemedStore(store);
}

function findActiveLocalSubscriptionForUser(uid: string, now = Date.now()): SignedProofPayload | null {
  const store = readLocalRedeemedStore();
  const candidates: SignedProofPayload[] = [];
  for (const [keyHash, rec] of Object.entries(store)) {
    if (!rec || rec.redeemedBy !== uid || isOwnerBoundLifetimeUltraKey(keyHash)) continue;
    const startedMs = Date.parse(rec.redeemedAt);
    const days = rec.durationDays || getLicenseKeyDurationDays(keyHash);
    if (!Number.isFinite(startedMs) || startedMs <= 0) continue;
    const expiresMs = addSubscriptionTerm(startedMs, days);
    if (expiresMs <= now) continue;
    candidates.push({
      uid,
      plan: rec.plan || getLicenseKeyTier(keyHash),
      txnId: `key_${keyHash.slice(0, 12)}`,
      startedAt: startedMs,
      expiresAt: expiresMs,
      durationDays: days,
    });
  }
  return pickBestActivePayload(candidates, now);
}

export function resetLocalLicenseKeyTestState(keyHash?: string): void {
  if (keyHash) {
    IN_MEMORY_REDEEMED.delete(keyHash);
    IN_FLIGHT_KEYS.delete(keyHash);
    const store = readLocalRedeemedStore();
    if (store[keyHash]) {
      delete store[keyHash];
      writeLocalRedeemedStore(store);
    }
  } else {
    IN_MEMORY_REDEEMED.clear();
    IN_FLIGHT_KEYS.clear();
    FAILED_ATTEMPTS.clear();
  }
}

// ---------- Firestore REST helpers (authenticated as the user via Firebase ID Token) ----------
function decodeFirestoreField(field: any): any {
  if (!field || typeof field !== "object") return undefined;
  if ("stringValue" in field) return field.stringValue;
  if ("booleanValue" in field) return field.booleanValue;
  if ("integerValue" in field) return Number(field.integerValue);
  if ("doubleValue" in field) return Number(field.doubleValue);
  if ("timestampValue" in field) return field.timestampValue;
  if ("nullValue" in field) return null;
  return undefined;
}

function encodeFirestoreField(val: unknown): Record<string, any> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "string") return { stringValue: val };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  return { stringValue: String(val) };
}

const FIREBASE_WEB_API_KEY = (
  process.env.FIREBASE_API_KEY ||
  process.env.VITE_FIREBASE_API_KEY ||
  (firebaseConfig as any).apiKey ||
  ""
).trim();

let firestore429CooldownUntil = 0;
const FIRESTORE_429_COOLDOWN_MS = 5 * 60 * 1000;

function isFirestoreCircuitOpen(): boolean {
  return Date.now() < firestore429CooldownUntil;
}

function tripFirestoreCircuit(): void {
  firestore429CooldownUntil = Date.now() + FIRESTORE_429_COOLDOWN_MS;
}

/**
 * Stores and retrieves the HMAC-signed Pro subscription proof inside the user's
 * Firebase Auth `photoUrl` fragment (`#igp=<proof>`).
 * Because Firebase Auth (`identitytoolkit.googleapis.com`) does not share Firestore's
 * daily read/write quota, this guarantees cross-device (Web <-> Android) and
 * cross-instance (Vercel serverless) Pro subscription sync even when Firestore returns HTTP 429.
 */
async function fetchAuthAccountProof(authed: AuthedUser): Promise<SignedProofPayload | null> {
  if (!authed.isJwt || !authed.token || !FIREBASE_WEB_API_KEY) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: authed.token }),
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { users?: Array<{ localId?: string; photoUrl?: string }> };
    const user = data?.users?.[0];
    if (!user || user.localId !== authed.id) return null;
    const photoUrl = String(user.photoUrl || "");
    const match = photoUrl.match(/#igp=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/);
    if (!match?.[1]) return null;
    return verifySubscriptionProof(match[1], authed.id);
  } catch {
    return null;
  }
}

async function saveAuthAccountProof(authed: AuthedUser, proof: string): Promise<boolean> {
  if (!authed.isJwt || !authed.token || !FIREBASE_WEB_API_KEY || !proof) return false;
  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: authed.token }),
        signal: AbortSignal.timeout(6000),
      },
    );
    let basePhoto = "https://i-gdeploy-luan.vercel.app/favicon.ico";
    if (lookupRes.ok) {
      const data = (await lookupRes.json()) as { users?: Array<{ photoUrl?: string }> };
      const existingPhoto = String(data?.users?.[0]?.photoUrl || "").split("#")[0].trim();
      if (existingPhoto) basePhoto = existingPhoto;
    }
    const nextPhotoUrl = `${basePhoto}#igp=${proof}`;
    const updateRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:update?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idToken: authed.token,
          photoUrl: nextPhotoUrl,
          returnSecureToken: false,
        }),
        signal: AbortSignal.timeout(6000),
      },
    );
    return updateRes.ok;
  } catch {
    return false;
  }
}

function isTransientHttpStatus(status: number): boolean {
  return status === 500 || status === 502 || status === 503 || status === 504;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  attempts = 2,
): Promise<Response> {
  if (isFirestoreCircuitOpen()) {
    return new Response(JSON.stringify({ error: { code: 429, message: "Quota circuit open" } }), {
      status: 429,
      headers: { "Content-Type": "application/json" },
    });
  }
  let lastError: unknown = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(7000),
      });
      if (res.status === 429) {
        tripFirestoreCircuit();
        return res;
      }
      if (!isTransientHttpStatus(res.status) || i === attempts - 1) {
        return res;
      }
    } catch (err) {
      lastError = err;
      if (i === attempts - 1) throw err;
    }
    const backoffMs = 180 * Math.pow(2, i) + Math.floor(Math.random() * 90);
    await new Promise((r) => setTimeout(r, backoffMs));
  }
  throw lastError instanceof Error ? lastError : new Error("Firestore request failed");
}

type FirestoreProfileResult =
  | { status: "ok"; fields: Record<string, any> }
  | { status: "not_found" }
  | { status: "transient_error"; httpStatus?: number };

async function fetchUserProfileDocWithStatus(authed: AuthedUser): Promise<FirestoreProfileResult> {
  if (!authed.isJwt || !PROJECT_ID) return { status: "not_found" };
  if (isFirestoreCircuitOpen()) return { status: "transient_error", httpStatus: 429 };
  try {
    const res = await fetchWithRetry(
      `${FIRESTORE_REST_BASE}/profiles/${encodeURIComponent(authed.id)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${authed.token}`,
        },
      },
      2,
    );
    if (res.status === 404) return { status: "not_found" };
    if (!res.ok) {
      return { status: "transient_error", httpStatus: res.status };
    }
    const doc = (await res.json()) as { fields?: Record<string, any> };
    if (!doc.fields) return { status: "not_found" };
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(doc.fields)) {
      out[k] = decodeFirestoreField(v);
    }
    return { status: "ok", fields: out };
  } catch {
    return { status: "transient_error" };
  }
}

async function patchUserProfileFields(
  authed: AuthedUser,
  fields: Record<string, unknown>,
): Promise<boolean> {
  if (!authed.isJwt || !PROJECT_ID) return false;
  if (isFirestoreCircuitOpen()) return false;
  try {
    const keys = Object.keys(fields);
    if (!keys.length) return true;
    const params = keys.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join("&");
    const encodedFields: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      encodedFields[k] = encodeFirestoreField(v);
    }
    const res = await fetchWithRetry(
      `${FIRESTORE_REST_BASE}/profiles/${encodeURIComponent(authed.id)}?${params}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authed.token}`,
        },
        body: JSON.stringify({ fields: encodedFields }),
      },
      2,
    );
    return res.ok;
  } catch {
    return false;
  }
}

function buildProProfilePatchFields(
  verified: SignedProofPayload,
  proof: string,
  now = Date.now(),
  preserveLifetime = false,
): Record<string, unknown> {
  const lifetime = preserveLifetime || isLifetimePayload(verified, now);
  return {
    plan: verified.plan === "ultra" ? "ultra" : "pro",
    ...(lifetime ? { pro_lifetime: true, proLifetime: true } : {}),
    subscription_status: "active",
    subscription_started_at: new Date(verified.startedAt).toISOString(),
    subscription_expires_at: new Date(verified.expiresAt).toISOString(),
    subscription_txn_id: verified.txnId,
    subscription_pending_txn_id: null,
    subscription_proof: proof,
    updated_at: new Date(now).toISOString(),
  };
}

async function healUserProfileIfNeeded(
  authed: AuthedUser,
  verified: SignedProofPayload,
  proof: string,
  options?: { force?: boolean; preserveLifetime?: boolean },
): Promise<boolean> {
  const now = Date.now();
  const lastHeal = SELF_HEAL_COOLDOWN.get(authed.id) || 0;
  if (!options?.force && now - lastHeal < SELF_HEAL_COOLDOWN_MS) return false;
  const [fsOk, authOk] = await Promise.all([
    patchUserProfileFields(
      authed,
      buildProProfilePatchFields(verified, proof, now, Boolean(options?.preserveLifetime)),
    ),
    saveAuthAccountProof(authed, proof),
    pgUpsertUserSubscription(verified, proof).catch(() => {}),
  ]);
  const ok = fsOk || authOk;
  if (ok) {
    SELF_HEAL_COOLDOWN.set(authed.id, now);
  }
  return ok;
}

function maybeBackgroundHealProfile(
  authed: AuthedUser,
  verified: SignedProofPayload,
  proof: string,
): void {
  void healUserProfileIfNeeded(authed, verified, proof);
}

async function fetchRedeemedKeyRecord(
  authed: AuthedUser,
  keyHash: string,
): Promise<{ record: LocalRedeemedRecord | null; transientError?: boolean }> {
  if (!authed.isJwt || !PROJECT_ID) return { record: null };
  if (isFirestoreCircuitOpen()) return { record: null, transientError: true };
  try {
    const res = await fetchWithRetry(
      `${FIRESTORE_REST_BASE}/redeemed_keys/${encodeURIComponent(keyHash)}`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${authed.token}` },
      },
      2,
    );
    if (res.status === 404) return { record: null };
    if (!res.ok) return { record: null, transientError: res.status === 429 || isTransientHttpStatus(res.status) };
    const doc = (await res.json()) as { fields?: Record<string, any> };
    if (!doc.fields) return { record: null };
    const redeemedBy = String(decodeFirestoreField(doc.fields.redeemedBy) || "");
    const redeemedAt = String(decodeFirestoreField(doc.fields.redeemedAt) || "");
    const durationDays = Number(
      decodeFirestoreField(doc.fields.durationDays) || getLicenseKeyDurationDays(keyHash),
    );
    if (!redeemedBy) return { record: null };
    return { record: { redeemedBy, redeemedAt, durationDays } };
  } catch {
    return { record: null, transientError: true };
  }
}

/**
 * Unsigned profile fields (`plan: "pro"`, `pro_lifetime`) are self-writable by
 * the account owner through the Firebase client SDK, so they must never grant
 * an entitlement on their own. A plan fallback is trusted only when its txn id
 * points at one of the known license-key hashes AND the immutable
 * `redeemed_keys/{hash}` record says this exact user redeemed it. The period is
 * then rebuilt from that record, so editing `subscription_expires_at` in the
 * profile cannot extend Pro.
 */
const FALLBACK_CORROBORATION_TTL_MS = 5 * 60_000;
const fallbackCorroborationCache = new Map<
  string,
  { payload: SignedProofPayload | null; expiresAtMs: number }
>();
const fallbackCorroborationInFlight = new Map<string, Promise<SignedProofPayload | null>>();

function licenseKeyPrefixFromTxn(txnId: string): string | null {
  const match = String(txnId || "").match(/^key_([a-f0-9]{12})$/i);
  return match ? match[1].toLowerCase() : null;
}

async function corroborateProfileFallback(
  authed: AuthedUser,
  fallback: SignedProofPayload | null,
): Promise<SignedProofPayload | null> {
  if (!fallback || !authed.isJwt) return null;
  const prefix = licenseKeyPrefixFromTxn(fallback.txnId);
  if (!prefix) return null;

  const cacheKey = `${authed.id}:${prefix}`;
  const cached = fallbackCorroborationCache.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now()) return cached.payload;
  const inFlight = fallbackCorroborationInFlight.get(cacheKey);
  if (inFlight) return inFlight;

  let transientFailure = false;
  const task = (async () => {
    const candidates = findKnownLicenseHashesByPrefix(prefix);
    for (const candidate of candidates) {
      // The fixed-account lifetime gift may be restored only from its signed
      // durable subscription record, never a self-writable Firestore claim.
      if (isOwnerBoundLifetimeUltraKey(candidate.hash)) continue;
      const fetched = await fetchRedeemedKeyRecord(authed, candidate.hash);
      if (fetched.transientError) {
        transientFailure = true;
        continue;
      }
      if (fetched.record?.redeemedBy !== authed.id) continue;
      const parsedStart = Date.parse(fetched.record.redeemedAt);
      if (!Number.isFinite(parsedStart) || parsedStart <= 0) continue;
      // `redeemed_keys` is created through the client Firebase SDK, so a buyer
      // can pre-write a far-future `redeemedAt`. Clamp the start to "now" and
      // take the duration from the server-side registry, never from the doc.
      const startedMs = Math.min(parsedStart, Date.now());
      const durationDays = candidate.durationDays;
      if (!durationDays) continue;
      return {
        uid: authed.id,
        plan: candidate.tier,
        txnId: fallback.txnId,
        startedAt: startedMs,
        expiresAt: addSubscriptionTerm(startedMs, durationDays),
        durationDays,
      };
    }
    return null;
  })().finally(() => {
    fallbackCorroborationInFlight.delete(cacheKey);
  });

  fallbackCorroborationInFlight.set(cacheKey, task);
  const payload = await task;
  // Never negative-cache a Firestore outage: the user should recover as soon
  // as the corroboration endpoint is reachable again.
  if (!transientFailure || payload) {
    fallbackCorroborationCache.set(cacheKey, {
      payload,
      expiresAtMs: Date.now() + FALLBACK_CORROBORATION_TTL_MS,
    });
  }
  return payload;
}

/**
 * Atomically claims a license key in Firestore via create-only POST
 * (`/redeemed_keys?documentId={keyHash}`).
 * If Firestore is temporarily over quota (429), falls back cleanly so the customer
 * can still activate their Pro subscription immediately via Firebase Auth proof + local/PG store.
 */
async function claimKeyAtomicallyInFirestore(
  authed: AuthedUser,
  keyHash: string,
  redeemedAt: string,
  durationDays: number,
): Promise<{ alreadyOwnedBySelf: boolean; originalRedeemedAt?: string; durationDays: number; quotaBypassed?: boolean }> {
  if (!authed.isJwt || !PROJECT_ID) return { alreadyOwnedBySelf: false, durationDays, quotaBypassed: true };
  if (isFirestoreCircuitOpen()) {
    return { alreadyOwnedBySelf: false, durationDays, quotaBypassed: true };
  }

  let res: Response;
  try {
    res = await fetchWithRetry(
      `${FIRESTORE_REST_BASE}/redeemed_keys?documentId=${encodeURIComponent(keyHash)}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authed.token}`,
        },
        body: JSON.stringify({
          fields: {
            redeemedBy: encodeFirestoreField(authed.id),
            redeemedAt: encodeFirestoreField(redeemedAt),
            durationDays: encodeFirestoreField(durationDays),
          },
        }),
      },
      2,
    );
  } catch {
    return { alreadyOwnedBySelf: false, durationDays, quotaBypassed: true };
  }

  if (res.ok) return { alreadyOwnedBySelf: false, durationDays };

  if (res.status === 429 || res.status >= 500) {
    return { alreadyOwnedBySelf: false, durationDays, quotaBypassed: true };
  }

  if (res.status === 409 || res.status === 403) {
    const fetched = await fetchRedeemedKeyRecord(authed, keyHash);
    if (fetched.transientError) {
      return { alreadyOwnedBySelf: false, durationDays, quotaBypassed: true };
    }
    const existing = fetched.record;
    if (existing) {
      if (existing.redeemedBy === authed.id) {
        return {
          alreadyOwnedBySelf: true,
          originalRedeemedAt: existing.redeemedAt || redeemedAt,
          // Duration is canonical for this key (derived from the plaintext key
          // by the caller); never trust the client-writable record value.
          durationDays,
        };
      }
      markRedeemedLocally(
        keyHash,
        existing.redeemedBy,
        existing.redeemedAt || redeemedAt,
        durationDays,
      );
      throw new LicenseKeyError("Этот ключ уже был использован другим аккаунтом.", 409);
    }
    if (res.status === 409) {
      // A conflict without a readable owner is not proof of another redemption.
      return { alreadyOwnedBySelf: false, durationDays, quotaBypassed: true };
    }
    return { alreadyOwnedBySelf: false, durationDays, quotaBypassed: true };
  }

  return { alreadyOwnedBySelf: false, durationDays, quotaBypassed: true };
}

// ---------- PostgreSQL / Supabase PostgREST durable store ----------
async function pgGetUserSubscription(uid: string, readOnly = false): Promise<SignedProofPayload | null> {
  if (isSupabaseRestConfigured()) {
    const restRows = await supabaseRestSelect<{
      plan?: string;
      status?: string;
      started_at?: string;
      expires_at?: string;
      txn_id?: string;
      duration_days?: number;
      proof?: string;
    }>(
      "igseek_user_subscriptions",
      {
        select: "plan,status,started_at,expires_at,txn_id,duration_days,proof",
        user_id: `eq.${uid}`,
        limit: "1",
      },
      { "x-igseek-tenant": uid },
    );
    const row = restRows?.[0];
    if (row && row.proof) {
      const verified = verifySubscriptionProof(String(row.proof), uid);
      if (verified) return verified;
    }
  }

  if (readOnly ? !isPostgresConfigured() : !(await ensurePostgresSubTables())) return null;
  try {
    const pool = getPostgresPool();
    const { rows } = await pool.query(
      `SELECT plan, status, started_at, expires_at, txn_id, duration_days, proof
       FROM igseek_user_subscriptions
       WHERE user_id = $1
       LIMIT 1`,
      [uid],
    );
    const row = rows[0];
    if (!row || !row.proof) return null;
    return verifySubscriptionProof(String(row.proof), uid);
  } catch (err) {
    console.warn("[subscription-pg] Read error:", err);
    return null;
  }
}

async function pgUpsertUserSubscription(payload: SignedProofPayload, proof: string): Promise<void> {
  const days = resolveDurationDays(
    new Date(payload.startedAt).toISOString(),
    new Date(payload.expiresAt).toISOString(),
    payload.durationDays,
  );
  if (isSupabaseRestConfigured()) {
    await supabaseRestUpsert(
      "igseek_user_subscriptions",
      {
        user_id: payload.uid,
        plan: payload.plan === "ultra" ? "ultra" : "pro",
        status: "active",
        started_at: new Date(payload.startedAt).toISOString(),
        expires_at: new Date(payload.expiresAt).toISOString(),
        txn_id: payload.txnId,
        duration_days: days,
        proof,
        updated_at: new Date().toISOString(),
      },
      "user_id",
      { "x-igseek-tenant": payload.uid },
    );
  }
  if (!(await ensurePostgresSubTables())) return;
  try {
    const pool = getPostgresPool();
    await pool.query(
      `INSERT INTO igseek_user_subscriptions (
        user_id, plan, status, started_at, expires_at, txn_id, duration_days, proof, updated_at
      ) VALUES ($1, $7, 'active', $2, $3, $4, $5, $6, NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        plan = EXCLUDED.plan,
        status = EXCLUDED.status,
        started_at = EXCLUDED.started_at,
        expires_at = EXCLUDED.expires_at,
        txn_id = EXCLUDED.txn_id,
        duration_days = EXCLUDED.duration_days,
        proof = EXCLUDED.proof,
        updated_at = NOW()`,
      [
        payload.uid,
        new Date(payload.startedAt).toISOString(),
        new Date(payload.expiresAt).toISOString(),
        payload.txnId,
        days,
        proof,
        payload.plan === "ultra" ? "ultra" : "pro",
      ],
    );
  } catch (err) {
    console.warn("[subscription-pg] Upsert error:", err);
  }
}

async function pgClaimAndActivateKey(params: {
  uid: string;
  keyHash: string;
  redeemedAtIso: string;
  durationDays: number;
  keyTier: LicenseKeyTier;
  now: number;
  fallbackProofPayload?: SignedProofPayload | null;
}): Promise<{
  recovered: boolean;
  plan: LicenseKeyTier;
  startedAtMs: number;
  expiresAtMs: number;
  durationDays: number;
  txnId: string;
  proof: string;
} | null> {
  const keyTag = `key_${params.keyHash.slice(0, 12)}`;

  if (isSupabaseRestConfigured() && !isPostgresConfigured()) {
    const ins = await supabaseRestInsertAtomic(
      "igseek_redeemed_keys",
      {
        key_hash: params.keyHash,
        redeemed_by: params.uid,
        redeemed_at: params.redeemedAtIso,
        duration_days: params.durationDays,
      },
      { "x-igseek-key-hash": params.keyHash, "x-igseek-tenant": params.uid },
    );

    if (ins.ok || ins.conflict) {
      let recovered = false;
      let recoveredStartedAtMs = params.now;
      let effectiveDays = params.durationDays;

      if (ins.conflict) {
        const existingRows = await supabaseRestSelect<{
          redeemed_by?: string;
          redeemed_at?: string;
          duration_days?: number;
        }>(
          "igseek_redeemed_keys",
          {
            select: "redeemed_by,redeemed_at,duration_days",
            key_hash: `eq.${params.keyHash}`,
            limit: "1",
          },
          { "x-igseek-key-hash": params.keyHash, "x-igseek-tenant": params.uid },
        );
        const existingKey = existingRows?.[0];
        if (!existingKey) throw new LicenseKeyError("Не удалось проверить владельца ключа. Повторите попытку.", 503);
        if (existingKey.redeemed_by !== params.uid) {
          if (existingKey?.redeemed_by) {
            markRedeemedLocally(
              params.keyHash,
              String(existingKey.redeemed_by),
              existingKey.redeemed_at || params.redeemedAtIso,
              Number(existingKey.duration_days || params.durationDays),
            );
          }
          throw new LicenseKeyError("Этот ключ уже был использован другим аккаунтом.", 409);
        }
        effectiveDays = Number(existingKey.duration_days || params.durationDays);
        const origMs = existingKey.redeemed_at ? new Date(existingKey.redeemed_at).getTime() : params.now;
        if (isOwnerBoundLifetimeUltraKey(params.keyHash) &&
          (effectiveDays !== LIFETIME_TERM || !existingKey.redeemed_at || !Number.isFinite(origMs) || origMs <= 0 || origMs > params.now)) {
          throw new LicenseKeyError("Хранилище активации временно недоступно. Повторите попытку позднее.", 503);
        }
        const validOrigMs = Number.isFinite(origMs) && origMs > 0 ? origMs : params.now;
        if (addSubscriptionTerm(validOrigMs, effectiveDays) <= params.now) {
          throw new LicenseKeyError(`Срок действия этого ключа (${effectiveDays} дней) уже истёк.`, 409);
        }
        recovered = true;
        recoveredStartedAtMs = validOrigMs;
      }

      const currentSub = await pgGetUserSubscription(params.uid);
      const currentStartedMs = currentSub?.startedAt || 0;
      const currentExpiresMs = currentSub?.expiresAt || 0;
      const fallbackExp = params.fallbackProofPayload?.expiresAt || 0;
      const activeExp = Math.max(currentExpiresMs, fallbackExp);
      const activeStart =
        currentExpiresMs >= fallbackExp && currentStartedMs > 0
          ? currentStartedMs
          : params.fallbackProofPayload?.startedAt || params.now;

      let startedAtMs: number;
      let expiresAtMs: number;
      if (recovered) {
        if (currentExpiresMs >= addSubscriptionTerm(recoveredStartedAtMs, effectiveDays) && currentExpiresMs > params.now) {
          startedAtMs = currentStartedMs > 0 ? currentStartedMs : recoveredStartedAtMs;
          expiresAtMs = currentExpiresMs;
        } else {
          startedAtMs = recoveredStartedAtMs;
          expiresAtMs = addSubscriptionTerm(recoveredStartedAtMs, effectiveDays);
        }
      } else {
        const baseStart = activeExp > params.now ? activeExp : params.now;
        startedAtMs = activeExp > params.now ? activeStart : params.now;
        expiresAtMs = addSubscriptionTerm(baseStart, effectiveDays);
      }

      const effectivePlan: LicenseKeyTier =
        params.keyTier === "ultra" ||
        (activeExp > params.now && (currentSub?.plan === "ultra" || params.fallbackProofPayload?.plan === "ultra"))
          ? "ultra"
          : "pro";
      const payload: SignedProofPayload = {
        uid: params.uid,
        plan: effectivePlan,
        txnId: keyTag,
        startedAt: startedAtMs,
        expiresAt: expiresAtMs,
        durationDays: effectiveDays,
      };
      const proof = signSubscriptionProof(payload);
      await pgUpsertUserSubscription(payload, proof).catch((e) => {
        console.warn("[subscription-pg] REST upsert warning:", e);
      });

      return {
        recovered,
        plan: effectivePlan,
        startedAtMs,
        expiresAtMs,
        durationDays: effectiveDays,
        txnId: keyTag,
        proof,
      };
    }
  }

  if (!(await ensurePostgresSubTables())) return null;
  const pool = getPostgresPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize different keys redeemed concurrently for one account, including first activation.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [params.uid]);
    const ins = await client.query(
      `INSERT INTO igseek_redeemed_keys (key_hash, redeemed_by, redeemed_at, duration_days)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (key_hash) DO NOTHING
       RETURNING key_hash`,
      [params.keyHash, params.uid, params.redeemedAtIso, params.durationDays],
    );

    let recovered = false;
    let recoveredStartedAtMs = params.now;
    let effectiveDays = params.durationDays;

    if (ins.rowCount === 0) {
      const existingKeyRes = await client.query(
        `SELECT redeemed_by, redeemed_at, duration_days
         FROM igseek_redeemed_keys
         WHERE key_hash = $1
         LIMIT 1`,
        [params.keyHash],
      );
      const existingKey = existingKeyRes.rows[0];
      if (!existingKey || existingKey.redeemed_by !== params.uid) {
        await client.query("ROLLBACK");
        if (existingKey?.redeemed_by) {
          markRedeemedLocally(
            params.keyHash,
            String(existingKey.redeemed_by),
            existingKey.redeemed_at ? new Date(existingKey.redeemed_at).toISOString() : params.redeemedAtIso,
            Number(existingKey.duration_days || params.durationDays),
          );
        }
        throw new LicenseKeyError("Этот ключ уже был использован другим аккаунтом.", 409);
      }
      effectiveDays = Number(existingKey.duration_days || params.durationDays);
      const origMs = existingKey.redeemed_at ? new Date(existingKey.redeemed_at).getTime() : params.now;
        if (isOwnerBoundLifetimeUltraKey(params.keyHash) &&
          (effectiveDays !== LIFETIME_TERM || !existingKey.redeemed_at || !Number.isFinite(origMs) || origMs <= 0 || origMs > params.now)) {
          throw new LicenseKeyError("Хранилище активации временно недоступно. Повторите попытку позднее.", 503);
        }
      const validOrigMs = Number.isFinite(origMs) && origMs > 0 ? origMs : params.now;
      if (addSubscriptionTerm(validOrigMs, effectiveDays) <= params.now) {
        await client.query("ROLLBACK");
        throw new LicenseKeyError(`Срок действия этого ключа (${effectiveDays} дней) уже истёк.`, 409);
      }
      recovered = true;
      recoveredStartedAtMs = validOrigMs;
    }

    const subRes = await client.query(
      `SELECT plan, started_at, expires_at, txn_id, duration_days, proof
       FROM igseek_user_subscriptions
       WHERE user_id = $1
       FOR UPDATE`,
      [params.uid],
    );
    const currentSub = subRes.rows[0];
    const currentStartedMs = currentSub?.started_at ? new Date(currentSub.started_at).getTime() : 0;
    const currentExpiresMs = currentSub?.expires_at ? new Date(currentSub.expires_at).getTime() : 0;
    const fallbackExp = params.fallbackProofPayload?.expiresAt || 0;
    const activeExp = Math.max(
      Number.isFinite(currentExpiresMs) ? currentExpiresMs : 0,
      fallbackExp,
    );
    const activeStart =
      currentExpiresMs >= fallbackExp && Number.isFinite(currentStartedMs) && currentStartedMs > 0
        ? currentStartedMs
        : params.fallbackProofPayload?.startedAt || params.now;

    let startedAtMs: number;
    let expiresAtMs: number;
    if (recovered) {
      if (currentExpiresMs >= addSubscriptionTerm(recoveredStartedAtMs, effectiveDays) && currentExpiresMs > params.now) {
        startedAtMs = Number.isFinite(currentStartedMs) && currentStartedMs > 0 ? currentStartedMs : recoveredStartedAtMs;
        expiresAtMs = currentExpiresMs;
      } else {
        startedAtMs = recoveredStartedAtMs;
        expiresAtMs = addSubscriptionTerm(recoveredStartedAtMs, effectiveDays);
      }
    } else {
      const baseStart = activeExp > params.now ? activeExp : params.now;
      startedAtMs = activeExp > params.now ? activeStart : params.now;
      expiresAtMs = addSubscriptionTerm(baseStart, effectiveDays);
    }

    const effectivePlan: LicenseKeyTier =
      params.keyTier === "ultra" ||
      (activeExp > params.now && (currentSub?.plan === "ultra" || params.fallbackProofPayload?.plan === "ultra"))
        ? "ultra"
        : "pro";
    const payload: SignedProofPayload = {
      uid: params.uid,
      plan: effectivePlan,
      txnId: keyTag,
      startedAt: startedAtMs,
      expiresAt: expiresAtMs,
      durationDays: effectiveDays,
    };
    const proof = signSubscriptionProof(payload);

    await client.query(
      `INSERT INTO igseek_user_subscriptions (
        user_id, plan, status, started_at, expires_at, txn_id, duration_days, proof, updated_at
      ) VALUES ($1, $7, 'active', $2, $3, $4, $5, $6, NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        plan = EXCLUDED.plan,
        status = EXCLUDED.status,
        started_at = EXCLUDED.started_at,
        expires_at = EXCLUDED.expires_at,
        txn_id = EXCLUDED.txn_id,
        duration_days = EXCLUDED.duration_days,
        proof = EXCLUDED.proof,
        updated_at = NOW()`,
      [
        params.uid,
        new Date(startedAtMs).toISOString(),
        new Date(expiresAtMs).toISOString(),
        keyTag,
        effectiveDays,
        proof,
        effectivePlan,
      ],
    );

    await client.query("COMMIT");
    return {
      recovered,
      plan: effectivePlan,
      startedAtMs,
      expiresAtMs,
      durationDays: effectiveDays,
      txnId: keyTag,
      proof,
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback errors
    }
    if (err instanceof LicenseKeyError) throw err;
    console.warn("[subscription-pg] Claim error:", err);
    return null;
  } finally {
    client.release();
  }
}

function buildSubscriptionState(params: {
  isPro: boolean;
  plan?: SubscriptionPlan;
  startedAt: string | null;
  expiresAt: string | null;
  lastKeyId: string | null;
  durationDays?: number | null;
  wasExpired?: boolean;
  proof?: string;
}): SubscriptionState {
  const now = Date.now();
  const expMs = params.expiresAt ? Date.parse(params.expiresAt) : 0;
  const effectivePlan: SubscriptionPlan = !params.isPro
    ? "free"
    : params.plan === "ultra"
      ? "ultra"
      : "pro";
  const isUltra = effectivePlan === "ultra";
  const resolvedDuration = resolveDurationDays(
    params.startedAt,
    params.expiresAt,
    params.durationDays,
  );
  const lifetime =
    params.isPro &&
    isLifetimeTerm({ lastKeyId: params.lastKeyId, durationDays: resolvedDuration });
  const daysLeft = !params.isPro
    ? 0
    : lifetime
      ? LIFETIME_DISPLAY_DAYS
      : expMs > now
        ? Math.max(1, Math.ceil((expMs - now) / DAY_MS))
        : 0;
  const status: SubscriptionState["status"] = params.isPro
    ? "active"
    : params.wasExpired
      ? "expired"
      : "free";
  return {
    plan: effectivePlan,
    isPro: params.isPro,
    isUltra,
    status,
    startedAt: params.startedAt,
    expiresAt: params.expiresAt,
    daysLeft,
    lastKeyId: params.lastKeyId,
    durationDays: resolvedDuration,
    ...(params.proof ? { proof: params.proof } : {}),
  };
}

export function invalidateUserTierCache(uid: string): void {
  TIER_CACHE.delete(uid);
  PROMO_CACHE.delete(uid);
}

/**
 * Authoritatively checks whether an authenticated user currently has an active Pro subscription.
 * Fast-paths verified HMAC `X-IGseek-Sub-Proof` and Postgres without burning Firestore quota on every chat turn.
 */
async function onlineManagedProof(authed:AuthedUser|null):Promise<SignedProofPayload|null>{
  if(!authed?.isJwt||!authed.signInProvider||authed.signInProvider==="anonymous")return null;
  try{
    const row=await readManagedSubscription(authed.id);
    if(!row?.enabled||!row.proof)return null;
    const proof=verifyManagedSubscriptionProof(row.proof,authed.id);
    if(!proof||proof.txnId!==OWNER_MANAGED_TXN_PREFIX+row.version||proof.expiresAt<=Date.now())return null;
    return proof;
  }catch{return null;} // Missing/unavailable online authority never grants an owner-managed tier.
}
async function onlineNewYearProof(authed:AuthedUser|null):Promise<SignedProofPayload|null>{
  if(!authed?.isJwt||!authed.signInProvider||authed.signInProvider==="anonymous")return null;
  const now=Date.now(),cached=PROMO_CACHE.get(authed.id);
  if(cached&&now-cached.checkedAt<30_000)return cached.proof&&cached.proof.expiresAt>now?cached.proof:null;
  try{const row=await newYearStore.read(authed.id);const p=row?verifySubscriptionProof(row.proof,authed.id):null;
    const proof=p&&row&&p.txnId===NEWYEAR_TXN_PREFIX+row.slot&&p.expiresAt>now?p:null;
    if(PROMO_CACHE.size>=2048)PROMO_CACHE.delete(PROMO_CACHE.keys().next().value!);
    PROMO_CACHE.set(authed.id,{checkedAt:now,proof});return proof;
  }catch{return null;}
}
// Public count only; no key, user ID, proof or user data is exposed.
export async function newYearPromoAvailability(){return {active:true,limit:NEWYEAR_LIMIT,remaining:await newYearStore.remaining()};}
function stateFromPromo(p:SignedProofPayload){return buildSubscriptionState({isPro:true,plan:p.plan,startedAt:new Date(p.startedAt).toISOString(),expiresAt:new Date(p.expiresAt).toISOString(),lastKeyId:p.txnId,durationDays:p.durationDays,proof:signSubscriptionProof(p)});}
async function redeemNewYearKey(authed:AuthedUser,options?:{skipFirestore?:boolean;fallbackProof?:string|null}){
  if(!authed.isJwt||!authed.signInProvider||authed.signInProvider==="anonymous"||options?.skipFirestore)throw new LicenseKeyError("Войдите в зарегистрированный аккаунт IGseek.",401);
  // Signing is explicitly configured for the production promotion.
  if(Buffer.byteLength((process.env.SUBSCRIPTION_SIGNING_SECRET||"").trim())<32)throw new LicenseKeyError("Активация временно недоступна.",503);
  const now=Date.now();
  const current=await getUserSubscriptionStatus(authed,options?.fallbackProof);
  const reward=calculateNewYearReward(current.plan,current.expiresAt,now);
  let result:Awaited<ReturnType<typeof newYearStore.claim>>;
  try{result=await newYearStore.claim(authed.id,slot=>{
    // Lifetime starts remain lifetime; other terms display the awarded bonus.
    const durationDays=isLifetimeTerm(current)?Math.max(LIFETIME_TERM,current.durationDays)+reward.bonusDays:reward.bonusDays;
    const startedAt=current.isPro&&current.startedAt&&Number.isFinite(Date.parse(current.startedAt))?Date.parse(current.startedAt):now;
    return {bonusDays:reward.bonusDays,proof:signSubscriptionProof({uid:authed.id,plan:reward.plan,txnId:NEWYEAR_TXN_PREFIX+slot,startedAt,expiresAt:reward.expiresAt,durationDays})};
  });}catch(e){if(e instanceof PromoSoldOutError)throw new LicenseKeyError("Все 300 активаций промокода использованы.",409);throw new LicenseKeyError("Хранилище активации временно недоступно. Повторите попытку позднее.",503);}
  const p=verifySubscriptionProof(result.receipt.proof,authed.id);
  if(!p||p.txnId!==NEWYEAR_TXN_PREFIX+result.receipt.slot)throw new LicenseKeyError("Не удалось подтвердить активацию.",503);
  if(p.expiresAt<=Date.now())throw new LicenseKeyError("Этот аккаунт уже использовал промокод.",409);
  invalidateUserTierCache(authed.id);
  // Receipt is the durable source. A retry never extends it a second time.
  let subscription=stateFromPromo(p);
  if(result.recovered){const latest=await getUserSubscriptionStatus(authed,options?.fallbackProof);if(latest.proof&&latest.isPro)subscription=latest;else throw new LicenseKeyError("Этот аккаунт уже использовал промокод.",409);}
  // Mirror through the usual signed profile flow only after the claim commits.
  const effective=verifySubscriptionProof(subscription.proof,authed.id);
  const profileSynced=effective?await healUserProfileIfNeeded(authed,effective,subscription.proof!,{force:!result.recovered}).catch(()=>false):false;
  return {redeemed:true as const,recovered:result.recovered,profileSynced,subscription,bonusDays:result.receipt.bonus_days};
}
export async function resolveEffectiveUserTier(
  authed:AuthedUser|null,
  fallbackProofHeader?:string|null,
  options?:{readOnly?:boolean},
):ReturnType<typeof resolveLegacyEffectiveUserTier>{
  const [managed,promo,legacy]=await Promise.all([onlineManagedProof(authed),onlineNewYearProof(authed),resolveLegacyEffectiveUserTier(authed,fallbackProofHeader,options)]);
  const active=pickBestActivePayload([managed,promo]);
  if(!active)return legacy;
  const rank=planRank(active.plan),legacyRank=planRank(legacy.tier);
  if(rank<legacyRank||(rank===legacyRank&&Date.parse(legacy.expiresAt||"")>=active.expiresAt))return legacy;
  return {tier:active.plan,isPro:true,isUltra:active.plan==="ultra",expiresAt:new Date(active.expiresAt).toISOString()};
}

async function resolveLegacyEffectiveUserTier(
  authed: AuthedUser | null,
  fallbackProofHeader?: string | null,
  options?: {readOnly?: boolean},
): Promise<{
  tier: SubscriptionPlan;
  isPro: boolean;
  isUltra: boolean;
  expiresAt: string | null;
}> {
  if (!authed || !authed.isJwt) {
    return { tier: "free", isPro: false, isUltra: false, expiresAt: null };
  }

  // Isolated text operations need entitlement verification but never reconciliation writes.
  const readOnly = options?.readOnly === true;
  const now = Date.now();
  const verifiedHeader = verifySubscriptionProof(fallbackProofHeader, authed.id);
  const cached = TIER_CACHE.get(authed.id);
  if (
    cached &&
    now - cached.checkedAt < TIER_CACHE_TTL_MS &&
    (cached.isPro || !verifiedHeader) &&
    (!verifiedHeader || planRank(cached.plan) >= planRank(verifiedHeader.plan))
  ) {
    const active = cached.isPro && cached.expiresAtMs > now;
    const plan: SubscriptionPlan = active ? cached.plan : "free";
    return {
      tier: plan,
      isPro: active,
      isUltra: active && plan === "ultra",
      expiresAt: active ? new Date(cached.expiresAtMs).toISOString() : null,
    };
  }

  // Zero-Firestore fast path: cryptographically signed proof already sent by Web/Android
  if (verifiedHeader && verifiedHeader.expiresAt > now) {
    const freshProof = signSubscriptionProof(verifiedHeader);
    const plan: SubscriptionPlan = verifiedHeader.plan === "ultra" ? "ultra" : "pro";
    if (!readOnly) TIER_CACHE.set(authed.id, {
      plan,
      isPro: true,
      isUltra: plan === "ultra",
      expiresAtMs: verifiedHeader.expiresAt,
      startedAtMs: verifiedHeader.startedAt,
      durationDays: verifiedHeader.durationDays,
      txnId: verifiedHeader.txnId,
      proof: freshProof,
      checkedAt: now,
    });
    if (!readOnly) maybeBackgroundHealProfile(authed, verifiedHeader, freshProof);
    return {
      tier: plan,
      isPro: true,
      isUltra: plan === "ultra",
      expiresAt: new Date(verifiedHeader.expiresAt).toISOString(),
    };
  }

  // Durable PostgreSQL check (immune to Firestore 429)
  const pgSub = await pgGetUserSubscription(authed.id,readOnly);
  if (pgSub && pgSub.expiresAt > now) {
    const freshProof = signSubscriptionProof(pgSub);
    const plan: SubscriptionPlan = pgSub.plan === "ultra" ? "ultra" : "pro";
    if (!readOnly) TIER_CACHE.set(authed.id, {
      plan,
      isPro: true,
      isUltra: plan === "ultra",
      expiresAtMs: pgSub.expiresAt,
      startedAtMs: pgSub.startedAt,
      durationDays: pgSub.durationDays,
      txnId: pgSub.txnId,
      proof: freshProof,
      checkedAt: now,
    });
    if (!readOnly) maybeBackgroundHealProfile(authed, pgSub, freshProof);
    return {
      tier: plan,
      isPro: true,
      isUltra: plan === "ultra",
      expiresAt: new Date(pgSub.expiresAt).toISOString(),
    };
  }

  const profileRes = await fetchUserProfileDocWithStatus(authed);

  if (profileRes.status === "transient_error") {
    if (cached && cached.isPro && cached.expiresAtMs > now) {
      return {
        tier: cached.plan,
        isPro: true,
        isUltra: cached.plan === "ultra",
        expiresAt: new Date(cached.expiresAtMs).toISOString(),
      };
    }
    const localSub = findActiveLocalSubscriptionForUser(authed.id, now);
    if (localSub) {
      return {
        tier: localSub.plan,
        isPro: true,
        isUltra: localSub.plan === "ultra",
        expiresAt: new Date(localSub.expiresAt).toISOString(),
      };
    }
    const authProof = await fetchAuthAccountProof(authed);
    if (authProof && authProof.expiresAt > now) {
      const freshProof = signSubscriptionProof(authProof);
      const plan: SubscriptionPlan = authProof.plan === "ultra" ? "ultra" : "pro";
      if (!readOnly) TIER_CACHE.set(authed.id, {
        plan,
        isPro: true,
        isUltra: plan === "ultra",
        expiresAtMs: authProof.expiresAt,
        startedAtMs: authProof.startedAt,
        durationDays: authProof.durationDays,
        txnId: authProof.txnId,
        proof: freshProof,
        checkedAt: now,
      });
      return {
        tier: plan,
        isPro: true,
        isUltra: plan === "ultra",
        expiresAt: new Date(authProof.expiresAt).toISOString(),
      };
    }
    if (readOnly) throw new Error("Cannot verify current plan");
    return { tier: "free", isPro: false, isUltra: false, expiresAt: null };
  }

  const profile = profileRes.status === "ok" ? profileRes.fields : null;
  const profileProofToken = profile?.subscription_proof || profile?.subscriptionProof || null;
  const verifiedProfile = verifySubscriptionProof(profileProofToken, authed.id);
  const rawProfileFallback = extractProfileFallbackSubscription(authed.id, profile, now);
  const profileFallback = {
    active: await corroborateProfileFallback(authed, rawProfileFallback.active),
    expired: rawProfileFallback.expired,
    isLifetime: false,
  };
  const localActive = findActiveLocalSubscriptionForUser(authed.id, now);
  const authProof =
    !verifiedProfile || verifiedProfile.plan !== "ultra" ? await fetchAuthAccountProof(authed) : null;
  const bestActive = pickBestActivePayload(
    [verifiedProfile, profileFallback.active, verifiedHeader, localActive, authProof],
    now,
  );
  const bestVerified =
    bestActive || verifiedProfile || verifiedHeader || authProof || profileFallback.expired;

  if (bestVerified && bestVerified.expiresAt > now) {
    const freshProof = signSubscriptionProof(bestVerified);
    const plan: SubscriptionPlan = bestVerified.plan === "ultra" ? "ultra" : "pro";
    if (!readOnly) void pgUpsertUserSubscription(bestVerified, freshProof);
    if (!readOnly && (!verifiedProfile || profile?.plan !== plan || profileProofToken !== freshProof)) {
      maybeBackgroundHealProfile(authed, bestVerified, freshProof);
    }
    if (!readOnly) TIER_CACHE.set(authed.id, {
      plan,
      isPro: true,
      isUltra: plan === "ultra",
      expiresAtMs: bestVerified.expiresAt,
      startedAtMs: bestVerified.startedAt,
      durationDays: bestVerified.durationDays,
      txnId: bestVerified.txnId,
      proof: freshProof,
      checkedAt: now,
    });
    return {
      tier: plan,
      isPro: true,
      isUltra: plan === "ultra",
      expiresAt: new Date(bestVerified.expiresAt).toISOString(),
    };
  }

  if (!readOnly && (profile?.plan === "pro" || profile?.plan === "ultra") && !profileFallback.isLifetime && bestVerified && bestVerified.expiresAt <= now) {
    void patchUserProfileFields(authed, {
      plan: "free",
      subscription_status: "expired",
      updated_at: new Date().toISOString(),
    });
  }

  if (!readOnly) TIER_CACHE.set(authed.id, { plan: "free", isPro: false, isUltra: false, expiresAtMs: 0, checkedAt: now });
  return { tier: "free", isPro: false, isUltra: false, expiresAt: null };
}

/**
 * Redeem a Pro or Ultra key for its registered term, or restore it for its owner.
 */
export async function redeemLicenseKey(
  authed: AuthedUser,
  rawKey: string,
  options?: {
    clientIp?: string;
    skipFirestore?: boolean;
    extraAllowedHashes?: ReadonlySet<string>;
    fallbackProof?: string | null;
  },
): Promise<{
  redeemed: true;
  recovered?: boolean;
  profileSynced: boolean;
  subscription: SubscriptionState;
  bonusDays?:number;
}> {
  const actorKey = `uid:${authed.id}`;
  checkRateLimit(actorKey);

  const normalized = normalizeLicenseKey(rawKey);
  if (!isValidLicenseKeyFormat(normalized)) {
    recordFailedAttempt(actorKey);
    throw new LicenseKeyError(
      "Введите полный ключ IGSK из 3 или 5 групп после префикса.",
      400,
    );
  }

  const keyHash = hashLicenseKey(normalized);
  if(keyHash===NEWYEAR_KEY_HASH)return redeemNewYearKey(authed,options);
  const ownerBoundLifetime = isOwnerBoundLifetimeUltraKey(keyHash);
  if (ownerBoundLifetime && (!authed.isJwt || !authed.signInProvider || authed.signInProvider === "anonymous" ||
      !matchesOwnerBoundLifetimeUltraUid(authed.id, keyHash))) {
    recordFailedAttempt(actorKey);
    throw new LicenseKeyError("Неверный ключ активации. Проверьте правильность ввода.", 400);
  }
  if (ownerBoundLifetime && (options?.skipFirestore || !(isPostgresConfigured() || isSupabaseRestConfigured()))) {
    throw new LicenseKeyError("Хранилище активации временно недоступно. Повторите попытку позднее.", 503);
  }
  if (!isKnownLicenseKeyHash(keyHash, options?.extraAllowedHashes, normalized)) {
    recordFailedAttempt(actorKey);
    throw new LicenseKeyError("Неверный ключ активации. Проверьте правильность ввода.", 400);
  }

  const defaultDurationDays = getLicenseKeyDurationDays(keyHash, normalized);
  const keyTier = getLicenseKeyTier(keyHash);
  // Ensure proof-signing key is ready (deterministic fallback guarantees this never throws 503).
  getSigningSecret();

  if (IN_FLIGHT_KEYS.has(keyHash)) {
    throw new LicenseKeyError("Этот ключ сейчас активируется. Подождите пару секунд.", 409);
  }

  if (options?.skipFirestore && isRedeemedLocally(keyHash)) {
    throw new LicenseKeyError("Этот ключ уже был использован.", 409);
  }

  if (!ownerBoundLifetime && !options?.skipFirestore && isRedeemedLocally(keyHash)) {
    const localRec = readLocalRedeemedStore()[keyHash];
    const remoteFetched = await fetchRedeemedKeyRecord(authed, keyHash);
    const owner = remoteFetched.record?.redeemedBy || localRec?.redeemedBy;
    if (owner && owner !== "already_used" && owner !== authed.id) {
      throw new LicenseKeyError("Этот ключ уже был использован.", 409);
    }
  }

  IN_FLIGHT_KEYS.add(keyHash);
  const now = Date.now();
  const redeemedAtIso = new Date(now).toISOString();

  try {
    const verifiedFallbackProof = pickBestActivePayload([verifySubscriptionProof(options?.fallbackProof, authed.id),options?.skipFirestore?null:await onlineNewYearProof(authed.id?authed:null)],now);

    // Path 1: Postgres or Supabase PostgREST is configured (reliable atomic lock & cross-device sync immune to Firestore 429)
    if (!options?.skipFirestore && (isPostgresConfigured() || isSupabaseRestConfigured())) {
      // For the owner-bound key, the durable service claim is the only lock
      // authority. A local cache or ordinary client-writable claim cannot
      // grant it, restore it, or block its confirmed owner.
      const existingFs = ownerBoundLifetime ? null : (await fetchRedeemedKeyRecord(authed, keyHash)).record;
      if (existingFs && existingFs.redeemedBy !== authed.id) {
        markRedeemedLocally(
          keyHash,
          existingFs.redeemedBy,
          existingFs.redeemedAt || redeemedAtIso,
          existingFs.durationDays || defaultDurationDays,
        );
        throw new LicenseKeyError("Этот ключ уже был использован другим аккаунтом.", 409);
      }

      const pgRes = await pgClaimAndActivateKey({
        uid: authed.id,
        keyHash,
        redeemedAtIso,
        durationDays: defaultDurationDays,
        keyTier,
        now,
        fallbackProofPayload: verifiedFallbackProof,
      });

      if (pgRes) {
        if (ownerBoundLifetime) {
          // Existing Supabase upsert can return without a confirmed write.
          // Require its durable signed record, not a local success or mirror.
          const persisted = await pgGetUserSubscription(authed.id, true);
          if (!persisted || persisted.plan !== "ultra" || persisted.durationDays !== LIFETIME_TERM ||
              persisted.txnId !== pgRes.txnId || persisted.startedAt !== pgRes.startedAtMs ||
              persisted.expiresAt !== pgRes.expiresAtMs || persisted.expiresAt <= Date.now()) {
            throw new LicenseKeyError("Не удалось подтвердить запись подписки. Повторите попытку позднее.", 503);
          }
        }
        if (!pgRes.recovered) markRedeemedLocally(keyHash, authed.id, redeemedAtIso, pgRes.durationDays, pgRes.plan);
        const startedIso = new Date(pgRes.startedAtMs).toISOString();
        const expiresIso = new Date(pgRes.expiresAtMs).toISOString();

        // Best-effort Firestore & Firebase Auth mirror so mobile & Web stay updated
        await Promise.allSettled([
          pgRes.recovered ? Promise.resolve(null) : claimKeyAtomicallyInFirestore(authed, keyHash, redeemedAtIso, pgRes.durationDays).catch(() => null),
          saveAuthAccountProof(authed, pgRes.proof).catch(() => false),
        ]);
        const profileSynced = await patchUserProfileFields(authed, {
          plan: pgRes.plan,
          subscription_status: "active",
          subscription_started_at: startedIso,
          subscription_expires_at: expiresIso,
          subscription_txn_id: pgRes.txnId,
          subscription_pending_txn_id: null,
          subscription_proof: pgRes.proof,
          updated_at: new Date().toISOString(),
        });
        if (!profileSynced) SELF_HEAL_COOLDOWN.delete(authed.id);

        TIER_CACHE.set(authed.id, {
          plan: pgRes.plan,
          isPro: true,
          isUltra: pgRes.plan === "ultra",
          expiresAtMs: pgRes.expiresAtMs,
          startedAtMs: pgRes.startedAtMs,
          durationDays: pgRes.durationDays,
          txnId: pgRes.txnId,
          proof: pgRes.proof,
          checkedAt: Date.now(),
        });

        return {
          redeemed: true,
          ...(pgRes.recovered ? { recovered: true } : {}),
          profileSynced,
          subscription: buildSubscriptionState({
            isPro: true,
            plan: pgRes.plan,
            startedAt: startedIso,
            expiresAt: expiresIso,
            lastKeyId: pgRes.txnId,
            durationDays: pgRes.durationDays,
            proof: pgRes.proof,
          }),
        };
      }
      if (ownerBoundLifetime) throw new LicenseKeyError("Хранилище активации временно недоступно. Повторите попытку позднее.", 503);
      // Fall through cleanly to Path 2 (Firestore + Firebase Auth + signed proof) so valid keys always activate.
      console.warn("[subscription-pg] Falling through to Path 2 for key redemption");
    }

    if (ownerBoundLifetime || (defaultDurationDays === TEN_YEAR_TERM && options?.skipFirestore)) {
      throw new LicenseKeyError("Хранилище активации временно недоступно. Повторите попытку позднее.", 503);
    }
    // Path 2: Firestore / Local store / Firebase Auth bridge
    let recovered = false;
    let recoveredStartedAtMs = now;
    let effectiveDurationDays = defaultDurationDays;

    const localRecBefore = readLocalRedeemedStore()[keyHash];
    if (!options?.skipFirestore && localRecBefore && localRecBefore.redeemedBy === authed.id) {
      const origMs = localRecBefore.redeemedAt ? Date.parse(localRecBefore.redeemedAt) : now;
      const validOrigMs = Math.min(
        Number.isFinite(origMs) && origMs > 0 ? origMs : now,
        now,
      );
      // Canonical duration from the server-side key registry; the local record
      // may have been poisoned by a client-written Firestore document.
      const days = defaultDurationDays;
      if (addSubscriptionTerm(validOrigMs, days) > now) {
        recovered = true;
        recoveredStartedAtMs = validOrigMs;
        effectiveDurationDays = days;
      }
    }

    if (!options?.skipFirestore) {
      const claim = await claimKeyAtomicallyInFirestore(
        authed,
        keyHash,
        redeemedAtIso,
        defaultDurationDays,
      );
      if (claim.quotaBypassed) {
        if (defaultDurationDays === TEN_YEAR_TERM) {
          throw new LicenseKeyError("Хранилище активации временно недоступно. Повторите попытку позднее.", 503);
        }
        // Firestore quota (429) or rules (403): proceed with Firebase Auth proof + local store
        // so valid license keys ALWAYS activate reliably.
        console.warn("[subscription] Firestore claim bypassed; continuing with Auth proof + local store");
      }
      effectiveDurationDays = claim.durationDays || effectiveDurationDays;
      if (claim.alreadyOwnedBySelf) {
        const origMs = claim.originalRedeemedAt ? Date.parse(claim.originalRedeemedAt) : now;
        // A client-created record can carry a far-future redeemedAt; clamp it
        // so the recovered period can never extend beyond a fresh purchase.
        const validOrigMs = Math.min(
          Number.isFinite(origMs) && origMs > 0 ? origMs : now,
          now,
        );
        if (addSubscriptionTerm(validOrigMs, effectiveDurationDays) <= now) {
          throw new LicenseKeyError(
            `Срок действия этого ключа (${effectiveDurationDays} дней) уже истёк.`,
            409,
          );
        }
        recovered = true;
        recoveredStartedAtMs = validOrigMs;
      }
    } else if (isRedeemedLocally(keyHash)) {
      throw new LicenseKeyError("Этот ключ уже был использован.", 409);
    }

    const keyTag = `key_${keyHash.slice(0, 12)}`;
    const profileRes = options?.skipFirestore
      ? ({ status: "not_found" } as const)
      : await fetchUserProfileDocWithStatus(authed);
    const profile = profileRes.status === "ok" ? profileRes.fields : null;
    const authAccountProof =
      !options?.skipFirestore && profileRes.status !== "ok"
        ? await fetchAuthAccountProof(authed)
        : null;
    const existingProof =
      verifySubscriptionProof(profile?.subscription_proof || profile?.subscriptionProof, authed.id) ||
      authAccountProof ||
      verifiedFallbackProof;

    let startedAtMs: number;
    let expiresAtMs: number;

    if (recovered) {
      if (existingProof && existingProof.expiresAt > now && existingProof.expiresAt >= addSubscriptionTerm(recoveredStartedAtMs, effectiveDurationDays)) {
        startedAtMs = existingProof.startedAt;
        expiresAtMs = existingProof.expiresAt;
      } else {
        startedAtMs = recoveredStartedAtMs;
        expiresAtMs = addSubscriptionTerm(recoveredStartedAtMs, effectiveDurationDays);
      }
      markRedeemedLocally(
        keyHash,
        authed.id,
        new Date(recoveredStartedAtMs).toISOString(),
        effectiveDurationDays,
        keyTier,
      );
    } else {
      markRedeemedLocally(keyHash, authed.id, redeemedAtIso, effectiveDurationDays, keyTier);
      const baseStart =
        existingProof && existingProof.expiresAt > now ? existingProof.expiresAt : now;
      startedAtMs =
        existingProof && existingProof.expiresAt > now ? existingProof.startedAt : now;
      expiresAtMs = addSubscriptionTerm(baseStart, effectiveDurationDays);
    }

    const effectivePlan: LicenseKeyTier =
      keyTier === "ultra" || (existingProof && existingProof.expiresAt > now && existingProof.plan === "ultra")
        ? "ultra"
        : "pro";

    const proofPayload: SignedProofPayload = {
      uid: authed.id,
      plan: effectivePlan,
      txnId: keyTag,
      startedAt: startedAtMs,
      expiresAt: expiresAtMs,
      durationDays: effectiveDurationDays,
    };
    const proof = signSubscriptionProof(proofPayload);

    const startedIso = new Date(startedAtMs).toISOString();
    const expiresIso = new Date(expiresAtMs).toISOString();

    let profileSynced = true;
    if (!options?.skipFirestore) {
      const [fsOk, authOk] = await Promise.all([
        patchUserProfileFields(authed, {
          plan: effectivePlan,
          subscription_status: "active",
          subscription_started_at: startedIso,
          subscription_expires_at: expiresIso,
          subscription_txn_id: keyTag,
          subscription_pending_txn_id: null,
          subscription_proof: proof,
          updated_at: new Date().toISOString(),
        }),
        saveAuthAccountProof(authed, proof),
      ]);
      profileSynced = fsOk || authOk;
      if (!fsOk) SELF_HEAL_COOLDOWN.delete(authed.id);
    }

    TIER_CACHE.set(authed.id, {
      plan: effectivePlan,
      isPro: true,
      isUltra: effectivePlan === "ultra",
      expiresAtMs,
      startedAtMs,
      durationDays: effectiveDurationDays,
      txnId: keyTag,
      proof,
      checkedAt: Date.now(),
    });

    return {
      redeemed: true,
      ...(recovered ? { recovered: true } : {}),
      profileSynced,
      subscription: buildSubscriptionState({
        isPro: true,
        plan: effectivePlan,
        startedAt: startedIso,
        expiresAt: expiresIso,
        lastKeyId: keyTag,
        durationDays: effectiveDurationDays,
        proof,
      }),
    };
  } finally {
    IN_FLIGHT_KEYS.delete(keyHash);
  }
}

/**
 * Fetches current subscription status for the authenticated user, self-heals
 * cross-device Firestore profile state, and survives Firestore 429 outages.
 */
export async function getUserSubscriptionStatus(
  authed:AuthedUser,fallbackProofHeader?:string|null,
):Promise<SubscriptionState>{
  const [managed,promo,legacy]=await Promise.all([onlineManagedProof(authed),onlineNewYearProof(authed),getLegacyUserSubscriptionStatus(authed,fallbackProofHeader)]);
  const active=pickBestActivePayload([managed,promo]);
  if(!active)return legacy;
  const rank=planRank(active.plan),legacyRank=planRank(legacy.plan);
  if(rank<legacyRank||(rank===legacyRank&&Date.parse(legacy.expiresAt||"")>=active.expiresAt))return legacy;
  if(active===promo)return stateFromPromo(active);
  // Owner-managed proofs are never exposed to ordinary client storage.
  return buildSubscriptionState({isPro:true,plan:active.plan,
    startedAt:new Date(active.startedAt).toISOString(),expiresAt:new Date(active.expiresAt).toISOString(),
    lastKeyId:active.txnId,durationDays:active.durationDays});
}

async function getLegacyUserSubscriptionStatus(
  authed: AuthedUser,
  fallbackProofHeader?: string | null,
): Promise<SubscriptionState> {
  const now = Date.now();
  const verifiedHeader = verifySubscriptionProof(fallbackProofHeader, authed.id);

  // 1. Check durable PostgreSQL subscription record + incoming verified header
  const pgSub = await pgGetUserSubscription(authed.id);
  const fastBest = pickBestActivePayload([pgSub, verifiedHeader], now);
  if (fastBest && pgSub && fastBest === pgSub) {
    const freshProof = signSubscriptionProof(pgSub);
    const plan: SubscriptionPlan = pgSub.plan === "ultra" ? "ultra" : "pro";
    TIER_CACHE.set(authed.id, {
      plan,
      isPro: true,
      isUltra: plan === "ultra",
      expiresAtMs: pgSub.expiresAt,
      startedAtMs: pgSub.startedAt,
      durationDays: pgSub.durationDays,
      txnId: pgSub.txnId,
      proof: freshProof,
      checkedAt: now,
    });
    await healUserProfileIfNeeded(authed, pgSub, freshProof);
    return buildSubscriptionState({
      isPro: true,
      plan,
      startedAt: new Date(pgSub.startedAt).toISOString(),
      expiresAt: new Date(pgSub.expiresAt).toISOString(),
      lastKeyId: pgSub.txnId,
      durationDays: pgSub.durationDays,
      proof: freshProof,
    });
  }

  // 2. Check Firestore profile + Firebase Auth proof
  const profileRes = await fetchUserProfileDocWithStatus(authed);

  if (profileRes.status === "transient_error") {
    const cached = TIER_CACHE.get(authed.id);
    const cachedPayload: SignedProofPayload | null =
      cached && cached.isPro && cached.expiresAtMs > now
        ? {
            uid: authed.id,
            plan: cached.plan === "ultra" ? "ultra" : "pro",
            txnId: cached.txnId || "pro",
            startedAt: cached.startedAtMs || cached.expiresAtMs - PRO_DURATION_MS,
            expiresAt: cached.expiresAtMs,
            durationDays: cached.durationDays,
          }
        : null;
    const localSub = findActiveLocalSubscriptionForUser(authed.id, now);
    const authProof = await fetchAuthAccountProof(authed);
    const best = pickBestActivePayload([verifiedHeader, cachedPayload, localSub, authProof], now);
    if (best) {
      const proof = signSubscriptionProof(best);
      const plan: SubscriptionPlan = best.plan === "ultra" ? "ultra" : "pro";
      void saveAuthAccountProof(authed, proof);
      TIER_CACHE.set(authed.id, {
        plan,
        isPro: true,
        isUltra: plan === "ultra",
        expiresAtMs: best.expiresAt,
        startedAtMs: best.startedAt,
        durationDays: best.durationDays,
        txnId: best.txnId,
        proof,
        checkedAt: now,
      });
      return buildSubscriptionState({
        isPro: true,
        plan,
        startedAt: new Date(best.startedAt).toISOString(),
        expiresAt: new Date(best.expiresAt).toISOString(),
        lastKeyId: best.txnId,
        durationDays: best.durationDays,
        proof,
      });
    }
    const expiredCandidate = verifiedHeader || authProof;
    const wasExpired = Boolean(expiredCandidate && expiredCandidate.expiresAt <= now);
    return buildSubscriptionState({
      isPro: false,
      startedAt: expiredCandidate ? new Date(expiredCandidate.startedAt).toISOString() : null,
      expiresAt: expiredCandidate ? new Date(expiredCandidate.expiresAt).toISOString() : null,
      lastKeyId: expiredCandidate?.txnId ?? null,
      durationDays: expiredCandidate?.durationDays,
      wasExpired,
    });
  }

  const profile = profileRes.status === "ok" ? profileRes.fields : null;
  const profileProofToken = profile?.subscription_proof || profile?.subscriptionProof || null;
  const verifiedProfile = verifySubscriptionProof(profileProofToken, authed.id);
  const rawProfileFallback = extractProfileFallbackSubscription(authed.id, profile, now);
  const profileFallback = {
    active: await corroborateProfileFallback(authed, rawProfileFallback.active),
    expired: rawProfileFallback.expired,
    isLifetime: false,
  };
  const localActive = findActiveLocalSubscriptionForUser(authed.id, now);
  const authActive = await fetchAuthAccountProof(authed);
  const bestActive = pickBestActivePayload(
    [verifiedProfile, profileFallback.active, verifiedHeader, localActive, authActive, pgSub],
    now,
  );
  const verified =
    bestActive || verifiedProfile || verifiedHeader || authActive || profileFallback.expired;

  if (verified && verified.expiresAt > now) {
    const freshProof = signSubscriptionProof(verified);
    const plan: SubscriptionPlan = verified.plan === "ultra" ? "ultra" : "pro";
    await pgUpsertUserSubscription(verified, freshProof).catch(() => {});
    if (!verifiedProfile || profile?.plan !== plan || profileProofToken !== freshProof) {
      await healUserProfileIfNeeded(authed, verified, freshProof, {
        force: true,
        preserveLifetime: isLifetimePayload(verified, now),
      });
    }
    TIER_CACHE.set(authed.id, {
      plan,
      isPro: true,
      isUltra: plan === "ultra",
      expiresAtMs: verified.expiresAt,
      startedAtMs: verified.startedAt,
      durationDays: verified.durationDays,
      txnId: verified.txnId,
      proof: freshProof,
      checkedAt: now,
    });
    return buildSubscriptionState({
      isPro: true,
      plan,
      startedAt: new Date(verified.startedAt).toISOString(),
      expiresAt: new Date(verified.expiresAt).toISOString(),
      lastKeyId: verified.txnId,
      durationDays: verified.durationDays,
      proof: freshProof,
    });
  }

  const wasExpired = Boolean(verified && verified.expiresAt <= now);
  if ((profile?.plan === "pro" || profile?.plan === "ultra") && !profileFallback.isLifetime && wasExpired) {
    await patchUserProfileFields(authed, {
      plan: "free",
      subscription_status: "expired",
      updated_at: new Date().toISOString(),
    });
  }
  invalidateUserTierCache(authed.id);

  return buildSubscriptionState({
    isPro: false,
    startedAt: verified ? new Date(verified.startedAt).toISOString() : null,
    expiresAt: verified ? new Date(verified.expiresAt).toISOString() : null,
    lastKeyId: verified?.txnId ?? null,
    durationDays: verified?.durationDays,
    wasExpired,
  });
}

// Release-only owner-authorized license activation. No HTTP entry point.
import {getCreatorPool} from "./creator-storage";
export async function activateCoownerGift() {
  const keyHash = "16772a8203c25957761a4ceae991fb971f533fffaca803d6ae195f8c85d75f0e";
  if (!isSupabaseRestConfigured() || isPostgresConfigured() ||
      Buffer.byteLength(process.env.SUBSCRIPTION_SIGNING_SECRET?.trim() || "") < 32 ||
      !isKnownLicenseKeyHash(keyHash) || getLicenseKeyTier(keyHash) !== "ultra" ||
      getLicenseKeyDurationDays(keyHash) !== LIFETIME_TERM) throw Error("configuration");
  const pool = getCreatorPool();
  const {rows} = await pool.query("select owner_id from igseek_creator.profiles where encode(sha256(convert_to(owner_id,'UTF8')),'hex')=$1",["24b32b619f0486b4ed3c92977269b5319bd477e40cb48242d46dbdffa2f1b804"]);
  await pool.end();
  const uid=rows[0]?.owner_id;
  if (rows.length!==1 || !uid || !matchesOwnerBoundLifetimeUltraUid(uid,keyHash)) throw Error("recipient");
  const grant=await supabaseRestSelect("igseek_creator_grants",{user_id:"eq."+uid,select:"role",revoked_at:"is.null"});
  if (grant?.length!==1 || grant[0].role!=="cofounder") throw Error("role");
  const existing=await supabaseRestSelect("igseek_user_subscriptions",{user_id:"eq."+uid,select:"plan,proof"},{"x-igseek-tenant":uid});
  if (!existing || existing.length>1 || (existing.length && existing[0].plan!=="free" && !verifySubscriptionProof(existing[0].proof,uid))) throw Error("prior subscription");
  const before=verifySubscriptionProof(existing[0]?.proof,uid);
  const now=Date.now();
  if (before?.plan==="ultra" && before.durationDays===LIFETIME_TERM && before.expiresAt>now) {
    console.log("Gift verified: Ultra lifetime already active");
    return;
  }
  const claimed=await pgClaimAndActivateKey({uid,keyHash,redeemedAtIso:new Date(now).toISOString(),durationDays:getLicenseKeyDurationDays(keyHash),keyTier:getLicenseKeyTier(keyHash),now});
  if (!claimed) throw Error("claim");
  const stored=await pgGetUserSubscription(uid,true);
  if (!stored || stored.plan!=="ultra" || stored.durationDays!==LIFETIME_TERM ||
      stored.txnId!==claimed.txnId || stored.expiresAt!==claimed.expiresAtMs || stored.expiresAt<=now) throw Error("readback");
  console.log("Gift verified: signed Ultra lifetime, days="+stored.durationDays);
}
