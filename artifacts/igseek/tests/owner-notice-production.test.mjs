// Production login notice storage exercised through the existing /api/polls
// participant entry point. Fake SQL, fake entitlement resolver, no real DB.
import {test,afterEach,beforeEach} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {stripTypeScriptTypes} from "node:module";
import * as contract from "../src/lib/creator-poll-contract.ts";
import {createOwnerNoticeParticipant} from "../src/lib/owner-notice-participant.ts";
import {createCreatorPollHandlers} from "../src/lib/creator-poll-handlers.ts";
let src=await readFile(new URL("../src/lib/owner-community-notices.ts",import.meta.url),"utf8");
const id="__ownerNoticeStorageFixture";
const asURL=(s)=>"data:text/javascript;base64,"+Buffer.from(s).toString("base64");
const stubs={
 "owner-store":"export const getOwnerPool=()=>globalThis."+id+".pool;export const ownerSubsystemEnabled=()=>globalThis."+id+".enabled()",
 "subscription-server":"export const resolveEffectiveUserTier=(...a)=>globalThis."+id+".resolveTier(...a)",
 "creator-poll-contract":"export const PollError=globalThis.__noticeContract.PollError;export const voteKeyTag=globalThis.__noticeContract.voteKeyTag;export const voterDigest=globalThis.__noticeContract.voterDigest;",
 "owner-notice-participant":"export const createOwnerNoticeParticipant=globalThis.__noticeFactory;",
};
for(const [dep,s] of Object.entries(stubs)){const needle='"./'+dep+'"';assert.ok(src.includes(needle));src=src.replace(needle,JSON.stringify(asURL(s)));}
globalThis.__noticeContract=contract;globalThis.__noticeFactory=createOwnerNoticeParticipant;
const {ownerNoticeParticipant}=await import(asURL(stripTypeScriptTypes(src,{mode:"transform"})));
const user={id:"authenticated-fixture-uid",token:"fixture",isJwt:true,signInProvider:"password",client:null};
const secret="isolated-owner-ack-fixture-secret-only";
const ids={all:"aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",pro:"bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb",ultra:"cccccccc-1111-4111-8111-cccccccccccc",free:"dddddddd-1111-4111-8111-dddddddddddd"};
let env,oldFetch,network;
beforeEach(()=>{env=process.env.IGSEEK_POLL_VOTER_SECRET;process.env.IGSEEK_POLL_VOTER_SECRET=secret;oldFetch=globalThis.fetch;network=0;globalThis.fetch=async()=>{network++;throw Error("network forbidden");};});
afterEach(()=>{globalThis.fetch=oldFetch;if(env===undefined)delete process.env.IGSEEK_POLL_VOTER_SECRET;else process.env.IGSEEK_POLL_VOTER_SECRET=env;delete globalThis[id];assert.equal(network,0);});
function setup(){
 let enabled=true,tier="pro",fail=false;
 const queryLog=[],acks=new Set(),rows=Object.entries(ids).map(([audience,id])=>({id,audience,text:audience+" fixture",voter_key_tag:contract.voteKeyTag(secret)}));
 const answers=rows=>({rows,rowCount:rows.length});
 const client={
  async query(sql,args=[]){
   queryLog.push({sql,args:structuredClone(args)});
   assert.ok(!JSON.stringify(args).includes(user.id),"raw participant UID must not reach notice storage");
   if(/^(?:BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(sql))return answers([]);
   if(sql.startsWith("SELECT id,text,audience,voter_key_tag")){
    assert.match(sql,/WHERE \(audience='all' OR audience=\$1\)/);assert.match(sql,/LIMIT 1001/);
    return answers(rows.filter(r=>r.audience==="all"||r.audience===args[0]));
   }
   if(sql.startsWith("SELECT a.notice_id")){
    assert.match(sql,/unnest\(\$1::uuid\[\],\$2::text\[\]\)/);
    assert.deepEqual(args[1],args[0].map(x=>contract.voterDigest(secret,x,user.id)));
    return answers(args[0].filter((x,i)=>acks.has(x+":"+args[1][i])).map(notice_id=>({notice_id})));
   }
   if(sql.startsWith("SELECT audience FROM"))return answers(rows.filter(r=>r.id===args[0]).map(r=>({audience:r.audience})));
   if(sql.startsWith("SELECT id,audience,voter_key_tag"))return answers(rows.filter(r=>r.id===args[0]));
   if(sql.startsWith("INSERT INTO igseek_owner_community_v1.notice_acks")){
    assert.equal(args[1],contract.voterDigest(secret,args[0],user.id));
    const k=args.join(":");if(acks.has(k))return answers([]);acks.add(k);return answers([{notice_id:args[0]}]);
   }
   if(sql.startsWith("SELECT 1 FROM igseek_owner_community_v1.notice_acks"))return answers(acks.has(args.join(":"))?[{}]:[]);
   assert.fail("Unexpected SQL "+sql);
  },
  release(){},
 };
 globalThis[id]={pool:{connect:async()=>client},enabled:()=>enabled,async resolveTier(u,header,options){assert.equal(u,user);assert.equal(header,null);assert.deepEqual(options,{readOnly:true});if(fail)throw Error();return {tier};}};
 const handlers=createCreatorPollHandlers({
  authorize:async()=>{throw new contract.PollError(403,"creator_access_denied","Unavailable");},
  participant:async()=>user,store:{unseen:async()=>null,submit:async()=>{throw new contract.PollError(404,"poll_not_found","Unavailable");}},
  notices:ownerNoticeParticipant,stats:async()=>{throw Error();},
 });
 const call=async body=>{const r=await handlers.participant(new Request("https://fixture.invalid/api/polls",{method:body?"POST":"GET",headers:body?{"content-type":"application/json"}:{},...(body?{body:JSON.stringify(body)}:{})}));return {status:r.status,...await r.json()};};
 return {call,acks,queryLog,rows,setEnabled:x=>enabled=x,setTier:x=>tier=x,setFailed:x=>fail=x};
}
test("actual login notice SQL uses only eligible plan, poll-local digest and idempotent acknowledgement",async()=>{
 const f=setup();
 assert.equal((await f.call()).poll.id,ids.all);
 assert.equal((await f.call({id:ids.all,action:"ack"})).alreadyHandled,false);
 assert.equal((await f.call({id:ids.all,action:"ack"})).alreadyHandled,true);
 assert.equal((await f.call()).poll.id,ids.pro);
 assert.equal((await f.call({id:ids.ultra,action:"ack"})).status,404);
 assert.equal((await f.call({id:ids.pro,action:"ack"})).submitted,"ack");
 assert.equal((await f.call()).poll,null);
 assert.equal(f.acks.size,2);
 f.setTier("free");assert.equal((await f.call()).poll.id,ids.free);
 f.setFailed(true);assert.equal((await f.call()).poll,null);
 f.setEnabled(false);const queries=f.queryLog.length;assert.equal((await f.call()).poll,null);assert.equal(f.queryLog.length,queries);
});
test("rotated/unavailable notice keys fail closed without leaking or recording receipt",async()=>{
 const f=setup();f.rows[0].voter_key_tag=contract.voteKeyTag("old-key-fixture");
 assert.equal((await f.call()).poll.id,ids.pro); // old notice never delivered
 assert.equal((await f.call({id:ids.all,action:"ack"})).status,503);
 assert.equal(f.acks.size,0);
});
