import {randomUUID} from "node:crypto";
import {getCreatorPool} from "./creator-storage";
import type {PoolClient} from "pg";
import {requireCreatorCapability,CreatorAccessError} from "./creator-access";
import {creatorChatCapability,creatorChatKinds,isCreatorDraftId,type CreatorChatKind,type CreatorPublicationDraft,type CreatorThread} from "./creator-chat-contract";

import {CreatorChatError,createCreatorChatHandler,type CreatorChatDependencies} from "./creator-chat-handler";
export {CreatorChatError} from "./creator-chat-handler";
const SCHEMA="igseek_creator_chats_v1";
const TABLES=["threads","drafts"];
const qualified=TABLES.map(t=>SCHEMA+"."+t);
let ready:Promise<void>|undefined;
async function migratePrivateStore(){
 const db=await getCreatorPool().connect();
 try{
  await db.query("BEGIN");
  await db.query("SET LOCAL statement_timeout = '8000ms'");
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",[SCHEMA]);
  await db.query(`
   CREATE SCHEMA IF NOT EXISTS ${SCHEMA};
   CREATE TABLE IF NOT EXISTS ${SCHEMA}.threads(
    owner_id text NOT NULL,kind text NOT NULL CHECK(kind IN('idea','post','poll')),
    revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),messages jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(messages)='array' AND jsonb_array_length(messages)<=40),
    updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner_id,kind));
   CREATE TABLE IF NOT EXISTS ${SCHEMA}.drafts(
    owner_id text NOT NULL,id uuid NOT NULL,kind text NOT NULL CHECK(kind IN('idea','post')),
    text text NOT NULL CHECK(char_length(text) BETWEEN 1 AND 4000),created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner_id,id));
  `);
  const owned=await db.query("SELECT relname FROM pg_class WHERE relnamespace=(SELECT oid FROM pg_namespace WHERE nspname=$1) AND relkind='r' AND relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) AND relname=ANY($2::text[])",[SCHEMA,TABLES]);
  if(owned.rowCount!==TABLES.length)throw Error("Unexpected creator-chat table owner");
  const policies=await db.query("SELECT 1 FROM pg_policies WHERE schemaname=$1 AND tablename=ANY($2::text[]) LIMIT 1",[SCHEMA,TABLES]);
  if(policies.rowCount)throw Error("Unexpected creator-chat policy");
  await db.query(`
    ALTER TABLE ${SCHEMA}.threads ENABLE ROW LEVEL SECURITY;
    ALTER TABLE ${SCHEMA}.drafts ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON SCHEMA ${SCHEMA} FROM PUBLIC;
    REVOKE ALL ON TABLE ${qualified.join(",")} FROM PUBLIC;
  `);
  for(const role of ["anon","authenticated","service_role"]){
   if(!(await db.query("SELECT 1 FROM pg_roles WHERE rolname=$1",[role])).rowCount)continue;
   await db.query(`REVOKE ALL ON SCHEMA ${SCHEMA} FROM ${role}; REVOKE ALL ON TABLE ${qualified.join(",")} FROM ${role};`);
   const exposed=await db.query("SELECT has_schema_privilege($1::name,$2::text,'USAGE') OR EXISTS(SELECT 1 FROM unnest($3::text[]) AS t(name) WHERE has_table_privilege($1::name,t.name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) AS exposed",[role,SCHEMA,qualified]);
   if(exposed.rows[0]?.exposed)throw Error("Creator-chat client privileges remain exposed");
  }
  await db.query("COMMIT");
 }catch(e){try{await db.query("ROLLBACK");}catch{}throw e;}finally{db.release();}
}
async function init(){ready??=migratePrivateStore().catch(e=>{ready=undefined;throw e;});await ready;}
// The selected creator-only pool also owns the private DDL above. Do not mix
// direct/general pools, and never query the existing Space tables.
async function withCreatorTransaction<T>(owner:string,fn:(db:PoolClient)=>Promise<T>):Promise<T>{
 if(!owner||owner!==owner.trim()||owner.length>128)throw new CreatorChatError(403,"Unavailable");
 const db=await getCreatorPool().connect();
 try{
  await db.query("BEGIN");
  await db.query("SET LOCAL statement_timeout = '8000ms'");
  await db.query("SELECT set_config('app.current_user_id',$1,true)",[owner]);
  const result=await fn(db);
  await db.query("COMMIT");
  return result;
 }catch(error){try{await db.query("ROLLBACK");}catch{}throw error;}finally{db.release();}
}

async function thread(owner:string,kind:CreatorChatKind,capabilities:readonly string[]){
 await init();
 return withCreatorTransaction(owner,async db=>{
  // Fixed, idempotent rows only. Existing normal user chats are never queried.
  const allowed=creatorChatKinds.filter(k=>capabilities.includes(creatorChatCapability[k]));
  if(!allowed.includes(kind))throw new CreatorChatError(403,"Unavailable");
  await db.query("INSERT INTO igseek_creator_chats_v1.threads(owner_id,kind) SELECT $1,unnest($2::text[]) ON CONFLICT(owner_id,kind) DO NOTHING",[owner,allowed]);
  const row=(await db.query("SELECT revision,messages FROM igseek_creator_chats_v1.threads WHERE owner_id=$1 AND kind=$2",[owner,kind])).rows[0];
  if(!row)throw new CreatorChatError(503,"Conversation unavailable");
  return {kind,revision:row.revision,messages:row.messages} as CreatorThread;
 });
}
async function commit(owner:string,previous:CreatorThread,next:CreatorThread){
 await init();
 return withCreatorTransaction(owner,async db=>{
  const result=await db.query("UPDATE igseek_creator_chats_v1.threads SET revision=$3,messages=$4::jsonb,updated_at=now() WHERE owner_id=$1 AND kind=$2 AND revision=$5",[owner,previous.kind,next.revision,JSON.stringify(next.messages),previous.revision]);
  return result.rowCount===1;
 });
}
export async function saveDraft(owner:string,kind:"idea"|"post",text:string,operationId?:string):Promise<CreatorPublicationDraft&{existing?:true}>{
 await init();return withCreatorTransaction(owner,async db=>{
  const id=operationId??randomUUID();if(!isCreatorDraftId(id))throw new CreatorChatError(400,"Invalid draft");
  const inserted=(await db.query("INSERT INTO igseek_creator_chats_v1.drafts(owner_id,id,kind,text) VALUES($1,$2,$3,$4) ON CONFLICT(owner_id,id) DO NOTHING RETURNING created_at",[owner,id,kind,text])).rows[0];
  const row=inserted??(await db.query("SELECT created_at FROM igseek_creator_chats_v1.drafts WHERE owner_id=$1 AND id=$2 AND kind=$3 AND text=$4",[owner,id,kind,text])).rows[0];if(!row)throw new CreatorChatError(409,"Draft changed");
  return {id,kind,text,version:1,createdAt:new Date(row.created_at).toISOString(),...(!inserted?{existing:true as const}:{})};
 });
}
/** Only call after a separately authenticated publication capability check.
 * Drafts are immutable; edits always receive a different UUID. */
export async function getCreatorPublicationDraft(ownerId:string,kind:"idea"|"post",draftId:string):Promise<CreatorPublicationDraft|null>{
 if(!isCreatorDraftId(draftId)||(kind!=="idea"&&kind!=="post"))return null;
 await init();return withCreatorTransaction(ownerId,async db=>{
  const row=(await db.query("SELECT text,created_at FROM igseek_creator_chats_v1.drafts WHERE owner_id=$1 AND id=$2 AND kind=$3",[ownerId,draftId,kind])).rows[0];
  return row?{id:draftId,kind,text:row.text,version:1,createdAt:new Date(row.created_at).toISOString()}:null;
 });
}
export function serveCreatorChats(request:Request,generate:CreatorChatDependencies["generate"],actions?:Pick<CreatorChatDependencies,"execute"|"status"|"validate"|"recover">){
 return createCreatorChatHandler({authorize:async(req,capability)=>{try{const {user,access}=await requireCreatorCapability(req,capability);return {owner:user.id,user,capabilities:access.capabilities};}catch(e){if(e instanceof CreatorAccessError)throw new CreatorChatError(e.status,"Unavailable");throw e;}},thread,commit,saveDraft,generate,...actions})(request);
}
