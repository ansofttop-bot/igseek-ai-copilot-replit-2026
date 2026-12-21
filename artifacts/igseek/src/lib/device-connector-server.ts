import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { z } from "zod";
import { getPostgresPool } from "../db/postgres";
import { verifyFirebaseIdToken } from "./auth-server";
import { normalizeConnectorHttpsLink } from "./device-connector-link";

const MAX_TEXT_BYTES = 96 * 1024;
const MAX_REQUEST_BYTES = MAX_TEXT_BYTES * 6 + 4096;
// Receivers poll every 2.5–3 s. Presence is a short lease, never established
// by pairing/status reads. An offer is not claimed until the receiver acks it.
const RECEIVING_LEASE_SECONDS = 8;
const CLAIM_WINDOW_SECONDS = 6;
const deviceId = z.string().uuid();
const platforms = z.enum(["android", "linux", "windows", "macos", "browser"]);
const detail = z.enum(["system_write", "user_confirmed", "terminal_exit", "user_shared", "browser_open_requested"]);
const taskStatus = z.enum(["awaiting_confirmation", "saved", "cancelled", "error", "completed"]);
const kindSchema = z.enum(["save_text", "git_status", "disk_space", "choose_text_files", "open_https_link"]);
type TaskKind = z.infer<typeof kindSchema>;
const browserCapabilities: TaskKind[] = ["save_text", "choose_text_files", "open_https_link"];
const isTerminalCapability = (kind: TaskKind) => kind === "git_status" || kind === "disk_space";
const capabilities = z.array(kindSchema).min(1).max(3).refine(values => new Set(values).size === values.length);
const filename = z.string().max(100).regex(/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_. -]*\.(txt|md)$/iu)
  .refine(value => !value.includes("..") && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\./iu.test(value));
const output = z.strictObject({
  output: z.string().max(16384).refine(value =>
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]/u.test(value) &&
    Buffer.byteLength(value, "utf8") <= 16384),
});
const inventory = z.strictObject({
  files: z.array(z.strictObject({
    name: filename,
    size: z.number().int().min(0).max(50 * 1024 * 1024),
  })).min(1).max(20),
});
const taskResult = z.union([output, inventory]);
const url = z.string().max(2048).transform((url, ctx) => {
  const href = normalizeConnectorHttpsLink(url);
  if (!href) {
    ctx.addIssue({ code: "custom", message: "Expected an eligible public-looking HTTPS URL." });
    return z.NEVER;
  }
  return href;
});
const name = z.string().trim().min(1).max(64).regex(/^[\p{L}\p{M}\p{N} ()_.-]+$/u);
const text = z.string().min(1).max(MAX_TEXT_BYTES).refine(
  value => !/[\x00\uD800-\uDFFF]/u.test(value) && Buffer.byteLength(value, "utf8") <= MAX_TEXT_BYTES,
);
const input = z.union([
  z.strictObject({ action: z.literal("pair_start"), name, platform: platforms, capabilities: capabilities.optional() }),
  z.strictObject({ action: z.literal("pair_confirm"), code: z.string().regex(/^\d{8}$/) }),
  z.strictObject({ action: z.literal("device_list") }),
  z.strictObject({ action: z.literal("device_revoke"), deviceId }),
  z.strictObject({ action: z.literal("task_create"), deviceId, kind: z.literal("save_text").optional(), filename, text }),
  z.strictObject({ action: z.literal("task_create"), deviceId, kind: z.enum(["git_status", "disk_space", "choose_text_files"]) }),
  z.strictObject({ action: z.literal("task_create"), deviceId, kind: z.literal("open_https_link"), url }),
  z.strictObject({ action: z.literal("task_list"), deviceId: deviceId.optional() }),
  z.strictObject({ action: z.literal("pair_status") }),
  z.strictObject({ action: z.literal("task_next") }),
  z.strictObject({ action: z.literal("task_progress"), taskId: deviceId, status: taskStatus,
    detail: detail.optional(), result: taskResult.optional() }),
]);
type Input = z.infer<typeof input>;
type DeviceInput = Extract<Input, { action: "pair_status" | "task_next" | "task_progress" }>;
type OwnerInput = Exclude<Input, DeviceInput>;

type StorageMode = "private" | "legacy";
type Tables = Readonly<{ devices: string; tasks: string; limits: string }>;
const legacyTables: Tables = {
  devices: "igseek_connector_devices", tasks: "igseek_connector_tasks", limits: "igseek_connector_limits",
};
const privateTables: Tables = {
  devices: "igseek_connector.igseek_connector_devices",
  tasks: "igseek_connector.igseek_connector_tasks",
  limits: "igseek_connector.igseek_connector_limits",
};
type ConnectorConnection = { query: PoolClient["query"]; tables: Tables };
const schemaSQL = (tables: Tables) => `
CREATE TABLE IF NOT EXISTS ${tables.devices} (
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
CREATE UNIQUE INDEX IF NOT EXISTS igseek_connector_code_idx ON ${tables.devices} (owner_id,code_hash) WHERE code_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS igseek_connector_devices_owner_idx ON ${tables.devices}(owner_id);
CREATE INDEX IF NOT EXISTS igseek_connector_pending_expiry_idx ON ${tables.devices}(pair_expires_at) WHERE paired_at IS NULL;
CREATE INDEX IF NOT EXISTS igseek_connector_token_expiry_idx ON ${tables.devices}(token_expires_at) WHERE revoked_at IS NULL AND paired_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS ${tables.tasks} (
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
  FOREIGN KEY (device_id, owner_id) REFERENCES ${tables.devices}(id, owner_id),
  CHECK ((status IN ('queued','awaiting_confirmation')) = (text_data IS NOT NULL)),
  CHECK ((status = 'saved') = (detail IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS igseek_connector_one_active_idx ON ${tables.tasks}(device_id) WHERE status IN ('queued','awaiting_confirmation');
CREATE INDEX IF NOT EXISTS igseek_connector_tasks_owner_idx ON ${tables.tasks}(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS igseek_connector_active_expiry_idx ON ${tables.tasks}(expires_at) WHERE status IN ('queued','awaiting_confirmation');
CREATE INDEX IF NOT EXISTS igseek_connector_finished_idx ON ${tables.tasks}(finished_at) WHERE finished_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS ${tables.limits} (
  scope text PRIMARY KEY, expires_at timestamptz NOT NULL, hits integer NOT NULL
);
-- Deny direct access via REST/public database roles (app's table-owning role is trusted).
ALTER TABLE ${tables.devices} ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${tables.tasks} ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${tables.limits} ENABLE ROW LEVEL SECURITY;
-- The pilot has an existing v1 schema. Preserve its rows and replace only the
-- previous save-only constraints under the same advisory schema lock.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='${tables.tasks}'::regclass
    AND conname='igseek_connector_tasks_v2_shape') THEN
    ALTER TABLE ${tables.devices}
      ADD COLUMN IF NOT EXISTS capabilities text[] NOT NULL DEFAULT ARRAY['save_text']::text[],
      ADD CONSTRAINT igseek_connector_devices_v2_capabilities CHECK (
        capabilities <@ ARRAY['save_text','choose_text_files','open_https_link']::text[]
        OR (platform='linux' AND capabilities <@ ARRAY['git_status','disk_space']::text[])
      ), ADD CONSTRAINT igseek_connector_devices_v2_capability_count CHECK (cardinality(capabilities) BETWEEN 1 AND 3);
    ALTER TABLE ${tables.tasks}
      ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'save_text',
      ADD COLUMN IF NOT EXISTS target_url text,
      ADD COLUMN IF NOT EXISTS result_data jsonb,
      ADD COLUMN IF NOT EXISTS result_expires_at timestamptz,
      ALTER COLUMN filename DROP NOT NULL,
      DROP CONSTRAINT IF EXISTS igseek_connector_tasks_status_check,
      DROP CONSTRAINT IF EXISTS igseek_connector_tasks_detail_check,
      DROP CONSTRAINT IF EXISTS igseek_connector_tasks_check,
      DROP CONSTRAINT IF EXISTS igseek_connector_tasks_check1;
    ALTER TABLE ${tables.tasks} ADD CONSTRAINT igseek_connector_tasks_v2_shape CHECK (
      kind IN ('save_text','git_status','disk_space','choose_text_files','open_https_link')
      AND status IN ('queued','awaiting_confirmation','saved','cancelled','error','expired','revoked','completed')
      AND ((kind='save_text') = (filename IS NOT NULL))
      AND ((kind='save_text' AND status IN ('queued','awaiting_confirmation')) = (text_data IS NOT NULL))
      AND ((kind='open_https_link' AND status IN ('queued','awaiting_confirmation')) = (target_url IS NOT NULL))
      AND (status<>'saved' OR (kind='save_text' AND detail IS NOT NULL AND detail IN ('system_write','user_confirmed')))
      AND (status<>'completed' OR (
        detail IS NOT NULL AND ((kind IN ('git_status','disk_space') AND detail='terminal_exit')
          OR (kind='choose_text_files' AND detail='user_shared') OR (kind='open_https_link' AND detail='browser_open_requested'))
      ))
      AND (status IN ('saved','completed') OR detail IS NULL)
      AND (result_data IS NULL OR (status='completed' AND kind IN ('git_status','disk_space','choose_text_files')))
      AND ((result_expires_at IS NOT NULL) = (result_data IS NOT NULL))
    );
    CREATE INDEX IF NOT EXISTS igseek_connector_result_expiry_idx ON ${tables.tasks}(result_expires_at)
      WHERE result_expires_at IS NOT NULL;
  END IF;
END $$;
-- v2 databases may already have the Linux-only CHECK. Keep existing browser
-- and Linux rows, and allow exactly one terminal action on Windows.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='${tables.devices}'::regclass
    AND conname='igseek_connector_devices_v3_capabilities') THEN
    ALTER TABLE ${tables.devices}
      DROP CONSTRAINT IF EXISTS igseek_connector_devices_v2_capabilities,
      ADD CONSTRAINT igseek_connector_devices_v3_capabilities CHECK (
        capabilities <@ ARRAY['save_text','choose_text_files','open_https_link']::text[]
        OR (platform='linux' AND capabilities <@ ARRAY['git_status','disk_space']::text[])
        OR (platform='windows' AND capabilities = ARRAY['disk_space']::text[])
      );
  END IF;
END $$;
ALTER TABLE ${tables.devices} ADD COLUMN IF NOT EXISTS last_poll_at timestamptz;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='${tables.tasks}'::regclass
    AND attname='claim_expires_at' AND NOT attisdropped) THEN
    ALTER TABLE ${tables.tasks} ADD COLUMN claim_expires_at timestamptz, ADD COLUMN claimed_at timestamptz;
    -- The prior server marked only offered_at before returning an HTTP response.
    -- Preserve acknowledged work, but never replay unacknowledged legacy tasks.
    UPDATE ${tables.tasks} SET claimed_at=COALESCE(offered_at,created_at)
      WHERE status='awaiting_confirmation';
    UPDATE ${tables.tasks} SET status='expired',text_data=NULL,target_url=NULL,
      claim_expires_at=statement_timestamp(),finished_at=statement_timestamp()
      WHERE status='queued';
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS igseek_connector_claim_expiry_idx ON ${tables.tasks}(claim_expires_at)
  WHERE status='queued';
`;

type Deps = {
  pool: () => Pool;
  verifyOwner: (token: string) => Promise<string | null>;
  codeSecret: () => string;
  storage: StorageMode;
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const problem = (status: number, error: string) => json({ error }, status);
const deviceOffline = () => json({ error: "Device is offline. Keep the receiver open and try again.", code: "DEVICE_OFFLINE" }, 409);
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
  id: string; device_id: string; filename: string | null; text_data: string | null; status: string; kind: TaskKind;
  detail: string | null; expires_at: Date; offered: boolean; target_url: string | null;
  claim_expires_at: Date | null; claimed_at: Date | null;
  result_data: z.infer<typeof taskResult> | null; result_expires_at: Date | null; same_result: boolean;
};

function publicTask(row: TaskRow) {
  return {
    id: row.id, deviceId: row.device_id, kind: row.kind,
    ...(row.filename !== null ? { filename: row.filename } : {}),
    status: row.status, expiresAt: row.expires_at.toISOString(),
    ...(row.status === "queued" && row.claim_expires_at ? { claimExpiresAt: row.claim_expires_at.toISOString() } : {}),
    ...(row.status === "expired" && row.claim_expires_at && !row.claimed_at ? { deliveryError: "DEVICE_OFFLINE" } : {}),
    ...(row.detail ? { detail: row.detail } : {}),
    ...(row.result_data ? { result: row.result_data, resultExpiresAt: row.result_expires_at?.toISOString() } : {}),
  };
}

// A bounded opportunistic sweep removes expired content even if its owner does not return.
// It runs outside owner transactions, and never waits on rows other callers are changing.
async function sweep(db: ConnectorConnection) {
  await db.query(`
    WITH due_tasks AS (
      SELECT t.id FROM ${db.tables.tasks} t JOIN ${db.tables.devices} d ON d.id=t.device_id
      WHERE t.status IN ('queued','awaiting_confirmation')
        AND (t.expires_at <= now() OR d.token_expires_at <= now()
          OR (t.status='queued' AND (t.claim_expires_at IS NULL OR t.claim_expires_at<=now())))
      ORDER BY t.expires_at LIMIT 100 FOR UPDATE OF t SKIP LOCKED
    ), scrubbed AS (
      UPDATE ${db.tables.tasks} t SET status='expired', text_data=NULL, target_url=NULL, finished_at=now()
      FROM due_tasks WHERE t.id=due_tasks.id
    ), due_results AS (
      SELECT id FROM ${db.tables.tasks} WHERE result_expires_at<=now() AND finished_at>now()-interval '7 days'
      ORDER BY result_expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
    ), scrubbed_results AS (
      UPDATE ${db.tables.tasks} t SET result_data=NULL,result_expires_at=NULL FROM due_results WHERE t.id=due_results.id
    ), old_tasks AS (
      SELECT id FROM ${db.tables.tasks} WHERE finished_at <= now() - interval '7 days'
      ORDER BY finished_at LIMIT 100 FOR UPDATE SKIP LOCKED
    ), removed AS (
      DELETE FROM ${db.tables.tasks} t USING old_tasks WHERE t.id=old_tasks.id
    ), stale_tokens AS (
      SELECT id FROM ${db.tables.devices}
      WHERE revoked_at IS NULL AND paired_at IS NOT NULL AND token_expires_at<=now()
      ORDER BY token_expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
    ), expired_tokens AS (
      UPDATE ${db.tables.devices} d SET revoked_at=now(),token_hash=NULL,code_hash=NULL
      FROM stale_tokens WHERE d.id=stale_tokens.id
    ), stale_pairs AS (
      SELECT id FROM ${db.tables.devices}
      WHERE (paired_at IS NULL AND pair_expires_at<=now()) OR revoked_at<=now()-interval '7 days'
      ORDER BY pair_expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
    ), expired_pairs AS (
      DELETE FROM ${db.tables.devices} d USING stale_pairs WHERE d.id=stale_pairs.id
        AND NOT EXISTS (SELECT 1 FROM ${db.tables.tasks} t WHERE t.device_id=d.id)
    ), stale_limits AS (
      SELECT scope FROM ${db.tables.limits} WHERE expires_at <= now() - interval '1 day'
      LIMIT 100 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM ${db.tables.limits} l USING stale_limits WHERE l.scope=stale_limits.scope
  `);
}

async function ownerLock(db: ConnectorConnection, owner: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["igseek-connector-v1:" + owner]);
}
async function allow(db: ConnectorConnection, scope: string, max: number, seconds: number) {
  const result = await db.query<{ hits: number }>(`
    INSERT INTO ${db.tables.limits} AS existing (scope,hits,expires_at) VALUES ($1,1,now()+make_interval(secs=>$2))
    ON CONFLICT (scope) DO UPDATE SET
      hits=CASE WHEN existing.expires_at<=now() THEN 1 ELSE LEAST(existing.hits+1,$3+1) END,
      expires_at=CASE WHEN existing.expires_at<=now() THEN EXCLUDED.expires_at ELSE existing.expires_at END
    RETURNING hits`, [scope, seconds, max]);
  return result.rows[0].hits <= max;
}
async function expireForOwner(db: ConnectorConnection, owner: string) {
  await db.query(`UPDATE ${db.tables.tasks} t SET status='expired',text_data=NULL,target_url=NULL,finished_at=now()
    FROM ${db.tables.devices} d WHERE t.owner_id=$1 AND d.id=t.device_id
      AND t.status IN ('queued','awaiting_confirmation')
      AND (t.expires_at <= statement_timestamp() OR d.token_expires_at <= statement_timestamp()
        OR (t.status='queued' AND (t.claim_expires_at IS NULL OR t.claim_expires_at<=statement_timestamp())))`, [owner]);
  await db.query(`UPDATE ${db.tables.tasks} SET result_data=NULL,result_expires_at=NULL
    WHERE owner_id=$1 AND result_expires_at<=statement_timestamp()`, [owner]);
}
async function getOwnerDevice(db: ConnectorConnection, owner: string, id: string) {
  return (await db.query<{ id: string; capabilities: TaskKind[]; online: boolean }>(`
    SELECT id,capabilities,COALESCE(last_poll_at>statement_timestamp()-make_interval(secs=>$3),false) AS online
    FROM ${db.tables.devices} WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL AND token_expires_at>statement_timestamp()`,
    [owner, id, RECEIVING_LEASE_SECONDS])).rows[0];
}

async function ownerAction(db: ConnectorConnection, owner: string, request: OwnerInput, deps: Deps): Promise<Response> {
  await ownerLock(db, owner);
  await expireForOwner(db, owner);
  const scope = "owner:" + owner;
  if (!await allow(db, scope, 60, 60)) return tooMany(60);

  switch (request.action) {
    case "pair_start": {
      const caps = request.capabilities ?? browserCapabilities;
      if (caps.some(isTerminalCapability)) {
        const linux = request.platform === "linux" && caps.every(isTerminalCapability);
        const windows = request.platform === "windows" && caps.length === 1 && caps[0] === "disk_space";
        if (!linux && !windows) return problem(400, "Invalid device capabilities.");
      }
      if (!await allow(db, scope + ":start", 8, 600)) return tooMany(600);
      const secret = deps.codeSecret();
      if (!secret) return problem(503, "Device pairing is not configured.");
      const count = (await db.query<{ pending: number; paired: number }>(`
        SELECT count(*) FILTER(WHERE paired_at IS NULL AND pair_expires_at>statement_timestamp())::int AS pending,
        count(*) FILTER(WHERE token_expires_at>statement_timestamp())::int AS paired
        FROM ${db.tables.devices} WHERE owner_id=$1 AND revoked_at IS NULL`, [owner])).rows[0];
      if (count.pending >= 3 || count.paired >= 8) return problem(409, "Device limit reached. Finish a pairing or remove a device.");
      const id = randomUUID();
      const token = randomBytes(32).toString("base64url");
      const hash = tokenHash(token);
      for (let attempt = 0; attempt < 4; attempt++) {
        const code = String(randomInt(100_000_000)).padStart(8, "0");
        const row = (await db.query<{ pair_expires_at: Date }>(`
          INSERT INTO ${db.tables.devices} (id,owner_id,name,platform,token_hash,code_hash,pair_expires_at,capabilities)
          VALUES ($1,$2,$3,$4,$5,$6,statement_timestamp()+interval '10 minutes',$7)
          ON CONFLICT (owner_id,code_hash) WHERE code_hash IS NOT NULL DO NOTHING
          RETURNING pair_expires_at`, [id, owner, request.name, request.platform, hash, codeHash(secret, owner, code), caps])).rows[0];
        if (row) return json({ deviceId: id, code, deviceToken: token, expiresAt: row.pair_expires_at.toISOString() });
      }
      return problem(503, "Could not start pairing. Try again.");
    }
    case "pair_confirm": {
      if (!await allow(db, scope + ":confirm", 12, 600)) return tooMany(600);
      const secret = deps.codeSecret();
      if (!secret) return problem(503, "Device pairing is not configured.");
      const count = await db.query<{ total: number }>(`
        SELECT count(*)::int AS total FROM ${db.tables.devices}
        WHERE owner_id=$1 AND token_expires_at>statement_timestamp() AND revoked_at IS NULL`, [owner]);
      if (count.rows[0].total >= 8) return problem(409, "Device limit reached. Remove an existing device first.");
      const row = (await db.query<{ id: string; token_expires_at: Date }>(`
        UPDATE ${db.tables.devices} SET paired_at=now(),token_expires_at=statement_timestamp()+interval '12 hours',code_hash=NULL
        WHERE owner_id=$1 AND code_hash=$2 AND pair_expires_at>statement_timestamp() AND paired_at IS NULL AND revoked_at IS NULL
        RETURNING id,token_expires_at`, [owner, codeHash(secret, owner, request.code)])).rows[0];
      return row ? json({ deviceId: row.id, state: "paired", tokenExpiresAt: row.token_expires_at.toISOString() }) : problem(404, "Pairing code is invalid or expired.");
    }
    case "device_list": {
      const devices = (await db.query<{ id: string; name: string; platform: string; last_seen_at: Date | null; capabilities: TaskKind[]; online: boolean }>(`
        SELECT id,name,platform,last_seen_at,capabilities,
          COALESCE(last_poll_at>statement_timestamp()-make_interval(secs=>$2),false) AS online
        FROM ${db.tables.devices}
        WHERE owner_id=$1 AND token_expires_at>statement_timestamp() AND revoked_at IS NULL
        ORDER BY paired_at DESC LIMIT 8`, [owner, RECEIVING_LEASE_SECONDS])).rows.map(device => ({
          id: device.id, name: device.name, platform: device.platform, capabilities: device.capabilities,
          lastSeenAt: device.last_seen_at?.toISOString() ?? null, online: device.online,
        }));
      return json({ devices });
    }
    case "device_revoke": {
      const row = (await db.query(`
        UPDATE ${db.tables.devices} SET revoked_at=now(),token_hash=NULL,code_hash=NULL
        WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING id`, [owner, request.deviceId])).rows[0];
      if (!row) return problem(404, "Device not found.");
      await db.query(`UPDATE ${db.tables.tasks} SET status='revoked',text_data=NULL,target_url=NULL,finished_at=now()
        WHERE owner_id=$1 AND device_id=$2 AND status IN ('queued','awaiting_confirmation')`, [owner, request.deviceId]);
      await db.query(`UPDATE ${db.tables.tasks} SET result_data=NULL,result_expires_at=NULL
        WHERE owner_id=$1 AND device_id=$2 AND result_data IS NOT NULL`, [owner, request.deviceId]);
      return json({ ok: true });
    }
    case "task_create": {
      if (!await allow(db, scope + ":task", 12, 60)) return tooMany(60);
      const device = await getOwnerDevice(db, owner, request.deviceId);
      if (!device) return problem(404, "Device not found.");
      const kind = request.kind ?? "save_text";
      if (!device.capabilities.includes(kind)) return problem(409, "Device does not support this task.");
      if (!device.online) return deviceOffline();
      const row = (await db.query<TaskRow>(`
        INSERT INTO ${db.tables.tasks} (id,owner_id,device_id,kind,filename,text_data,target_url,status,expires_at,claim_expires_at)
        SELECT $1,d.owner_id,d.id,$4,$5,$6,$7,'queued',statement_timestamp()+interval '10 minutes',
          LEAST(statement_timestamp()+make_interval(secs=>$8),d.last_poll_at+make_interval(secs=>$9))
        FROM ${db.tables.devices} d WHERE d.owner_id=$2 AND d.id=$3 AND d.revoked_at IS NULL
          AND d.token_expires_at>statement_timestamp() AND d.last_poll_at>statement_timestamp()-make_interval(secs=>$9)
        ON CONFLICT (device_id) WHERE status IN ('queued','awaiting_confirmation') DO NOTHING
        RETURNING id,device_id,kind,filename,status,expires_at,detail,claim_expires_at,claimed_at`,
        [randomUUID(), owner, request.deviceId, kind, "filename" in request ? request.filename : null,
          "text" in request ? request.text : null, "url" in request ? request.url : null,
          CLAIM_WINDOW_SECONDS, RECEIVING_LEASE_SECONDS])).rows[0];
      if (row) return json({ task: publicTask(row) });
      return (await getOwnerDevice(db, owner, request.deviceId))?.online
        ? problem(409, "This device already has an active task.") : deviceOffline();
    }
    case "task_list": {
      if (request.deviceId && !await getOwnerDevice(db, owner, request.deviceId)) return problem(404, "Device not found.");
      const rows = (await db.query<TaskRow>(`
        SELECT id,device_id,kind,filename,status,expires_at,detail,claim_expires_at,claimed_at,
          CASE WHEN result_expires_at>statement_timestamp() THEN result_data END AS result_data,
          result_expires_at
        FROM ${db.tables.tasks} WHERE owner_id=$1 AND ($2::uuid IS NULL OR device_id=$2)
        ORDER BY created_at DESC LIMIT 40`, [owner, request.deviceId ?? null])).rows;
      return json({ tasks: rows.map(publicTask) });
    }
  }
}

async function deviceAction(db: ConnectorConnection, token: string, request: DeviceInput): Promise<Response> {
  const hash = tokenHash(token);
  const owner = (await db.query<{ owner_id: string }>(`
    SELECT owner_id FROM ${db.tables.devices} WHERE token_hash=$1 AND revoked_at IS NULL
    AND (token_expires_at>statement_timestamp() OR (paired_at IS NULL AND pair_expires_at>statement_timestamp()))`, [hash])).rows[0]?.owner_id;
  if (!owner) return problem(401, "Device is not authorized.");
  await ownerLock(db, owner);
  // Revocation and progress share the owner lock. Always re-check the token within that lock.
  const device = (await db.query<{ id: string; paired: boolean; token_expires_at: Date | null; capabilities: TaskKind[]; platform: string }>(`
    SELECT id,paired_at IS NOT NULL AS paired,token_expires_at,capabilities,platform FROM ${db.tables.devices} WHERE owner_id=$1
    AND token_hash=$2 AND revoked_at IS NULL AND (token_expires_at>statement_timestamp() OR (paired_at IS NULL AND pair_expires_at>statement_timestamp()))`, [owner, hash])).rows[0];
  if (!device) return problem(401, "Device is not authorized.");
  if (!await allow(db, "device:" + device.id, 36, 60)) return tooMany(60);
  await expireForOwner(db, owner);
  if (device.paired) await db.query(`UPDATE ${db.tables.devices} SET last_seen_at=now()
    WHERE owner_id=$1 AND id=$2 AND (last_seen_at IS NULL OR last_seen_at<now()-interval '10 seconds')`, [owner, device.id]);
  if (request.action === "pair_status") return json({ deviceId: device.id, state: device.paired ? "paired" : "pending",
    ...(device.token_expires_at ? { tokenExpiresAt: device.token_expires_at.toISOString(), capabilities: device.capabilities, platform: device.platform } : {}) });
  if (!device.paired) return problem(403, "Confirm pairing before taking tasks.");

  if (request.action === "task_next") {
    await db.query(`UPDATE ${db.tables.devices} SET last_poll_at=statement_timestamp()
      WHERE owner_id=$1 AND id=$2`, [owner, device.id]);
    // The offer timestamp starts the existing completion TTL, but only the
    // acknowledgement below claims delivery. If this response is dropped,
    // a reconnect after claim_expires_at still must not see the payload.
    const row = (await db.query<TaskRow>(`UPDATE ${db.tables.tasks} SET
        offered_at=COALESCE(offered_at,statement_timestamp()),
        expires_at=CASE WHEN offered_at IS NULL THEN statement_timestamp()+interval '10 minutes' ELSE expires_at END
      WHERE owner_id=$1 AND device_id=$2 AND kind=ANY($3::text[]) AND expires_at>statement_timestamp()
      AND (status='awaiting_confirmation' OR (status='queued' AND claim_expires_at>statement_timestamp()))
      RETURNING id,kind,filename,text_data,target_url,status,expires_at`, [owner, device.id, device.capabilities])).rows[0];
    return json({ task: row ? { id: row.id, kind: row.kind, status: row.status, expiresAt: row.expires_at.toISOString(),
      ...(row.kind === "save_text" ? { filename: row.filename, text: row.text_data } : {}),
      ...(row.kind === "open_https_link" ? { url: row.target_url } : {}),
    } : null });
  }

  const args = [owner, device.id, request.taskId] as const;
  const encodedResult = request.result ? JSON.stringify(request.result) : null;
  const row = (await db.query<TaskRow>(`
    SELECT id,device_id,kind,filename,status,expires_at,detail,claim_expires_at,claimed_at,offered_at IS NOT NULL AS offered,
      CASE WHEN result_expires_at>statement_timestamp() THEN result_data END AS result_data, result_expires_at,
      result_data IS NOT DISTINCT FROM $4::jsonb AS same_result
    FROM ${db.tables.tasks} WHERE owner_id=$1 AND device_id=$2 AND id=$3`, [...args, encodedResult])).rows[0];
  if (!row || !device.capabilities.includes(row.kind)) return problem(404, "Task not found.");
  if (!validReceipt(row.kind, request)) return problem(400, "Invalid task receipt.");
  if (row.status === request.status && row.detail === (request.detail ?? null) && row.same_result)
    return json({ task: publicTask(row) });
  const expected = request.status === "awaiting_confirmation" ? "queued" : "awaiting_confirmation";
  if (!row.offered || row.status !== expected) return problem(409, "Task cannot move to this status.");
  const updated = (await db.query<TaskRow>(`UPDATE ${db.tables.tasks}
    SET status=$4,detail=$5,result_data=$6::jsonb,
      claimed_at=CASE WHEN $4='awaiting_confirmation' THEN COALESCE(claimed_at,statement_timestamp()) ELSE claimed_at END,
      result_expires_at=CASE WHEN $6::jsonb IS NULL THEN NULL ELSE statement_timestamp()+interval '10 minutes' END,
      text_data=CASE WHEN $4='awaiting_confirmation' THEN text_data ELSE NULL END,
      target_url=CASE WHEN $4='awaiting_confirmation' THEN target_url ELSE NULL END,
      finished_at=CASE WHEN $4='awaiting_confirmation' THEN NULL ELSE now() END
    WHERE owner_id=$1 AND device_id=$2 AND id=$3 AND expires_at>statement_timestamp()
      AND (status<>'queued' OR claim_expires_at>statement_timestamp())
    RETURNING id,device_id,kind,filename,status,expires_at,detail,claim_expires_at,claimed_at,result_data,result_expires_at`,
    [...args, request.status, request.detail ?? null, encodedResult])).rows[0];
  if (updated) return json({ task: publicTask(updated) });
  await expireForOwner(db, owner);
  return problem(409, "Task expired.");
}

function validReceipt(kind: TaskKind, request: Extract<DeviceInput, { action: "task_progress" }>): boolean {
  const { status, detail, result } = request;
  if (status === "saved") return kind === "save_text" && (detail === "system_write" || detail === "user_confirmed") && result === undefined;
  if (status !== "completed") return detail === undefined && result === undefined;
  switch (kind) {
    case "save_text": return false;
    case "git_status":
    case "disk_space": return detail === "terminal_exit" && result !== undefined && "output" in result;
    case "choose_text_files": return detail === "user_shared" && result !== undefined && "files" in result;
    case "open_https_link": return detail === "browser_open_requested" && result === undefined;
  }
}

class ConnectorNotConfigured extends Error {}

// Hosted deployments are given only their existing database address and a
// dedicated login. An administrator provisions the sole schema ahead of time.
// Requiring ownership avoids taking over a similarly named application schema.
async function requirePrivateSchema(db: ConnectorConnection) {
  const result = await db.query<{ owned: boolean }>(`
    SELECT pg_catalog.pg_get_userbyid(nspowner)=current_user AS owned
    FROM pg_catalog.pg_namespace WHERE nspname='igseek_connector'
      AND current_user NOT IN ('anon','authenticated','service_role')`);
  if (!result.rows[0]?.owned) throw new ConnectorNotConfigured();
  await db.query("REVOKE ALL ON SCHEMA igseek_connector FROM PUBLIC");
}

async function restrictPrivateTables(db: ConnectorConnection) {
  const tableList = [db.tables.devices, db.tables.tasks, db.tables.limits].join(", ");
  await db.query(`
    REVOKE ALL ON TABLE ${tableList} FROM PUBLIC;
    DO $$ DECLARE role_name text; relation_name text; BEGIN
      FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
        IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=role_name) THEN
          EXECUTE pg_catalog.format('REVOKE ALL ON SCHEMA igseek_connector FROM %I',role_name);
          EXECUTE pg_catalog.format('REVOKE ALL ON TABLE ${tableList} FROM %I',role_name);
          IF pg_catalog.has_schema_privilege(role_name,'igseek_connector','USAGE,CREATE') THEN
            RAISE EXCEPTION 'Connector schema must not be accessible to API roles';
          END IF;
          FOREACH relation_name IN ARRAY ARRAY['${db.tables.devices}','${db.tables.tasks}','${db.tables.limits}'] LOOP
            IF pg_catalog.has_table_privilege(role_name,relation_name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
              RAISE EXCEPTION 'Connector tables must not be accessible to API roles';
            END IF;
          END LOOP;
        END IF;
      END LOOP;
    END $$;`);
}

async function connectorTransaction<T>(pool: Pool, mode: StorageMode, action: (db: ConnectorConnection) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (mode === "private") {
      // No project schemas; catalog functions win over schema-local names.
      // Use explicit table qualification as well so a temp table cannot mask
      // an absent connector table. SET LOCAL also works with transaction pools.
      await client.query("SET LOCAL search_path TO pg_catalog, igseek_connector, pg_temp");
    }
    const result = await action({
      query: client.query.bind(client) as PoolClient["query"],
      tables: mode === "private" ? privateTables : legacyTables,
    });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}


let hostedConnectorPool: Pool | undefined;
function connectorSecret(): string {
  const env = process.env.VERCEL_ENV;
  if (env === "preview") return process.env.DEVICE_CONNECTOR_PREVIEW_CODE_SECRET?.trim() || "";
  if (env === "production") return process.env.DEVICE_CONNECTOR_CODE_SECRET?.trim() || "";
  return process.env.DEVICE_CONNECTOR_CODE_SECRET || process.env.SESSION_SECRET || "";
}
function connectorPool(): Pool {
  const env = process.env.VERCEL_ENV;
  if (env !== "preview" && env !== "production") return getPostgresPool();
  if (!connectorSecret()) throw new ConnectorNotConfigured();
  if (hostedConnectorPool) return hostedConnectorPool;
  const connectionString = (env === "preview" ? process.env.DEVICE_CONNECTOR_PREVIEW_DATABASE_URL
    : process.env.DEVICE_CONNECTOR_DATABASE_URL) || "";
  const url = URL.canParse(connectionString) ? new URL(connectionString) : null;
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username || url.pathname.length < 2) {
    throw new ConnectorNotConfigured();
  }
  // Only explicitly configured connector storage. URL options may not
  // override certificate validation or control libpq compatibility flags.
  url.search = "";
  url.hash = "";
  hostedConnectorPool = new Pool({ connectionString: url.toString(), ssl: { rejectUnauthorized: true },
    max: 3, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000 });
  return hostedConnectorPool;
}

export function createDeviceConnectorHandler(deps: Partial<Deps> = {}) {
  const configured: Deps = {
    pool: connectorPool,
    verifyOwner: async token => (await verifyFirebaseIdToken(token))?.uid ?? null,
    codeSecret: connectorSecret,
    storage: process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "production" ? "private" : "legacy",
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
      init ??= connectorTransaction(pool, configured.storage, async db => {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended('igseek-connector-schema-v1', 0))");
        if (configured.storage === "private") await requirePrivateSchema(db);
        await db.query(schemaSQL(db.tables));
        if (configured.storage === "private") await restrictPrivateTables(db);
      }).catch(error => { init = undefined; throw error; });
      await init;
      if (Date.now() >= nextSweep) {
        nextSweep = Date.now() + 30_000;
        await connectorTransaction(pool, configured.storage, sweep);
      }
      return await connectorTransaction(pool, configured.storage, db =>
        isDevice ? deviceAction(db, deviceToken!, data) : ownerAction(db, owner!, data, configured));
    } catch (error) {
      if (error instanceof InvalidBody) return problem(error.status, error.message);
      if (error instanceof ConnectorNotConfigured) return json({error: "Device connector storage is not configured.", code: "CONNECTOR_NOT_CONFIGURED"}, 503);
      // Do not log request content, tokens, codes, auth claims, or database errors that might contain them.
      return problem(503, "The device connector is temporarily unavailable.");
    }
  };
}

export const handleDeviceConnectorRequest = createDeviceConnectorHandler();
