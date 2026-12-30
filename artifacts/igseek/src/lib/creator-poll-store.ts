import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { getCreatorPool } from "./creator-storage";
import {
  type Bucket,
  type CreatorPollInput,
  type Draft,
  type Poll,
  type PollDetail,
  type PollInput,
  PollError,
  aggregateClosed,
  responseBucket,
  voteKeyTag,
  voterDigest,
} from "./creator-poll-contract";

const TABLE = "igseek_creator.polls",
  RESPONSES = "igseek_creator.poll_responses";
const LIMIT = 100;
type Row = {
  id: string;
  creator_id: string;
  delivery: NonNullable<Draft["delivery"]>;
  title: string;
  kind: Poll["kind"];
  options: string[];
  status: Poll["status"];
  voter_key_tag: string | null;
  created_at: Date;
  published_at: Date | null;
  closed_at: Date | null;
};
const date = (v: Date | null) => (v == null ? null : new Date(v).toISOString());
function publicPoll(r: Row): Poll {
  return {
    id: r.id,
    title: r.title,
    delivery: r.delivery,
    kind: r.kind,
    options: r.options,
    status: r.status,
    createdAt: date(r.created_at)!,
    publishedAt: date(r.published_at),
    closedAt: date(r.closed_at),
  };
}
const notFound = () =>
  new PollError(404, "poll_not_found", "Голосование не найдено.");
const unavailable = () =>
  new PollError(
    503,
    "poll_storage_unavailable",
    "Хранилище голосований временно недоступно.",
  );
const gone = () =>
  new PollError(409, "poll_closed", "Голосование больше не принимает ответы.");
const notDraft = () =>
  new PollError(409, "poll_not_draft", "Только черновик можно редактировать.");
const columns =
  "id,creator_id,title,kind,options,delivery,status,voter_key_tag,created_at,published_at,closed_at";
const dbSecret = () =>
  process.env.IGSEEK_POLL_VOTER_SECRET?.trim() ||
  process.env.SESSION_SECRET?.trim() ||
  "";
function requireSecret(s: string) {
  if (Buffer.byteLength(s, "utf8") < 32) throw unavailable();
  return s;
}
function verifyKey(r: Row, s: string) {
  if (!r.voter_key_tag || r.voter_key_tag !== voteKeyTag(s))
    throw new PollError(
      503,
      "poll_key_unavailable",
      "Голосование временно приостановлено из-за настройки сервера.",
    );
}
async function trans<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  // The explicitly selected creator database hosts only our private schema.
  let c: PoolClient;
  try {
    c = await getCreatorPool().connect();
  } catch {
    throw unavailable();
  }
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL statement_timeout = '8000ms'");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    if (e instanceof PollError) throw e;
    throw unavailable();
  } finally {
    c.release();
  }
}
async function findOwned(c: PoolClient, uid: string, id: string, lock = false) {
  const r = (
    await c.query<Row>(
      `SELECT ${columns} FROM ${TABLE} WHERE creator_id=$1 AND id=$2 ${lock ? "FOR UPDATE" : ""}`,
      [uid, id],
    )
  ).rows[0];
  if (!r) throw notFound();
  return r;
}
async function detail(c: PoolClient, r: Row): Promise<PollDetail> {
  const poll = publicPoll(r);
  if (r.status !== "closed") return { ...poll, result: null };
  const counts = (
    await c.query<{
      disposition: "vote" | "skip";
      bucket: number | null;
      count: number;
    }>(
      `SELECT disposition,bucket,count(*)::int AS count FROM ${RESPONSES} WHERE poll_id=$1 GROUP BY disposition,bucket`,
      [r.id],
    )
  ).rows;
  return { ...poll, result: aggregateClosed(poll, counts as Bucket[]) };
}
function sameDraft(r: Row, d: Draft) {
  return (
    r.title === d.title &&
    r.kind === d.kind &&
    r.delivery === (d.delivery ?? "optional") &&
    JSON.stringify(r.options) === JSON.stringify(d.options)
  );
}
export interface PollStore {
  unseen(
    uid: string,
  ): Promise<Pick<Poll, "id" | "title" | "kind" | "options" | "delivery"> | null>;
  submit(
    uid: string,
    input: PollInput,
  ): Promise<{ submitted: "skip" | "vote" | "ack"; alreadyHandled: boolean }>;
  get(uid: string, id: string): Promise<PollDetail>;
  list(uid: string): Promise<PollDetail[]>;
  mutate(uid: string, input: CreatorPollInput): Promise<PollDetail>;
}
// Dependency injection exposes exactly the same SQL to a disposable database
// test fixture and never switches production storage based on request input.
export function createPostgresPollStore(
  run = trans,
  secretForDb = dbSecret,
): PollStore {
  return {
    unseen: (uid) =>
      run(async (c) => {
        // A poll and announcements can coexist. Each account sees the
        // outstanding items in publication order, once across all devices.
        const active = (await c.query<Row>(
          `SELECT ${columns} FROM ${TABLE} WHERE status='published' ORDER BY published_at,id`,
        )).rows;
        if (!active.length) return null;
        const secret = requireSecret(secretForDb());
        const digests = active.map(r => voterDigest(secret, r.id, uid));
        const seen = await c.query<{poll_id:string}>(
          `SELECT a.poll_id FROM ${RESPONSES} a
           JOIN unnest($1::uuid[], $2::text[]) AS v(id,digest)
           ON a.poll_id=v.id AND a.voter_digest=v.digest`,
          [active.map(r => r.id), digests],
        );
        const done = new Set(seen.rows.map(row => row.poll_id));
        const r = active.find(row => !done.has(row.id));
        if (!r) return null;
        verifyKey(r, secret);
        return { id:r.id, title:r.title, kind:r.kind, options:r.options, delivery:r.delivery };
      }),
    submit: (uid, input) =>
      run(async (c) => {
        const secret = requireSecret(secretForDb());
        // Serialize answer vs close using the same poll-row lock across processes.
        const r = (
          await c.query<Row>(
            `SELECT ${columns} FROM ${TABLE} WHERE id=$1 FOR UPDATE`,
            [input.id],
          )
        ).rows[0];
        if (!r || r.status === "draft") throw notFound();
        verifyKey(r, secret);
        const digest = voterDigest(secret, r.id, uid);
        const previous = (
          await c.query<{ disposition: "vote" | "skip" }>(
            `SELECT disposition FROM ${RESPONSES} WHERE poll_id=$1 AND voter_digest=$2`,
            [r.id, digest],
          )
        ).rows[0];
        if (previous)
          return { submitted: r.delivery === "notice" ? "ack" : previous.disposition, alreadyHandled: true };
        if (r.status !== "published") throw gone();
        const response = responseBucket(r.kind, r.options, input, r.delivery);
        const saved = await c.query<{ disposition: "vote" | "skip" }>(
          `INSERT INTO ${RESPONSES}(poll_id,voter_digest,disposition,bucket) VALUES($1,$2,$3,$4) ON CONFLICT(poll_id,voter_digest) DO NOTHING RETURNING disposition`,
          [r.id, digest, response.disposition, response.bucket],
        );
        if (saved.rows[0])
          return {
            submitted: r.delivery === "notice" ? "ack" : saved.rows[0].disposition,
            alreadyHandled: false,
          };
        const existing = (
          await c.query<{ disposition: "vote" | "skip" }>(
            `SELECT disposition FROM ${RESPONSES} WHERE poll_id=$1 AND voter_digest=$2`,
            [r.id, digest],
          )
        ).rows[0];
        if (!existing) throw unavailable();
        return { submitted: r.delivery === "notice" ? "ack" : existing.disposition, alreadyHandled: true };
      }),
    get: (uid, id) => run(async (c) => detail(c, await findOwned(c, uid, id))),
    list: (uid) =>
      run(async (c) => {
        const rows = (
          await c.query<Row>(
            `SELECT ${columns} FROM ${TABLE} WHERE creator_id=$1 ORDER BY (status='published') DESC, created_at DESC LIMIT ${LIMIT}`,
            [uid],
          )
        ).rows;
        // Keep details on the explicit detail route for list scalability.
        return rows.map((r) => ({ ...publicPoll(r), result: null }));
      }),
    mutate: (uid, input) =>
      run(async (c) => {
        if (input.action === "draft") {
          // A repeated request ID may recover the same draft but can never alter it.
          const id = input.requestId ?? randomUUID();
          const inserted = (
            await c.query<Row>(
              `INSERT INTO ${TABLE}(id,creator_id,title,kind,options,delivery) VALUES($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT(id) DO NOTHING RETURNING ${columns}`,
              [id, uid, input.title, input.kind, JSON.stringify(input.options),input.delivery ?? "optional"],
            )
          ).rows[0];
          if (inserted) return detail(c, inserted);
          const old = await findOwned(c, uid, id, true);
          if (!sameDraft(old, input))
            throw new PollError(
              409,
              "poll_request_conflict",
              "Уже существует другой черновик с этим идентификатором.",
            );
          return detail(c, old);
        }
        const r = await findOwned(c, uid, input.id, true);
        if (input.action === "edit") {
          if (r.status !== "draft") throw notDraft();
          const next = (
            await c.query<Row>(
              `UPDATE ${TABLE} SET title=$3,kind=$4,options=$5::jsonb,delivery=$6 WHERE creator_id=$1 AND id=$2 RETURNING ${columns}`,
              [
                uid,
                r.id,
                input.title,
                input.kind,
                JSON.stringify(input.options),
                input.delivery ?? "optional",
              ],
            )
          ).rows[0];
          return detail(c, next);
        }
        if (input.action === "publish") {
          if (!sameDraft(r, input.expected))
            throw new PollError(
              409,
              "poll_review_changed",
              "Черновик изменился. Просмотрите его и подтвердите заново.",
            );
          if (r.status === "published") return detail(c, r);
          if (r.status !== "draft") throw gone();
          const tag = voteKeyTag(requireSecret(secretForDb()));
          // Single active global poll, enforced by the partial unique index. A
          // second creator cannot snoop the active poll owner or override it.
          let next: Row;
          try {
            next = (
              await c.query<Row>(
                `UPDATE ${TABLE} SET status='published',published_at=now(),voter_key_tag=$3 WHERE creator_id=$1 AND id=$2 RETURNING ${columns}`,
                [uid, r.id, tag],
              )
            ).rows[0];
          } catch (e) {
            if ((e as { code?: string })?.code === "23505")
              throw new PollError(
                409,
                "poll_already_active",
                "Уже есть активное голосование. Дождитесь его завершения.",
              );
            throw e;
          }
          return detail(c, next);
        }
        if (r.status === "closed") return detail(c, r);
        if (r.status !== "published")
          throw new PollError(
            409,
            "poll_not_published",
            "Черновик ещё не опубликован.",
          );
        const next = (
          await c.query<Row>(
            `UPDATE ${TABLE} SET status='closed',closed_at=now() WHERE creator_id=$1 AND id=$2 RETURNING ${columns}`,
            [uid, r.id],
          )
        ).rows[0];
        return detail(c, next);
      }),
  };
}
export const postgresPollStore = createPostgresPollStore();
