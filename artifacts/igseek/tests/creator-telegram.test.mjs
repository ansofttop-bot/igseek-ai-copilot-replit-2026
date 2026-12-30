import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createCreatorTelegramHandler, telegramConfig, deliverTelegram } from "../src/lib/creator-telegram-core.ts";

const env={IGSEEK_CREATOR_TELEGRAM_BOT_TOKEN:"1234567:"+("A".repeat(36)),
 IGSEEK_CREATOR_TELEGRAM_CHAT_ID:"-1001234567890",
 IGSEEK_CREATOR_TELEGRAM_LABEL:"Test project channel",IGSEEK_CREATOR_IDEA_CHAT_ID:"234567890",IGSEEK_CREATOR_IDEA_LABEL:"Private test recipient",IGSEEK_CREATOR_TELEGRAM_CONFIRM_SECRET:"x".repeat(48)};
const cfg=telegramConfig("post",env),ideaCfg=telegramConfig("idea",env),owner="account-A",other="account-B";
const draftId=randomUUID(),text="Approved draft\nNo hidden changes <markup>.";
const draft={id:draftId,kind:"post",version:1,text,createdAt:"2026-12-29T00:00:00Z"};
const pub={state:"sent",messageId:23,publishedAt:"2026-12-29T12:00:00.000Z"};
function fixture(){
 let time=Date.parse("2026-12-29T12:00:00Z"),config=cfg,ideaConfig=ideaCfg,storage=true,current={...draft},deliveries=[],rows=new Map(),delivery=async()=>pub,finishFails=false;
 const key=k=>JSON.stringify([k.ownerId,k.kind,k.draftId]);
 const handler=createCreatorTelegramHandler({
  async authorize(req){const actor=req.headers.get("authorization");
   if(actor===owner||actor===other)return {ownerId:actor,canPublishIdeas:true};
   if(actor==="posts-only")return {ownerId:owner,canPublishIdeas:false};
   throw Object.assign(Error(),{status:actor==="member"?403:actor==="offline"?503:401});
  },
  async readDraft(uid,kind,id){return uid===owner&&id===draftId&&kind===current.kind?{...current}:null;},
  config:kind=>kind==="idea"?ideaConfig:config,now:()=>time,
  ledger:{
   async ready(){if(!storage)throw Error();},
   async read(k){return rows.get(key(k))||null;},
   async claim(k,attemptId,now,retryOf,destinationHash){
    const prior=rows.get(key(k));
    if((!prior&&retryOf!==null)||(prior&&(prior.state!=="rejected"||prior.attemptId!==retryOf||prior.attemptId===attemptId)))return false;
    rows.set(key(k),{state:"sending",attemptId,startedAt:now,destinationHash});return true;
   },
   async finish(k,attemptId,result,destinationHash){
    if(finishFails)throw Error("lost receipt ledger");
    const prior=rows.get(key(k));assert.equal(prior.attemptId,attemptId);assert.equal(prior.state,"sending");assert.equal(prior.destinationHash,destinationHash);
    rows.set(key(k),{...prior,...result});
   }
  },
  async check(c){return {ok:true,verification:c.destinationType==="channel"?"channel_posting_verified":"private_chat_verified"};},
  async deliver(c,body){deliveries.push({destination:c.destinationId,text:body});return delivery();},
 });
 const call=async(body,actor=owner,method="POST")=>{
  const headers={"content-type":"application/json",...(actor?{authorization:actor}:{})};
  const r=await handler(new Request("https://fixture.invalid/api/creator/telegram"+(method==="GET"?"?kind="+(body.kind||"post"):""),{method,headers,...(method==="POST"?{body:JSON.stringify(body)}:{})}));
  return {status:r.status,...await r.json()};
 };
 const preview=()=>call({action:"preview",kind:current.kind,draftId});
 const publish=token=>call({action:"publish",kind:current.kind,draftId,confirmationToken:token,confirm:true});
 return {call,preview,publish,deliveries,rows,setTime:x=>time=x,getTime:()=>time,setConfig:x=>config=x,setIdeaConfig:x=>ideaConfig=x,setStorage:x=>storage=x,
   setDraft:x=>current=x,setDelivery:x=>delivery=x,setFinishFails:x=>finishFails=x};
}
test("fixed config, role checks and unavailable storage fail closed before preview or delivery",async()=>{
 assert(cfg);for(const chat of ["@someone","123","-100abc","https://t.me/elsewhere"])assert.equal(telegramConfig("post",{...env,IGSEEK_CREATOR_TELEGRAM_CHAT_ID:chat}),undefined);
 const f=fixture();
 for(const [actor,code] of [["",401],["member",403],["offline",503]]){
  assert.equal((await f.call({},actor,"GET")).status,code);assert.equal((await f.call({action:"preview",kind:"post",draftId},actor)).status,code);
 }
 assert.deepEqual(await f.call({},owner,"GET"),{status:200,available:true,destinationLabel:cfg.destinationLabel,destinationType:"channel",verification:"channel_posting_verified"});
 f.setConfig(undefined);assert.equal((await f.call({},owner,"GET")).available,false);assert.equal((await f.preview()).code,"telegram_not_configured");
 f.setConfig(cfg);f.setStorage(false);assert.equal((await f.preview()).code,"telegram_storage_unavailable");assert.equal(f.deliveries.length,0);
});
test("preview exact reviewed text; confirmation required, one fixed destination and one durable receipt",async()=>{
 const f=fixture();assert.equal((await f.call({action:"preview",kind:"post",draftId},other)).status,404);
 for(const extra of [{text:"injected"},{chatId:"-1005555555555"},{botToken:"other"},{ownerId:other}])
  assert.equal((await f.call({action:"preview",kind:"post",draftId,...extra})).status,400);
 const pre=await f.preview();assert.equal(pre.text,text);assert.equal(pre.destinationLabel,cfg.destinationLabel);assert.equal(pre.destinationType,"channel");assert.equal(f.deliveries.length,0);
 assert(!JSON.stringify(pre).includes(cfg.botToken));assert(!JSON.stringify(pre).includes(cfg.secret));
 assert.equal((await f.call({action:"publish",kind:"post",draftId,confirmationToken:pre.confirmationToken})).code,"telegram_confirmation_required");
 assert.equal((await f.publish(pre.confirmationToken+"x")).code,"telegram_confirmation_invalid");
 assert.equal((await f.publish(pre.confirmationToken)).messageId,23);
 assert.deepEqual(f.deliveries,[{destination:cfg.destinationId,text}]);
 assert.equal((await f.publish(pre.confirmationToken)).code,"telegram_already_published");
 assert.equal((await f.preview()).code,"telegram_already_published");
});
test("changed draft, destination, actor, expired approval and invalid text cannot send",async()=>{
 const f=fixture(),pre=await f.preview();
 f.setDraft({...draft,text:"different"});assert.equal((await f.publish(pre.confirmationToken)).code,"telegram_confirmation_invalid");
 f.setDraft({...draft});f.setConfig({...cfg,destinationId:"-1007777777777"});assert.equal((await f.publish(pre.confirmationToken)).code,"telegram_confirmation_invalid");
 f.setConfig({...cfg,botToken:"7654321:"+"C".repeat(36)});assert.equal((await f.publish(pre.confirmationToken)).code,"telegram_confirmation_invalid");
 f.setConfig(cfg);
 assert.equal((await f.call({action:"publish",kind:"post",draftId,confirmationToken:pre.confirmationToken,confirm:true},other)).status,404);
 f.setTime(f.getTime()+300001);assert.equal((await f.publish(pre.confirmationToken)).code,"telegram_confirmation_invalid");
 f.setDraft({...draft,text:"X".repeat(4097)});assert.equal((await f.preview()).code,"telegram_draft_invalid");
 f.setDraft({...draft,text:" \n\t "});assert.equal((await f.preview()).code,"telegram_draft_invalid");assert.equal(f.deliveries.length,0);
});
test("a reviewed idea can be published, two simultaneous confirmations claim exactly once",async()=>{
 const f=fixture();f.setDraft({...draft,kind:"idea"});
 assert.equal((await f.call({action:"preview",kind:"idea",draftId},"posts-only")).status,403);
 const first=await f.preview(),second=await f.preview();
 let release,entered;
 const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);
 f.setDelivery(async()=>{entered();await gate;return pub;});
 const sending=f.publish(first.confirmationToken);await started;
 assert.equal((await f.publish(second.confirmationToken)).code,"telegram_publication_busy");release();
 assert.equal((await sending).messageId,23);assert.deepEqual(f.deliveries,[{destination:ideaCfg.destinationId,text}]);
});
test("ambiguous response or lost local finalization cannot be replayed after expiry",async()=>{
 for(const mode of ["network","ledger"]){
  const f=fixture(),pre=await f.preview();
  if(mode==="network")f.setDelivery(async()=>{throw Error("network lost");});else f.setFinishFails(true);
  assert.equal((await f.publish(pre.confirmationToken)).code,"telegram_outcome_unconfirmed");f.setTime(f.getTime()+60_000);
  assert.equal((await f.preview()).code,"telegram_outcome_unconfirmed");
  assert.equal(f.deliveries.length,1);
 }
});
test("definite rejection permits fresh review only; old or concurrent preview tokens never replay",async()=>{
 const f=fixture(),a=await f.preview(),old=await f.preview();f.setDelivery(async()=>({state:"rejected"}));
 assert.equal((await f.publish(a.confirmationToken)).code,"telegram_rejected");
 assert.equal((await f.publish(old.confirmationToken)).code,"telegram_confirmation_invalid");
 const retry=await f.preview();assert.equal((await f.publish(retry.confirmationToken)).code,"telegram_rejected");
 assert.equal((await f.publish(a.confirmationToken)).code,"telegram_confirmation_invalid");
 const last=await f.preview();f.setDelivery(async()=>pub);assert.equal((await f.publish(last.confirmationToken)).messageId,23);
 assert.equal(f.deliveries.length,3);
});
test("Bot API transport is fixed, plain, no paid broadcast; response must prove exact delivery",async()=>{
 const good={ok:true,result:{message_id:7,date:1767000000,chat:{id:Number(cfg.destinationId),type:"channel"},text}};
 let sent=0;const actual=await deliverTelegram(cfg,text,async(url,init)=>{
  sent++;assert.equal(url,"https://api.telegram.org/bot"+cfg.botToken+"/sendMessage");assert.equal(init.redirect,"error");
  assert.deepEqual(JSON.parse(init.body),{chat_id:cfg.destinationId,text,link_preview_options:{is_disabled:true},allow_paid_broadcast:false});
  return Response.json(good);
 });
 assert.equal(actual.state,"sent");assert.equal(actual.messageId,7);assert.equal(sent,1);
 for(const [http,body,state] of [[200,{...good,result:{...good.result,chat:{id:123,type:"private"}}},"unconfirmed"],
  [200,{...good,result:{...good.result,text:"changed"}},"unconfirmed"],[502,{ok:false,error_code:502},"unconfirmed"],
  [403,{ok:false,error_code:403},"rejected"],[429,{ok:false,error_code:429},"rejected"]]){
  assert.equal((await deliverTelegram(cfg,text,async()=>Response.json(body,{status:http}))).state,state);
 }
 assert.equal((await deliverTelegram(cfg,text,async()=>{throw Error("unknown outcome")})).state,"unconfirmed");
});

test("private Idea and official Post destinations are independent and cannot fall back",async()=>{
 assert.equal(telegramConfig("idea",{...env,IGSEEK_CREATOR_IDEA_CHAT_ID:""}),undefined);
 assert.equal(telegramConfig("idea",{...env,IGSEEK_CREATOR_IDEA_CHAT_ID:cfg.destinationId}),undefined);
 assert.equal(telegramConfig("post",{...env,IGSEEK_CREATOR_TELEGRAM_CHAT_ID:ideaCfg.destinationId}),undefined);
 const f=fixture();f.setIdeaConfig(undefined);
 assert.equal((await f.call({kind:"post"},owner,"GET")).available,true);
 assert.equal((await f.call({kind:"idea"},owner,"GET")).available,false);
 f.setDraft({...draft,kind:"idea"});assert.equal((await f.preview()).code,"telegram_not_configured");
 f.setIdeaConfig({...cfg});assert.equal((await f.preview()).code,"telegram_not_configured");
 f.setIdeaConfig(ideaCfg);const reviewed=await f.preview();
 assert.equal(reviewed.destinationType,"private");assert.equal(reviewed.destinationLabel,ideaCfg.destinationLabel);
 f.setConfig(undefined);assert.equal((await f.call({kind:"post"},owner,"GET")).available,false);
 assert.equal((await f.call({kind:"idea"},owner,"GET")).available,true);
 const sent=await f.publish(reviewed.confirmationToken);assert.equal(sent.destinationType,"private");assert.equal(sent.destinationLabel,ideaCfg.destinationLabel);
 assert.deepEqual(f.deliveries,[{destination:ideaCfg.destinationId,text}]);
 assert.match([...f.rows.values()][0].destinationHash,/^[a-f0-9]{64}$/);
});
test("private receipt must prove exact positive private recipient, never a channel or group",async()=>{
 const good={ok:true,result:{message_id:4,date:1767000000,chat:{id:Number(ideaCfg.destinationId),type:"private"},text}};
 assert.equal((await deliverTelegram(ideaCfg,text,async(_url,init)=>{
   assert.equal(JSON.parse(init.body).chat_id,ideaCfg.destinationId);return Response.json(good);
 })).state,"sent");
 assert.equal((await deliverTelegram(ideaCfg,text,async()=>Response.json({...good,result:{...good.result,chat:{...good.result.chat,type:"channel"}}}))).state,"unconfirmed");
 assert.equal((await deliverTelegram(cfg,text,async()=>Response.json({...good,result:{...good.result,chat:{id:Number(cfg.destinationId),type:"supergroup"}}}))).state,"unconfirmed");
});
