import {randomUUID} from "node:crypto";
import {getPostgresPool,withUserRlsTransaction} from "../db/postgres";
import {requireCreatorCapability,CreatorAccessError} from "./creator-access";
import {creatorChatCapability,creatorChatKinds,isCreatorDraftId,type CreatorChatKind,type CreatorPublicationDraft,type CreatorThread} from "./creator-chat-contract";

import {CreatorChatError,createCreatorChatHandler,type CreatorChatDependencies} from "./creator-chat-handler";
export {CreatorChatError} from "./creator-chat-handler";
let ready:Promise<unknown>|undefined;
async function init(){
 ready??=getPostgresPool().query(`
 CREATE TABLE IF NOT EXISTS igseek_creator_chats(
 owner_id text NOT NULL,kind text NOT NULL CHECK(kind IN('idea','post','poll')),
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),messages jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(messages)='array' AND jsonb_array_length(messages)<=40),
 updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner_id,kind));
 CREATE TABLE IF NOT EXISTS igseek_creator_chat_drafts(
 owner_id text NOT NULL,id uuid NOT NULL,kind text NOT NULL CHECK(kind IN('idea','post')),
 text text NOT NULL CHECK(char_length(text) BETWEEN 1 AND 4000),created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner_id,id));
 `).catch(e=>{ready=undefined;throw e;});
 await ready;
}
async function thread(owner:string,kind:CreatorChatKind,capabilities:readonly string[]){
 await init();
 return withUserRlsTransaction(owner,async db=>{
  // Fixed, idempotent rows only. Existing normal user chats are never queried.
  const allowed=creatorChatKinds.filter(k=>capabilities.includes(creatorChatCapability[k]));
  if(!allowed.includes(kind))throw new CreatorChatError(403,"Unavailable");
  await db.query("INSERT INTO igseek_creator_chats(owner_id,kind) SELECT $1,unnest($2::text[]) ON CONFLICT(owner_id,kind) DO NOTHING",[owner,allowed]);
  const row=(await db.query("SELECT revision,messages FROM igseek_creator_chats WHERE owner_id=$1 AND kind=$2",[owner,kind])).rows[0];
  if(!row)throw new CreatorChatError(503,"Conversation unavailable");
  return {kind,revision:row.revision,messages:row.messages} as CreatorThread;
 });
}
async function commit(owner:string,previous:CreatorThread,next:CreatorThread){
 await init();
 return withUserRlsTransaction(owner,async db=>{
  const result=await db.query("UPDATE igseek_creator_chats SET revision=$3,messages=$4::jsonb,updated_at=now() WHERE owner_id=$1 AND kind=$2 AND revision=$5",[owner,previous.kind,next.revision,JSON.stringify(next.messages),previous.revision]);
  return result.rowCount===1;
 });
}
async function saveDraft(owner:string,kind:"idea"|"post",text:string):Promise<CreatorPublicationDraft>{
 await init();return withUserRlsTransaction(owner,async db=>{
  const id=randomUUID();const row=(await db.query("INSERT INTO igseek_creator_chat_drafts(owner_id,id,kind,text) VALUES($1,$2,$3,$4) RETURNING created_at",[owner,id,kind,text])).rows[0];
  return {id,kind,text,version:1,createdAt:new Date(row.created_at).toISOString()};
 });
}
/** Only call after a separately authenticated publication capability check.
 * Drafts are immutable; edits always receive a different UUID. */
export async function getCreatorPublicationDraft(ownerId:string,kind:"idea"|"post",draftId:string):Promise<CreatorPublicationDraft|null>{
 if(!isCreatorDraftId(draftId)||(kind!=="idea"&&kind!=="post"))return null;
 await init();return withUserRlsTransaction(ownerId,async db=>{
  const row=(await db.query("SELECT text,created_at FROM igseek_creator_chat_drafts WHERE owner_id=$1 AND id=$2 AND kind=$3",[ownerId,draftId,kind])).rows[0];
  return row?{id:draftId,kind,text:row.text,version:1,createdAt:new Date(row.created_at).toISOString()}:null;
 });
}
export function serveCreatorChats(request:Request,generate:CreatorChatDependencies["generate"]){
 return createCreatorChatHandler({authorize:async(req,capability)=>{try{const {user,access}=await requireCreatorCapability(req,capability);return {owner:user.id,user,capabilities:access.capabilities};}catch(e){if(e instanceof CreatorAccessError)throw new CreatorChatError(e.status,"Unavailable");throw e;}},thread,commit,saveDraft,generate})(request);
}
