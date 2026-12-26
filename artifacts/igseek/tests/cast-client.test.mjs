import test from "node:test";
import assert from "node:assert/strict";
import {
  appendCastReply, buildCastTurnRequest, castStorageKey, castTokenSubject, newCastSession, prepareCastRound, readCastSession,
  recentCastHistory, requestCastPersona, saveCastSession, validCastSetup,
} from "../src/lib/cast-client.ts";
import { CAST_LIMITS } from "../src/lib/cast-contract.ts";

const token = sub => "head." + Buffer.from(JSON.stringify({sub})).toString("base64url") + ".signature";
const context = { ownerId: "owner1", scopeId: "thread1", workspace: "assistant", model:"instinct", reasoningEffort: "low", getToken: async () => token("owner1") };
const proposal = { version:1, topic:"Как выбрать стек?", personas:[{id:"arch",name:"Архитектор",role:"Сравни архитектуру"}, {id:"critic",name:"Критик",role:"Проверь недостатки"}],suggested:false };
const source = JSON.stringify(proposal);
function createStorage() { const data = new Map(); return { setItem:(k,v)=>data.set(k,v),getItem:k=>data.get(k)??null }; }
const initial = () => newCastSession(proposal);
const start = () => prepareCastRound(initial(),proposal.topic,proposal.personas.map(p=>p.id));
const reply = (p, content = "Ответ.")=>({personaId:p.id,name:p.name,content});
test("no pending work on mounting a proposal: explicit start and targeted turns",()=>{
  assert.equal(initial().pending.length,0);
  assert.equal(start().history.length,1);
  assert.deepEqual(start().pending,["arch","critic"]);
  let group = appendCastReply(start(),reply(proposal.personas[0]));
  assert.deepEqual(group.pending,["critic"]);
  assert.equal(appendCastReply(group,reply(proposal.personas[0])),null);
  assert.equal(prepareCastRound(group,"Ещё?",["arch"]),null);
  group=appendCastReply(group,reply(proposal.personas[1]));
  const targeted=prepareCastRound(group,"Критик, подробнее",["critic"]);
  assert.deepEqual(targeted.pending,["critic"]);
  assert.equal(targeted.history.at(-1).speaker,"user");
  assert.equal(targeted.rounds,2);
});
test("limits/unique names, selected participant IDs, no new round beyond cap",()=>{
  assert.equal(validCastSetup({...initial(),personas:[proposal.personas[0],{...proposal.personas[1],name:" Архитектор "}]}),false);
  assert.equal(prepareCastRound(initial(),"тема",["arch","arch"]),null);
  assert.equal(prepareCastRound(initial(),"тема",["secret"]),null);
  assert.equal(prepareCastRound(initial(),"",["arch"]),null);
  assert.equal(prepareCastRound(initial(),"a".repeat(CAST_LIMITS.historyText+1),["arch"]),null);
  let group=initial();
  for(let i=0;i<CAST_LIMITS.maxRounds;i++) {
    group=prepareCastRound(group,"Вопрос",["arch"]);
    group=appendCastReply(group,reply(proposal.personas[0]));
  }
  assert.equal(prepareCastRound(group,"Снова",["arch"]),null);
});
test("stored discussion is account/workspace/thread/proposal scoped; pending survives without replay",()=>{
  const storage=createStorage(), key=castStorageKey(context,"same-artifact");
  const session=appendCastReply(start(),reply(proposal.personas[0]));
  assert.equal(saveCastSession(storage,key,source,session),true);
  assert.deepEqual(readCastSession(storage,key,source),session);
  for(const changed of [{...context,ownerId:"other"}, {...context,scopeId:"other"}, {...context,workspace:"chat"},{...context,ownerId:null}]) {
    assert.equal(readCastSession(storage,castStorageKey(changed,"same-artifact"),source),null);
  }
  assert.equal(readCastSession(storage,key,"different"),null);
  assert.equal(readCastSession(storage,castStorageKey(context,"other-artifact"),source),null);
  storage.setItem(key,JSON.stringify({version:1,source,...session,pending:["arch"]}));
  assert.equal(readCastSession(storage,key,source),null);
  storage.setItem(key,JSON.stringify({version:1,source,...session,history:[{round:1,speaker:"system",content:"secret"}]}));
  assert.equal(readCastSession(storage,key,source),null);
});
test("provider gets only explicit visible discussion, bounded role shape, no hidden context",()=>{
  const session=appendCastReply(start(),reply(proposal.personas[0],"Видимый ответ"));
  const request=buildCastTurnRequest({...context,secret:"НЕ отправлять",history:["НЕ отправлять"],freeBasic:true},session,proposal.personas[1]);
  assert.deepEqual(request,{workspace:"assistant",model:"instinct",reasoningEffort:"low",freeBasic:true,castTurn:{
    confirmed:true,persona:proposal.personas[1],topic:proposal.topic,history:[
      {speaker:"user",content:proposal.topic},{speaker:"persona",name:proposal.personas[0].name,content:"Видимый ответ"}
    ]
  }});
  const large=Array.from({length:20},(_,i)=>({round:i,speaker:"user",content:"x".repeat(2000)}));
  assert.equal(recentCastHistory(large).length,6);
  assert.equal(castTokenSubject(token("owner1")),"owner1");
  assert.equal(castTokenSubject("garbage"),null);
});
test("one explicit persona call, response checked and no new provider calls on error",async()=>{
  let calls=0;
  const args={context,session:start(),persona:proposal.personas[0],signal:new AbortController().signal,inScope:()=>true};
  const result=await requestCastPersona({...args,fetcher:async(url,init)=>{
    ++calls;
    assert.equal(url,"/api/chat?purpose=cast");
    assert.equal(init.headers.authorization,"Bearer "+token("owner1"));
    assert.deepEqual(JSON.parse(init.body).castTurn.persona,proposal.personas[0]);
    assert.equal(JSON.parse(init.body).castTurn.confirmed,true);
    return Response.json({ok:true,reply:reply(proposal.personas[0])});
  }});
  assert.equal(calls,1);
  assert.equal(result.name,proposal.personas[0].name);
  await assert.rejects(requestCastPersona({...args,fetcher:async()=>{++calls;return Response.json({ok:true,reply:reply(proposal.personas[1])});}}),{code:"unavailable"});
  assert.equal(calls,2);
  await assert.rejects(requestCastPersona({...args,context:{...context,getToken:async()=>token("owner2")},fetcher:async()=>{++calls;return Response.json({});}}),{code:"auth"});
  assert.equal(calls,2);
  await assert.rejects(requestCastPersona({...args,inScope:()=>false,fetcher:async()=>{++calls;return Response.json({});}}),{code:"scope"});
  assert.equal(calls,2);
});
test("explicit Free request omits paid proof, member request passes proof",async()=>{
  const args={context:{...context,freeBasic:true},session:start(),persona:proposal.personas[0],signal:new AbortController().signal,inScope:()=>true,proof:"stale.proof"};
  await requestCastPersona({...args,fetcher:async(_url,init)=>{
    assert.equal(JSON.parse(init.body).freeBasic,true);
    assert.equal(init.headers["x-igseek-sub-proof"],undefined);
    return Response.json({ok:true,reply:reply(proposal.personas[0])});
  }});
  await requestCastPersona({...args,context,fetcher:async(_url,init)=>{
    assert.equal(JSON.parse(init.body).freeBasic,undefined);
    assert.equal(init.headers["x-igseek-sub-proof"],"stale.proof");
    return Response.json({ok:true,reply:reply(proposal.personas[0])});
  }});
});
test("stop during authorization prevents any request; failure isn't automatically retried",async()=>{
  let calls=0;
  const c=new AbortController();
  const args={context:{...context,getToken:()=>new Promise(()=>{})},session:start(),persona:proposal.personas[0],signal:c.signal,inScope:()=>true,fetcher:async()=>{++calls;return Response.json({});}};
  const pending=requestCastPersona(args);
  c.abort();
  await assert.rejects(pending,{code:"cancelled"});
  assert.equal(calls,0);
});
