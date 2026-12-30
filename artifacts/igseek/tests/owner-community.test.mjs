// Owner community route regression suite; strictly in-memory dependencies.
import {test,afterEach,beforeEach} from "node:test";
import assert from "node:assert/strict";
import {createOwnerCommunityHandler,CommunityError} from "../src/lib/owner-community-core.ts";
import {createOwnerNoticeParticipant} from "../src/lib/owner-notice-participant.ts";
import {createCreatorPollHandlers} from "../src/lib/creator-poll-handlers.ts";
import {parseCreatorPoll,PollError} from "../src/lib/creator-poll-contract.ts";
const actor="fixture-owner",decisionId="a".repeat(64),at="2026-12-30T12:00:00.000Z";
let fetchBefore,network;
beforeEach(()=>{fetchBefore=globalThis.fetch;network=0;globalThis.fetch=async()=>{network++;throw Error("external access forbidden");};});
afterEach(()=>{globalThis.fetch=fetchBefore;assert.equal(network,0);});
const metrics={registered:null,active:null,free:null,pro:13,ultra:7,modelUsage:null,errorRate:null,apiSpend:null,subscriptionSource:"verified_rest_entitlements",updatedAt:at};
const initialDecision={id:decisionId,text:"A deliberately submitted proposal",submittedAt:at,state:"pending",assignee:null,revision:0};
function fixture(){
 const prepared=new Map(),rows=[],audit=[];let read=0,expires=false,authorized=true,decision={...initialDecision},currentMetrics={...metrics};
 const deps={
  async authorize(r){const u=r.headers.get("authorization");if(!u)throw new CommunityError(401,"owner_auth_required");if(u!==actor||!authorized)throw new CommunityError(403,"owner_access_denied");return {uid:actor};},
  async metrics(){return currentMetrics;},
  async snapshot(uid){assert.equal(uid,actor);read++;return {broadcasts:structuredClone(rows),decisions:[structuredClone(decision)],polls:[],availability:{broadcasts:true,decisions:true,polls:false}};},
  validateNotice(text){const draft=parseCreatorPoll({action:"draft",delivery:"notice",kind:"text",title:text,options:[]});return draft.title;},
  async prepare(uid,input){assert.equal(uid,actor);const id=crypto.randomUUID();prepared.set(id,{...structuredClone(input),state:"prepared"});return {actionId:id,expiresAt:at,state:"prepared"};},
  async publish(uid,input){assert.equal(uid,actor);const old=prepared.get(input.actionId);
   if(!old||old.kind!==input.kind||old.revision!==input.revision||JSON.stringify(old.payload)!==JSON.stringify(input.payload))throw new CommunityError(409,"owner_confirmation_invalid");
   if(old.state==="succeeded")return {state:"succeeded",result:input.actionId};if(expires)throw new CommunityError(409,"owner_confirmation_expired");
   old.state="succeeded";rows.push({id:input.actionId,...input.payload,publishedAt:at,acknowledged:0});audit.push("publish");return {state:"succeeded",result:input.actionId};},
  async review(uid,input){assert.equal(uid,actor);if(input.id!==decision.id||input.revision!==decision.revision)throw new CommunityError(409,"owner_conflict");
   decision={...decision,state:input.state,assignee:input.assignee,revision:decision.revision+1};audit.push("decision");return structuredClone(decision);}
 };
 const handle=createOwnerCommunityHandler(deps);
 async function send(body,who=actor){
  const r=await handle(new Request("https://fixture.invalid/api/owner?section=community",{method:body?"POST":"GET",headers:{...(who?{authorization:who}:{}),...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})}));
  assert.match(r.headers.get("cache-control"),/no-store/);
  return {status:r.status,...await r.json()};
 }
 return {send,rows,prepared,audit,deps,setExpires:()=>expires=true,revoke:()=>authorized=false,getRead:()=>read,setMetrics:x=>currentMetrics=x};
}
test("owner entry point denies unauthenticated, normal and cofounder identities before any data access",async()=>{
 const f=fixture();
 for(const [who,status] of [["",401],["member",403],["cofounder",403]]){
  assert.equal((await f.send(undefined,who)).status,status);
  assert.equal((await f.send({action:"previewBroadcast",audience:"all",text:"Fixture"},who)).status,status);
  assert.equal((await f.send({action:"reviewDecision",id:decisionId,revision:0,state:"accepted",assignee:null,confirm:true},who)).status,status);
 }
 assert.equal(f.getRead(),0);assert.equal(f.prepared.size,0);assert.equal(f.rows.length,0);assert.deepEqual(f.audit,[]);
});
test("real verified counts retained; missing analytics remain null and source failures do not invent zero",async()=>{
 const f=fixture(),r=await f.send();
 assert.deepEqual(r.metrics,metrics);assert.equal(r.availability.polls,false);
 f.setMetrics({...metrics,pro:-1,ultra:Infinity,apiSpend:123,modelUsage:{x:1},errorRate:50,registered:undefined});
 const bad=await f.send();for(const k of ["registered","pro","ultra","apiSpend","modelUsage","errorRate"])assert.equal(bad.metrics[k],null);
 f.deps.metrics=async()=>{throw Error("secret infrastructure error");};
 const missing=await f.send();assert.equal(missing.metrics.subscriptionSource,"unavailable");assert.equal(missing.metrics.pro,null);
 assert.ok(!JSON.stringify(missing).includes("secret infrastructure error"));
});
function confirm(p,extra={}){return {action:"confirmBroadcast",actionId:p.actionId,revision:p.revision,audience:p.audience,text:p.text,count:p.count,confirm:true,...extra};}
test("segmented preview never delivers; immutable exact audience, text, count and explicit confirmation are required",async()=>{
 const f=fixture();
 for(const [segment,count] of [["all",null],["free",null],["pro",13],["ultra",7]]){
  const r=await f.send({action:"previewBroadcast",audience:segment,text:"Exact announcement"});
  assert.equal(r.status,200);assert.equal(r.preview.audience,segment);assert.equal(r.preview.count,count);assert.match(r.preview.countNote,/sign/i);
  assert.equal(f.rows.length,0);
 }
 const p=(await f.send({action:"previewBroadcast",audience:"ultra",text:"New release"})).preview;
 for(const altered of [{confirm:false},{audience:"all"},{text:"Changed"},{count:9},{revision:"fake"},{recipient:"another"}]){
  assert.ok([400,409].includes((await f.send(confirm(p,altered))).status));assert.equal(f.rows.length,0);
 }
 const success=await f.send(confirm(p));assert.equal(success.state,"succeeded");assert.equal(success.broadcastId,p.actionId);
 assert.equal(f.rows.length,1);assert.deepEqual(f.rows[0],{id:p.actionId,audience:"ultra",text:"New release",count:7,publishedAt:at,acknowledged:0});
 assert.equal((await f.send(confirm(p))).state,"succeeded");assert.equal(f.rows.length,1);assert.deepEqual(f.audit,["publish"]);
});
test("expired confirmation and malformed notice reject; decision review requires current source revision and exact scoped assignment",async()=>{
 const f=fixture(),p=(await f.send({action:"previewBroadcast",audience:"all",text:"A notice"})).preview;f.setExpires();
 assert.equal((await f.send(confirm(p))).status,409);assert.equal(f.rows.length,0);
 for(const body of [
  {action:"previewBroadcast",audience:"random",text:"x"},
  {action:"previewBroadcast",audience:"all",text:"Enter your password"},
  {action:"previewBroadcast",audience:"all",text:"x".repeat(281)},
  {action:"previewBroadcast",audience:"all",text:"x",count:1},
 ])assert.equal((await f.send(body)).status,400);
 const assign={action:"reviewDecision",id:decisionId,revision:0,state:"assigned",assignee:"submitter",confirm:true};
 for(const body of [{...assign,confirm:false},{...assign,assignee:"arbitrary-id"},{...assign,ownerId:"other"}])assert.equal((await f.send(body)).status,400);
 const assigned=await f.send(assign);assert.equal(assigned.decision.state,"assigned");assert.equal(assigned.decision.assignee,"submitter");assert.equal(assigned.decision.revision,1);
 assert.equal((await f.send(assign)).status,409);
 const rejected=await f.send({...assign,state:"rejected",assignee:null,revision:1});assert.equal(rejected.decision.revision,2);assert.equal(rejected.decision.state,"rejected");
 assert.deepEqual(f.audit,["decision","decision"]);
});
const IDs={all:"aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",free:"bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb",pro:"cccccccc-1111-4111-8111-cccccccccccc",ultra:"dddddddd-1111-4111-8111-dddddddddddd"};
function loginFixture(){
 let enabled=true,plan="free",failed=false,ordinary=null;const acks=new Set(),calls=[],ordinaryWrites=[];
 const users={id:"login-fixture",isJwt:true,token:"fixture",signInProvider:"password",client:null};
 const notice=(segment)=>({id:IDs[segment],title:segment+" notice",kind:"text",options:[],delivery:"notice"});
 const notices=createOwnerNoticeParticipant({
  enabled:()=>enabled,tier:async user=>{assert.equal(user.id,users.id);if(failed)throw Error();return plan;},
  unseen:async(uid,tier)=>{calls.push({uid,tier});for(const segment of ["all","free","pro","ultra"]){if((segment==="all"||segment===tier)&&!acks.has(uid+":"+IDs[segment]))return notice(segment);}return null;},
  audience:async id=>Object.keys(IDs).find(x=>IDs[x]===id)??null,
  acknowledge:async(uid,id,tier)=>{const segment=Object.keys(IDs).find(x=>IDs[x]===id);assert.ok(segment==="all"||segment===tier);const key=uid+":"+id,alreadyHandled=acks.has(key);acks.add(key);return {submitted:"ack",alreadyHandled};},
 });
 const handlers=createCreatorPollHandlers({
  authorize:async()=>{throw new PollError(403,"creator_access_denied","Unavailable");},
  participant:async r=>{if(r.headers.get("authorization")!=="Bearer fixture")throw new PollError(401,"authentication_required","Unavailable");return users;},
  store:{unseen:async()=>ordinary,submit:async(uid,input)=>{ordinaryWrites.push({uid,input});return {submitted:"vote",alreadyHandled:false};}},
  stats:async()=>{throw Error();},notices,
 });
 async function send(body,auth="Bearer fixture"){const r=await handlers.participant(new Request("https://fixture.invalid/api/polls",{method:body?"POST":"GET",headers:{authorization:auth,...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})}));return {status:r.status,...await r.json()};}
 return {send,calls,acks,ordinaryWrites,setPlan:x=>plan=x,setFailed:x=>failed=x,setEnabled:x=>enabled=x,setOrdinary:x=>ordinary=x};
}
test("existing /api/polls login path displays one eligible notice, acknowledges idempotently and denies other tiers",async()=>{
 const f=loginFixture();f.setPlan("pro");
 const unauth=await f.send(undefined,"");assert.equal(unauth.status,401);assert.equal(f.calls.length,0);
 assert.equal((await f.send()).poll.id,IDs.all);
 assert.equal((await f.send({id:IDs.all,action:"ack"})).alreadyHandled,false);
 assert.equal((await f.send({id:IDs.all,action:"ack"})).alreadyHandled,true);
 assert.equal((await f.send()).poll.id,IDs.pro);
 assert.equal((await f.send({id:IDs.ultra,action:"ack"})).status,404);
 assert.equal((await f.send({id:IDs.pro,action:"vote",choice:0})).status,404);
 assert.equal((await f.send({id:IDs.pro,action:"ack",tier:"ultra"})).status,400);
 assert.equal((await f.send({id:IDs.pro,action:"ack"})).submitted,"ack");
 assert.equal((await f.send()).poll,null);
 assert.deepEqual(f.ordinaryWrites,[]);
 f.setPlan("ultra");
 assert.equal((await f.send()).poll.id,IDs.ultra);
 f.setFailed(true);
 assert.equal((await f.send()).poll,null,"unknown entitlement only eligible for all");
 f.setFailed(false);f.setPlan("free");
 assert.equal((await f.send()).poll.id,IDs.free);
});
test("owner-disabled subsystem and ordinary cofounder poll flow remain separate",async()=>{
 const f=loginFixture(),old="eeeeeeee-1111-4111-8111-eeeeeeeeeeee";
 f.setOrdinary({id:old,title:"Ordinary",kind:"choice",options:["A","B"]});
 assert.equal((await f.send()).poll.id,old);assert.equal(f.calls.length,0);
 assert.equal((await f.send({id:old,action:"vote",choice:0})).submitted,"vote");assert.equal(f.ordinaryWrites.length,1);
 f.setOrdinary(null);f.setEnabled(false);assert.equal((await f.send()).poll,null);assert.equal(f.calls.length,0);
});
