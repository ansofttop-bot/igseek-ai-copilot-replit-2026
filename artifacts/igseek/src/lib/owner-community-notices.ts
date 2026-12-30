// Owner notices are stored separately from existing cofounder polls so a
// disabled owner subsystem cannot accidentally expose a segmented notice.
import type {PoolClient} from "pg";
import {getOwnerPool,ownerSubsystemEnabled} from "./owner-store";
import {resolveEffectiveUserTier} from "./subscription-server";
import {PollError,voteKeyTag,voterDigest} from "./creator-poll-contract";
import type {Audience} from "./owner-community-core";
import {createOwnerNoticeParticipant,type NoticeTier,type LoginNotice,type NoticeResult} from "./owner-notice-participant";
const NOTICES="igseek_owner_community_v1.notices",ACKS="igseek_owner_community_v1.notice_acks";
const unavailable=()=>new PollError(503,"owner_notice_unavailable","Уведомления временно недоступны.");
const hidden=()=>new PollError(404,"poll_not_found","Голосование не найдено.");
const secret=()=>{
 const s=process.env.IGSEEK_POLL_VOTER_SECRET?.trim()||process.env.SESSION_SECRET?.trim()||"";
 if(Buffer.byteLength(s,"utf8")<32)throw unavailable();
 return s;
};
async function trans<T>(write:boolean,work:(c:PoolClient)=>Promise<T>):Promise<T>{
 const c=await getOwnerPool().connect();
 try{
  await c.query(write?"BEGIN":"BEGIN READ ONLY");
  await c.query("SET LOCAL statement_timeout = '8000ms'");
  const result=await work(c);await c.query("COMMIT");return result;
 }catch(e){try{await c.query("ROLLBACK");}catch{}if(e instanceof PollError)throw e;throw unavailable();}
 finally{c.release();}
}
type NoticeRow={id:string;text:string;audience:Audience;voter_key_tag:string};
const allowed=(audience:Audience,tier:NoticeTier|null)=>audience==="all"||audience===tier;
async function unseen(uid:string,tier:NoticeTier|null):Promise<LoginNotice|null>{
 return trans(false,async c=>{
  const rows=(await c.query<NoticeRow>(
   "SELECT id,text,audience,voter_key_tag FROM "+NOTICES+" WHERE (audience='all' OR audience=$1) ORDER BY published_at,id LIMIT 1001",[tier])).rows;
  if(!rows.length)return null;
  if(rows.length>1000)throw unavailable();
  const s=secret(),tag=voteKeyTag(s),eligible=rows.filter(r=>r.voter_key_tag===tag&&allowed(r.audience,tier));
  if(!eligible.length)return null;
  const seen=(await c.query<{notice_id:string}>(
   "SELECT a.notice_id FROM "+ACKS+" a JOIN unnest($1::uuid[],$2::text[]) AS v(id,digest) ON a.notice_id=v.id AND a.voter_digest=v.digest",
   [eligible.map(x=>x.id),eligible.map(x=>voterDigest(s,x.id,uid))])).rows;
  const done=new Set(seen.map(r=>r.notice_id)),n=eligible.find(r=>!done.has(r.id));
  return n?{id:n.id,title:n.text,kind:"text",options:[],delivery:"notice"}:null;
 });
}
async function audience(id:string):Promise<Audience|null>{
 return trans(false,async c=>{
  const row=(await c.query<{audience:Audience}>("SELECT audience FROM "+NOTICES+" WHERE id=$1",[id])).rows[0];
  return row?.audience??null;
 });
}
async function acknowledge(uid:string,id:string,tier:NoticeTier|null):Promise<NoticeResult>{
 return trans(true,async c=>{
  const row=(await c.query<NoticeRow>("SELECT id,audience,voter_key_tag FROM "+NOTICES+" WHERE id=$1",[id])).rows[0];
  if(!row||!allowed(row.audience,tier))throw hidden();
  const s=secret();if(row.voter_key_tag!==voteKeyTag(s))throw unavailable();
  const digest=voterDigest(s,row.id,uid);
  const inserted=await c.query("INSERT INTO "+ACKS+"(notice_id,voter_digest) VALUES($1,$2) ON CONFLICT(notice_id,voter_digest) DO NOTHING RETURNING notice_id",[row.id,digest]);
  if(inserted.rowCount===1)return {submitted:"ack",alreadyHandled:false};
  const receipt=await c.query("SELECT 1 FROM "+ACKS+" WHERE notice_id=$1 AND voter_digest=$2",[row.id,digest]);
  if(receipt.rowCount!==1)throw unavailable();
  return {submitted:"ack",alreadyHandled:true};
 });
}
export const ownerNoticeParticipant=createOwnerNoticeParticipant({
 enabled:ownerSubsystemEnabled,
 tier:async user=>(await resolveEffectiveUserTier(user,null,{readOnly:true})).tier,
 unseen,audience,acknowledge,
});
