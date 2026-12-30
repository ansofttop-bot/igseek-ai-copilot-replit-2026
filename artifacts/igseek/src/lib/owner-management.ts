import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { requireOwner, ownerJson, ownerError, OwnerAccessError } from "./owner-access";
import { getOwnerPool, prepareOwnerAction, runOwnerAction } from "./owner-store";
import { CREATOR_CAPABILITIES, CREATOR_CONSENT_VERSION, type CreatorCapability, validCreatorUid } from "./creator-access";
import { signSubscriptionProof, verifySubscriptionProof, verifyManagedSubscriptionProof } from "./subscription-server";
import { addSubscriptionTerm } from "./subscription-term";
import { isSupabaseRestConfigured, supabaseRestSelect } from "./supabase-rest";
import { isPostgresConfigured, getPostgresPool } from "../db/postgres";
import {
  OWNER_MANAGED_TXN_PREFIX, readManagedRole, readManagedConsent, readManagedSubscription,
  writeManagedRole, writeManagedSubscription,
} from "./owner-management-store";

type Change = {type:"grant";capabilities:CreatorCapability[]} | {type:"revoke"} |
  {type:"subscription";plan:"pro"|"ultra";durationDays:number} | {type:"revoke_subscription"};
type SubscriptionSummary={plan:"free"|"pro"|"ultra";status:"active"|"expired"|"free"|"unknown";
  source:"owner"|"legacy"|"none"|"unknown";expiresAt:string|null;durationDays:number|null;managed:boolean};
type Account={uid:string;role:"member"|"cofounder"|"owner";capabilities:CreatorCapability[];
 consentRequired:boolean;subscription:SubscriptionSummary&{legacy?:SubscriptionSummary;ownerGrant?:SubscriptionSummary};
 revision:string;canManage:boolean};
type Queryable=Pick<PoolClient,"query">;
const CAPS=new Set<string>(CREATOR_CAPABILITIES);
const MAX_DAYS=36500, DAY=86400000, PAGE_LIMIT=12, MAX_BODY=8192;
const UNKNOWN:SubscriptionSummary={plan:"free", status:"unknown",source:"unknown",expiresAt:null,durationDays:null,managed:false};
const fail=(status:number,code:string)=>ownerJson({ok:false,error:code,code},status);
const conflict=()=>new OwnerAccessError(409,"conflict");
const digest=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
const isObj=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
const hasKeys=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function normalizeChange(value:unknown):Change|null {
  if(!isObj(value))return null;
  switch(value.type){
    case "grant":
      if(!hasKeys(value,["type","capabilities"])||!Array.isArray(value.capabilities)||
        value.capabilities.length<1||value.capabilities.length>CREATOR_CAPABILITIES.length||
        new Set(value.capabilities).size!==value.capabilities.length||
        value.capabilities.some(c=>typeof c!=="string"||!CAPS.has(c)))return null;
      return {type:"grant",capabilities:CREATOR_CAPABILITIES.filter(c=>(value.capabilities as unknown[]).includes(c))};
    case "revoke":case "revoke_subscription":
      return hasKeys(value,["type"])?{type:value.type}:null;
    case "subscription":
      if(!hasKeys(value,["type","plan","durationDays"])||(value.plan!=="pro"&&value.plan!=="ultra")||
        typeof value.durationDays!=="number"||!Number.isSafeInteger(value.durationDays)||value.durationDays<1||value.durationDays>MAX_DAYS)return null;
      return {type:"subscription",plan:value.plan,durationDays:value.durationDays};
    default:return null;
  }
}
function checkedCaps(c:unknown):CreatorCapability[] {
  if(!Array.isArray(c)||c.some(x=>typeof x!=="string"||!CAPS.has(x))||new Set(c).size!==c.length)throw Error("Invalid capability data");
  return CREATOR_CAPABILITIES.filter(x=>c.includes(x));
}
function summary(proof:ReturnType<typeof verifySubscriptionProof>,source:"owner"|"legacy",now=Date.now()):SubscriptionSummary {
  if(!proof||!Number.isFinite(proof.startedAt)||!Number.isFinite(proof.expiresAt)||proof.expiresAt<proof.startedAt||proof.expiresAt>8.64e15)
    return {...UNKNOWN};
  const active=proof.expiresAt>now;
  return {plan:active?proof.plan:"free",status:active?"active":"expired",source,expiresAt:new Date(proof.expiresAt).toISOString(),
    durationDays:proof.durationDays??Math.ceil((proof.expiresAt-proof.startedAt)/DAY),managed:source==="owner"&&active};
}
async function legacyRole(uid:string):Promise<{capabilities:CreatorCapability[];consent:boolean}> {
  let rows:Record<string,unknown>[],consents:Record<string,unknown>[];
  if(isSupabaseRestConfigured()){
    const data=await supabaseRestSelect<Record<string,unknown>>("igseek_creator_grants",{select:"user_id,role,capabilities,revoked_at",user_id:"eq."+uid,limit:"2"});
    if(!data)throw Error("Role lookup unavailable");
    rows=data;
    if(!rows.length||rows[0].revoked_at!==null)return {capabilities:[],consent:false};
    const c=await supabaseRestSelect<Record<string,unknown>>("igseek_creator_consents",{select:"user_id,version,accepted_at",user_id:"eq."+uid,version:"eq."+CREATOR_CONSENT_VERSION,limit:"2"});
    if(!c)throw Error("Consent lookup unavailable");consents=c;
  } else {
    if(!isPostgresConfigured())throw Error("Role lookup unavailable");
    rows=(await getPostgresPool().query("SELECT user_id,role,capabilities,revoked_at FROM public.igseek_creator_grants WHERE user_id=$1",[uid])).rows;
    if(!rows.length||rows[0].revoked_at!==null)return {capabilities:[],consent:false};
    consents=(await getPostgresPool().query("SELECT user_id,version,accepted_at FROM public.igseek_creator_consents WHERE user_id=$1 AND version=$2",[uid,CREATOR_CONSENT_VERSION])).rows;
  }
  const row=rows[0];
  if(rows.length!==1||row.user_id!==uid||row.role!=="cofounder"||row.revoked_at!==null||consents.length>1)throw Error("Role lookup invalid");
  const c=consents[0], consent=Boolean(c&&c.user_id===uid&&c.version===CREATOR_CONSENT_VERSION&&
    (typeof c.accepted_at==="string"||c.accepted_at instanceof Date)&&new Date(c.accepted_at).getTime()<=Date.now());
  return {capabilities:checkedCaps(row.capabilities),consent};
}
async function legacySubscription(uid:string):Promise<SubscriptionSummary>{
  let rows:Record<string,unknown>[]|null;
  if(isSupabaseRestConfigured())rows=await supabaseRestSelect("igseek_user_subscriptions",{select:"user_id,proof",user_id:"eq."+uid,limit:"2"},{"x-igseek-tenant":uid});
  else if(isPostgresConfigured())rows=(await getPostgresPool().query("SELECT user_id,proof FROM public.igseek_user_subscriptions WHERE user_id=$1",[uid])).rows;
  else rows=null;
  if(!rows||rows.length>1)return {...UNKNOWN};
  // This durable source is not an exhaustive Firebase/local legacy directory.
  const row=rows[0];if(!row||row.user_id!==uid||typeof row.proof!=="string"||row.proof.length>8192)return {...UNKNOWN};
  return summary(verifySubscriptionProof(row.proof,uid),"legacy");
}
async function registryTable(db:Queryable):Promise<boolean>{
  const r=await db.query("SELECT to_regclass('igseek_sync.igseek_cloud_docs') IS NOT NULL AS ready");
  return r.rows[0]?.ready===true;
}
async function registered(uid:string,db:Queryable=getOwnerPool()):Promise<boolean>{
  if(await registryTable(db)){
    const r=await db.query("SELECT 1 FROM igseek_sync.igseek_cloud_docs WHERE collection='profiles' AND user_id=$1 AND doc_id=$1 LIMIT 1",[uid]);
    if(r.rows.length===1)return true;
  }
  // Existing authenticated app sync rows on the primary are also valid exact UID evidence.
  if(isSupabaseRestConfigured()){
    const rows=await supabaseRestSelect<Record<string,unknown>>("igseek_cloud_docs",{select:"user_id,doc_id",collection:"eq.profiles",user_id:"eq."+uid,doc_id:"eq."+uid,limit:"2"},{"x-igseek-tenant":uid});
    if(!rows)throw Error("Account registry unavailable");
    return rows.length===1&&rows[0].user_id===uid&&rows[0].doc_id===uid;
  }
  if(isPostgresConfigured()){
    const r=await getPostgresPool().query("SELECT 1 FROM public.igseek_cloud_docs WHERE collection='profiles' AND user_id=$1 AND doc_id=$1 LIMIT 1",[uid]);return r.rows.length===1;
  }
  return false;
}
async function listAccounts(cursor:string):Promise<{uids:string[];nextCursor:string|null}>{
  // Restrict listing to synced profiles, never profile payload, email, password,
  // user conversations or a claimed identity stored inside a JSON document.
  const db=getOwnerPool();
  if(await registryTable(db)){
    const rows=(await db.query("SELECT DISTINCT user_id COLLATE \"C\" AS uid FROM igseek_sync.igseek_cloud_docs "+
      "WHERE collection='profiles' AND doc_id=user_id AND user_id COLLATE \"C\">$1 ORDER BY uid LIMIT $2",[cursor,PAGE_LIMIT+1])).rows;
    const valid=rows.map(r=>r.uid).filter(validCreatorUid);
    return {uids:valid.slice(0,PAGE_LIMIT),nextCursor:rows.length>PAGE_LIMIT&&valid.length>=PAGE_LIMIT?valid[PAGE_LIMIT-1]:null};
  }
  if(isSupabaseRestConfigured()){
    const rows=await supabaseRestSelect<Record<string,unknown>>("igseek_cloud_docs",{select:"user_id,doc_id",collection:"eq.profiles",...(cursor?{user_id:"gt."+cursor}:{}),order:"user_id.asc",limit:String(100)});
    if(!rows)throw Error("Account registry unavailable");
    const uids=[...new Set(rows.filter(r=>r.user_id===r.doc_id&&validCreatorUid(r.user_id)).map(r=>r.user_id as string))].slice(0,PAGE_LIMIT);
    return {uids,nextCursor:uids.length===PAGE_LIMIT?uids[PAGE_LIMIT-1]:null};
  }
  if(isPostgresConfigured()){
    const rows=(await getPostgresPool().query("SELECT DISTINCT user_id COLLATE \"C\" AS uid FROM public.igseek_cloud_docs "+
      "WHERE collection='profiles' AND doc_id=user_id AND user_id COLLATE \"C\">$1 ORDER BY uid LIMIT $2",[cursor,PAGE_LIMIT+1])).rows;
    const valid=rows.map(r=>r.uid).filter(validCreatorUid);
    return {uids:valid.slice(0,PAGE_LIMIT),nextCursor:rows.length>PAGE_LIMIT&&valid.length>=PAGE_LIMIT?valid[PAGE_LIMIT-1]:null};
  }
  throw Error("Account registry unavailable");
}
function preferred(a:SubscriptionSummary,b:SubscriptionSummary):SubscriptionSummary{
  const rank=(p:SubscriptionSummary)=>p.status!=="active"?0:p.plan==="ultra"?2:p.plan==="pro"?1:0;
  if(rank(a)>rank(b))return a;
  if(rank(b)>rank(a))return b;
  if(rank(a)>0)return String(a.expiresAt)>=String(b.expiresAt)?a:b;
  return a.status==="expired"?a:b;
}
async function readAccount(owner:string,uid:string,db:Queryable=getOwnerPool()):Promise<Account>{
  if(!await registered(uid,db)&&uid!==owner)throw new OwnerAccessError(404,"account_not_found");
  const roleRow=await readManagedRole(uid,db),subRow=await readManagedSubscription(uid,db);
  const localRole=roleRow?{capabilities:roleRow.enabled?checkedCaps(roleRow.capabilities):[],
    consent:roleRow.enabled&&await readManagedConsent(uid,CREATOR_CONSENT_VERSION,db)}:await legacyRole(uid);
  const legacy=await legacySubscription(uid);
  let managed:SubscriptionSummary={...UNKNOWN,source:"none",status:"free"};
  if(subRow?.enabled&&subRow.proof){
    const checked=verifyManagedSubscriptionProof(subRow.proof,uid);
    if(!checked||checked.txnId!==OWNER_MANAGED_TXN_PREFIX+subRow.version)throw Error("Managed proof unavailable");
    managed=summary(checked,"owner");
  }
  // A legacy independently redeemed entitlement may still be active. Never
  // represent it as revoked simply because an owner-managed grant is removed.
  const subscription={...preferred(managed,legacy),managed:subRow?.enabled===true,
    legacy,ownerGrant:managed};
  const role=uid===owner?"owner":localRole.capabilities.length?"cofounder":"member";
  const revision=digest(JSON.stringify([uid,role,localRole,roleRow?.version||null,subRow?.version||null,subscription]));
  return {uid,role,capabilities:uid===owner?[]:localRole.capabilities,consentRequired:role==="cofounder"&&!localRole.consent,
    subscription,revision,canManage:uid!==owner};
}
function allowedChange(account:Account,change:Change):string|null {
  if(!account.canManage||account.role==="owner")return "owner_target_forbidden";
  if(change.type==="revoke_subscription"&&!account.subscription.managed)return "subscription_legacy_unmanaged";
  return null;
}
async function boundedBody(request:Request):Promise<Record<string,unknown>|null>{
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")||"")||
    Number(request.headers.get("content-length"))>MAX_BODY||!request.body)return null;
  const rd=request.body.getReader(), chunks:Uint8Array[]=[];let total=0;
  try{while(true){const {done,value}=await rd.read();if(done)break;total+=value.length;
    if(total>MAX_BODY){await rd.cancel().catch(()=>{});return null;}chunks.push(value);}
    const v=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks,total)));return isObj(v)?v:null;
  }catch{return null;}finally{rd.releaseLock();}
}
type Confirmation={v:1;actor:string;uid:string;change:Change;revision:string;actionId:string;expiresAt:string};
const actionKind=(c:Change)=>"access."+c.type;
const payloadOf=(c:Pick<Confirmation,"uid"|"change">)=>({uid:c.uid,change:c.change});
function confirmationSecret():string {
  const secret=(process.env.IGSEEK_OWNER_CONFIRM_SECRET||process.env.SUBSCRIPTION_SIGNING_SECRET||"").trim();
  if(Buffer.byteLength(secret)<32)throw Error("Owner confirmation signing unavailable");
  return secret;
}
const signature=(part:string)=>createHmac("sha256",confirmationSecret()).update("igseek-owner-access-v1:"+part).digest();
function issue(c:Confirmation):string{
  const data=Buffer.from(JSON.stringify(c),"utf8").toString("base64url");
  return data+"."+signature(data).toString("base64url");
}
function parse(token:unknown,actor:string):Confirmation|null{
  if(typeof token!=="string"||token.length>MAX_BODY||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token))return null;
  const [data,sig]=token.split("."),provided=Buffer.from(sig,"base64url"),expected=signature(data);
  if(provided.length!==expected.length||sig!==provided.toString("base64url")||!timingSafeEqual(provided,expected))return null;
  try{
    const b=Buffer.from(data,"base64url");
    if(b.toString("base64url")!==data)return null;
    const c=JSON.parse(b.toString("utf8")),change=normalizeChange(c?.change);
    if(!isObj(c)||!hasKeys(c,["v","actor","uid","change","revision","actionId","expiresAt"])||c.v!==1||c.actor!==actor||
      !validCreatorUid(c.uid)||!change||typeof c.revision!=="string"||!/^[a-f0-9]{64}$/.test(c.revision)||
      typeof c.actionId!=="string"||!/^[a-f0-9-]{36}$/i.test(c.actionId)||typeof c.expiresAt!=="string"||
      !Number.isFinite(Date.parse(c.expiresAt)))return null;
    return {v:1,actor,uid:c.uid,change,revision:c.revision,actionId:c.actionId,expiresAt:c.expiresAt};
  }catch{return null;}
}
function warning(s:Account,change:Change):string|undefined {
  if(change.type==="subscription"||change.type==="revoke_subscription")
    return "owner_subscription_independent_of_legacy";
  return undefined;
}
async function mutate(db:PoolClient,actor:string,c:Confirmation):Promise<Account>{
  // The foundation locks the active owner and commits the confirmation claim,
  // mutation and audit together in this same database transaction.
  const before=await readAccount(actor,c.uid,db);
  if(before.revision!==c.revision||allowedChange(before,c.change))throw conflict();
  const version=randomUUID();
  switch(c.change.type){
    case "grant":await writeManagedRole(db,c.uid,c.change.capabilities,version);break;
    case "revoke":await writeManagedRole(db,c.uid,[],version);break;
    case "subscription":{
      // Paid entitlement never relies on a client-supplied plan or raw profile.
      if(Buffer.byteLength((process.env.SUBSCRIPTION_SIGNING_SECRET||"").trim())<32)throw Error("Subscription signing unavailable");
      const now=Date.now(),payload={uid:c.uid,plan:c.change.plan,txnId:OWNER_MANAGED_TXN_PREFIX+version,
        startedAt:now,expiresAt:addSubscriptionTerm(now,c.change.durationDays),durationDays:c.change.durationDays};
      const proof=signSubscriptionProof(payload);
      if(!verifyManagedSubscriptionProof(proof,c.uid))throw Error("Subscription proof invalid");
      await writeManagedSubscription(db,c.uid,proof,version);break;
    }
    case "revoke_subscription":await writeManagedSubscription(db,c.uid,null,version);break;
  }
  const after=await readAccount(actor,c.uid,db);
  await db.query("INSERT INTO igseek_owner_management_v1.access_audit(action_id,actor_uid,target_uid,operation,change,before_revision,after_revision) "+
      "VALUES($1,$2,$3,$4,$5::jsonb,$6,$7)",[c.actionId,actor,c.uid,c.change.type,JSON.stringify(c.change),before.revision,after.revision]);
  return after;
}
export async function handleOwnerAccessManagement(request:Request):Promise<Response>{
  try{
    const actor=(await requireOwner(request)).uid;
    const url=new URL(request.url),uid=url.searchParams.get("uid");
    if(request.method==="GET"){
      if(uid!==null){
        if(!validCreatorUid(uid))return fail(400,"invalid_request");
        const account=await readAccount(actor,uid);
        const audit=(await getOwnerPool().query("SELECT operation,change,created_at AS \"createdAt\" "+
          "FROM igseek_owner_management_v1.access_audit WHERE target_uid=$1 ORDER BY created_at DESC,action_id DESC LIMIT 25",[uid])).rows;
        return ownerJson({ok:true,account,audit,source:"igseek_profile_registry",complete:false});
      }
      const cursor=url.searchParams.get("cursor")||"";
      if(cursor&&!validCreatorUid(cursor))return fail(400,"invalid_request");
      const page=await listAccounts(cursor),accounts:Account[]=[];
      // A deliberately small page bounds privileged lookups and avoids flooding either database.
      for(let i=0;i<page.uids.length;i+=3)accounts.push(...await Promise.all(page.uids.slice(i,i+3).map(u=>readAccount(actor,u))));
      return ownerJson({ok:true,accounts,nextCursor:page.nextCursor,source:"igseek_profile_registry",complete:false});
    }
    if(request.method!=="POST")return fail(405,"method_not_allowed");
    const b=await boundedBody(request);if(!b||b.section!=="access")return fail(400,"invalid_request");
    if(b.action==="preview"){
      if(!hasKeys(b,["section","action","uid","change"])||!validCreatorUid(b.uid))return fail(400,"invalid_request");
      const change=normalizeChange(b.change);if(!change)return fail(400,"invalid_request");
      if(b.uid===actor)return fail(403,"owner_target_forbidden");
      const account=await readAccount(actor,b.uid),denied=allowedChange(account,change);
      if(denied)return fail(409,denied);
      const review=await prepareOwnerAction(actor,{kind:actionKind(change),revision:account.revision,payload:{uid:b.uid,change}});
      const c:Confirmation={v:1,actor,uid:b.uid,change,revision:account.revision,actionId:review.actionId,expiresAt:review.expiresAt};
      return ownerJson({ok:true,account,change,actionId:c.actionId,confirmationToken:issue(c),expiresAt:c.expiresAt,warning:warning(account,change)});
    }
    if(b.action==="confirm"){
      if(!hasKeys(b,["section","action","confirmationToken"]))return fail(400,"invalid_request");
      const c=parse(b.confirmationToken,actor);if(!c)return fail(409,"confirmation_invalid");
      if(Date.parse(c.expiresAt)<=Date.now())return fail(409,"confirmation_expired");
      if(c.uid===actor)return fail(403,"owner_target_forbidden");
      const result=await runOwnerAction(actor,{actionId:c.actionId,kind:actionKind(c.change),revision:c.revision,payload:payloadOf(c)},db=>mutate(db,actor,c));
      if(result.state!=="succeeded")return fail(409,result.state==="in_progress"?"action_in_progress":result.state==="unconfirmed"?"action_unconfirmed":"conflict");
      return ownerJson({ok:true,actionId:c.actionId,account:result.result??await readAccount(actor,c.uid)});
    }
    return fail(400,"invalid_request");
  }catch(error){return ownerError(error);}
}
