// Server-only storage selection for creator-owned PRIVATE schemas. Picking a
// database is an explicit deployment decision, never an automatic failover:
// switching on a transient connection error could duplicate a live poll.
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import { getSpacePool } from "./space-store";
const SPACE_KEYS = [
  "SPACE_POSTGRES_URL",
  "SPACE_POSTGRES_PRISMA_URL",
  "SPACE_DATABASE_URL",
  "SPACE_POSTGRES_URL_NON_POOLING",
  "SPACE_SUPABASE_DB_URL",
  "SPACE_SUPABASE_POSTGRES_URL",
] as const;
export type CreatorStorageMode = "main" | "space";
export function creatorStorageMode(
  env: NodeJS.ProcessEnv = process.env,
): CreatorStorageMode | null {
  const mode = env.IGSEEK_CREATOR_STORAGE?.trim() || "main";
  return mode === "main" || mode === "space" ? mode : null;
}
export function creatorStorageAvailable(env: NodeJS.ProcessEnv = process.env) {
  const mode = creatorStorageMode(env);
  if (mode === "space")
    return SPACE_KEYS.some((key) => Boolean(env[key]?.trim()));
  if (mode !== "main") return false;
  return env === process.env
    ? isPostgresConfigured()
    : Boolean(
        [
          "SUPABASE_DB_URL",
          "SUPABASE_POSTGRES_URL",
          "POSTGRES_URL",
          "POSTGRES_DATABASE_URL",
          "NEON_DATABASE_URL",
          "POSTGRES_PRISMA_URL",
          "DATABASE_URL",
          "DATABASE_URL_UNPOOLED",
          "PG_CONNECTION_STRING",
        ].some((key) => env[key]?.trim()) ||
        (env.PGHOST?.trim() && env.PGUSER?.trim() && env.PGDATABASE?.trim()),
      );
}
export function getCreatorPool() {
  if (!creatorStorageAvailable())
    throw Error("Creator storage is not configured");
  return creatorStorageMode() === "space" ? getSpacePool() : getPostgresPool();
}
