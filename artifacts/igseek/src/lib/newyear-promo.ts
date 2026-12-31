// One server-only New Year campaign. The public key is never embedded in the bundle.
import type { Pool, PoolClient } from "pg";
import { getSpacePool } from "./space-store";
export const NEWYEAR_KEY_HASH = "96dbcd95fdcc13cd7742b11e8c00ae411c2cec817cc9ec2c30bab10697825820";
export const NEWYEAR_LIMIT = 300;
export const NEWYEAR_TXN_PREFIX = "promo-newyear-2027:";
const SCHEMA="igseek_promo_newyear_2027", TABLE=SCHEMA+".redemptions";
const DAY=86400000;
export type PromoTier="free"|"pro"|"ultra";
export function calculateNewYearReward(tier:PromoTier,expiresAt:string|null,now:number){
  const expiry=Date.parse(expiresAt||"");
  const active=tier!=="free"&&Number.isFinite(expiry)&&expiry>now;
  const effectiveTier=active?tier:"free";
  const bonusDays=effectiveTier==="pro"?7:10;
  return {plan:(effectiveTier==="free"?"pro":"ultra") as "pro"|"ultra",bonusDays,expiresAt:(active?expiry:now)+bonusDays*DAY};
}
export class PromoSoldOutError extends Error{}
export type PromoReceipt={uid:string;slot:number;proof:string;bonus_days:number};
type PromoPool=Pick<Pool,"connect"|"query">;
async function txn<T>(pool:PromoPool,fn:(db:PoolClient)=>Promise<T>){
 const db=await pool.connect();try{await db.query("BEGIN");await db.query("SET LOCAL statement_timeout = '8000ms'");const out=await fn(db);await db.query("COMMIT");return out;}catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}
async function init(pool:PromoPool){
 await txn(pool,async db=>{
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",[SCHEMA]);
  await db.query(`CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`);
  const schema=await db.query("SELECT 1 FROM pg_namespace WHERE nspname=$1 AND nspowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)",[SCHEMA]);
  if(schema.rowCount!==1)throw Error("Unexpected promotion schema owner");
  await db.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (uid text PRIMARY KEY, slot integer UNIQUE NOT NULL CHECK(slot BETWEEN 1 AND 300), proof text NOT NULL CHECK(length(proof) BETWEEN 1 AND 8192), bonus_days integer NOT NULL CHECK(bonus_days IN (7,10)), claimed_at timestamptz NOT NULL DEFAULT now())`);
  const table=await db.query("SELECT 1 FROM pg_class WHERE relnamespace=(SELECT oid FROM pg_namespace WHERE nspname=$1) AND relkind='r' AND relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) AND relname='redemptions'",[SCHEMA]);
  const policies=await db.query("SELECT 1 FROM pg_policies WHERE schemaname=$1 AND tablename='redemptions' LIMIT 1",[SCHEMA]);
  if(table.rowCount!==1||policies.rowCount)throw Error("Unexpected promotion table");
  await db.query(`ALTER TABLE ${TABLE} ENABLE ROW LEVEL SECURITY; REVOKE ALL ON SCHEMA ${SCHEMA} FROM PUBLIC; REVOKE ALL ON TABLE ${TABLE} FROM PUBLIC;`);
  for(const role of ["anon","authenticated","service_role"]){
   if(!(await db.query("SELECT 1 FROM pg_roles WHERE rolname=$1",[role])).rowCount)continue;
   await db.query(`REVOKE ALL ON SCHEMA ${SCHEMA} FROM ${role}; REVOKE ALL ON TABLE ${TABLE} FROM ${role};`);
   const check=await db.query("SELECT has_schema_privilege($1::name,$2::text,'USAGE') OR has_table_privilege($1::name,$3::text,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS exposed",[role,SCHEMA,TABLE]);
   if(check.rows[0]?.exposed)throw Error("Promotion client access is not isolated");
  }
 });
}
function receipt(x:unknown,uid:string):PromoReceipt|null{
 if(!x)return null;const r=x as PromoReceipt;
 if(r.uid!==uid||!Number.isInteger(r.slot)||r.slot<1||r.slot>NEWYEAR_LIMIT||typeof r.proof!=="string"||![7,10].includes(r.bonus_days))throw Error("Invalid promotion receipt");return r;
}
export function createNewYearStore(poolFor:()=>PromoPool){
 let ready:Promise<void>|undefined;
 async function pool(){const p=poolFor();ready??=init(p).catch(e=>{ready=undefined;throw e;});await ready;return p;}
 return {
  async read(uid:string):Promise<PromoReceipt|null>{const p=poolFor();return receipt((await p.query(`SELECT uid,slot,proof,bonus_days FROM ${TABLE} WHERE uid=$1`,[uid])).rows[0],uid);},
  async remaining():Promise<number>{const p=await pool();const r=await p.query(`SELECT count(*)::int AS used FROM ${TABLE}`);const used=Number(r.rows[0]?.used);if(!Number.isInteger(used)||used<0||used>NEWYEAR_LIMIT)throw Error("Invalid promotion count");return NEWYEAR_LIMIT-used;},
  async claim(uid:string,make:(slot:number)=>{proof:string;bonusDays:number}):Promise<{receipt:PromoReceipt;recovered:boolean}>{
   if(!uid||uid!==uid.trim()||uid.length>128)throw Error("Invalid promotion scope");
   return txn(await pool(),async db=>{
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",[SCHEMA+":claim"]);
    const old=receipt((await db.query(`SELECT uid,slot,proof,bonus_days FROM ${TABLE} WHERE uid=$1`,[uid])).rows[0],uid);
    if(old)return {receipt:old,recovered:true};
    const r=await db.query(`SELECT s AS slot FROM generate_series(1,${NEWYEAR_LIMIT}) s WHERE NOT EXISTS (SELECT 1 FROM ${TABLE} WHERE slot=s) ORDER BY s LIMIT 1`);
    const slot=r.rows[0]?.slot;if(!slot)throw new PromoSoldOutError("Promotion exhausted");
    const v=make(slot);
    const inserted=await db.query(`INSERT INTO ${TABLE}(uid,slot,proof,bonus_days) VALUES($1,$2,$3,$4) RETURNING uid,slot,proof,bonus_days`,[uid,slot,v.proof,v.bonusDays]);
    const confirmed=receipt(inserted.rows[0],uid);if(!confirmed||confirmed.slot!==slot||confirmed.proof!==v.proof||confirmed.bonus_days!==v.bonusDays)throw Error("Promotion claim was not confirmed");
    return {receipt:confirmed,recovered:false};
   });
  }
 };
}
export const newYearStore=createNewYearStore(getSpacePool);
