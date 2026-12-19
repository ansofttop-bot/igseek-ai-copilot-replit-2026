import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {reserveImageSlot,refundImageSlot} from "../src/lib/image-quota-store";
import {getPostgresPool} from "../src/db/postgres";
import {SyncMutationSchema} from "../src/lib/sync-contract";
import {getLocalModelManager} from "../src/lib/local-models";
import {withIdempotentExecution} from "../src/lib/idempotency-server";
import {isPrivateOrReservedIp} from "../src/lib/ssrf-guard";
test("atomic PostgreSQL quota",async()=>{
 const actor="test:"+randomUUID();try{const slots=await Promise.all(Array.from({length:12},()=>reserveImageSlot(actor,"free")));assert.equal(slots.filter(s=>s.allowed).length,5);const id=slots.find(s=>s.allowed)!.id!;await refundImageSlot(actor,"free",id);await refundImageSlot(actor,"free",id);assert.equal((await reserveImageSlot(actor,"free")).allowed,true);assert.equal((await reserveImageSlot(actor,"free")).allowed,false);const pro=await Promise.all(Array.from({length:8},()=>reserveImageSlot(actor,"pro")));assert.equal(pro.filter(s=>s.allowed).length,4);}finally{await getPostgresPool().query("DELETE FROM igseek_image_quota_v2 WHERE actor=$1",[actor]);}
});
test("strict sync validation",()=>{assert.equal(SyncMutationSchema.safeParse({action:"delete",collection:"chats"}).success,false);assert.equal(SyncMutationSchema.safeParse({collection:"chats",docId:"a/b",data:{}}).success,false);assert.equal(SyncMutationSchema.safeParse({action:"batch_upsert",docs:[{collection:"chats",id:"ok",data:{}},{collection:"invalid",id:"bad",data:{}}]}).success,false);assert.equal(SyncMutationSchema.safeParse({collection:"chats",docId:"a-b",data:{}}).success,true);});
test("local downloads isolated by verified account",()=>{const a=getLocalModelManager("owner-a"),b=getLocalModelManager("owner-b");assert.notEqual(a,b);assert.notEqual(a.getModelsDir(),b.getModelsDir());assert.equal(a,getLocalModelManager("owner-a"));});
test("SSRF reserved IP families",()=>{for(const ip of ["127.0.0.1","::ffff:127.0.0.1","::1","10.0.0.1","169.254.169.254","203.0.113.1","2001:db8::1","fc00::1"])assert.equal(isPrivateOrReservedIp(ip),true,ip);assert.equal(isPrivateOrReservedIp("8.8.8.8"),false);});
test("idempotency replay persists result",async()=>{const actorId=randomUUID();let runs=0;const options={scope:"test",actorId,key:"once"};const first=await withIdempotentExecution(options,async()=>({count:++runs}));const second=await withIdempotentExecution(options,async()=>({count:++runs}));assert.deepEqual(first.value,second.value);assert.equal(second.replayed,true);assert.equal(runs,1);});
test.after(async()=>{await getPostgresPool().end();});

test("cross-instance sync reads confirmed rows, including an empty account and remote deletes", async () => {
  const { listSyncedDocsWithStatus, upsertSyncedDoc, deleteSyncedDocs } = await import("../src/lib/sync-server");
  const uid = randomUUID(), other = randomUUID(), id = randomUUID();
  const pool = getPostgresPool();
  const list = (owner: string) => listSyncedDocsWithStatus(owner, "chats");
  assert.deepEqual(await list(uid), { docs: [], durable: true });
  try {
    await upsertSyncedDoc(uid, "chats", id, { title: "Coffee" });
    await upsertSyncedDoc(other, "chats", id, { title: "Tea" });
    assert.equal((await list(uid)).docs[0].title, "Coffee");
    const created = (await list(uid)).docs[0].created_at;
    await pool.query("UPDATE igseek_cloud_docs SET data = data || $3::jsonb WHERE user_id = $1 AND doc_id = $2",
      [uid, id, JSON.stringify({ title: "Menu" })]);
    const patch = await upsertSyncedDoc(uid, "chats", id, { is_saved: true });
    assert.equal(patch.title, "Menu");
    assert.equal(patch.created_at, created);
    assert.equal((await list(uid)).docs[0].is_saved, true);
    // Simulate a delete on a second worker that does not share the process cache.
    await pool.query("DELETE FROM igseek_cloud_docs WHERE user_id = $1 AND doc_id = $2", [uid, id]);
    assert.deepEqual(await list(uid), { docs: [], durable: true });
    assert.equal((await list(other)).docs[0].title, "Tea");
  } finally {
    await deleteSyncedDocs(uid, "chats", { docId: id });
    await deleteSyncedDocs(other, "chats", { docId: id });
  }
});
