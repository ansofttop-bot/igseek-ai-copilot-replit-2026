import {test} from "node:test";
import assert from "node:assert/strict";
import {readCreatorAccess,readCreatorStats,readParticipantPoll,readPollReply,readTelegramPreview} from "../src/components/creator/creator-contract.ts";

test("creator access cannot be granted by malformed role or a member capability claim",()=>{
  assert.equal(readCreatorAccess({role:"admin",capabilities:["creator:dashboard"]}),null);
  assert.equal(readCreatorAccess({role:"cofounder",capabilities:null}),null);
  assert.equal(readCreatorAccess({role:"cofounder",capabilities:["creator:dashboard"],consentRequired:true,consentVersion:"creator-terms-v1"}),null);
  const pending={role:"member",capabilities:[],consentRequired:true,consentVersion:"creator-terms-v1"};
  assert.deepEqual(readCreatorAccess(pending),pending);
  assert.equal(readCreatorAccess({...pending,consentVersion:"unknown"}),null);
  assert.deepEqual(readCreatorAccess({role:"member",capabilities:["creator:dashboard","creator:posts"]}),{role:"member",capabilities:[]});
  assert.deepEqual(readCreatorAccess({role:"cofounder",capabilities:["creator:dashboard","write:anything","creator:dashboard"]}),{role:"cofounder",capabilities:["creator:dashboard"]});
});
test("unavailable metrics are null, actual zero is not missing, entitlement totals must agree",()=>{
  const base={totalUsers:{value:0,available:false},activeUsers:{value:0,available:true},updatedAt:"2026-12-29T00:00:00.000Z"};
  const result=readCreatorStats({...base,subscriptions:{available:true,source:"verified_pg_entitlements",pro:0,ultra:4,total:4}});
  assert.equal(result?.totalUsers,null);assert.equal(result?.activeUsers,0);
  assert.deepEqual(result?.subscriptions,{pro:0,ultra:4,total:4});
  assert.equal(readCreatorStats({...base,subscriptions:{available:true,source:"other",pro:1,ultra:2,total:3}})?.subscriptions,null);
  assert.deepEqual(readCreatorStats({...base,subscriptions:{available:true,source:"verified_rest_entitlements",pro:1,ultra:2,total:3}})?.subscriptions,{pro:1,ultra:2,total:3});
  assert.equal(readCreatorStats({...base,subscriptions:{available:true,source:"verified_pg_entitlements",pro:1,ultra:2,total:4}})?.subscriptions,null);
});
test("poll shape is bounded, replay only accepts confirmed server response",()=>{
  const p={id:"test-poll",kind:"choice",title:"Which?",options:["One","Two"]};
  assert.deepEqual(readParticipantPoll(p),p);
  assert.equal(readParticipantPoll({...p,options:["One"]}),null);
  assert.equal(readParticipantPoll({...p,options:Array(9).fill("a")}),null);
  assert.equal(readParticipantPoll({...p,title:"x".repeat(281)}),null);
  assert.equal(readParticipantPoll({...p,kind:"text"}),null);
  assert.equal(readPollReply({ok:false,submitted:"skip",alreadyHandled:true},"skip"),false);
  assert.equal(readPollReply({ok:true,submitted:"skip",alreadyHandled:false},"vote"),false);
  assert.equal(readPollReply({ok:true,submitted:"skip",alreadyHandled:true},"vote"),true);
});
test("Telegram preview keeps exact text and requires destination, server token and expiry",()=>{
  const p={ok:true,text:"  Exact\npublication!\n",destinationLabel:"IGseek",destinationType:"channel",confirmationToken:"opaque",expiresAt:"2026-12-29T00:20:00Z"};
  assert.equal(readTelegramPreview(p)?.text,p.text);
  assert.equal(readTelegramPreview(p)?.destinationType,"channel");
  assert.equal(readTelegramPreview({...p,destinationType:"private"})?.destinationType,"private");
  assert.equal(readTelegramPreview({...p,destinationType:undefined}),null);
  assert.equal(readTelegramPreview({...p,destinationType:"supergroup"}),null);
  assert.equal(readTelegramPreview({...p,confirmationToken:""}),null);
  assert.equal(readTelegramPreview({...p,destinationLabel:""}),null);
  assert.equal(readTelegramPreview({...p,expiresAt:"unknown"}),null);
  assert.equal(readTelegramPreview({...p,ok:false}),null);
});
