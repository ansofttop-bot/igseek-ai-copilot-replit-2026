import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { getPostgresPool } from "../db/postgres";
import { verifyFirebaseIdToken } from "./auth-server";

const MAX_TEXT_BYTES = 96 * 1024;
const MAX_REQUEST_BYTES = MAX_TEXT_BYTES * 6 + 4096;
const deviceId = z.string().uuid();
const platforms = z.enum(["android", "linux", "windows", "macos", "browser"]);
const detail = z.enum(["system_write", "user_confirmed"]);
const taskStatus = z.enum(["awaiting_confirmation", "saved", "cancelled", "error"]);
const name = z.string().trim().min(1).max(64).regex(/^[\p{L}\p{M}\p{N} ()_.-]+$/u);
const filename = z.string().max(100).regex(/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_. -]*\.(txt|md)$/iu)
  .refine(value => !value.includes("..") && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\./iu.test(value));
const text = z.string().min(1).max(MAX_TEXT_BYTES).refine(
  value => !/[\x00\uD800-\uDFFF]/u.test(value) && Buffer.byteLength(value, "utf8") <= MAX_TEXT_BYTES,
);
const input = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("pair_start"), name, platform: platforms }),
  z.strictObject({ action: z.literal("pair_confirm"), code: z.string().regex(/^\d{8}$/) }),
  z.strictObject({ action: z.literal("device_list") }),
  z.strictObject({ action: z.literal("device_revoke"), deviceId }),
  z.strictObject({ action: z.literal("task_create"), deviceId, filename, text }),
  z.strictObject({ action: z.literal("task_list"), deviceId: deviceId.optional() }),
  z.strictObject({ action: z.literal("pair_status") }),
  z.strictObject({ action: z.literal("task_next") }),
  z.strictObject({ action: z.literal("task_progress"), taskId: deviceId, status: taskStatus, detail: detail.optional() }),
]);
type Input = z.infer<typeof input>;
type DeviceInput = Extract<Input, { action: "pair_status" | "task_next" | "task_progress" }>;
type OwnerInput = Exclude<Input, DeviceInput>;

const schemaSQL = `
CREATE TABLE IF NOT EXISTS igseek_connector_devices (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  name text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android','linux','windows','macos','browser')),
  token_hash text UNIQUE,
  code_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  pair_expires_at timestamptz NOT NULL,
  paired_at timestamptz,
  token_expires_at timestamptz,
  last_seen_at timestamptz,
  revoked_at timestamptz,
  UNIQUE (id, owner_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS igseek_connector_code_idx ON igseek_connector_devices (owner_id,code_hash) WHERE code_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS igseek_connector_devices_owner_idx ON igseek_connector_devices(owner_id);
CREATE INDEX IF NOT EXISTS igseek_connector_pending_expiry_idx ON igseek_connector_devices(pair_expires_at) WHERE paired_at IS NULL;
CREATE INDEX IF NOT EXISTS igseek_connector_token_expiry_idx ON igseek_connector_devices(token_expires_at) WHERE revoked_at IS NULL AND paired_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS igseek_connector_tasks (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  device_id uuid NOT NULL,
  filename text NOT NULL,
  text_data text CHECK (octet_length(text_data) <= 98304),
  status text NOT NULL CHECK (status IN ('queued','awaiting_confirmation','saved','cancelled','error','expired','revoked')),
  detail text CHECK (detail IN ('system_write','user_confirmed')),
  offered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  finished_at timestamptz,
  FOREIGN KEY (device_id, owner_id) REFERENCES igseek_connector_devices(id, owner_id),
  CHECK ((status IN ('queued','awaiting_confirmation')) = (text_data IS NOT NULL)),
  CHECK ((status = 'saved') = (detail IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS igseek_connector_one_active_idx ON igseek_connector_tasks(device_id) WHERE status IN ('queued','awaiting_confirmation');
CREATE INDEX IF NOT EXISTS igseek_connector_tasks_owner_idx ON igseek_connector_tasks(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS igseek_connector_active_expiry_idx ON igseek_connector_tasks(expires_at) WHERE status IN ('queued','awaiting_confirmation');
CREATE INDEX IF NOT EXISTS igseek_connector_finished_idx ON igseek_connector_tasks(finished_at) WHERE finished_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS igseek_connector_limits (
  scope text PRIMARY KEY, expires_at timestamptz NOT NULL, hits integer NOT NULL
);
-- Deny direct access via REST/public database roles (app's table-owning role is trusted).
ALTER TABLE igseek_connector_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE igseek_connector_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE igseek_connector_limits ENABLE ROW LEVEL SECURITY;
`;

type Deps = {
  pool: () => Pool;
  verifyOwner: (token: string) => Promise<string | null>;
  codeSecret: () => string;
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const problem = (status: number, error: string) => json({ error }, status);
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const codeHash = (secret: string, owner: string, code: string) =>
  createHmac("sha256", secret).update("igseek-device-pair-v1\0").update(owner).update("\0").update(code).digest("hex");
const tooMany = (seconds: number) => json({ error: "Too many requests. Try again later." }, 429, { "retry-after": String(seconds) });

class InvalidBody extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function parseBody(request: Request): Promise<Input> {
  const claimed = request.headers.get("content-length");
  if (claimed && /^\d+$/.test(claimed) && Number(claimed) > MAX_REQUEST_BYTES)
    throw new InvalidBody(413, "Request too large.");
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? ""))
    throw new InvalidBody(415, "Expected application/json.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const reader = request.body?.getReader();
  if (!reader) throw new InvalidBody(400, "Invalid JSON request.");
  let data = "";
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
        void reader.cancel().catch(() => undefined);
        throw new InvalidBody(413, "Request too large.");
      }
      data += decoder.decode(part.value, { stream: true });
    }
    const result = input.safeParse(JSON.parse(data + decoder.decode()));
    if (!result.success) throw new InvalidBody(400, "Invalid device connector request.");
    return result.data;
  } catch (error) {
    if (error instanceof InvalidBody) throw error;
    throw new InvalidBody(400, "Invalid JSON request.");
  } finally { reader.releaseLock(); }
}

type TaskRow = {
  id: string; device_id: string; filename: string; text_data: string; status: string;
  detail: string | null; expires_at: Date; offered: boolean;
};

function publicTask(row: TaskRow) {
  return {
    id: row.id, deviceId: row.device_id, filename: row.filename,
    status: row.status, expiresAt: row.expires_at.toISOString(),
    ...(row.detail ? { detail: row.detail } : {}),
  };
}

// A bounded opportunistic sweep removes expired content even if its owner does not return.
// It runs outside owner transactions, and never waits on rows other callers are changing.
async function sweep(pool: Pool) {
  await pool.query(`
    WITH due_tasks AS (
      SELECT t.id FROM igseek_connector_tasks t JOIN igseek_connector_devices d ON d.id=t.device_id
      WHERE t.status IN ('queued','awaiting_confirmation')
        AND (t.expires_at <= now() OR d.token_expires_at <= now())
      ORDER BY t.expires_at LIMIT 100 FOR UPDATE OF t SKIP LOCKED
    ), scrubbed AS (
      UPDATE igseek_connector_tasks t SET status='expired', text_data=NULL, finished_at=now()
      FROM due_tasks WHERE t.id=due_tasks.id
    ), old_tasks AS (
      SELECT id FROM igseek_connector_tasks WHERE finished_at <= now() - interval '7 days'
      ORDER BY finished_at LIMIT 100 FOR UPDATE SKIP LOCKED
    ), removed AS (
      DELETE FROM igseek_connector_tasks t USING old_tasks WHERE t.id=old_tasks.id
    ), stale_tokens AS (
      SELECT id FROM igseek_connector_devices
      WHERE revoked_at IS NULL AND paired_at IS NOT NULL AND token_expires_at<=now()
      ORDER BY token_expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
    ), expired_tokens AS (
      UPDATE igseek_connector_devices d SET revoked_at=now(),token_hash=NULL,code_hash=NULL
      FROM stale_tokens WHERE d.id=stale_tokens.id
    ), stale_pairs AS (
      SELECT id FROM igseek_connector_devices
      WHERE (paired_at IS NULL AND pair_expires_at<=now()) OR revoked_at<=now()-interval '7 days'
      ORDER BY pair_expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
    ), expired_pairs AS (
      DELETE FROM igseek_connector_devices d USING stale_pairs WHERE d.id=stale_pairs.id
        AND NOT EXISTS (SELECT 1 FROM igseek_connector_tasks t WHERE t.device_id=d.id)
    ), stale_limits AS (
      SELECT scope FROM igseek_connector_limits WHERE expires_at <= now() - interval '1 day'
      LIMIT 100 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM igseek_connector_limits l USING stale_limits WHERE l.scope=stale_limits.scope
  `);
}

async function ownerLock(db: PoolClient, owner: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["igseek-connector-v1:" + owner]);
}
async function allow(db: PoolClient, scope: string, max: number, seconds: number) {
  const result = await db.query<{ hits: number }>(`
    INSERT INTO igseek_connector_limits (scope,hits,expires_at) VALUES ($1,1,now()+make_interval(secs=>$2))
    ON CONFLICT (scope) DO UPDATE SET
      hits=CASE WHEN igseek_connector_limits.expires_at<=now() THEN 1 ELSE LEAST(igseek_connector_limits.hits+1,$3+1) END,
      expires_at=CASE WHEN igseek_connector_limits.expires_at<=now() THEN EXCLUDED.expires_at ELSE igseek_connector_limits.expires_at END
    RETURNING hits`, [scope, seconds, max]);
  return result.rows[0].hits <= max;
}
async function expireForOwner(db: PoolClient, owner: string) {
  await db.query(`UPDATE igseek_connector_tasks t SET status='expired',text_data=NULL,finished_at=now()
    FROM igseek_connector_devices d WHERE t.owner_id=$1 AND d.id=t.device_id
      AND t.status IN ('queued','awaiting_confirmation')
      AND (t.expires_at <= statement_timestamp() OR d.token_expires_at <= statement_timestamp())`, [owner]);
}
async function getOwnerDevice(db: PoolClient, owner: string, id: string) {
  return (await db.query("SELECT id FROM igseek_connector_devices WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL AND token_expires_at>statement_timestamp()", [owner, id])).rows[0];
}

async function ownerAction(db: PoolClient, owner: string, request: OwnerInput, deps: Deps): Promise<Response> {
  await ownerLock(db, owner);
  await expireForOwner(db, owner);
  const scope = "owner:" + owner;
  if (!await allow(db, scope, 60, 60)) return tooMany(60);

  switch (request.action) {
    case "pair_start": {
      if (!await allow(db, scope + ":start", 8, 600)) return tooMany(600);
      const secret = deps.codeSecret();
      if (!secret) return problem(503, "Device pairing is not configured.");
      const count = (await db.query<{ pending: number; paired: number }>(`
        SELECT count(*) FILTER(WHERE paired_at IS NULL AND pair_expires_at>statement_timestamp())::int AS pending,
        count(*) FILTER(WHERE token_expires_at>statement_timestamp())::int AS paired
        FROM igseek_connector_devices WHERE owner_id=$1 AND revoked_at IS NULL`, [owner])).rows[0];
      if (count.pending >= 3 || count.paired >= 8) return problem(409, "Device limit reached. Finish a pairing or remove a device.");
      const id = randomUUID();
      const token = randomBytes(32).toString("base64url");
      const hash = tokenHash(token);
      for (let attempt = 0; attempt < 4; attempt++) {
        const code = String(randomInt(100_000_000)).padStart(8, "0");
        const row = (await db.query<{ pair_expires_at: Date }>(`
          INSERT INTO igseek_connector_devices (id,owner_id,name,platform,token_hash,code_hash,pair_expires_at)
          VALUES ($1,$2,$3,$4,$5,$6,statement_timestamp()+interval '10 minutes')
          ON CONFLICT (owner_id,code_hash) WHERE code_hash IS NOT NULL DO NOTHING
          RETURNING pair_expires_at`, [id, owner, request.name, request.platform, hash, codeHash(secret, owner, code)])).rows[0];
        if (row) return json({ deviceId: id, code, deviceToken: token, expiresAt: row.pair_expires_at.toISOString() });
      }
      return problem(503, "Could not start pairing. Try again.");
    }
    case "pair_confirm": {
      if (!await allow(db, scope + ":confirm", 12, 600)) return tooMany(600);
      const secret = deps.codeSecret();
      if (!secret) return problem(503, "Device pairing is not configured.");
      const count = await db.query<{ total: number }>(`
        SELECT count(*)::int AS total FROM igseek_connector_devices
        WHERE owner_id=$1 AND token_expires_at>statement_timestamp() AND revoked_at IS NULL`, [owner]);
      if (count.rows[0].total >= 8) return problem(409, "Device limit reached. Remove an existing device first.");
      const row = (await db.query<{ id: string }>(`
        UPDATE igseek_connector_devices SET paired_at=now(),token_expires_at=statement_timestamp()+interval '12 hours',code_hash=NULL
        WHERE owner_id=$1 AND code_hash=$2 AND pair_expires_at>statement_timestamp() AND paired_at IS NULL AND revoked_at IS NULL
        RETURNING id`, [owner, codeHash(secret, owner, request.code)])).rows[0];
      return row ? json({ deviceId: row.id, state: "paired" }) : problem(404, "Pairing code is invalid or expired.");
    }
    case "device_list": {
      const devices = (await db.query<{ id: string; name: string; platform: string; last_seen_at: Date | null }>(`
        SELECT id,name,platform,last_seen_at FROM igseek_connector_devices
        WHERE owner_id=$1 AND token_expires_at>statement_timestamp() AND revoked_at IS NULL
        ORDER BY paired_at DESC LIMIT 8`, [owner])).rows.map(device => ({
          id: device.id, name: device.name, platform: device.platform, lastSeenAt: device.last_seen_at?.toISOString() ?? null,
        }));
      return json({ devices });
    }
    case "device_revoke": {
      const row = (await db.query(`
        UPDATE igseek_connector_devices SET revoked_at=now(),token_hash=NULL,code_hash=NULL
        WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING id`, [owner, request.deviceId])).rows[0];
      if (!row) return problem(404, "Device not found.");
      await db.query(`UPDATE igseek_connector_tasks SET status='revoked',text_data=NULL,finished_at=now()
        WHERE owner_id=$1 AND device_id=$2 AND status IN ('queued','awaiting_confirmation')`, [owner, request.deviceId]);
      return json({ ok: true });
    }
    case "task_create": {
      if (!await allow(db, scope + ":task", 12, 60)) return tooMany(60);
      if (!await getOwnerDevice(db, owner, request.deviceId)) return problem(404, "Device not found.");
      const row = (await db.query<TaskRow>(`
        INSERT INTO igseek_connector_tasks (id,owner_id,device_id,filename,text_data,status,expires_at)
        VALUES ($1,$2,$3,$4,$5,'queued',statement_timestamp()+interval '10 minutes')
        ON CONFLICT (device_id) WHERE status IN ('queued','awaiting_confirmation') DO NOTHING
        RETURNING id,device_id,filename,status,expires_at,detail`,
        [randomUUID(), owner, request.deviceId, request.filename, request.text])).rows[0];
      return row ? json({ task: publicTask(row) }) : problem(409, "This device already has an active task.");
    }
    case "task_list": {
      if (request.deviceId && !await getOwnerDevice(db, owner, request.deviceId)) return problem(404, "Device not found.");
      const rows = (await db.query<TaskRow>(`
        SELECT id,device_id,filename,status,expires_at,detail
        FROM igseek_connector_tasks WHERE owner_id=$1 AND ($2::uuid IS NULL OR device_id=$2)
        ORDER BY created_at DESC LIMIT 40`, [owner, request.deviceId ?? null])).rows;
      return json({ tasks: rows.map(publicTask) });
    }
  }
}

async function deviceAction(db: PoolClient, token: string, request: DeviceInput): Promise<Response> {
  const hash = tokenHash(token);
  const owner = (await db.query<{ owner_id: string }>(`
    SELECT owner_id FROM igseek_connector_devices WHERE token_hash=$1 AND revoked_at IS NULL
    AND (token_expires_at>statement_timestamp() OR (paired_at IS NULL AND pair_expires_at>statement_timestamp()))`, [hash])).rows[0]?.owner_id;
  if (!owner) return problem(401, "Device is not authorized.");
  await ownerLock(db, owner);
  // Revocation and progress share the owner lock. Always re-check the token within that lock.
  const device = (await db.query<{ id: string; paired: boolean }>(`
    SELECT id,paired_at IS NOT NULL AS paired FROM igseek_connector_devices WHERE owner_id=$1
    AND token_hash=$2 AND revoked_at IS NULL AND (token_expires_at>statement_timestamp() OR (paired_at IS NULL AND pair_expires_at>statement_timestamp()))`, [owner, hash])).rows[0];
  if (!device) return problem(401, "Device is not authorized.");
  if (!await allow(db, "device:" + device.id, 36, 60)) return tooMany(60);
  await expireForOwner(db, owner);
  if (device.paired) await db.query(`UPDATE igseek_connector_devices SET last_seen_at=now()
    WHERE owner_id=$1 AND id=$2 AND (last_seen_at IS NULL OR last_seen_at<now()-interval '10 seconds')`, [owner, device.id]);
  if (request.action === "pair_status") return json({ deviceId: device.id, state: device.paired ? "paired" : "pending" });
  if (!device.paired) return problem(403, "Confirm pairing before taking tasks.");

  if (request.action === "task_next") {
    const row = (await db.query<TaskRow>(`UPDATE igseek_connector_tasks SET offered_at=COALESCE(offered_at,now())
      WHERE owner_id=$1 AND device_id=$2 AND status IN ('queued','awaiting_confirmation') AND expires_at>statement_timestamp()
      RETURNING id,filename,text_data,status,expires_at`, [owner, device.id])).rows[0];
    return json({ task: row ? { id: row.id, filename: row.filename, text: row.text_data, status: row.status, expiresAt: row.expires_at.toISOString() } : null });
  }

  if ((request.status === "saved") !== (request.detail !== undefined)) return problem(400, "Invalid save receipt.");
  const args = [owner, device.id, request.taskId] as const;
  const row = (await db.query<TaskRow>(`
    SELECT id,device_id,filename,status,expires_at,detail,offered_at IS NOT NULL AS offered
    FROM igseek_connector_tasks WHERE owner_id=$1 AND device_id=$2 AND id=$3`, [...args])).rows[0];
  if (!row) return problem(404, "Task not found.");
  if (row.status === request.status && row.detail === (request.detail ?? null)) return json({ task: publicTask(row) });
  const expected = request.status === "awaiting_confirmation" ? "queued" : "awaiting_confirmation";
  if (!row.offered || row.status !== expected) return problem(409, "Task cannot move to this status.");
  const updated = (await db.query<TaskRow>(`UPDATE igseek_connector_tasks
    SET status=$4,detail=$5,
      text_data=CASE WHEN $4='awaiting_confirmation' THEN text_data ELSE NULL END,
      finished_at=CASE WHEN $4='awaiting_confirmation' THEN NULL ELSE now() END
    WHERE owner_id=$1 AND device_id=$2 AND id=$3 AND expires_at>statement_timestamp()
    RETURNING id,device_id,filename,status,expires_at,detail`, [...args, request.status, request.detail ?? null])).rows[0];
  return updated ? json({ task: publicTask(updated) }) : problem(409, "Task expired.");
}

export function createDeviceConnectorHandler(deps: Partial<Deps> = {}) {
  const configured: Deps = {
    pool: getPostgresPool,
    verifyOwner: async token => (await verifyFirebaseIdToken(token))?.uid ?? null,
    codeSecret: () => process.env.DEVICE_CONNECTOR_CODE_SECRET || process.env.SESSION_SECRET || "",
    ...deps,
  };
  let init: Promise<unknown> | undefined;
  let nextSweep = 0;
  return async function handle(request: Request): Promise<Response> {
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { allow: "POST" });
    try {
      const data = await parseBody(request);
      const deviceToken = request.headers.get("x-igseek-device-token");
      const auth = request.headers.get("authorization");
      const isDevice = data.action === "pair_status" || data.action === "task_next" || data.action === "task_progress";
      let owner: string | null = null;
      if (isDevice) {
        if (auth || !deviceToken || !/^[a-zA-Z0-9_-]{43}$/.test(deviceToken)) return problem(401, "Device is not authorized.");
      } else {
        const bearer = /^Bearer ([a-zA-Z0-9_.-]{1,4096})$/i.exec(auth ?? "")?.[1];
        if (deviceToken !== null || !bearer) return problem(401, "Sign in to your IGseek account.");
        owner = await configured.verifyOwner(bearer);
        if (!owner || owner.length > 128) return problem(401, "Sign in to your IGseek account.");
      }
      const pool = configured.pool();
      // Fresh deployments may have several processes initializing together. The schema lock
      // is transactional and serializes the idempotent DDL across cold starts.
      init ??= (async () => {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended('igseek-connector-schema-v1', 0))");
          await client.query(schemaSQL);
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw error;
        } finally { client.release(); }
      })().catch(error => { init = undefined; throw error; });
      await init;
      if (Date.now() >= nextSweep) {
        nextSweep = Date.now() + 30_000;
        await sweep(pool);
      }
      const db = await pool.connect();
      try {
        await db.query("BEGIN");
        const result = isDevice ? await deviceAction(db, deviceToken!, data) :
          await ownerAction(db, owner!, data, configured);
        await db.query("COMMIT");
        return result;
      } catch (error) {
        await db.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally { db.release(); }
    } catch (error) {
      if (error instanceof InvalidBody) return problem(error.status, error.message);
      // Do not log request content, tokens, codes, auth claims, or database errors that might contain them.
      return problem(503, "The device connector is temporarily unavailable.");
    }
  };
}

export const handleDeviceConnectorRequest = createDeviceConnectorHandler();
