// Load the exact production community endpoint with only infrastructure
// imports replaced by an in-memory SQL/owner-auth fixture. No connection is
// established; all operations use server-only arguments and fake records.
import {test,afterEach,beforeEach} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {stripTypeScriptTypes} from "node:module";
import * as core from "../src/lib/owner-community-core.ts";
import * as poll from "../src/lib/creator-poll-contract.ts";
const asURL=(s)=>"data:text/javascript;base64,"+Buffer.from(s).toString("base64");
let source=await readFile(new URL("../src/lib/owner-community.ts",import.meta.url),"utf8");
const fixtureKey="__ownerCommunityFixture";
const stubs={
 "owner-access":"export const requireOwner=(...a)=>globalThis."+fixtureKey+".requireOwner(...a)",
 "owner-store":["getOwnerPool","withOwnerTransaction","prepareOwnerAction","runOwnerAction","ownerAuditInTransaction"].map(name=>"export const "+name+"=(...a)=>globalThis."+fixtureKey+"."+name+"(...a)").join(";"),
 "creator-storage":"export const getCreatorPool=()=>globalThis."+fixtureKey+".creatorPool()",
 "creator-stats":"export const collectCreatorStats=()=>globalThis."+fixtureKey+".stats()",
 "creator-poll-contract":["aggregateClosed","parseCreatorPoll","voteKeyTag"].map(name=>"export const "+name+"=(...a)=>globalThis.__ownerCommunityPoll."+name+"(...a)").join(";"),
 "creator-telegram-core":"export const telegramConfig=(...a)=>globalThis."+fixtureKey+".telegramConfig(...a)",
 "owner-community-core":"export const createOwnerCommunityHandler=globalThis.__ownerCommunityCore.createOwnerCommunityHandler;export const CommunityError=globalThis.__ownerCommunityCore.CommunityError;",
};
for(const [dep,stub] of Object.entries(stubs)){const needle='"./'+dep+'"';assert.ok(source.includes(needle));source=source.replace(needle,JSON.stringify(asURL(stub)));}
globalThis.__ownerCommunityCore=core;globalThis.__ownerCommunityPoll=poll;
const {handleOwnerCommunity}=await import(asURL(stripTypeScriptTypes(source,{mode:"transform"})));

const actor="owner-fixture",other="cofounder-fixture";
const draftId="8e21bd56-47b6-4593-af6b-ec3cf1647397";
const pollId="6cc4675d-76a8-4590-9f35-485b84a74f5a";
const pollLive="aa04675d-76a8-4590-9f35-485b84a74f5a";
const time=new Date("2026-12-30T12:00Z");
const hash=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const id=hash([other,draftId]);
const cfg={destinationType:"private",destinationId:"999999999",destinationLabel:"Fake owner recipient",botToken:"1234567:fake",secret:"not-real"};
const target=hash([cfg.destinationType,cfg.destinationId,cfg.destinationLabel,"1234567"]);
let savedFetch,oldSecret,network;
beforeEach(()=>{savedFetch=globalThis.fetch;oldSecret=process.env.IGSEEK_POLL_VOTER_SECRET;process.env.IGSEEK_POLL_VOTER_SECRET="isolated-owner-fixture-key-only-not-production";network=0;globalThis.fetch=async()=>{network++;throw Error("non-fixture network forbidden");};});
afterEach(()=>{globalThis.fetch=savedFetch;if(oldSecret===undefined)delete process.env.IGSEEK_POLL_VOTER_SECRET;else process.env.IGSEEK_POLL_VOTER_SECRET=oldSecret;delete globalThis[fixtureKey];assert.equal(network,0);});
function setup(){
 const samePool={},foreignPool={},statements=[],notices=new Map(),reviews=new Map(),actions=new Map(),audit=[];
 let foreign=false,telegramAvailable=true,valid=true;
 const results=(rows)=>({rows,rowCount:rows.length});
 const client={
  async query(sql,args=[]){
   statements.push({sql,args:structuredClone(args)});
   assert.ok(!sql.includes(".threads"),"private thread storage must never be read");
   if(sql.startsWith("SELECT d.owner_id")){
    assert.match(sql,/d\.kind='idea'/);assert.match(sql,/p\.state='sent'/);assert.match(sql,/p\.message_id>0/);assert.match(sql,/p\.destination_hash=\$1/);assert.match(sql,/LIMIT 100/);
    assert.deepEqual(args,[target,actor]);
    return results([{source_owner:other,draft_id:draftId,text:"A verified delivered proposal",published_at:time.toISOString()}]);
   }
   if(sql.startsWith("SELECT source_id"))return results(args[1].flatMap(x=>reviews.has(x)?[reviews.get(x)]:[]));
   if(sql.startsWith("INSERT INTO igseek_owner_community_v1.decisions")){
    const [uid,source_id,state,assignee]=args;assert.equal(uid,actor);assert.equal(source_id,id);
    if(reviews.has(source_id))return results([]);const r={source_id,state,assignee,revision:1};reviews.set(source_id,r);return results([r]);
   }
   if(sql.startsWith("UPDATE igseek_owner_community_v1.decisions")){
    const [uid,source_id,state,assignee,revision]=args;assert.equal(uid,actor);
    const old=reviews.get(source_id);if(!old||old.revision!==revision)return results([]);
    const r={source_id,state,assignee,revision:revision+1};reviews.set(source_id,r);return results([r]);
   }
   if(sql.includes("FROM igseek_creator.polls")){
    assert.match(sql,/status IN \('published','closed'\)/);assert.match(sql,/delivery<>'notice'/);assert.match(sql,/LIMIT 25/);
    const base={title:"Published poll",kind:"choice",options:["A","B"],delivery:"optional",created_at:time,published_at:time};
    return results([{id:pollId,...base,status:"closed",closed_at:time},{id:pollLive,...base,status:"published",closed_at:null}]);
   }
   if(sql.includes("FROM igseek_creator.poll_responses")){
    assert.match(sql,/GROUP BY poll_id,disposition,bucket/);assert.ok(!sql.includes("voter_digest"));assert.deepEqual(args,[[pollId]]);
    return results([{poll_id:pollId,disposition:"vote",bucket:0,count:5},{poll_id:pollId,disposition:"vote",bucket:1,count:5}]);
   }
   if(sql.startsWith("SELECT n.id")){
    assert.deepEqual(args,[actor]);return results([...notices.values()].map(n=>({...n,published_at:time,acknowledged:"0"})));
   }
   if(sql.startsWith("SELECT count(*)"))return results([{count:String(notices.size)}]);
   if(sql.startsWith("INSERT INTO igseek_owner_community_v1.notices")){
    const [id,owner_uid,text,audience,audience_count,tag]=args;assert.equal(owner_uid,actor);assert.match(tag,/^[a-f0-9]{64}$/);assert.ok(!notices.has(id));
    notices.set(id,{id,text,audience,audience_count:audience_count===null?null:String(audience_count)});return results([{id}]);
   }
   if(sql.startsWith("SELECT id,text,audience,audience_count")){
    assert.equal(args[1],actor);const n=notices.get(args[0]);return results(n?[n]:[]);
   }
   assert.fail("Unexpected SQL "+sql);
  }
 };
 globalThis[fixtureKey]={
  async requireOwner(request){if(!valid||request.headers.get("authorization")!==actor)throw new core.CommunityError(403,"owner_access_denied");return {uid:actor};},
  getOwnerPool:()=>samePool,creatorPool:()=>foreign?foreignPool:samePool,
  async withOwnerTransaction(uid,work){assert.equal(uid,actor);assert.ok(valid);return work(client);},
  async ownerAuditInTransaction(c,uid,value){assert.equal(c,client);assert.equal(uid,actor);audit.push(value);},
  async prepareOwnerAction(uid,input){assert.equal(uid,actor);const actionId=crypto.randomUUID();actions.set(actionId,{...structuredClone(input),state:"prepared"});return {actionId,state:"prepared",expiresAt:time.toISOString()};},
  async runOwnerAction(uid,input,work){assert.equal(uid,actor);const old=actions.get(input.actionId);if(!old||old.revision!==input.revision||old.kind!==input.kind||JSON.stringify(old.payload)!==JSON.stringify(input.payload))throw new core.CommunityError(409,"owner_confirmation_invalid");if(old.state==="succeeded")return {state:"succeeded"};const result=await work(client);old.state="succeeded";return {state:"succeeded",result};},
  stats:()=>({totalUsers:{available:false,value:null},activeUsers:{available:false,value:null},subscriptions:{available:true,source:"verified_pg_entitlements",pro:11,ultra:4},updatedAt:time.toISOString()}),
  telegramConfig:kind=>{assert.equal(kind,"idea");return telegramAvailable?cfg:undefined;},
 };
 async function call(body,auth=actor){const r=await handleOwnerCommunity(new Request("https://fixture.invalid/api/owner?section=community",{method:body?"POST":"GET",headers:{authorization:auth,...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})}));return {status:r.status,...await r.json()};}
 return {call,notices,reviews,actions,audit,statements,setForeign:x=>foreign=x,setTelegram:x=>telegramAvailable=x,revoke:()=>valid=false};
}
test("owner production endpoint reads only delivered-to-owner ideas, published polls, aggregate results and verified entitlement metrics",async()=>{
 const f=setup(),r=await f.call();
 assert.equal(r.status,200);assert.equal(r.metrics.ultra,4);assert.equal(r.metrics.registered,null);assert.equal(r.metrics.apiSpend,null);
 assert.deepEqual(r.decisions,[{id,text:"A verified delivered proposal",submittedAt:time.toISOString(),state:"pending",assignee:null,revision:0}]);
 assert.equal(r.polls[0].result.voted,10);assert.equal(r.polls[1].result,null);
 assert.ok(!JSON.stringify(r).includes(other));assert.ok(!JSON.stringify(r).includes(cfg.destinationId));
 const action={action:"reviewDecision",id,revision:0,state:"assigned",assignee:"submitter",confirm:true};
 const reviewed=await f.call(action);assert.equal(reviewed.decision.revision,1);assert.equal(reviewed.decision.state,"assigned");assert.equal(f.audit.length,1);
 assert.equal((await f.call(action)).status,409);assert.equal(f.audit.length,1);
 assert.equal((await f.call()).decisions[0].assignee,"submitter");
 f.setTelegram(false);const missing=await f.call();assert.equal(missing.availability.decisions,false);assert.deepEqual(missing.decisions,[]);
});
test("owner production broadcast confirmation inserts only one immutable local login notice and verifies durable receipt on replay",async()=>{
 const f=setup();
 const p=(await f.call({action:"previewBroadcast",audience:"ultra",text:"A new login notice"})).preview;
 assert.equal(p.count,4);assert.equal(f.notices.size,0);
 const b={action:"confirmBroadcast",actionId:p.actionId,revision:p.revision,audience:p.audience,text:p.text,count:p.count,confirm:true};
 assert.equal((await f.call({...b,audience:"all"})).status,409);assert.equal(f.notices.size,0);
 const first=await f.call(b);assert.equal(first.state,"succeeded");assert.equal(first.broadcastId,p.actionId);
 assert.equal((await f.call(b)).state,"succeeded");assert.equal(f.notices.size,1);
 assert.deepEqual((await f.call()).broadcasts[0],{id:p.actionId,text:p.text,audience:"ultra",count:4,publishedAt:time.toISOString(),acknowledged:0});
 f.notices.delete(p.actionId);assert.equal((await f.call(b)).state,"unconfirmed","action flag alone is not receipt");
 f.setForeign(true);const unavailable=await f.call();assert.equal(unavailable.availability.decisions,false);assert.equal(unavailable.availability.polls,false);assert.equal(unavailable.availability.broadcasts,true);
 const reads=f.statements.length;assert.equal((await f.call(undefined,"cofounder-fixture")).status,403);assert.equal(f.statements.length,reads);
});
