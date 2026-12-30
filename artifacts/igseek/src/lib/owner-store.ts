// Owner-only storage is intentionally independent of the cofounder grant.
// Never initialize a schema or provision a UID at runtime.
import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import { getSpacePool } from "./space-store";
import { OwnerAccessError, validOwnerUid } from "./owner-common";

const SCHEMA = "igseek_owner_v1";
const GRANT = SCHEMA + ".owner_grant";
const ACTIONS = SCHEMA + ".owner_actions";
const AUDIT = SCHEMA + ".owner_audit";
const TTL_MS = 5 * 60_000;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const KIND = /^[a-z][a-z0-9_.:-]{1,63}$/;
const HEX = /^[0-9a-f]{64}$/;
export function ownerSubsystemEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.IGSEEK_OWNER_ENABLED === "true";
}
// An explicit deployment decision, never a fallback to any other database.
export function getOwnerPool(): Pool {
  if (!ownerSubsystemEnabled()) throw new OwnerAccessError(503,"owner_not_enabled");
  const mode = process.env.IGSEEK_OWNER_STORAGE;
  try {
    if (mode === "space") return getSpacePool();
    if (mode === "main" && isPostgresConfigured()) return getPostgresPool();
  } catch { /* Do not return or log connection details. */ }
  throw new OwnerAccessError(503,"owner_storage_unavailable");
}
type GrantRow = { singleton: unknown; owner_uid: unknown; revoked_at: unknown };
function activeGrant(rows: GrantRow[]): string|null {
  if (!rows.length) return null;
  if (rows.length !== 1 || rows[0].singleton !== true || !validOwnerUid(rows[0].owner_uid))
    throw new OwnerAccessError(503,"owner_storage_unavailable");
  return rows[0].revoked_at === null ? rows[0].owner_uid : null;
}
export async function getActiveOwnerUid(): Promise<string|null> {
  if (!ownerSubsystemEnabled()) return null;
  try {
    const rows = (await getOwnerPool().query<GrantRow>(
      "SELECT singleton,owner_uid,revoked_at FROM "+GRANT+" LIMIT 2")).rows;
    return activeGrant(rows);
  } catch { throw new OwnerAccessError(503,"owner_storage_unavailable"); }
}
// This is the transaction boundary for *local database-only* owner mutations.
// A concurrent operator revocation cannot race past the locked singleton.
export async function withOwnerTransaction<T>(uid:string, work:(client:PoolClient)=>Promise<T>):Promise<T> {
  if (!validOwnerUid(uid)) throw new OwnerAccessError(403,"owner_forbidden");
  let client:PoolClient|undefined;
  try {
    client = await getOwnerPool().connect();
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout = '8000ms'");
    const rows=(await client.query<GrantRow>("SELECT singleton,owner_uid,revoked_at FROM "+GRANT+" LIMIT 2 FOR SHARE")).rows;
    if (activeGrant(rows)!==uid) throw new OwnerAccessError(403,"owner_forbidden");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch(error) {
    try { await client?.query("ROLLBACK"); } catch { /* The caller receives a sanitized failure. */ }
    if (error instanceof OwnerAccessError) throw error;
    throw new OwnerAccessError(503,"owner_storage_unavailable");
  } finally { client?.release(); }
}
export type OwnerAuditOutcome = "prepared"|"claimed"|"succeeded"|"rejected"|"unconfirmed";
export type OwnerAuditInput = {action:string;outcome:OwnerAuditOutcome;actionId?:string;revision?:string};
export type OwnerAuditItem = {id:string;action:string;outcome:OwnerAuditOutcome;actionId:string|null;createdAt:string};
const OUTCOMES = new Set<string>(["prepared","claimed","succeeded","rejected","unconfirmed"]);
const digest = (s:string) => createHash("sha256").update(s,"utf8").digest("hex");
function validKind(v:unknown): v is string { return typeof v==="string" && KIND.test(v); }
function revisionDigest(v:unknown):string {
  if (typeof v!=="string" || !v || v.length>128 || /[\x00-\x1f\x7f]/u.test(v)) throw new OwnerAccessError(400,"owner_invalid_revision");
  return digest(v);
}
function payloadDigest(value:unknown):string {
  let nodes=0;
  const seen=new Set<object>();
  function serialize(v:unknown, depth:number):string {
    if (++nodes>20_000 || depth>32) throw new OwnerAccessError(400,"owner_invalid_payload");
    if (v===null || typeof v==="boolean") return JSON.stringify(v);
    if (typeof v==="string") {
      if(v.length>65_536)throw new OwnerAccessError(400,"owner_invalid_payload");
      return JSON.stringify(v);
    }
    if (typeof v==="number" && Number.isFinite(v)) return JSON.stringify(v);
    if (typeof v!=="object" || v===null || seen.has(v)) throw new OwnerAccessError(400,"owner_invalid_payload");
    if (!Array.isArray(v) && Object.getPrototypeOf(v)!==Object.prototype && Object.getPrototypeOf(v)!==null)
      throw new OwnerAccessError(400,"owner_invalid_payload");
    seen.add(v);
    const result=Array.isArray(v) ? "["+v.map(x=>serialize(x,depth+1)).join(",")+"]" :
      "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+serialize((v as Record<string,unknown>)[k],depth+1)).join(",")+"}";
    seen.delete(v);
    if (Buffer.byteLength(result,"utf8")>65_536) throw new OwnerAccessError(400,"owner_invalid_payload");
    return result;
  }
  return digest(serialize(value,0));
}
// Audit only enumerated metadata and hashes, never free-form messages, payloads,
// tokens, keys, credentials, recipient emails, provider responses, or errors.
// Call only inside withOwnerTransaction/runOwnerAction with the validated UID.
export async function ownerAuditInTransaction(client:PoolClient,uid:string,input:OwnerAuditInput):Promise<void> {
  if (!validOwnerUid(uid)||!input||!validKind(input.action)||!OUTCOMES.has(input.outcome)||
      (input.actionId!==undefined&&(typeof input.actionId!=="string"||!UUID.test(input.actionId))))
    throw new OwnerAccessError(400,"owner_invalid_audit");
  await appendAudit(client,uid,input.action,input.outcome,input.actionId??null,
      input.revision===undefined?null:revisionDigest(input.revision));
}
async function appendAudit(client:PoolClient,uid:string,action:string,outcome:OwnerAuditOutcome,actionId:string|null,revisionHash:string|null) {
  await client.query("INSERT INTO "+AUDIT+" (id,owner_uid,action,outcome,action_id,revision_hash) VALUES ($1,$2,$3,$4,$5,$6)",
    [randomUUID(),uid,action,outcome,actionId,revisionHash]);
}
export async function ownerAudit(uid:string,input:OwnerAuditInput):Promise<void> {
  return withOwnerTransaction(uid,client=>ownerAuditInTransaction(client,uid,input));
}
export async function readOwnerAudit(uid:string):Promise<OwnerAuditItem[]> {
  return withOwnerTransaction(uid,async client=>{
    const rows=(await client.query("SELECT id,action,outcome,action_id,created_at FROM "+AUDIT+" WHERE owner_uid=$1 ORDER BY created_at DESC,id DESC LIMIT 100",[uid])).rows;
    return rows.map(row=>{
      if(typeof row.id!=="string"||!UUID.test(row.id)||!validKind(row.action)||!OUTCOMES.has(row.outcome)||
         (row.action_id!==null&&(typeof row.action_id!=="string"||!UUID.test(row.action_id)))||
         !Number.isFinite(new Date(row.created_at).getTime())) throw new OwnerAccessError(503,"owner_storage_unavailable");
      return {id:row.id,action:row.action,outcome:row.outcome as OwnerAuditOutcome,actionId:row.action_id,
        createdAt:new Date(row.created_at).toISOString()};
    });
  });
}
export type OwnerPrepareInput = {kind:string;revision:string;payload:unknown};
export type OwnerConfirmInput = OwnerPrepareInput & {actionId:string};
type StoredState = "prepared"|"claimed"|"succeeded"|"rejected"|"unconfirmed";
export type OwnerActionState = "prepared"|"in_progress"|"succeeded"|"rejected"|"unconfirmed";
export type OwnerClaimState = "claimed"|"in_progress"|"succeeded"|"rejected"|"unconfirmed";
export type OwnerTerminalOutcome = "succeeded"|"rejected"|"unconfirmed";
export type PreparedOwnerAction = {actionId:string;expiresAt:string;state:OwnerActionState};
export type ClaimedOwnerAction = {actionId:string;state:OwnerClaimState};
type Fingerprint={kind:string;revisionHash:string;payloadHash:string};
type ActionRow={action_id:string;kind:string;state:StoredState;revision_hash:string;payload_hash:string;expires_at:Date|string;live:boolean};
function fingerprint(input:OwnerPrepareInput):Fingerprint {
  if(!input||!validKind(input.kind))throw new OwnerAccessError(400,"owner_invalid_action");
  return {kind:input.kind,revisionHash:revisionDigest(input.revision),payloadHash:payloadDigest(input.payload)};
}
function validRow(row:ActionRow|undefined):row is ActionRow {
  return !!row&&typeof row.action_id==="string"&&UUID.test(row.action_id)&&validKind(row.kind)&&
    ["prepared","claimed","succeeded","rejected","unconfirmed"].includes(row.state)&&
    HEX.test(row.revision_hash)&&HEX.test(row.payload_hash)&&Number.isFinite(new Date(row.expires_at).getTime())&&typeof row.live==="boolean";
}
const publicState=(state:StoredState):OwnerActionState=>state==="claimed"?"in_progress":state;
const actionColumns="action_id,kind,state,revision_hash,payload_hash,expires_at,(expires_at>NOW()) AS live";
export async function prepareOwnerAction(uid:string,input:OwnerPrepareInput):Promise<PreparedOwnerAction>{
  const f=fingerprint(input);
  return withOwnerTransaction(uid,async client=>{
    const id=randomUUID(), params=[uid,f.kind,f.revisionHash,f.payloadHash];
    // Multiple prepares of the same revision and payload cannot create
    // multiple execution rights. Only an unclaimed, expired preview rotates.
    let row=(await client.query<ActionRow>(
      "INSERT INTO "+ACTIONS+" (action_id,owner_uid,kind,revision_hash,payload_hash,state,expires_at) VALUES ($1,$2,$3,$4,$5,'prepared',NOW()+($6::bigint*INTERVAL '1 millisecond')) ON CONFLICT(owner_uid,kind,revision_hash,payload_hash) DO NOTHING RETURNING "+actionColumns,
      [id,...params,TTL_MS])).rows[0];
    let created=!!row;
    if(!row){
      row=(await client.query<ActionRow>("SELECT "+actionColumns+" FROM "+ACTIONS+" WHERE owner_uid=$1 AND kind=$2 AND revision_hash=$3 AND payload_hash=$4 FOR UPDATE",params)).rows[0];
      if(!validRow(row))throw new OwnerAccessError(503,"owner_storage_unavailable");
      if(row.state==="prepared"&&!row.live){
        row=(await client.query<ActionRow>("UPDATE "+ACTIONS+" SET action_id=$1,created_at=NOW(),expires_at=NOW()+($2::bigint*INTERVAL '1 millisecond') WHERE action_id=$3 AND owner_uid=$4 AND state='prepared' AND expires_at<=NOW() RETURNING "+actionColumns,[id,TTL_MS,row.action_id,uid])).rows[0];
        created=true;
      }
    }
    if(!validRow(row))throw new OwnerAccessError(503,"owner_storage_unavailable");
    if(created)await appendAudit(client,uid,f.kind,"prepared",row.action_id,f.revisionHash);
    return {actionId:row.action_id,expiresAt:new Date(row.expires_at).toISOString(),state:publicState(row.state)};
  });
}
function validateConfirm(input:OwnerConfirmInput):Fingerprint {
  if(!input||typeof input.actionId!=="string"||!UUID.test(input.actionId))
    throw new OwnerAccessError(400,"owner_invalid_action");
  return fingerprint(input);
}
async function claimInTransaction(client:PoolClient,uid:string,actionId:string,f:Fingerprint):Promise<ClaimedOwnerAction>{
  const row=(await client.query<ActionRow>("SELECT "+actionColumns+" FROM "+ACTIONS+" WHERE action_id=$1 AND owner_uid=$2 FOR UPDATE",[actionId,uid])).rows[0];
  if(!row||!validRow(row)||row.kind!==f.kind||row.revision_hash!==f.revisionHash||row.payload_hash!==f.payloadHash)
    throw new OwnerAccessError(409,"owner_confirmation_invalid");
  if(row.state!=="prepared")return {actionId:row.action_id,state:publicState(row.state) as Exclude<OwnerClaimState,"claimed">};
  if(!row.live)throw new OwnerAccessError(409,"owner_confirmation_expired");
  const moved=await client.query("UPDATE "+ACTIONS+" SET state='claimed',claimed_at=NOW() WHERE action_id=$1 AND owner_uid=$2 AND state='prepared' AND expires_at>NOW() RETURNING action_id",[row.action_id,uid]);
  if(moved.rowCount!==1)throw new OwnerAccessError(409,"owner_confirmation_expired");
  await appendAudit(client,uid,f.kind,"claimed",row.action_id,f.revisionHash);
  return {actionId:row.action_id,state:"claimed"};
}
export async function claimOwnerAction(uid:string,input:OwnerConfirmInput):Promise<ClaimedOwnerAction>{
  const f=validateConfirm(input);
  return withOwnerTransaction(uid,client=>claimInTransaction(client,uid,input.actionId,f));
}
async function finishInTransaction(client:PoolClient,uid:string,actionId:string,outcome:OwnerTerminalOutcome):Promise<OwnerTerminalOutcome>{
  if(typeof actionId!=="string"||!UUID.test(actionId)||!(["succeeded","rejected","unconfirmed"] as string[]).includes(outcome))
    throw new OwnerAccessError(400,"owner_invalid_action");
  const row=(await client.query<ActionRow>("SELECT "+actionColumns+" FROM "+ACTIONS+" WHERE action_id=$1 AND owner_uid=$2 FOR UPDATE",[actionId,uid])).rows[0];
  if(!validRow(row))throw new OwnerAccessError(409,"owner_confirmation_invalid");
  if(row.state===outcome)return outcome;
  if(row.state!=="claimed")throw new OwnerAccessError(409,"owner_confirmation_invalid");
  if((await client.query("UPDATE "+ACTIONS+" SET state=$3,completed_at=NOW() WHERE action_id=$1 AND owner_uid=$2 AND state='claimed' RETURNING action_id",[actionId,uid,outcome])).rowCount!==1)
    throw new OwnerAccessError(409,"owner_confirmation_invalid");
  await appendAudit(client,uid,row.kind,outcome,row.action_id,row.revision_hash);
  return outcome;
}
export async function finishOwnerAction(uid:string,actionId:string,outcome:OwnerTerminalOutcome):Promise<OwnerTerminalOutcome>{
  return withOwnerTransaction(uid,client=>finishInTransaction(client,uid,actionId,outcome));
}
// Local-only actions: claim, feature CAS, receipt and audit commit together.
// Never perform a deployment, network call, or other external side effect in
// work. A lost commit response may be recovered by re-reading stable state.
export async function runOwnerAction<T>(uid:string,input:OwnerConfirmInput,work:(client:PoolClient)=>Promise<T>):Promise<{state:Exclude<OwnerClaimState,"claimed">;result?:T}> {
  const f=validateConfirm(input);
  return withOwnerTransaction(uid,async client=>{
    const claimed=await claimInTransaction(client,uid,input.actionId,f);
    if(claimed.state!=="claimed")return {state:claimed.state};
    const result=await work(client);
    await finishInTransaction(client,uid,claimed.actionId,"succeeded");
    return {state:"succeeded" as const,result};
  });
}
