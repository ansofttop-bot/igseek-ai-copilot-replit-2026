import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Isolate the sync store and enable the Supabase REST tier so the merge sees
// a remote copy alongside the local write-through mirror.
const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "igseek-sync-merge-"));
process.env.DATA_DIR = TEMP_DATA_DIR;
process.env.SUPABASE_URL = "https://mock-supabase.example";
process.env.SUPABASE_ANON_KEY = "mock-anon-key";
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.VITE_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.SUPABASE_SECRET_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
delete process.env.VITE_SUPABASE_ANON_KEY;
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.SUPABASE_DB_URL;

let remoteRows: Array<Record<string, any>> = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any) => {
  const url = String(typeof input === "string" ? input : input?.url || "");
  if (url.includes("/rest/v1/igseek_cloud_docs")) {
    return new Response(JSON.stringify(remoteRows), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  return new Response("{}", {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}) as typeof fetch;

const { listSyncedDocs, upsertSyncedDoc } = await import("../src/lib/sync-server");

after(() => {
  globalThis.fetch = realFetch;
  fs.rmSync(TEMP_DATA_DIR, { recursive: true, force: true });
});

test("Sync merge: a stale remote row cannot overwrite a newer local edit", async () => {
  const uid = `merge_local_newer_${Date.now()}`;
  const now = Date.now();
  const newer = new Date(now).toISOString();
  const older = new Date(now - 60_000).toISOString();

  await upsertSyncedDoc(uid, "chat_messages", "m1", {
    chat_id: "chat_1",
    content: "fresh local edit",
    updated_at: newer,
  });
  remoteRows = [
    {
      doc_id: "m1",
      data: { chat_id: "chat_1", content: "stale remote copy", updated_at: older },
    },
  ];

  const docs = await listSyncedDocs(uid, "chat_messages", { docId: "m1" });
  assert.equal(docs.length, 1);
  assert.equal(docs[0].content, "fresh local edit");
  assert.equal(docs[0].updated_at, newer);
});

test("Sync merge: a newer remote edit still wins over an older local copy", async () => {
  const uid = `merge_remote_newer_${Date.now()}`;
  const now = Date.now();
  const newer = new Date(now).toISOString();
  const older = new Date(now - 120_000).toISOString();

  await upsertSyncedDoc(uid, "chat_messages", "m2", {
    chat_id: "chat_2",
    content: "old local copy",
    updated_at: older,
  });
  remoteRows = [
    {
      doc_id: "m2",
      data: { chat_id: "chat_2", content: "edited on another device", updated_at: newer },
    },
  ];

  const docs = await listSyncedDocs(uid, "chat_messages", { docId: "m2" });
  assert.equal(docs.length, 1);
  assert.equal(docs[0].content, "edited on another device");
});
