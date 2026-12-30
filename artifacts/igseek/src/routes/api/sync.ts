import { sanitizeErrorForUser } from "../../lib/error-sanitizer";
import { SyncBranchSchema, SyncMutationSchema } from "../../lib/sync-contract";
import { spaceChatImportRequest } from "../../lib/space-chat-import";
import { ImportFailure } from "../../lib/space-chat-import-server";
import { BranchFailure } from "../../lib/chat-edit-branch";
import { resolvedToolPlan } from "../../lib/direct-tool-access";
import { getUserFromToken, withMemoryCapacity, MemoryCapacityError } from "../../lib/memory-server";
import {
  ALLOWED_SYNC_COLLECTIONS,
  checkSyncStorageHealth,
  deleteSyncedDocs,
  isSyncStorageDurable,
  importSyncedSpaceChat,
  listSyncedDocsWithStatus,
  persistSyncedEditBranch,
  upsertSyncedDoc,
} from "../../lib/sync-server";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-igseek-sub-proof",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Cache-Control": "no-store",
};

function jsonResponse(body: unknown, status = 200, retryAfter?: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
      ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
    },
  });
}

function storageUnavailable(): Response {
  return jsonResponse({ error: "Cloud backup unavailable", code: "sync_unavailable", durable: false }, 503, 300);
}

function extractBearerToken(req: Request): string {
  const auth = req.headers.get("authorization") || req.headers.get("Authorization") || "";
  return auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
}

export async function handleSyncRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if(req.method==="GET" && new URL(req.url).searchParams.get("health")==="1") {
    const durable=await checkSyncStorageHealth();
    return jsonResponse({ok:durable,durable},durable?200:503);
  }
  const token = extractBearerToken(req);
  const authed = await getUserFromToken(token);
  if (!authed || !authed.isJwt) {
    return jsonResponse({ error: "Требуется авторизация аккаунта." }, 401);
  }

  try {
    const url = new URL(req.url);

    if (req.method === "GET") {
      const collectionsParam = (url.searchParams.get("collections") || "").trim();
      const singleCollection = (url.searchParams.get("collection") || "").trim();
      const chatId = url.searchParams.get("chatId");
      const docId = url.searchParams.get("docId");

      if (collectionsParam) {
        const names = collectionsParam
          .split(",")
          .map((s) => s.trim())
          .filter((s) => ALLOWED_SYNC_COLLECTIONS.has(s));
        const collections: Record<string, Array<Record<string, any>>> = {};
        let durable = isSyncStorageDurable();
        await Promise.all(
          names.map(async (col) => {
            const res = await listSyncedDocsWithStatus(authed.id, col, { chatId, docId });
            collections[col] = res.docs;
            if (!res.durable) durable = false;
          }),
        );
        return jsonResponse({ ok: true, collections, durable }, 200, isSyncStorageDurable() ? undefined : 300);
      }

      if (!ALLOWED_SYNC_COLLECTIONS.has(singleCollection)) {
        return jsonResponse({ error: "Invalid collection parameter" }, 400);
      }
      const { docs, durable } = await listSyncedDocsWithStatus(authed.id, singleCollection, { chatId, docId });
      return jsonResponse({ ok: true, docs, durable }, 200, isSyncStorageDurable() ? undefined : 300);
    }

    if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
      const raw=await req.json().catch(()=>null);
      if(raw?.action==="import_space_chat") {
        if(!authed.signInProvider||authed.signInProvider==='anonymous')return jsonResponse({code:'auth_required'},401);
        const body=spaceChatImportRequest.safeParse(raw);
        if(req.method!=='POST'||!body.success)return jsonResponse({code:'invalid_space_import'},400);
        try{return jsonResponse(await importSyncedSpaceChat(authed.id,body.data.copyId));}
        catch(error){
          if(error instanceof ImportFailure&&error.code==='not_found')return jsonResponse({code:'copy_not_found'},404);
          if(error instanceof ImportFailure&&error.code==='deleted')return jsonResponse({code:'space_import_deleted'},410);
          return jsonResponse({code:'space_import_unconfirmed',durable:false},503,30);
        }
      }
      if(raw?.action==="fork_chat") {
        if(authed.signInProvider==="anonymous")return jsonResponse({error:"Требуется авторизация аккаунта."},401);
        const branch=SyncBranchSchema.safeParse(raw);
        if(!branch.success)return jsonResponse({error:"Invalid edit branch"},400);
        try{
          const saved=await persistSyncedEditBranch(authed.id,branch.data,token);
          if(!saved)return jsonResponse({code:"branch_legacy_backend"},409);
          return jsonResponse(saved);
        }catch(error){
          if(error instanceof BranchFailure && ["changed","missing"].includes(error.message))return jsonResponse({code:"branch_source_changed"},409);
          // Do not leak source rows, database errors or account information.
          return jsonResponse({code:"branch_storage_unconfirmed",durable:false},503,30);
        }
      }
      const parsed=SyncMutationSchema.safeParse(raw);
      if(!parsed.success)return jsonResponse({error:"Invalid sync mutation"},400);
      if (!isSyncStorageDurable()) return storageUnavailable();
      const body=parsed.data;

      const action = body.action || "upsert";
      let memoryPlan: ReturnType<typeof resolvedToolPlan> | undefined;
      const writeOne = async (collection:string, id:string, data:Record<string,any>)=>{
        const persist=()=>upsertSyncedDoc(authed.id,collection,id,data);
        if (collection!=="memories") return persist();
        memoryPlan ??= resolvedToolPlan(authed,req).catch(()=>"free" as const);
        return withMemoryCapacity(authed.id,token,await memoryPlan,id,persist);
      };

      if (action === "batch_upsert" && Array.isArray(body.docs)) {
        const saved: Array<Record<string, any>> = [];
        for (const item of body.docs.slice(0, 200)) {
          const col = String(item.collection || body.collection || "");
          if (!ALLOWED_SYNC_COLLECTIONS.has(col)) return jsonResponse({error:"Invalid collection"},400);
          const payload = (item.data && typeof item.data === "object" ? item.data : item) as Record<string, any>;
          const id = String(item.docId || item.id || payload.id);
          const doc = await writeOne(col, id, payload);
          saved.push(doc);
        }
        return jsonResponse({ ok: true, docs: saved });
      }

      const collection = String(body.collection || "");
      if (!ALLOWED_SYNC_COLLECTIONS.has(collection)) {
        return jsonResponse({ error: "Invalid collection" }, 400);
      }

      if (action === "delete") {
        const removed = await deleteSyncedDocs(authed.id, collection, {
          docId: body.docId,
          chatId: body.chatId,
          field: body.field,
          value: body.value,
        });
        return jsonResponse({ ok: true, removed });
      }

      const payload = (body.data && typeof body.data === "object" ? body.data : {}) as Record<string, any>;
      const docId = String(body.docId || payload.id);
      const saved = await writeOne(collection, docId, payload);
      return jsonResponse({ ok: true, doc: saved });
    }

    if (req.method === "DELETE") {
      const collection = (url.searchParams.get("collection") || "").trim();
      const docId = url.searchParams.get("docId");
      const chatId = url.searchParams.get("chatId");
      if (!ALLOWED_SYNC_COLLECTIONS.has(collection)) {
        return jsonResponse({ error: "Invalid collection" }, 400);
      }
      if(Boolean(docId)===Boolean(chatId))return jsonResponse({error:"Exactly one delete selector required"},400);
      if (!isSyncStorageDurable()) return storageUnavailable();
      const removed = await deleteSyncedDocs(authed.id, collection, { docId, chatId });
      return jsonResponse({ ok: true, removed });
    }

    return jsonResponse({ error: "Method not allowed" }, 405);
  } catch (err: any) {
    if (err instanceof MemoryCapacityError) return jsonResponse({error:err.message,code:err.code},err.status);
    console.error("[api/sync] error:", err);
    return jsonResponse({ error: sanitizeErrorForUser(err?.message,"Sync request failed") }, 503, 30);
  }
}
