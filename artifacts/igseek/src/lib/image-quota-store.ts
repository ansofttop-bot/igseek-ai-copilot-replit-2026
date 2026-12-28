import { getSupabaseRestConfig } from "./supabase-rest";
import crypto from "node:crypto";
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import {
  checkServerPhotoQuota,
  consumeServerPhotoQuota,
  releaseServerPhotoQuota,
  evaluateProHourlyImageRoute,
  recordProHourlyImageGeneration,
  DAILY_PHOTO_LIMIT,
  PHOTO_RESET_INTERVAL_MS,
  PRO_HOURLY_PAID_IMAGE_LIMIT,
  PRO_HOURLY_WINDOW_MS,
} from "./photo-limits-server";
type Kind = "free" | "pro";
type Slot = { id: string; at: number };
type State = { slots: Slot[]; resetAt: number };
type Reservation = { id: string | null; allowed: boolean; used: number; limit: number; resetAt: number };
let ready: Promise<unknown> | undefined;
let warnedNoStore = false;
const localReservations = new Map<string, { actor: string; kind: Kind; at: number }>();
async function init() {
  ready ??= getPostgresPool()
    .query(
      'CREATE TABLE IF NOT EXISTS igseek_image_quota_v2 (actor text NOT NULL, kind text NOT NULL, state jsonb NOT NULL DEFAULT \'{"slots":[],"resetAt":0}\'::jsonb, PRIMARY KEY(actor,kind))',
    )
    .catch((e) => {
      ready = undefined;
      throw e;
    });
  await ready;
}
const unavailable =
  "Не удалось проверить лимит изображений. Проверьте подключение хранилища квот на сервере.";
function redisConfig() {
  for (const prefix of ["KV_REST_API", "UPSTASH_REDIS_REST"]) {
    const url = process.env[prefix + "_URL"]?.trim();
    const token = process.env[prefix + "_TOKEN"]?.trim();
    if (url && token) return { url, token };
  }
  return null;
}

function remoteStore() {
  if (isPostgresConfigured()) return "postgres";
  if (getSupabaseRestConfig()) return "supabase";
  if (redisConfig()) return "redis";
  // No durable quota store configured (typical for a fresh Vercel deploy): fall back to the
  // per-instance in-memory counter instead of failing every image request.
  if ((process.env.VERCEL === "1" || process.env.AWS_LAMBDA_FUNCTION_NAME) && !warnedNoStore) {
    warnedNoStore = true;
    console.warn("[image-quota] No durable quota store configured; using in-memory limits. Set DATABASE_URL, SUPABASE_*, or KV_REST_* for persistent limits.");
  }
  return "local";
}

function normalize(state: State, kind: Kind, now: number) {
  if (kind === "free" && state.resetAt > 0 && state.resetAt <= now) {
    state.slots = [];
    state.resetAt = 0;
  }
  if (kind === "pro") state.slots = state.slots.filter((slot) => slot.at > now - PRO_HOURLY_WINDOW_MS);
}

// Compare and swap the complete previous state. A concurrent writer forces a
// fresh read. Never retry an ambiguous network failure or switch stores mid-call.
async function mutateRemote<T>(actor: string, kind: Kind, fn: (s: State, now: number) => T, readOnly = false): Promise<T> {
  const supabase = getSupabaseRestConfig();
  const config = supabase
    ? { url: supabase.url + "/rest/v1/rpc/igseek_image_quota_cas", token: supabase.key }
    : redisConfig();
  if (!config || new URL(config.url).protocol !== "https:") throw new Error(unavailable);
  const { url, token } = config;
  const key = "igseek:image:v2:" + kind + ":" + crypto.createHash("sha256").update(actor).digest("hex");
  async function send(command: unknown) {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
        ...(supabase ? { apikey: supabase.key } : {}),
      },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify(command),
    });
    if (!response.ok) throw new Error(unavailable);
    return response.json();
  }
  const cas =
    "if (redis.call('GET',KEYS[1]) or '') ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]); return 1";
  for (let attempt = 0; attempt < 12; attempt++) {
    const params = { p_actor: actor, p_kind: kind };
    const raw = supabase ? await send(params) : (await send(["GET", key])).result;
    const previous = !supabase && typeof raw === "string" ? JSON.parse(raw) : raw;
    if (previous !== null && (!Array.isArray(previous?.slots) || !Number.isFinite(previous.resetAt)))
      throw new Error(unavailable);
    const state: State = previous ? structuredClone(previous) : { slots: [], resetAt: 0 };
    const now = Date.now();
    normalize(state, kind, now);
    const result = fn(state, now);
    if (readOnly || JSON.stringify(previous) === JSON.stringify(state)) return result;
    const ok = supabase
      ? (await send({ ...params, p_previous: previous, p_next: state })) === true
      : (await send(["EVAL", cas, 1, key, raw ?? "", JSON.stringify(state)])).result === 1;
    if (ok) return result;
  }
  throw new Error(unavailable);
}
async function mutate<T>(actor: string, kind: Kind, fn: (s: State, now: number) => T): Promise<T> {
  if (!isPostgresConfigured())
    return mutateRemote(actor, kind, fn).catch(() => {
      throw new Error(unavailable);
    });
  await init();
  const c = await getPostgresPool().connect();
  try {
    await c.query("BEGIN");
    await c.query("INSERT INTO igseek_image_quota_v2(actor,kind) VALUES($1,$2) ON CONFLICT DO NOTHING", [
      actor,
      kind,
    ]);
    const q = await c.query(
      "SELECT state, (EXTRACT(EPOCH FROM clock_timestamp())*1000)::bigint AS now FROM igseek_image_quota_v2 WHERE actor=$1 AND kind=$2 FOR UPDATE",
      [actor, kind],
    );
    const now = Number(q.rows[0].now);
    const s = q.rows[0].state as State;
    normalize(s, kind, now);
    const result = fn(s, now);
    await c.query("UPDATE igseek_image_quota_v2 SET state=$3 WHERE actor=$1 AND kind=$2", [
      actor,
      kind,
      JSON.stringify(s),
    ]);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
/** Reads the very same window as the generation route without allocating a slot. */
export async function readImageQuota(actor: string, kind: Kind) {
  const limit = kind === "free" ? DAILY_PHOTO_LIMIT : PRO_HOURLY_PAID_IMAGE_LIMIT;
  const store = remoteStore();
  if (store === "local") {
    const used = kind === "free" ? checkServerPhotoQuota(actor).used : evaluateProHourlyImageRoute(actor).countInLastHour;
    return { kind, limit, used };
  }
  const snapshot = (state: State) => ({ kind, limit, used: state.slots.length });
  if (store !== "postgres") return mutateRemote(actor, kind, snapshot, true);
  await init();
  const { rows } = await getPostgresPool().query(
    "SELECT state, (EXTRACT(EPOCH FROM clock_timestamp())*1000)::bigint AS now FROM igseek_image_quota_v2 WHERE actor=$1 AND kind=$2",
    [actor, kind],
  );
  if (!rows.length) return { kind, limit, used: 0 };
  const state = rows[0].state as State;
  normalize(state, kind, Number(rows[0].now));
  return snapshot(state);
}

export async function reserveImageSlot(actor: string, kind: Kind): Promise<Reservation> {
  const limit = kind === "free" ? DAILY_PHOTO_LIMIT : PRO_HOURLY_PAID_IMAGE_LIMIT;
  if (remoteStore() === "local") {
    const id = crypto.randomUUID();
    const now = Date.now();
    if (kind === "free") {
      const before = checkServerPhotoQuota(actor);
      if (!before.allowed) return { ...before, id: null };
      const next = consumeServerPhotoQuota(actor);
      localReservations.set(id, { actor, kind, at: now });
      return { ...next, allowed: true, id };
    }
    const route = evaluateProHourlyImageRoute(actor, now);
    if (route.usePollinationsFallback)
      return { id: null, allowed: false, used: route.countInLastHour, limit, resetAt: route.resetAt || 0 };
    const used = recordProHourlyImageGeneration(actor, now);
    const resetAt = used >= limit ? evaluateProHourlyImageRoute(actor, now).resetAt ?? 0 : 0;
    // Pro attempts count even on provider failure. Only Free needs a refundable reservation.
    return { id, allowed: true, used, limit, resetAt };
  }
  return mutate(actor, kind, (s, now) => {
    const allowed = s.slots.length < limit;
    const id = allowed ? crypto.randomUUID() : null;
    if (id) s.slots.push({ id, at: now });
    if (kind === "free" && s.slots.length >= limit && !s.resetAt) s.resetAt = now + PHOTO_RESET_INTERVAL_MS;
    const resetAt =
      kind === "free" ? s.resetAt : s.slots.length >= limit ? s.slots[0].at + PRO_HOURLY_WINDOW_MS : 0;
    return { id, allowed, used: s.slots.length, limit, resetAt };
  }).catch(() => {
    throw new Error(unavailable);
  });
}
export async function refundImageSlot(actor: string, kind: Kind, id: string): Promise<void> {
  if (remoteStore() === "local") {
    const r = localReservations.get(id);
    if (!r || r.actor !== actor || r.kind !== kind) return;
    localReservations.delete(id);
    if (kind === "free" && Date.now() - r.at < PHOTO_RESET_INTERVAL_MS) releaseServerPhotoQuota(actor);
    // Keep an attempted paid slot on uncertain provider failures to avoid duplicate charges.
    return;
  }
  await mutate(actor, kind, (s) => {
    const before = s.slots.length;
    s.slots = s.slots.filter((x) => x.id !== id);
    if (kind === "free" && before !== s.slots.length && s.slots.length < DAILY_PHOTO_LIMIT) s.resetAt = 0;
  });
}
export function completeImageSlot(id: string | null) {
  if (id) localReservations.delete(id);
}
