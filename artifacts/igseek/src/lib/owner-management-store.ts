// Private owner-managed overrides, no credentials or user content.
import type { PoolClient } from "pg";
import { getActiveOwnerUid, getOwnerPool, ownerSubsystemEnabled } from "./owner-store";
const SCHEMA = "igseek_owner_management_v1";
type Queryable = Pick<PoolClient, "query">;
export const OWNER_MANAGED_TXN_PREFIX = "owner-managed:";
export type ManagedRole = { user_id:string; enabled:boolean; capabilities:string[]; version:string };
export type ManagedSubscription = { user_id:string; enabled:boolean; proof:string|null; version:string };
export function isManagedSubscriptionTxn(txn:unknown): boolean {
  return typeof txn === "string" && txn.startsWith(OWNER_MANAGED_TXN_PREFIX);
}
export async function activeManagement():Promise<boolean> {
  if (!ownerSubsystemEnabled()) return false;
  return Boolean(await getActiveOwnerUid());
}
export async function readManagedRole(uid:string, db?:Queryable):Promise<ManagedRole|null> {
  if(!db && !await activeManagement()) return null;
  const r=await (db??getOwnerPool()).query(
    "SELECT user_id,enabled,capabilities,version::text FROM "+SCHEMA+".role_overrides WHERE user_id=$1",[uid]);
  const x=r.rows[0];if(!x) return null;
  if(r.rows.length!==1||x.user_id!==uid||typeof x.enabled!=="boolean"||!Array.isArray(x.capabilities)||typeof x.version!=="string")throw Error("Invalid role override");
  return x;
}
export async function readManagedConsent(uid:string, version:string, db?:Queryable):Promise<boolean> {
  if(!db && !await activeManagement())return false;
  const r=await (db??getOwnerPool()).query(
    "SELECT 1 FROM "+SCHEMA+".role_consents AS c INNER JOIN "+SCHEMA+".role_overrides AS g USING(user_id) "+
    "WHERE c.user_id=$1 AND c.version=$2 AND g.enabled AND c.accepted_at<=now()",[uid,version]);
  return r.rows.length===1;
}
export async function recordManagedConsent(uid:string, version:string):Promise<void> {
  if(!await activeManagement())throw Error("Owner management unavailable");
  await getOwnerPool().query("INSERT INTO "+SCHEMA+".role_consents(user_id,version) "+
    "SELECT user_id,$2 FROM "+SCHEMA+".role_overrides WHERE user_id=$1 AND enabled "+
    "ON CONFLICT DO NOTHING",[uid,version]);
  if(!await readManagedConsent(uid,version))throw Error("Consent was not recorded");
}
export async function readManagedSubscription(uid:string, db?:Queryable):Promise<ManagedSubscription|null> {
  if(!db && !await activeManagement())return null;
  const r=await (db??getOwnerPool()).query(
    "SELECT user_id,enabled,proof,version::text FROM "+SCHEMA+".subscriptions WHERE user_id=$1",[uid]);
  const x=r.rows[0];if(!x)return null;
  if(r.rows.length!==1||x.user_id!==uid||typeof x.enabled!=="boolean"||typeof x.version!=="string"||
    (x.enabled?typeof x.proof!=="string"||x.proof.length>8192:x.proof!==null))throw Error("Invalid subscription override");
  return x;
}
export async function writeManagedRole(db:Queryable,uid:string,capabilities:string[],version:string):Promise<void> {
  const r=await db.query("INSERT INTO "+SCHEMA+".role_overrides(user_id,enabled,capabilities,version) "+
    "VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET enabled=EXCLUDED.enabled,capabilities=EXCLUDED.capabilities,"+
    "version=EXCLUDED.version,updated_at=now() RETURNING version::text",[uid,capabilities.length>0,capabilities,version]);
  if(r.rows[0]?.version!==version)throw Error("Unconfirmed role write");
}
export async function writeManagedSubscription(db:Queryable,uid:string,proof:string|null,version:string):Promise<void> {
  const r=await db.query("INSERT INTO "+SCHEMA+".subscriptions(user_id,enabled,proof,version) "+
    "VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET enabled=EXCLUDED.enabled,proof=EXCLUDED.proof,"+
    "version=EXCLUDED.version,updated_at=now() RETURNING version::text",[uid,proof!==null,proof,version]);
  if(r.rows[0]?.version!==version)throw Error("Unconfirmed subscription write");
}
