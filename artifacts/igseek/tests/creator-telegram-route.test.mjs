// Bundle the real server composition against dependency fixtures. No DB,
// account, secret, or Telegram connection is used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
const {build}=await import(process.env.IGSEEK_TEST_ESBUILD||"../../api-server/node_modules/esbuild/lib/main.js");
const root=fileURLToPath(new URL("../",import.meta.url));
test("actual creator Telegram handler applies capability and owner filters before approved server transport",async t=>{
  const id=randomUUID(),actor="creator-owner",channel="-1001234567890",recipient="234567890",body="Reviewed idea, not agent prose.",authCalls=[],reads=[],network=[],probes=[];
  const old=Object.fromEntries(["IGSEEK_CREATOR_TELEGRAM_BOT_TOKEN","IGSEEK_CREATOR_TELEGRAM_CHAT_ID","IGSEEK_CREATOR_TELEGRAM_LABEL","IGSEEK_CREATOR_TELEGRAM_CONFIRM_SECRET","IGSEEK_CREATOR_IDEA_CHAT_ID","IGSEEK_CREATOR_IDEA_LABEL"].map(n=>[n,process.env[n]]));
  Object.assign(process.env,{IGSEEK_CREATOR_TELEGRAM_BOT_TOKEN:"1234567:"+("A".repeat(36)),
    IGSEEK_CREATOR_TELEGRAM_CHAT_ID:channel,IGSEEK_CREATOR_TELEGRAM_LABEL:"Test destination",IGSEEK_CREATOR_IDEA_CHAT_ID:recipient,IGSEEK_CREATOR_IDEA_LABEL:"Test private recipient",
    IGSEEK_CREATOR_TELEGRAM_CONFIRM_SECRET:"fixture-not-a-production-secret".repeat(2)});
  t.after(()=>{for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
  let row=null;
  globalThis.__creatorTelegramRouteFixture={
    async authorize(req,capability){authCalls.push(capability);const token=req.headers.get("authorization");
      if(token==="Bearer fixture-posts-only")return {user:{id:actor},access:{role:"cofounder",capabilities:[capability]}};
      if(token!=="Bearer fixture-creator")throw Object.assign(Error(),{status:token==="Bearer fixture-member"?403:401});
      return {user:{id:actor},access:{role:"cofounder",capabilities:[capability,"creator:ideas"]}};
    },
    async readDraft(uid,kind,draftId){
      reads.push([uid,kind,draftId]);return uid===actor&&kind==="idea"&&draftId===id?
        {id,kind,text:body,version:1,createdAt:"2026-12-29T00:00:00Z"}:null;
    },
    ledger:{ready:async()=>{},read:async()=>row,claim:async(_key,attemptId,startedAt,_retry,destinationHash)=>{
      if(row)return false;row={state:"sending",attemptId,startedAt,destinationHash};return true;
    },finish:async(_key,attemptId,delivery,destinationHash)=>{assert.equal(row.attemptId,attemptId);assert.equal(row.destinationHash,destinationHash);row={...row,...delivery};}}
  };
  t.after(()=>delete globalThis.__creatorTelegramRouteFixture);
  // Only the three explicitly injected dependency modules are mocked. The real
  // handler, config, confirmation verification and transport are compiled.
  const bundle=await build({stdin:{contents:'export {handleCreatorTelegram} from "./src/lib/creator-telegram-server";',resolveDir:root},
    platform:"node",bundle:true,format:"cjs",write:false,logLevel:"error",plugins:[{
      name:"creator-telegram-dependencies",setup(b){
        b.onResolve({filter:/^\.\/(creator-access|creator-chats-server|creator-telegram-ledger)$/},args=>
          args.importer.endsWith("/creator-telegram-server.ts")?{path:args.path.slice(2),namespace:"fixture"}:undefined);
        b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:a.path==="creator-access"?
          "export const requireCreatorCapability=(...args)=>globalThis.__creatorTelegramRouteFixture.authorize(...args);":
          a.path==="creator-chats-server"?"export const getCreatorPublicationDraft=(...args)=>globalThis.__creatorTelegramRouteFixture.readDraft(...args);":
          "export const creatorTelegramLedger=globalThis.__creatorTelegramRouteFixture.ledger;"}));
      }
    }]});
  const box={exports:{}};new Function("module","exports","require",bundle.outputFiles[0].text)(box,box.exports,createRequire(import.meta.url));
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    const method=String(url).match(/^https:\/\/api\.telegram\.org\/bot\d+:[A-Za-z0-9_-]+\/(getMe|getChat|getChatMember|sendMessage)$/)?.[1];assert(method);
    const sent=JSON.parse(init.body);
    if(method!=="sendMessage"){
      probes.push(method);
      if(method==="getMe"){assert.deepEqual(sent,{});return Response.json({ok:true,result:{id:1234567,is_bot:true}});}
      assert([recipient,channel].includes(sent.chat_id));
      if(method==="getChat")return Response.json({ok:true,result:{id:Number(sent.chat_id),type:sent.chat_id===channel?"channel":"private"}});
      assert.deepEqual(sent,{chat_id:channel,user_id:1234567});
      return Response.json({ok:true,result:{user:{id:1234567,is_bot:true},status:"administrator",can_post_messages:true}});
    }
    network.push(sent);
    assert.deepEqual(sent,{chat_id:recipient,text:body,link_preview_options:{is_disabled:true},allow_paid_broadcast:false});
    return Response.json({ok:true,result:{message_id:7,date:1767000000,chat:{id:Number(recipient),type:"private"},text:body}});
  });
  const call=async(values,token="fixture-creator",method="POST")=>{
    const r=await box.exports.handleCreatorTelegram(new Request("https://fixture.invalid/api/creator/telegram"+(method==="GET"?"?kind="+(values.kind||"idea"):""),{
      method,headers:{"content-type":"application/json",authorization:"Bearer "+token},...(method==="POST"?{body:JSON.stringify(values)}:{})}));
    return {status:r.status,...await r.json()};
  };
  const draftRequest={kind:"idea",draftId:id};
  assert.equal((await call({action:"preview",...draftRequest},"fixture-member")).status,403);
  assert.equal((await call({action:"preview",...draftRequest},"not-authorized")).status,401);
  assert.equal((await call({action:"preview",...draftRequest},"fixture-posts-only")).status,403);
  assert.equal(reads.length,0);assert.equal(probes.length,0);assert.equal(network.length,0);
  assert.equal((await call({kind:"idea"}, "fixture-creator","GET")).verification,"private_chat_verified");
  assert.equal((await call({kind:"post"}, "fixture-creator","GET")).verification,"channel_posting_verified");assert.equal(network.length,0);assert.deepEqual(probes,["getMe","getChat","getMe","getChat","getChatMember"]);
  const review=await call({action:"preview",...draftRequest});
  assert.equal(review.text,body);assert.equal(network.length,0);
  assert.deepEqual(reads[0],[actor,"idea",id]);assert(authCalls.every(c=>c==="creator:posts"));
  assert.equal((await call({action:"publish",...draftRequest,confirm:true,confirmationToken:review.confirmationToken})).messageId,7);
  assert.equal(network.length,1);
  assert.equal((await call({action:"publish",...draftRequest,confirm:true,confirmationToken:review.confirmationToken})).code,"telegram_already_published");
  assert.equal(network.length,1);
  const actualRoutes=await readFile(new URL("../api/index.mjs",import.meta.url),"utf8");
  assert.match(actualRoutes,/'\/api\/creator\/telegram': handlers\.handleCreatorTelegram/);
  const entry=await readFile(new URL("../src/vercel-entry.ts",import.meta.url),"utf8");
  assert.match(entry,/export \{ handleCreatorTelegram \} from "\.\/lib\/creator-telegram-server"/);
});
