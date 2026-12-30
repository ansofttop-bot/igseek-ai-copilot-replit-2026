// Execute the real production composition against explicit fake server
// handlers. Loading its three production dependencies directly would touch
// account/database configuration; the fixture instead substitutes only the
// static composition imports. No HTTP, real credentials or writes are used.
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
const file=new URL("../src/lib/creator-chat-actions.ts",import.meta.url);
const fixtureSource=
  "export const saveDraft=()=>{throw Error('Production draft unreachable')};" +
  "export const handleCreatorTelegram=()=>{throw Error('Production Telegram unreachable')};" +
  "export const handleCreatorPollRequest=()=>{throw Error('Production polls unreachable')};" +
  "export const checkContent=()=>({blocked:false});export const isChinaSensitive=()=>false;";
const asURL=(source)=>"data:text/javascript;base64,"+Buffer.from(source).toString("base64");
let source=await readFile(file,"utf8");
for(const dep of ["creator-chats-server","creator-telegram-server","creator-polls-server","content-filters","sensitive-topics"]){
  const from='"./'+dep+'"';assert.ok(source.includes(from),dep);
  source=source.replace(from,JSON.stringify(asURL(fixtureSource)));
}
const { makeCreatorChatActions }=await import(asURL(stripTypeScriptTypes(source,{mode:"transform"})));

const actor="fixture-account";
const operationId="bd9e8760-e28d-4487-b575-7962293976a2";
const credential="Bearer non-production-fixture";
const timestamp="2026-12-30T10:00:00.000Z";
const expiresAt=new Date(Date.now()+300_000).toISOString();
const req=()=>new Request("https://fixture.invalid/api/creator/chats",{method:"POST",headers:{authorization:credential}});
const label=kind=>kind==="idea"?"Fixture private recipient":"Fixture Developer Channel";
const type=kind=>kind==="idea"?"private":"channel";
const exact=kind=>({type:"telegram",kind,text:"Exact user-approved text."});
const poll={type:"poll",delivery:"required",kind:"choice",title:"Choose a colour",options:["Blue","Green"]};
const expectedPoll={title:poll.title,options:poll.options,kind:poll.kind,delivery:poll.delivery};

let previousFetch,unintended;
beforeEach(()=>{previousFetch=globalThis.fetch;unintended=0;globalThis.fetch=async()=>{unintended++;throw Error("External network blocked");};});
afterEach(()=>{globalThis.fetch=previousFetch;assert.equal(unintended,0);});

function fixture(){
  const calls=[],drafts=[],deliveries=[];
  let previewOverride,publishOverride,pollOverride,healthOverride,pollHealthOverride,existingDraft=false;
  const actions=makeCreatorChatActions({
    async draft(owner,kind,text,id){
      drafts.push({owner,kind,text,id});
      return {id,kind,text,version:1,createdAt:timestamp,...(existingDraft?{existing:true}:{})};
    },
    async telegram(r){
      assert.equal(r.headers.get("authorization"),credential);
      assert.equal(new URL(r.url).pathname,"/api/creator/telegram");
      if(r.method==="GET"){
        const q=new URL(r.url).searchParams,kind=q.get("kind"),draftId=q.get("draftId");
        calls.push({kind,action:"status",...(draftId?{draftId}:{})});
        if(healthOverride)return healthOverride(kind,draftId);
        return Response.json({available:true,destinationType:type(kind),destinationLabel:label(kind),
          verification:kind==="post"?"channel_posting_verified":"private_chat_verified",
          ...(draftId&&deliveries.some(d=>d.kind===kind&&d.draftId===draftId)?{publication:{state:"sent",messageId:17,publishedAt:timestamp}}:{})});
      }
      const b=await r.json();calls.push(b);
      if(b.action==="preview"){
        if(previewOverride)return previewOverride(b);
        return Response.json({ok:true,text:drafts.at(-1).text,destinationType:type(b.kind),destinationLabel:label(b.kind),
          confirmationToken:"fixture-preview-token",expiresAt});
      }
      assert.equal(b.action,"publish");assert.equal(b.confirm,true);
      assert.equal(b.confirmationToken,"fixture-preview-token");
      if(publishOverride)return publishOverride(b);
      deliveries.push({kind:b.kind,draftId:b.draftId});
      return Response.json({ok:true,destinationType:type(b.kind),destinationLabel:label(b.kind),messageId:17,publishedAt:timestamp});
    },
    async polls(r){
      assert.equal(r.headers.get("authorization"),credential);
      assert.equal(new URL(r.url).pathname,"/api/creator/polls");
      if(r.method==="GET"){
        const id=new URL(r.url).searchParams.get("id");
        calls.push({action:"poll-status",...(id?{id}:{})});
        if(pollHealthOverride)return pollHealthOverride(id);
        if(id)return deliveries.some(d=>d.kind==="poll"&&d.id===id)?
          Response.json({ok:true,poll:{...expectedPoll,id,status:"published"}}):Response.json({ok:false,code:"poll_not_found"},{status:404});
        return Response.json({ok:true,polls:[]});
      }
      const b=await r.json();calls.push(b);
      if(pollOverride)return pollOverride(b);
      if(b.action==="draft")return Response.json({ok:true,poll:{...expectedPoll,id:operationId,status:"draft"}});
      assert.equal(b.action,"publish");
      deliveries.push({kind:"poll",id:b.id});
      return Response.json({ok:true,poll:{...expectedPoll,id:operationId,status:"published"}});
    },
  });
  return {actions,calls,drafts,deliveries,overridePreview:x=>previewOverride=x,overridePublish:x=>publishOverride=x,overridePoll:x=>pollOverride=x,overrideHealth:x=>healthOverride=x,overridePollHealth:x=>pollHealthOverride=x,setExistingDraft:x=>existingDraft=x};
}

test("actual executor preserves auth, operation id and fixed Telegram lane through internal preview and confirmed publish",async()=>{
  for(const kind of ["idea","post"]){
    const f=fixture(),proposal=exact(kind);
    assert.deepEqual(await f.actions.execute(actor,kind,proposal,req(),operationId),{state:"sent",messageId:17});
    assert.deepEqual(f.drafts,[{owner:actor,kind,text:proposal.text,id:operationId}]);
    assert.deepEqual(f.calls,[
      {kind,action:"status",draftId:operationId},
      {action:"preview",kind,draftId:operationId},
      {action:"publish",kind,draftId:operationId,confirm:true,confirmationToken:"fixture-preview-token"},
    ]);
    assert.deepEqual(f.deliveries,[{kind,draftId:operationId}]);
  }
});

test("actual executor never publishes a mismatched preview, missing configuration or wrong lane",async()=>{
  for(const invalid of [
    {ok:false,code:"telegram_not_configured"},
    {text:"Changed text"},{destinationType:"private"},{destinationLabel:""},{confirmationToken:""},{expiresAt:"invalid"},{expiresAt:new Date(Date.now()-1000).toISOString()},
  ]){
    const f=fixture();
    f.overridePreview(()=>Response.json({ok:true,text:exact("post").text,destinationType:"channel",destinationLabel:label("post"),
      confirmationToken:"fixture-preview-token",expiresAt,...invalid}));
    assert.equal((await f.actions.execute(actor,"post",exact("post"),req(),operationId)).state,"rejected");
    assert.equal(f.calls.length,2);assert.deepEqual(f.deliveries,[]);
  }
  const f=fixture();assert.equal((await f.actions.execute(actor,"post",exact("idea"),req(),operationId)).state,"rejected");
  assert.deepEqual(f.calls,[]);
});

test("expiry, mismatched receipt and ambiguous or malformed response are not success",async()=>{
  const base={ok:true,destinationType:"channel",destinationLabel:label("post"),messageId:17,publishedAt:timestamp};
  for(const [status,body,state] of [
    [409,{ok:false,code:"telegram_confirmation_invalid"},"rejected"],
    [503,{ok:false,code:"telegram_not_configured"},"rejected"],
    [502,{ok:false,code:"telegram_outcome_unconfirmed"},"unconfirmed"],
    [200,{...base,messageId:0},"unconfirmed"],
    [200,{...base,destinationType:"private"},"unconfirmed"],
    [200,{...base,destinationLabel:"Unapproved channel"},"unconfirmed"],
    [200,{...base,publishedAt:"not-a-date"},"unconfirmed"],
    [502,base,"unconfirmed"],
  ]){
    const f=fixture();f.overridePublish(()=>Response.json(body,{status}));
    const r=await f.actions.execute(actor,"post",exact("post"),req(),operationId);
    assert.equal(r.state,state);assert.equal(r.messageId,undefined);assert.equal(f.calls.length,3);
  }
});

test("real composition publishes an exact immutable poll, checking resulting identity, fields and status",async()=>{
  const f=fixture();
  assert.deepEqual(await f.actions.execute(actor,"poll",poll,req(),operationId),{state:"published",pollId:operationId});
  assert.deepEqual(f.calls,[
    {action:"poll-status",id:operationId},
    {action:"draft",requestId:operationId,...expectedPoll},
    {action:"publish",id:operationId,confirmed:true,expected:expectedPoll},
  ]);
  assert.deepEqual(f.deliveries,[{kind:"poll",id:operationId}]);
  for(const field of [{id:"different"},{title:"Different"},{options:["Changed","Options"]},{status:"published"}]){
    const b=fixture();b.overridePoll(()=>Response.json({ok:true,poll:{...expectedPoll,id:operationId,status:"draft",...field}}));
    assert.equal((await b.actions.execute(actor,"poll",poll,req(),operationId)).state,"rejected");
    assert.equal(b.calls.length,2);assert.deepEqual(b.deliveries,[]);
  }
});

test("lane status only calls internal GET verification, never creates a draft or sends",async()=>{
  const f=fixture();
  for(const kind of ["idea","post","poll"]){
    assert.equal(typeof await f.actions.status(kind,req(),"Работает?"),"string");
  }
  assert.deepEqual(f.calls,[{kind:"idea",action:"status"},{kind:"post",action:"status"},{action:"poll-status"}]);
  assert.deepEqual(f.drafts,[]);assert.deepEqual(f.deliveries,[]);
});

test("recovered durable Telegram/poll receipts prevent replay even after the conversation turn ages out",async()=>{
  for(const kind of ["idea","post","poll"]){
    const f=fixture(),proposal=kind==="poll"?poll:exact(kind);
    const first=await f.actions.execute(actor,kind,proposal,req(),operationId);
    assert.ok(["sent","published"].includes(first.state));
    const retry=await f.actions.execute(actor,kind,proposal,req(),operationId);
    assert.deepEqual(retry,first);
    assert.deepEqual(await f.actions.recover(kind,req(),operationId),first);
    assert.equal(f.deliveries.length,1);
    assert.equal(f.calls.filter(c=>c.action==="publish").length,1);
  }
  for(const state of ["sending","unconfirmed","rejected"]){
    const f=fixture();
    f.overrideHealth(()=>Response.json({available:false,publication:{state}}));
    const result=await f.actions.execute(actor,"post",exact("post"),req(),operationId);
    assert.equal(result.state,state==="rejected"?"rejected":"unconfirmed");
    assert.equal(f.calls.length,1);assert.equal(f.deliveries.length,0);
  }
  const b=fixture();
  b.overridePollHealth(()=>Response.json({ok:true,poll:{...expectedPoll,id:operationId,status:"draft"}}));
  assert.deepEqual(await b.actions.execute(actor,"poll",poll,req(),operationId),{state:"drafted",pollId:operationId});
  assert.equal(b.calls.length,1);assert.equal(b.deliveries.length,0);
});

test("an existing immutable Telegram draft without a corresponding durable receipt fails closed",async()=>{
  const f=fixture();
  f.setExistingDraft(true);
  assert.deepEqual(await f.actions.execute(actor,"post",exact("post"),req(),operationId),{state:"unconfirmed"});
  assert.deepEqual(f.calls,[{kind:"post",action:"status",draftId:operationId}]);
  assert.deepEqual(f.deliveries,[]);
});
