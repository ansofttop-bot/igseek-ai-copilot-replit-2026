// Aggregate only. This does not read profiles, chat history, or email. Device
// timestamps and cloud document writes are not authenticated login/online counts.
import { createHmac, timingSafeEqual } from "node:crypto";
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import { verifySubscriptionProof } from "./subscription-server";

type CountMetric = { available: boolean; value: number | null; reason: string };
type Subscriptions = {
  available: boolean;
  source: "verified_pg_entitlements" | "unavailable";
  pro: number | null;
  ultra: number | null;
  total: number | null;
  reason: string;
};
export type CreatorStats = {
  totalUsers: CountMetric;
  activeUsers: CountMetric;
  subscriptions: Subscriptions;
  updatedAt: string;
};
type ProofRow = { user_id: string; proof: string };
type Verified = {
  plan: "pro" | "ultra";
  expiresAt: number;
  startedAt: number;
} | null;
const unavailable = (reason: string): Subscriptions => ({
  available: false,
  source: "unavailable",
  pro: null,
  ultra: null,
  total: null,
  reason,
});
const metric = (reason: string): CountMetric => ({
  available: false,
  value: null,
  reason,
});
const MAX = 10_000;
const SOURCE_NOTE =
  "Подтверждённые действующие доступы с подписанными доказательствами в PostgreSQL. Включает выданные ключи; это не количество платежей или всех подписок из других хранилищ.";
export function aggregateProofs(
  rows: readonly ProofRow[],
  verify: (token: string, uid: string) => Verified,
  now: number,
): Subscriptions {
  if (rows.length > MAX)
    return unavailable(
      "Превышен безопасный предел проверки; требуется серверный агрегат.",
    );
  let pro = 0,
    ultra = 0;
  const seen = new Set<string>();
  for (const row of rows) {
    if (
      typeof row.user_id !== "string" ||
      !row.user_id ||
      seen.has(row.user_id) ||
      typeof row.proof !== "string" ||
      row.proof.length > 8192
    )
      continue;
    seen.add(row.user_id);
    const p = verify(row.proof, row.user_id);
    if (
      !p ||
      !Number.isFinite(p.startedAt) ||
      !Number.isFinite(p.expiresAt) ||
      p.startedAt > now ||
      p.expiresAt <= now
    )
      continue;
    if (p.plan === "pro") pro++;
    if (p.plan === "ultra") ultra++;
  }
  return {
    available: true,
    source: "verified_pg_entitlements",
    pro,
    ultra,
    total: pro + ultra,
    reason: SOURCE_NOTE,
  };
}
async function readSubscriptionCounts(): Promise<Subscriptions> {
  if (!isPostgresConfigured())
    return unavailable("Серверное хранилище подписок PostgreSQL недоступно.");
  // A fallback proof derived solely from public project configuration is
  // not strong enough to claim verified counts. Use the existing verifier
  // only when a configured server-side signing secret is present.
  if (
    ![
      process.env.SUBSCRIPTION_SIGNING_SECRET,
      process.env.LICENSE_KEY_SIGNING_SECRET,
      process.env.AIKEYS_API_KEY,
    ].some((v) => Buffer.byteLength(v?.trim() || "", "utf8") >= 32)
  )
    return unavailable("Не настроена проверка подписи серверных доступов.");
  const c = await getPostgresPool().connect();
  try {
    await c.query("BEGIN READ ONLY");
    await c.query("SET LOCAL statement_timeout = '8000ms'");
    const { rows } = await c.query<ProofRow>(
      `SELECT user_id,proof FROM igseek_user_subscriptions WHERE proof IS NOT NULL AND octet_length(proof)<=8192 LIMIT ${MAX + 1}`,
    );
    const fallbackPrivate = [
      process.env.LICENSE_KEY_SIGNING_SECRET,
      process.env.AIKEYS_API_KEY,
    ].some((v) => Buffer.byteLength(v?.trim() || "", "utf8") >= 32);
    const explicit = process.env.SUBSCRIPTION_SIGNING_SECRET?.trim() || "";
    const verify = (token: string, uid: string) => {
      // Existing verifier also accepts a legacy derived fallback; if it could
      // consist solely of public config, insist on the explicit HMAC first.
      if (!fallbackPrivate) {
        const [encoded, sig, ...extra] = token.split(".");
        if (!encoded || !sig || extra.length) return null;
        const want = Buffer.from(
            createHmac("sha256", explicit).update(encoded).digest("base64url"),
          ),
          got = Buffer.from(sig);
        if (want.length !== got.length || !timingSafeEqual(want, got))
          return null;
      }
      return verifySubscriptionProof(token, uid);
    };
    const value = aggregateProofs(rows, verify, Date.now());
    await c.query("COMMIT");
    return value;
  } catch {
    await c.query("ROLLBACK").catch(() => {});
    return unavailable("Проверить серверные записи подписок не удалось.");
  } finally {
    c.release();
  }
}
export async function collectCreatorStats(
  read = readSubscriptionCounts,
): Promise<CreatorStats> {
  let subscriptions: Subscriptions;
  try {
    subscriptions = await read();
  } catch {
    subscriptions = unavailable(
      "Проверить серверные записи подписок не удалось.",
    );
  }
  return {
    totalUsers: metric(
      "Нет подтверждённого глобального счётчика зарегистрированных аккаунтов.",
    ),
    activeUsers: metric("Нет подтверждённого счётчика активных пользователей."),
    subscriptions,
    updatedAt: new Date().toISOString(),
  };
}
