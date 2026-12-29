// Aggregate only. Device timestamps and cloud document writes do not prove
// unique authenticated accounts or online counts. Never read Space storage
// for account entitlements; it is a separate database.
import { createHmac, timingSafeEqual } from "node:crypto";
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import { getSupabaseRestConfig } from "./supabase-rest";
import { verifySubscriptionProof } from "./subscription-server";

type CountMetric = { available: boolean; value: number | null; reason: string };
type Source = "verified_pg_entitlements" | "verified_rest_entitlements";
type Subscriptions = {
  available: boolean;
  source: Source | "unavailable";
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
type Verifier = (token: string, uid: string) => Verified;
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
const MAX = 10_000,
  PAGE = 250,
  MAX_PAGE_BYTES = 2 * 1024 * 1024;
const sourceNote = (source: Source) =>
  `Подтверждённые действующие доступы с подписанными доказательствами в ${source === "verified_rest_entitlements" ? "основном Supabase (PostgREST)" : "PostgreSQL"}. Включает выданные ключи; это не количество платежей или всех подписок из других хранилищ.`;
const available = (
  source: Source,
  pro: number,
  ultra: number,
): Subscriptions => ({
  available: true,
  source,
  pro,
  ultra,
  total: pro + ultra,
  reason: sourceNote(source),
});
export function aggregateProofs(
  rows: readonly ProofRow[],
  verify: Verifier,
  now: number,
  source: Source = "verified_pg_entitlements",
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
  return available(source, pro, ultra);
}
function configuredProofVerifier(): Verifier | null {
  const explicit = process.env.SUBSCRIPTION_SIGNING_SECRET?.trim() || "";
  const fallbackPrivate = [
    process.env.LICENSE_KEY_SIGNING_SECRET,
    process.env.AIKEYS_API_KEY,
  ].some((v) => Buffer.byteLength(v?.trim() || "", "utf8") >= 32);
  if (!fallbackPrivate && Buffer.byteLength(explicit, "utf8") < 32) return null;
  return (token, uid) => {
    // The existing verifier accepts a legacy derived fallback. Never count
    // proofs signed solely by public config when only explicit key is secret.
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
}
async function boundedJson(r: Response): Promise<unknown> {
  if (Number(r.headers.get("content-length")) > MAX_PAGE_BYTES || !r.body)
    throw Error();
  const reader = r.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > MAX_PAGE_BYTES) {
        await reader.cancel();
        throw Error();
      }
      chunks.push(next.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    reader.releaseLock();
  }
}
/** Read the same main service-role entitlement relation as pgGetUserSubscription,
 * without touching the Space DB. Count only complete bounded paginated reads.
 * Content-Range must certify exact consistent totals: short, capped, malformed,
 * partial, or changing result sets never become an apparent zero or partial sum.
 */
export async function readRestSubscriptionCounts(
  cfg: { url: string; key: string },
  verify: Verifier,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<Subscriptions> {
  const fail = () =>
    unavailable(
      "Не удалось полностью проверить основное хранилище подписок Supabase.",
    );
  try {
    const base = new URL(cfg.url);
    if (
      base.protocol !== "https:" ||
      base.username ||
      base.password ||
      base.search ||
      base.hash ||
      !cfg.key
    )
      throw Error();
    let offset = 0,
      total: number | undefined,
      pro = 0,
      ultra = 0;
    const seen = new Set<string>(),
      deadline = AbortSignal.timeout(15_000);
    while (total === undefined || offset < total) {
      deadline.throwIfAborted();
      const url = new URL(
        "rest/v1/igseek_user_subscriptions",
        base.href.endsWith("/") ? base.href : base.href + "/",
      );
      url.search = new URLSearchParams({
        select: "user_id,proof",
        proof: "not.is.null",
        order: "user_id.asc",
        limit: String(PAGE),
        offset: String(offset),
      }).toString();
      const r = await fetcher(url, {
        method: "GET",
        headers: {
          apikey: cfg.key,
          authorization: `Bearer ${cfg.key}`,
          accept: "application/json",
          prefer: "count=exact",
          "range-unit": "items",
        },
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.any([deadline, AbortSignal.timeout(5000)]),
      });
      if (!r.ok) throw Error();
      const range = r.headers.get("content-range") || "";
      const empty = /^\*\/0$/.test(range),
        m = /^(\d+)-(\d+)\/(\d+)$/.exec(range);
      if (!empty && !m) throw Error();
      const rows = await boundedJson(r);
      if (!Array.isArray(rows) || rows.length > PAGE) throw Error();
      if (empty) {
        if (offset !== 0 || rows.length || total !== undefined) throw Error();
        return available("verified_rest_entitlements", 0, 0);
      }
      const start = Number(m![1]),
        end = Number(m![2]),
        reported = Number(m![3]);
      if (
        !Number.isSafeInteger(reported) ||
        reported > MAX ||
        reported < 1 ||
        start !== offset ||
        end >= reported ||
        end - start + 1 !== rows.length ||
        !rows.length ||
        (total !== undefined && total !== reported)
      )
        throw Error();
      total = reported;
      for (const raw of rows) {
        if (
          !raw ||
          typeof raw.user_id !== "string" ||
          !raw.user_id ||
          raw.user_id.length > 160 ||
          seen.has(raw.user_id) ||
          typeof raw.proof !== "string" ||
          raw.proof.length > 8192
        )
          throw Error();
        seen.add(raw.user_id);
      }
      const counts = aggregateProofs(
        rows,
        verify,
        now,
        "verified_rest_entitlements",
      );
      if (!counts.available) throw Error();
      pro += counts.pro!;
      ultra += counts.ultra!;
      offset += rows.length;
      // A PostgREST server can cap a page below the requested limit. Allow a
      // moderate cap but no unbounded number of requests.
      if (offset < total && rows.length < 100) throw Error();
    }
    if (offset !== total || seen.size !== total) throw Error();
    return available("verified_rest_entitlements", pro, ultra);
  } catch {
    return fail();
  }
}
async function readSubscriptionCounts(): Promise<Subscriptions> {
  const verify = configuredProofVerifier();
  if (!verify)
    return unavailable("Не настроена проверка подписи серверных доступов.");
  const cfg = getSupabaseRestConfig();
  if (cfg) return readRestSubscriptionCounts(cfg, verify);
  if (!isPostgresConfigured())
    return unavailable("Основное серверное хранилище подписок недоступно.");
  const c = await getPostgresPool().connect();
  try {
    await c.query("BEGIN READ ONLY");
    await c.query("SET LOCAL statement_timeout = '8000ms'");
    const { rows } = await c.query<ProofRow>(
      `SELECT user_id,proof FROM igseek_user_subscriptions WHERE proof IS NOT NULL AND octet_length(proof)<=8192 LIMIT ${MAX + 1}`,
    );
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
