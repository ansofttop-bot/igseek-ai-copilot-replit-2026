// Production composition for /api/owner?section=community.
// All writes are in the explicitly selected owner database, after owner auth.
// No schema initialization, Telegram sends or Firebase writes are performed.
import {createHash} from "node:crypto";
import type {PoolClient} from "pg";
import {requireOwner} from "./owner-access";
import {getOwnerPool,withOwnerTransaction,prepareOwnerAction,runOwnerAction,ownerAuditInTransaction} from "./owner-store";
import {getCreatorPool} from "./creator-storage";
import {collectCreatorStats} from "./creator-stats";
import {aggregateClosed,parseCreatorPoll,voteKeyTag,type Poll,type Bucket} from "./creator-poll-contract";
import {telegramConfig} from "./creator-telegram-core";
import {createOwnerCommunityHandler,CommunityError,type Metrics,type Decision,type DecisionAssignee,type DecisionState,type Broadcast,type CommunityPoll,type Audience} from "./owner-community-core";

const SCHEMA="igseek_owner_community_v1";
const NOTICES=SCHEMA+".notices",ACKS=SCHEMA+".notice_acks",DECISIONS=SCHEMA+".decisions";
const NOTICE_LIMIT=1000;
const unavailable=()=>new CommunityError(503,"owner_community_unavailable");
const conflict=()=>new CommunityError(409,"owner_conflict");
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v),"utf8").digest("hex");
const safeCount=(n:unknown):number|null=>{
 if(n===undefined||n===null||typeof n!=="number"&&typeof n!=="string")return null;
 if(typeof n==="string"&&!/^\d+$/.test(n))return null;
 const v=Number(n);return Number.isSafeInteger(v)&&v>=0?v:null;
};
const iso=(v:unknown):string=>{
 if(typeof v!=="string"&&!(v instanceof Date))throw unavailable();
 const d=new Date(v);if(!Number.isFinite(d.getTime()))throw unavailable();return d.toISOString();
};
const key=()=>{
 const secret=process.env.IGSEEK_POLL_VOTER_SECRET?.trim()||process.env.SESSION_SECRET?.trim()||"";
 if(Buffer.byteLength(secret,"utf8")<32)throw unavailable();
 return voteKeyTag(secret);
};
function validateNotice(title:string){
 const draft=parseCreatorPoll({action:"draft",delivery:"notice",kind:"text",title,options:[]});
 if(draft.action!=="draft")throw unavailable();
 return draft.title;
}
async function metrics():Promise<Metrics>{
 const stats=await collectCreatorStats(),paid=stats.subscriptions;
 // No authoritative registered or active account census exists in this
 // deployment. Device activity, chats, logs or licence rows aren't user counts.
 const registered=stats.totalUsers.available?safeCount(stats.totalUsers.value):null;
 const active=stats.activeUsers.available?safeCount(stats.activeUsers.value):null;
 return {registered,active,free:null,pro:paid.available?safeCount(paid.pro):null,ultra:paid.available?safeCount(paid.ultra):null,
  modelUsage:null,errorRate:null,apiSpend:null,subscriptionSource:paid.source,updatedAt:stats.updatedAt};
}
function requireSameCreatorPool(){
 // Read only the explicitly selected creator schema that supplied the idea
 // receipt and poll result. Never discover other schemas or cross-DB joins.
 if(getOwnerPool()!==getCreatorPool())throw unavailable();
}
type SourceIdea={id:string;text:string;submittedAt:string};
async function deliveredIdeas(c:PoolClient,uid:string):Promise<SourceIdea[]>{
 requireSameCreatorPool();
 const cfg=telegramConfig("idea");if(!cfg)throw unavailable();
 const destinationHash=digest([cfg.destinationType,cfg.destinationId,cfg.destinationLabel,cfg.botToken.split(":",1)[0]]);
 const {rows}=await c.query<{source_owner:string;draft_id:string;text:string;published_at:string}>(
  "SELECT d.owner_id AS source_owner,d.id AS draft_id,d.text,p.published_at FROM igseek_creator_chats_v1.drafts d JOIN igseek_creator_telegram_v1.publications p ON p.owner_id=d.owner_id AND p.draft_id=d.id AND p.draft_kind=d.kind WHERE d.kind='idea' AND p.state='sent' AND p.message_id>0 AND p.destination_hash=$1 AND d.owner_id<>$2 ORDER BY p.published_at DESC,d.id,d.owner_id LIMIT 100",
  [destinationHash,uid]);
 return rows.map(r=>{
  if(typeof r.source_owner!=="string"||typeof r.draft_id!=="string"||typeof r.text!=="string"||!r.text||r.text.length>4000)throw unavailable();
  return {id:digest([r.source_owner,r.draft_id]),text:r.text,submittedAt:iso(r.published_at)};
 });
}
type DecisionRow={source_id:string;state:Exclude<DecisionState,"pending">;assignee:DecisionAssignee;revision:number};
function mergeDecision(source:SourceIdea,r?:DecisionRow):Decision{
 if(!r)return {...source,state:"pending",assignee:null,revision:0};
 if(r.source_id!==source.id||!["accepted","rejected","assigned"].includes(r.state)||!Number.isSafeInteger(r.revision)||r.revision<1||(r.state==="assigned"?(r.assignee!=="owner"&&r.assignee!=="submitter"):r.assignee!==null))throw unavailable();
 return {...source,state:r.state,assignee:r.assignee,revision:r.revision};
}
async function decisions(c:PoolClient,uid:string){
 const items=await deliveredIdeas(c,uid);
 if(!items.length)return [];
 const rows=(await c.query<DecisionRow>(
  "SELECT source_id,state,assignee,revision FROM "+DECISIONS+" WHERE owner_uid=$1 AND source_id=ANY($2::text[])",
  [uid,items.map(x=>x.id)])).rows;
 const byId=new Map(rows.map(r=>[r.source_id,r]));
 return items.map(x=>mergeDecision(x,byId.get(x.id)));
}
async function review(uid:string,input:{id:string;revision:number;state:Exclude<DecisionState,"pending">;assignee:DecisionAssignee}):Promise<Decision>{
 return withOwnerTransaction(uid,async c=>{
  const source=(await deliveredIdeas(c,uid)).find(x=>x.id===input.id);if(!source)throw new CommunityError(409,"owner_decision_unavailable");
  let row:DecisionRow|undefined;
  if(input.revision===0){
   row=(await c.query<DecisionRow>(
    "INSERT INTO "+DECISIONS+"(owner_uid,source_id,state,assignee,revision) VALUES($1,$2,$3,$4,1) ON CONFLICT(owner_uid,source_id) DO NOTHING RETURNING source_id,state,assignee,revision",
    [uid,source.id,input.state,input.assignee])).rows[0];
  }else{
   row=(await c.query<DecisionRow>(
    "UPDATE "+DECISIONS+" SET state=$3,assignee=$4,revision=revision+1,updated_at=now() WHERE owner_uid=$1 AND source_id=$2 AND revision=$5 RETURNING source_id,state,assignee,revision",
    [uid,source.id,input.state,input.assignee,input.revision])).rows[0];
  }
  if(!row)throw conflict();
  await ownerAuditInTransaction(c,uid,{action:"community.decision."+input.state,outcome:"succeeded",revision:source.id+":"+String(row.revision)});
  return mergeDecision(source,row);
 });
}
type PollRow={id:string;title:string;kind:Poll["kind"];options:string[];delivery:NonNullable<Poll["delivery"]>;status:"published"|"closed";created_at:Date;published_at:Date;closed_at:Date|null};
async function polls(c:PoolClient):Promise<CommunityPoll[]>{
 requireSameCreatorPool();
 // Drafts have not been shared. Only published/closed non-notice polls and
 // grouped response buckets are read; no voter digest or raw response.
 const rows=(await c.query<PollRow>(
  "SELECT id,title,kind,options,delivery,status,created_at,published_at,closed_at FROM igseek_creator.polls WHERE status IN ('published','closed') AND delivery<>'notice' ORDER BY published_at DESC,id LIMIT 25")).rows;
 const closed=rows.filter(r=>r.status==="closed");
 const grouped=closed.length?(await c.query<Bucket&{poll_id:string}>(
  "SELECT poll_id,disposition,bucket,count(*)::int AS count FROM igseek_creator.poll_responses WHERE poll_id=ANY($1::uuid[]) GROUP BY poll_id,disposition,bucket",
  [closed.map(r=>r.id)])).rows:[];
 return rows.map(r=>{
  const poll:Poll={id:r.id,title:r.title,kind:r.kind,options:r.options,delivery:r.delivery,status:r.status,createdAt:iso(r.created_at),publishedAt:iso(r.published_at),closedAt:r.closed_at?iso(r.closed_at):null};
  return {id:poll.id,title:poll.title,status:r.status,result:aggregateClosed(poll,grouped.filter(x=>x.poll_id===r.id))};
 });
}
async function broadcasts(c:PoolClient,uid:string):Promise<Broadcast[]>{
 const rows=(await c.query<{id:string;text:string;audience:Audience;audience_count:string|null;published_at:Date;acknowledged:string}>(
  "SELECT n.id,n.text,n.audience,n.audience_count,n.published_at,(SELECT count(*) FROM "+ACKS+" a WHERE a.notice_id=n.id) AS acknowledged FROM "+NOTICES+" n WHERE n.owner_uid=$1 ORDER BY n.published_at DESC,n.id LIMIT 100",
  [uid])).rows;
 return rows.map(r=>({id:r.id,text:r.text,audience:r.audience,count:safeCount(r.audience_count),publishedAt:iso(r.published_at),acknowledged:(()=>{const n=safeCount(r.acknowledged);return n!==null&&n>0&&n<5?null:n;})()}));
}
async function readSection<T>(uid:string,read:(c:PoolClient)=>Promise<T[]>){
 try{return {available:true,items:await withOwnerTransaction(uid,read)};}
 catch(error){const status=(error as {status?:number})?.status;if(status===401||status===403)throw error;return {available:false,items:[] as T[]};}
}
async function snapshot(uid:string){
 // Each independent source may be unavailable without substituting fake data.
 const [b,d,p]=await Promise.all([readSection(uid,c=>broadcasts(c,uid)),readSection(uid,c=>decisions(c,uid)),readSection(uid,polls)]);
 return {broadcasts:b.items,decisions:d.items,polls:p.items,availability:{broadcasts:b.available,decisions:d.available,polls:p.available}};
}
type BroadcastConfirm={actionId:string;kind:string;revision:string;payload:{audience:Audience;text:string;count:number|null}};
async function prepare(uid:string,input:Omit<BroadcastConfirm,"actionId">){
 key(); // No notice can be delivered/acknowledged without this secret.
 await withOwnerTransaction(uid,async c=>{
  const row=(await c.query<{count:string}>("SELECT count(*) FROM "+NOTICES)).rows[0];
  if(safeCount(row?.count)===null||safeCount(row?.count)!>=NOTICE_LIMIT)throw unavailable();
 });
 return prepareOwnerAction(uid,input);
}
async function publish(uid:string,input:BroadcastConfirm){
 const result=await runOwnerAction(uid,input,async c=>{
  const tag=key(),size=safeCount((await c.query<{count:string}>("SELECT count(*) FROM "+NOTICES)).rows[0]?.count);
  if(size===null||size>=NOTICE_LIMIT)throw unavailable();
  const {audience,text,count}=input.payload;
  const row=(await c.query<{id:string}>("INSERT INTO "+NOTICES+"(id,owner_uid,text,audience,audience_count,voter_key_tag) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
   [input.actionId,uid,text,audience,count,tag])).rows[0];
  if(row?.id!==input.actionId)throw unavailable();
  return row.id;
 });
 if(result.state==="succeeded"&&!result.result){
  // A replay of an already committed action reports success only after durable
  // readback of its exact immutable receipt, never just from the action marker.
  const row=await withOwnerTransaction(uid,async c=>(await c.query<{id:string;text:string;audience:string;audience_count:string|null}>(
   "SELECT id,text,audience,audience_count FROM "+NOTICES+" WHERE id=$1 AND owner_uid=$2",[input.actionId,uid])).rows[0]);
  if(!row||row.text!==input.payload.text||row.audience!==input.payload.audience||safeCount(row.audience_count)!==input.payload.count)
   return {state:"unconfirmed" as const};
  return {state:"succeeded" as const,result:row.id};
 }
 return result;
}
export const handleOwnerCommunity=createOwnerCommunityHandler({authorize:requireOwner,metrics,snapshot,validateNotice,prepare,publish,review});
