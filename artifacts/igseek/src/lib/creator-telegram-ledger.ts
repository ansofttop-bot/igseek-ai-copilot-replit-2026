// Durable one-send ledger. No draft text, Telegram credential, or raw provider
// response is persisted here. An interrupted 'sending' row remains blocked.
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import type { Delivery, PublicationKey, PublicationRecord, TelegramLedger } from "./creator-telegram-core";
let initialized:Promise<unknown>|undefined;
async function initialize(){
  if(!isPostgresConfigured())throw Error("Creator publication storage unavailable");
  initialized??=getPostgresPool().query(`
    CREATE TABLE IF NOT EXISTS igseek_creator_telegram_publication_v1 (
      owner_id text NOT NULL,
      draft_kind text NOT NULL,
      draft_id text NOT NULL,
      attempt_id text NOT NULL,
      state text NOT NULL CHECK(state IN ('sending','sent','rejected','unconfirmed')),
      started_at bigint NOT NULL,
      message_id bigint,
      published_at text,
      PRIMARY KEY(owner_id,draft_kind,draft_id)
    )
  `).catch(e=>{initialized=undefined;throw e;});
  await initialized;
}
const params=(k:PublicationKey)=>[k.ownerId,k.kind,k.draftId];
export const creatorTelegramLedger:TelegramLedger={
  async ready(){await initialize();await getPostgresPool().query("SELECT 1 FROM igseek_creator_telegram_publication_v1 LIMIT 1");},
  async read(k){
    await initialize();
    const r=await getPostgresPool().query("SELECT state,attempt_id,started_at,message_id,published_at FROM igseek_creator_telegram_publication_v1 WHERE owner_id=$1 AND draft_kind=$2 AND draft_id=$3",params(k));
    const row=r.rows[0];if(!row)return null;
    return {state:row.state,attemptId:row.attempt_id,startedAt:Number(row.started_at),messageId:row.message_id?Number(row.message_id):undefined,publishedAt:row.published_at||undefined} as PublicationRecord;
  },
  async claim(k,attemptId,now,retryOf){
    await initialize();
    const r=await getPostgresPool().query(`
      INSERT INTO igseek_creator_telegram_publication_v1
        (owner_id,draft_kind,draft_id,attempt_id,state,started_at)
      SELECT $1::text,$2::text,$3::text,$4::text,'sending',$5::bigint
      WHERE $6::text IS NULL OR EXISTS (SELECT 1 FROM igseek_creator_telegram_publication_v1
        WHERE owner_id=$1 AND draft_kind=$2 AND draft_id=$3 AND state='rejected' AND attempt_id=$6)
      ON CONFLICT(owner_id,draft_kind,draft_id) DO UPDATE
        SET state='sending',attempt_id=EXCLUDED.attempt_id,started_at=EXCLUDED.started_at,message_id=NULL,published_at=NULL
        WHERE igseek_creator_telegram_publication_v1.state='rejected'
          AND igseek_creator_telegram_publication_v1.attempt_id=$6
          AND igseek_creator_telegram_publication_v1.attempt_id<>EXCLUDED.attempt_id
      RETURNING attempt_id`,[...params(k),attemptId,now,retryOf]);
    return r.rowCount===1;
  },
  async finish(k,attemptId,delivery:Delivery){
    const r=await getPostgresPool().query(`
      UPDATE igseek_creator_telegram_publication_v1 SET state=$5,message_id=$6,published_at=$7
      WHERE owner_id=$1 AND draft_kind=$2 AND draft_id=$3 AND attempt_id=$4 AND state='sending'
      RETURNING attempt_id`,[...params(k),attemptId,delivery.state,delivery.state==="sent"?delivery.messageId:null,delivery.state==="sent"?delivery.publishedAt:null]);
    if(r.rowCount!==1)throw Error("Creator publication update not confirmed");
  },
};
