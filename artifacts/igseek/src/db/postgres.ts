import { Pool, type PoolClient } from "pg";

let sharedPool: Pool | null = null;

function resolvePostgresConnectionString(): string | null {
  const direct =
    (process.env.SUPABASE_DB_URL ||
      process.env.SUPABASE_POSTGRES_URL ||
      process.env.POSTGRES_URL ||
      process.env.POSTGRES_DATABASE_URL ||
      process.env.NEON_DATABASE_URL ||
      process.env.POSTGRES_PRISMA_URL ||
      process.env.POSTGRES_URL_NON_POOLING ||
      process.env.DATABASE_URL ||
      process.env.DATABASE_URL_UNPOOLED ||
      process.env.PG_CONNECTION_STRING ||
      "").trim();
  if (direct) return direct;

  const host = (process.env.PGHOST || "").trim();
  const user = (process.env.PGUSER || "").trim();
  const database = (process.env.PGDATABASE || "").trim();
  if (!host || !user || !database) return null;

  const port = (process.env.PGPORT || "5432").trim();
  const password = encodeURIComponent(process.env.PGPASSWORD || "");
  return `postgresql://${encodeURIComponent(user)}:${password}@${host}:${port}/${encodeURIComponent(database)}`;
}

export function isPostgresConfigured(): boolean {
  return Boolean(resolvePostgresConnectionString());
}

export function getPostgresPool(): Pool {
  if (sharedPool) return sharedPool;
  const connectionString = resolvePostgresConnectionString();
  if (!connectionString) {
    throw new Error("PostgreSQL is not configured (set DATABASE_URL or POSTGRES_URL).");
  }

  const sslMode = (process.env.POSTGRES_SSL || process.env.PGSSLMODE || "").toLowerCase();
  const isHostedCloudPg = /supabase\.(co|com)|neon\.tech|railway\.app|render\.com|aivencloud\.com/i.test(
    connectionString,
  );
  const useSsl =
    isHostedCloudPg ||
    sslMode === "require" ||
    sslMode === "true" ||
    /sslmode=(require|verify-full|no-verify)/i.test(connectionString);

  // Strip sslmode from URL when passing explicit ssl config so pg doesn't override rejectUnauthorized: false on Supabase pooler
  const normalizedUrl = isHostedCloudPg
    ? connectionString.replace(/([?&])sslmode=[^&]+(&|$)/i, (_m, p1, p2) => (p2 === "&" ? p1 : ""))
    : connectionString;

  sharedPool = new Pool({
    connectionString: normalizedUrl,
    max: Number(process.env.PG_POOL_MAX || 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
    ...(useSsl
      ? {
          ssl: {
            rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED !== "false",
          },
        }
      : {}),
  });

  return sharedPool;
}

/**
 * Executes a callback inside a PostgreSQL transaction with transaction-scoped
 * Row Level Security context (`app.current_user_id`), guaranteeing strict tenant
 * isolation on every SELECT / INSERT / UPDATE / DELETE.
 */
export async function withUserRlsTransaction<T>(
  ownerId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const cleanOwner = ownerId.trim();
  if (!cleanOwner || cleanOwner.length > 160) {
    throw new Error("Invalid tenant ownerId for RLS transaction");
  }

  const pool = getPostgresPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [cleanOwner]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback errors
    }
    throw err;
  } finally {
    client.release();
  }
}
