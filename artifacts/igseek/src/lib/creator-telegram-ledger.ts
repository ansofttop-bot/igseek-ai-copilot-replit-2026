// Durable one-send ledger in the explicitly selected creator-only pool.
// Never reuse Space/social tables, client-visible schemas, or another owner's
// ledger. A crashed sending row remains blocked across deployment instances.
import type { Pool, PoolClient } from "pg";
import { getCreatorPool } from "./creator-storage";
import type { Delivery, PublicationKey, PublicationRecord, TelegramLedger } from "./creator-telegram-core";

const SCHEMA="igseek_creator_telegram_v1", TABLE=SCHEMA+".publications";
type CreatorPool=Pick<Pool,"connect">;
const params=(k:PublicationKey)=>[k.ownerId,k.kind,k.draftId];
async function transaction<T>(pool:CreatorPool,ownerId:string|undefined,work:(db:PoolClient)=>Promise<T>){
  if(ownerId!==undefined&&(!ownerId||ownerId!==ownerId.trim()||ownerId.length>128))throw Error("Invalid creator scope");
  const db=await pool.connect();
  try{
    await db.query("BEGIN");await db.query("SET LOCAL statement_timeout = '8000ms'");
    if(ownerId!==undefined)await db.query("SELECT set_config('app.current_user_id',$1,true)",[ownerId]);
    const result=await work(db);
    await db.query("COMMIT");return result;
  }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}
async function migrate(pool:CreatorPool){
  await transaction(pool,undefined,async db=>{
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",[SCHEMA]);
    // CREATE affects only our dedicated schema/table; never change client or
    // social-space tables. Verify their owner before altering permissions.
    await db.query("CREATE SCHEMA IF NOT EXISTS "+SCHEMA);
    const schema=await db.query("SELECT 1 FROM pg_namespace WHERE nspname=$1 AND nspowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)",[SCHEMA]);
    if(schema.rowCount!==1)throw Error("Unexpected creator publication schema owner");
    await db.query(`
      CREATE TABLE IF NOT EXISTS ${TABLE} (
        owner_id text NOT NULL,
        draft_kind text NOT NULL CHECK(draft_kind IN ('idea','post')),
        draft_id uuid NOT NULL,
        attempt_id uuid NOT NULL,
        state text NOT NULL CHECK(state IN ('sending','sent','rejected','unconfirmed')),
        started_at bigint NOT NULL,
        destination_hash text NOT NULL CHECK(destination_hash ~ '^[0-9a-f]{64}$'),
        message_id bigint,
        published_at text,
        PRIMARY KEY(owner_id,draft_kind,draft_id)
      )
    `);
    const owned=await db.query("SELECT 1 FROM pg_class WHERE relnamespace=(SELECT oid FROM pg_namespace WHERE nspname=$1) AND relkind='r' AND relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) AND relname='publications'",[SCHEMA]);
    const policy=await db.query("SELECT 1 FROM pg_policies WHERE schemaname=$1 AND tablename='publications' LIMIT 1",[SCHEMA]);
    if(owned.rowCount!==1||policy.rowCount)throw Error("Unexpected creator publication table");
    await db.query(`ALTER TABLE ${TABLE} ENABLE ROW LEVEL SECURITY; REVOKE ALL ON SCHEMA ${SCHEMA} FROM PUBLIC; REVOKE ALL ON TABLE ${TABLE} FROM PUBLIC;`);
    for(const role of ["anon","authenticated","service_role"]){
      if(!(await db.query("SELECT 1 FROM pg_roles WHERE rolname=$1",[role])).rowCount)continue;
      // Static role names only; privileges on other schemas/tables never change.
      await db.query(`REVOKE ALL ON SCHEMA ${SCHEMA} FROM ${role}; REVOKE ALL ON TABLE ${TABLE} FROM ${role};`);
      const check=await db.query("SELECT has_schema_privilege($1::name,$2::text,'USAGE') OR has_table_privilege($1::name,$3::text,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS exposed",[role,SCHEMA,TABLE]);
      if(check.rows[0]?.exposed)throw Error("Creator publication client access is not isolated");
    }
  });
}
export function createTelegramLedger(poolFor:()=>CreatorPool):TelegramLedger{
  let initialized:Promise<void>|undefined,selected:CreatorPool|undefined;
  async function initialize(){
    const pool=poolFor();
    if(selected&&pool!==selected)throw Error("Creator publication pool changed during process lifetime");
    selected=pool;initialized??=migrate(pool).catch(e=>{initialized=undefined;throw e;});
    await initialized;return pool;
  }
  return {
    async ready(){const pool=await initialize();await transaction(pool,undefined,db=>db.query("SELECT 1 FROM "+TABLE+" WHERE false"));},
    async read(k){
      const pool=await initialize();
      return transaction(pool,k.ownerId,async db=>{
        const r=await db.query(`SELECT state,attempt_id,started_at,destination_hash,message_id,published_at FROM ${TABLE} WHERE owner_id=$1 AND draft_kind=$2 AND draft_id=$3`,params(k));
        const row=r.rows[0];if(!row)return null;
        return {state:row.state,attemptId:row.attempt_id,startedAt:Number(row.started_at),destinationHash:row.destination_hash,messageId:row.message_id?Number(row.message_id):undefined,publishedAt:row.published_at||undefined} as PublicationRecord;
      });
    },
    async claim(k,attemptId,now,retryOf,destinationHash){
      const pool=await initialize();
      return transaction(pool,k.ownerId,async db=>{
        const r=await db.query(`
          INSERT INTO ${TABLE} AS prior (owner_id,draft_kind,draft_id,attempt_id,state,started_at,destination_hash)
          SELECT $1::text,$2::text,$3::uuid,$4::uuid,'sending',$5::bigint,$7::text
          WHERE $6::uuid IS NULL OR EXISTS (SELECT 1 FROM ${TABLE}
            WHERE owner_id=$1 AND draft_kind=$2 AND draft_id=$3 AND state='rejected' AND attempt_id=$6)
          ON CONFLICT(owner_id,draft_kind,draft_id) DO UPDATE
            SET state='sending',attempt_id=EXCLUDED.attempt_id,started_at=EXCLUDED.started_at,destination_hash=EXCLUDED.destination_hash,message_id=NULL,published_at=NULL
            WHERE prior.state='rejected' AND prior.attempt_id=$6 AND prior.attempt_id<>EXCLUDED.attempt_id
          RETURNING attempt_id`,[...params(k),attemptId,now,retryOf,destinationHash]);
        return r.rowCount===1;
      });
    },
    async finish(k,attemptId,delivery:Delivery,destinationHash){
      const pool=await initialize();
      await transaction(pool,k.ownerId,async db=>{
        const r=await db.query(`
          UPDATE ${TABLE} SET state=$5,message_id=$6,published_at=$7
          WHERE owner_id=$1 AND draft_kind=$2 AND draft_id=$3 AND attempt_id=$4 AND state='sending' AND destination_hash=$8
          RETURNING attempt_id`,[...params(k),attemptId,delivery.state,delivery.state==="sent"?delivery.messageId:null,delivery.state==="sent"?delivery.publishedAt:null,destinationHash]);
        if(r.rowCount!==1)throw Error("Creator publication update not confirmed");
      });
    },
  };
}
export const creatorTelegramLedger=createTelegramLedger(getCreatorPool);
