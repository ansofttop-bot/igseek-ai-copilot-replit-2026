// Disposable PostgreSQL-compatible fixture. No live database, Telegram or secrets.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createTelegramLedger } from "../src/lib/creator-telegram-ledger.ts";
const fixture=process.env.IGSEEK_PGLITE_TEST_MODULE;
test("real private Telegram schema, durable claims, owner isolation, rejection retry and no unrelated privilege changes",{skip:!fixture},async t=>{
  const {PGlite}=await import(fixture);const pg=new PGlite();t.after(()=>pg.close());
  await pg.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE TABLE public.space_fixture(value text); GRANT SELECT ON public.space_fixture TO anon;");
  const makePool=()=>({async connect(){return {async query(sql,params){
    if(!params&&sql.includes(";")){await pg.exec(sql);return {rowCount:0,rows:[]};}
    const result=await pg.query(sql,params||[]);
    return {...result,rowCount:result.rows.length||result.affectedRows||0};
  },release(){}};}});
  let pool=makePool();const ledger=createTelegramLedger(()=>pool);
  await ledger.ready();await ledger.ready();
  const priv=(await pg.query("SELECT has_schema_privilege('anon','igseek_creator_telegram_v1','USAGE') AS visible, has_table_privilege('anon','public.space_fixture','SELECT') AS original")).rows[0];
  assert.equal(priv.visible,false);assert.equal(priv.original,true);
  assert.equal((await pg.query("SELECT relrowsecurity FROM pg_class WHERE relnamespace='igseek_creator_telegram_v1'::regnamespace AND relname='publications'")).rows[0].relrowsecurity,true);
  const a={ownerId:"creator-a",kind:"idea",draftId:randomUUID()},b={...a,ownerId:"creator-b"};
  const first=randomUUID(),second=randomUUID(),third=randomUUID(),dest="a".repeat(64),otherDest="b".repeat(64);
  assert.equal(await ledger.read(a),null);assert.equal(await ledger.claim(a,first,100,null,dest),true);
  assert.equal(await ledger.claim(a,second,101,null,dest),false);assert.equal(await ledger.read(b),null);
  await assert.rejects(ledger.finish(b,first,{state:"sent",messageId:1,publishedAt:"2026-12-29T00:00:00Z"},dest));
  await ledger.finish(a,first,{state:"rejected"},dest);assert.equal((await ledger.read(a)).state,"rejected");
  assert.equal(await ledger.claim(a,second,200,null,dest),false);assert.equal(await ledger.claim(a,first,201,first,dest),false);
  assert.equal(await ledger.claim(a,second,202,first,otherDest),true);
  await assert.rejects(ledger.finish(a,second,{state:"unconfirmed"},dest));
  await ledger.finish(a,second,{state:"unconfirmed"},otherDest);
  assert.equal(await ledger.claim(a,third,300,second,dest),false);assert.equal((await ledger.read(a)).state,"unconfirmed");assert.equal((await ledger.read(a)).destinationHash,otherDest);
  assert.equal(await ledger.claim(b,third,301,null,dest),true);
  await ledger.finish(b,third,{state:"sent",messageId:9,publishedAt:"2026-12-29T00:00:00Z"},dest);
  assert.equal((await ledger.read(b)).messageId,9);assert.equal((await ledger.read(a)).messageId,undefined);
  // A changed pool cannot silently bypass a previously committed claim.
  pool=makePool();await assert.rejects(ledger.ready(),/pool changed/);
});
