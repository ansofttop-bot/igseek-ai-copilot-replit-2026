import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {randomUUID} from "node:crypto";
import {fileURLToPath} from "node:url";
const {build}=await import(process.env.IGSEEK_TEST_ESBUILD||"../../api-server/node_modules/esbuild/lib/main.js");
const root=fileURLToPath(new URL("../",import.meta.url));
test("owner access endpoint binds identity and snapshot, atomically grants/revokes only managed rights",async t=>{
  const owner="fixture-owner",uid="fixture-recipient",legacyUid="fixture-legacy",profiles=[legacyUid,owner,uid].sort();
  const old=process.env.SUBSCRIPTION_SIGNING_SECRET;process.env.SUBSCRIPTION_SIGNING_SECRET="offline-fixture-signing-secret-not-for-production";
  t.after(()=>{if(old===undefined)delete process.env.SUBSCRIPTION_SIGNING_SECRET;else process.env.SUBSCRIPTION_SIGNING_SECRET=old;});
  let roles=new Map(),subs=new Map(),actions=new Map(),consents=new Set(),audit=[],enabled=true,legacyProof=null;
  const queries=[];
  const db={async query(sql,params=[]){
    queries.push(sql);sql=sql.replace(/\s+/g," ").trim();
    const [u,a,b,c,d,e,g]=params;
    const rows=r=>({rows:r,rowCount:r.length});
    if(sql.includes("to_regclass("))return rows([{ready:true}]);
    if(sql.includes("SELECT DISTINCT user_id"))return rows(profiles.filter(x=>x>u).slice(0,a).map(uid=>({uid})));
    if(sql.includes("FROM igseek_sync.igseek_cloud_docs"))return rows(profiles.includes(u)?[{}]:[]);
    if(sql.includes("SELECT user_id,enabled,capabilities"))return rows(roles.has(u)?[roles.get(u)]:[]);
    if(sql.includes("SELECT user_id,enabled,proof"))return rows(subs.has(u)?[subs.get(u)]:[]);
    if(sql.includes("SELECT 1 FROM igseek_owner_management_v1.role_consents"))return rows(consents.has(u)&&roles.get(u)?.enabled?[{}]:[]);
    if(sql.startsWith("INSERT INTO igseek_owner_management_v1.role_consents")){
      if(roles.get(u)?.enabled)consents.add(u);return rows([]);
    }
    if(sql.startsWith("INSERT INTO igseek_owner_management_v1.role_overrides")){
      roles.set(u,{user_id:u,enabled:a,capabilities:b,version:c});return rows([{version:c}]);
    }
    if(sql.startsWith("INSERT INTO igseek_owner_management_v1.subscriptions")){
      subs.set(u,{user_id:u,enabled:a,proof:b,version:c});return rows([{version:c}]);
    }
    if(sql.startsWith("INSERT INTO igseek_owner_management_v1.access_audit")){
      audit.push({action:u,actor:a,target:b,operation:c,change:JSON.parse(d),before:e,after:g});return rows([]);
    }
    if(sql.startsWith("SELECT operation,change,created_at"))return rows(audit.filter(x=>x.target===u).map(x=>({operation:x.operation,change:x.change})));
    throw Error("Unexpected fixture SQL");
  }};
  const err=(status,code)=>Object.assign(Error(code),{status,code});
  const fixture={
    db,
    getActiveOwnerUid:async()=>enabled?owner:null,
    ownerSubsystemEnabled:()=>enabled,
    requireOwner:async req=>{
      let h=req.headers.get("authorization");
      if(!h)throw err(401,"authentication_required");
      if(h!=="Bearer owner")throw err(403,"owner_required");
      return {uid:owner,ownerId:owner,user:{id:owner}};
    },
    prepareOwnerAction:async(actor,{kind,revision,payload})=>{
      const actionId=randomUUID(),expiresAt=new Date(Date.now()+300000).toISOString();
      actions.set(actionId,{actor,kind,revision,payload,state:"prepared",expiresAt});
      return {actionId,expiresAt,state:"prepared"};
    },
    runOwnerAction:async(actor,{actionId,kind,revision,payload},work)=>{
      const x=actions.get(actionId);assert(x);assert.equal(x.actor,actor);assert.equal(kind,x.kind);assert.equal(revision,x.revision);assert.deepEqual(payload,x.payload);
      if(x.state==="succeeded")return {state:"succeeded"};
      if(x.state!=="prepared")return {state:"in_progress"};
      x.state="in_progress";
      try{let result=await work(db);x.state="succeeded";return {state:"succeeded",result};}catch(e){x.state="rejected";throw e;}
    },
    rest:async(table,params)=>{
      const u=params.user_id?.slice(3);
      if(table==="igseek_creator_grants")return [];
      if(table==="igseek_creator_consents")return [];
      if(table==="igseek_cloud_docs")return profiles.includes(u)?[{user_id:u,doc_id:u}]:[];
      if(table==="igseek_user_subscriptions")return legacyProof&&u===legacyUid?[{user_id:u,proof:legacyProof}]:[];
      throw Error("Unexpected fixture REST call");
    }
  };
  globalThis.__ownerAccessFixture=fixture;t.after(()=>delete globalThis.__ownerAccessFixture);
  const modules={
    "owner-access":`const f=globalThis.__ownerAccessFixture;export const requireOwner=f.requireOwner;export const ownerJson=(body,status=200)=>Response.json(body,{status});export class OwnerAccessError extends Error{constructor(status,code){super(code);this.status=status;this.code=code;}}export const ownerError=e=>ownerJson({ok:false,code:e.code||"unavailable",error:e.code||"unavailable"},e.status||503);`,
    "owner-store":`const f=globalThis.__ownerAccessFixture;export const getOwnerPool=()=>f.db;export const getActiveOwnerUid=f.getActiveOwnerUid;export const ownerSubsystemEnabled=f.ownerSubsystemEnabled;export const prepareOwnerAction=f.prepareOwnerAction;export const runOwnerAction=f.runOwnerAction;`,
    "supabase-rest":`const f=globalThis.__ownerAccessFixture;export const isSupabaseRestConfigured=()=>true;export const supabaseRestSelect=f.rest;export const supabaseRestUpsert=async()=>{throw Error("unexpected write")};export const supabaseRestInsertAtomic=async()=>{throw Error("unexpected write")};export const getSupabaseRestConfig=()=>null;`,
    "memory-server":`export const getUserFromToken=async()=>null;export const encodeFields=()=>({});export const fromFirestoreValue=x=>x;export const toFirestoreValue=x=>x;`,
    "postgres":`export const isPostgresConfigured=()=>false;export const getPostgresPool=()=>{throw Error("wrong DB")};`
  };
  const bundle=await build({stdin:{contents:`export {handleOwnerAccessManagement} from "./src/lib/owner-management";export {verifySubscriptionProof,verifyManagedSubscriptionProof,signSubscriptionProof,resolveEffectiveUserTier} from "./src/lib/subscription-server";export {creatorAccessForUser} from "./src/lib/creator-access";`,resolveDir:root},
    platform:"node",bundle:true,format:"cjs",write:false,logLevel:"error",plugins:[{name:"offline-owner-fixture",setup(b){
      b.onResolve({filter:/(?:owner-access|owner-store|supabase-rest|memory-server|postgres)$/},a=>{
        const key=a.path.split("/").pop();return key in modules?{path:key,namespace:"fixture"}:undefined;
      });
      b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:modules[a.path]}));
    }}]});
  const box={exports:{}};new Function("module","exports","require",bundle.outputFiles[0].text)(box,box.exports,createRequire(import.meta.url));
  const {handleOwnerAccessManagement,verifySubscriptionProof,verifyManagedSubscriptionProof,signSubscriptionProof,creatorAccessForUser}=box.exports;
  legacyProof=signSubscriptionProof({uid:legacyUid,plan:"pro",txnId:"legacy-fixture",startedAt:Date.now()-1000,expiresAt:Date.now()+86400000,durationDays:1});
  const req=async(method,body,auth="owner",query="")=>{
    const r=await handleOwnerAccessManagement(new Request("https://fixture.invalid/api/owner?section=access"+query,{method,headers:{"content-type":"application/json",...(auth?{authorization:"Bearer "+auth}:{})},...(body?{body:JSON.stringify(body)}:{})}));
    return {status:r.status,...await r.json()};
  };
  const preview=(target,change)=>req("POST",{section:"access",action:"preview",uid:target,change});
  const confirm=confirmationToken=>req("POST",{section:"access",action:"confirm",confirmationToken});
  assert.equal((await req("GET",null,null)).status,401);
  assert.equal((await req("GET",null,"member")).status,403);
  assert.equal(queries.length,0);
  let page=await req("GET");assert.equal(page.status,200);assert.deepEqual(page.accounts.map(x=>x.uid),profiles);assert.equal(page.complete,false);
  assert(!JSON.stringify(page).includes(legacyProof));
  assert.equal((await req("GET",null,"owner","&uid=no-such-uid")).status,404);
  assert.equal((await preview(owner,{type:"grant",capabilities:["creator:stats"]})).status,403);
  assert.equal((await preview(uid,{type:"grant",capabilities:["owner"]})).status,400);
  const grant={type:"grant",capabilities:["creator:dashboard","creator:ideas"]};
  let p=await preview(uid,grant);assert.equal(p.status,200);assert.equal(p.account.uid,uid);assert.equal(roles.size,0);
  assert.equal((await confirm(p.confirmationToken+"A")).status,409);
  let r=await confirm(p.confirmationToken);assert.equal(r.status,200);assert.equal(r.account.role,"cofounder");assert.equal(r.account.consentRequired,true);
  assert.equal((await confirm(p.confirmationToken)).status,200);assert.equal(audit.length,1);
  // Real creator access denies managed grant until the recipient gives consent.
  const rec={id:uid,isJwt:true,signInProvider:"password",token:"fixture",client:null};
  assert.equal((await creatorAccessForUser(rec)).role,"member");
  consents.add(uid);assert.deepEqual((await creatorAccessForUser(rec)).capabilities,grant.capabilities);
  const stale=await preview(uid,{type:"grant",capabilities:["creator:stats"]});
  const revoke=await preview(uid,{type:"revoke"});
  assert.equal((await confirm(revoke.confirmationToken)).account.role,"member");
  assert.equal((await confirm(stale.confirmationToken)).status,409);
  assert.equal((await creatorAccessForUser(rec)).role,"member");
  const add=await preview(legacyUid,{type:"subscription",plan:"ultra",durationDays:36500});
  r=await confirm(add.confirmationToken);assert.equal(r.status,200);assert.equal(r.account.subscription.plan,"ultra");assert.equal(r.account.subscription.durationDays,36500);
  const ownerProof=subs.get(legacyUid).proof;
  assert.equal(verifySubscriptionProof(ownerProof,legacyUid),null);
  assert.equal(verifyManagedSubscriptionProof(ownerProof,uid),null);
  assert.equal(verifyManagedSubscriptionProof(ownerProof,legacyUid).durationDays,36500);
  assert(!JSON.stringify(r).includes(ownerProof));
  // Existing signed paid proof remains effective independently of a manager grant.
  const oldUser={...rec,id:legacyUid};
  const tier=await box.exports.resolveEffectiveUserTier(oldUser,legacyProof,{readOnly:true});
  assert.equal(tier.tier,"ultra");
  const remove=await preview(legacyUid,{type:"revoke_subscription"});
  r=await confirm(remove.confirmationToken);assert.equal(r.status,200);
  assert.equal(r.account.subscription.plan,"pro");assert.equal(r.account.subscription.managed,false);
  assert.equal((await box.exports.resolveEffectiveUserTier(oldUser,legacyProof,{readOnly:true})).tier,"pro");
  assert.equal((await preview(legacyUid,{type:"revoke_subscription"})).status,409);
  assert.equal(verifySubscriptionProof(legacyProof,legacyUid).plan,"pro");
  // No old managed token can be reintroduced as a generic signed header.
  assert.equal(verifySubscriptionProof(ownerProof,legacyUid),null);
});
