import crypto from "node:crypto";
import { getPostgresPool, isPostgresConfigured, withUserRlsTransaction } from "../db/postgres";
import {
  assertObjectKeyBelongsToUser,
  buildUserObjectKey,
  createSigV4PresignedUrl,
  deleteS3ObjectForUser,
  getS3StorageConfig,
  isS3StorageConfigured,
} from "./object-storage";

export interface PgLibraryRecord {
  id: string;
  name: string;
  type: "image" | "doc" | "artifact";
  mimeType: string;
  size: number;
  source: "flow" | "user_upload" | "generated" | "artifact" | "library";
  chatTitle: string;
  createdAt: string;
  updatedAt: string;
  storageKey?: string | null;
  storageBucket?: string | null;
  downloadUrl?: string;
  content?: string;
  dataUrl?: string;
}

export function isPgLibraryEnabled(): boolean {
  return isPostgresConfigured();
}

let pgLibraryTablePromise: Promise<void> | null = null;
async function ensurePgLibraryTable(): Promise<void> {
  if (!isPostgresConfigured()) return;
  if (!pgLibraryTablePromise) {
    pgLibraryTablePromise = (async () => {
      const pool = getPostgresPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS library_files (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          name TEXT NOT NULL,
          file_type TEXT NOT NULL DEFAULT 'doc',
          mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
          size_bytes BIGINT NOT NULL DEFAULT 0,
          source TEXT NOT NULL DEFAULT 'library',
          chat_title TEXT NOT NULL DEFAULT 'Library',
          object_key TEXT,
          storage_bucket TEXT,
          inline_content TEXT,
          inline_data_url TEXT,
          upload_status TEXT NOT NULL DEFAULT 'ready',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          deleted_at TIMESTAMPTZ
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_library_files_owner_updated
        ON library_files (owner_id, updated_at DESC)
        WHERE deleted_at IS NULL;
      `);
    })().catch((err) => {
      pgLibraryTablePromise = null;
      throw err;
    });
  }
  await pgLibraryTablePromise;
}

function mapRow(row: Record<string, any>, ownerId: string): PgLibraryRecord {
  const s3 = getS3StorageConfig();
  let downloadUrl: string | undefined;
  if (s3 && typeof row.object_key === "string" && row.object_key) {
    try {
      downloadUrl = createSigV4PresignedUrl({
        config: s3,
        method: "GET",
        ownerId,
        objectKey: row.object_key,
        expiresSec: 900,
      }).url;
    } catch {
      downloadUrl = undefined;
    }
  }
  return {
    id: String(row.id),
    name: String(row.name),
    type: (row.file_type || "doc") as PgLibraryRecord["type"],
    mimeType: String(row.mime_type || "application/octet-stream"),
    size: Number(row.size_bytes || 0),
    source: (row.source || "library") as PgLibraryRecord["source"],
    chatTitle: String(row.chat_title || "Library"),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    storageKey: row.object_key || null,
    storageBucket: row.storage_bucket || null,
    ...(downloadUrl ? { downloadUrl } : {}),
    ...(typeof row.inline_content === "string" ? { content: row.inline_content } : {}),
    ...(typeof row.inline_data_url === "string" ? { dataUrl: row.inline_data_url } : {}),
  };
}

export async function listLibraryFilesPg(ownerId: string): Promise<PgLibraryRecord[]> {
  await ensurePgLibraryTable();
  return withUserRlsTransaction(ownerId, async (client) => {
    const res = await client.query(
      `SELECT id, name, file_type, mime_type, size_bytes, source, chat_title,
              object_key, storage_bucket, inline_content, inline_data_url,
              created_at, updated_at
       FROM library_files
       WHERE owner_id = $1 AND deleted_at IS NULL AND upload_status = 'ready'
       ORDER BY updated_at DESC
       LIMIT 300`,
      [ownerId],
    );
    return res.rows.map((r) => mapRow(r, ownerId));
  });
}

export async function upsertLibraryFilePg(
  ownerId: string,
  input: {
    id?: string;
    name: string;
    type?: "image" | "doc" | "artifact";
    mimeType?: string;
    size?: number;
    source?: "flow" | "user_upload" | "generated" | "artifact" | "library";
    chatTitle?: string;
    objectKey?: string | null;
    storageBucket?: string | null;
    content?: string;
    dataUrl?: string;
  },
): Promise<PgLibraryRecord> {
  const id = input.id?.trim() || `lib_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const objectKey = input.objectKey || buildUserObjectKey(ownerId, id, input.name);
  assertObjectKeyBelongsToUser(ownerId, objectKey);

  await ensurePgLibraryTable();
  return withUserRlsTransaction(ownerId, async (client) => {
    const res = await client.query(
      `INSERT INTO library_files (
         id, owner_id, name, file_type, mime_type, size_bytes, source, chat_title,
         object_key, storage_bucket, inline_content, inline_data_url, upload_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'ready')
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         file_type = EXCLUDED.file_type,
         mime_type = EXCLUDED.mime_type,
         size_bytes = EXCLUDED.size_bytes,
         source = EXCLUDED.source,
         chat_title = EXCLUDED.chat_title,
         object_key = EXCLUDED.object_key,
         storage_bucket = EXCLUDED.storage_bucket,
         inline_content = COALESCE(EXCLUDED.inline_content, library_files.inline_content),
         inline_data_url = COALESCE(EXCLUDED.inline_data_url, library_files.inline_data_url),
         upload_status = 'ready',
         deleted_at = NULL,
         updated_at = NOW()
       WHERE library_files.owner_id = $2
       RETURNING id, name, file_type, mime_type, size_bytes, source, chat_title,
                 object_key, storage_bucket, inline_content, inline_data_url,
                 created_at, updated_at`,
      [
        id,
        ownerId,
        input.name.slice(0, 260),
        input.type || "doc",
        (input.mimeType || "application/octet-stream").slice(0, 120),
        Math.max(0, Number(input.size || 0)),
        input.source || "library",
        (input.chatTitle || "Library").slice(0, 200),
        objectKey,
        input.storageBucket || getS3StorageConfig()?.bucket || "inline",
        input.content ?? null,
        input.dataUrl ?? null,
      ],
    );
    return mapRow(res.rows[0], ownerId);
  });
}

export async function createPresignedUploadPg(
  ownerId: string,
  input: {
    name: string;
    mimeType: string;
    size: number;
    type?: "image" | "doc" | "artifact";
    source?: "flow" | "user_upload" | "generated" | "artifact" | "library";
    chatTitle?: string;
  },
): Promise<{
  fileId: string;
  objectKey: string;
  uploadUrl: string;
  headers: Record<string, string>;
  expiresAt: string;
} | null> {
  const s3 = getS3StorageConfig();
  if (!s3 || !isS3StorageConfigured()) return null;

  const fileId = `lib_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const objectKey = buildUserObjectKey(ownerId, fileId, input.name);

  await ensurePgLibraryTable();
  await withUserRlsTransaction(ownerId, async (client) => {
    await client.query(
      `INSERT INTO library_files (
         id, owner_id, name, file_type, mime_type, size_bytes, source, chat_title,
         object_key, storage_bucket, upload_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending')`,
      [
        fileId,
        ownerId,
        input.name.slice(0, 260),
        input.type || (input.mimeType.startsWith("image/") ? "image" : "doc"),
        input.mimeType.slice(0, 120),
        Math.max(0, Number(input.size || 0)),
        input.source || "user_upload",
        (input.chatTitle || "Library").slice(0, 200),
        objectKey,
        s3.bucket,
      ],
    );
  });

  const signed = createSigV4PresignedUrl({
    config: s3,
    method: "PUT",
    ownerId,
    objectKey,
    contentType: input.mimeType,
    expiresSec: 300,
  });

  return {
    fileId,
    objectKey,
    uploadUrl: signed.url,
    headers: signed.headers,
    expiresAt: signed.expiresAt,
  };
}

export async function confirmPresignedUploadPg(
  ownerId: string,
  fileId: string,
): Promise<PgLibraryRecord | null> {
  await ensurePgLibraryTable();
  return withUserRlsTransaction(ownerId, async (client) => {
    const pending=await client.query("SELECT object_key,size_bytes,upload_status FROM library_files WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL FOR UPDATE",[fileId,ownerId]);
    if(!pending.rowCount)return null;
    const row=pending.rows[0];
    if(row.upload_status!=="ready"){
      const config=getS3StorageConfig();if(!config)throw new Error("Object storage unavailable");
      const signed=createSigV4PresignedUrl({config,method:"HEAD",ownerId,objectKey:row.object_key});
      const head=await fetch(signed.url,{method:"HEAD",headers:signed.headers,signal:AbortSignal.timeout(8000),redirect:"error"});
      if(!head.ok||!head.headers.has("content-length")||Number(head.headers.get("content-length"))!==Number(row.size_bytes))throw new Error("Uploaded file is missing or size does not match");
    }
    const res = await client.query(
      `UPDATE library_files
       SET upload_status = 'ready', updated_at = NOW()
       WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL
       RETURNING id, name, file_type, mime_type, size_bytes, source, chat_title,
                 object_key, storage_bucket, inline_content, inline_data_url,
                 created_at, updated_at`,
      [fileId, ownerId],
    );
    if (res.rowCount === 0) return null;
    return mapRow(res.rows[0], ownerId);
  });
}

export async function getPresignedDownloadPg(
  ownerId: string,
  fileId: string,
): Promise<{ url: string; expiresAt: string; name: string; mimeType: string } | null> {
  const s3 = getS3StorageConfig();
  if (!s3) return null;

  await ensurePgLibraryTable();
  const row = await withUserRlsTransaction(ownerId, async (client) => {
    const res = await client.query(
      `SELECT name, mime_type, object_key
       FROM library_files
       WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL AND upload_status = 'ready'
       LIMIT 1`,
      [fileId, ownerId],
    );
    return res.rows[0] || null;
  });

  if (!row || !row.object_key) return null;
  const signed = createSigV4PresignedUrl({
    config: s3,
    method: "GET",
    ownerId,
    objectKey: String(row.object_key),
    expiresSec: 600,
  });
  return {
    url: signed.url,
    expiresAt: signed.expiresAt,
    name: String(row.name),
    mimeType: String(row.mime_type || "application/octet-stream"),
  };
}

export async function deleteLibraryFilePg(ownerId: string, fileId: string): Promise<boolean> {
  await ensurePgLibraryTable();
  const deletedKey = await withUserRlsTransaction(ownerId, async (client) => {
    const res = await client.query(
      `UPDATE library_files
       SET deleted_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL
       RETURNING object_key`,
      [fileId, ownerId],
    );
    return res.rows[0]?.object_key ? String(res.rows[0].object_key) : null;
  });

  if (!deletedKey) return false;
  if (isS3StorageConfigured()) {
    await deleteS3ObjectForUser(ownerId, deletedKey).catch(() => false);
  }
  return true;
}
