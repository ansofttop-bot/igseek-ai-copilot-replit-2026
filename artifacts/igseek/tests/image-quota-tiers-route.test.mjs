import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const {build}=await import(process.env.IGSEEK_TEST_ESBUILD||"../../api-server/node_modules/esbuild/lib/main.js");
const root=fileURLToPath(new URL("../",import.meta.url));
const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("real chat image route enforces server tier, preserves rolling slots and refunds failed operations",async t=>{
  const saved=process.env,dir=await fs.mkdtemp(path.join(os.tmpdir(),"igseek-quota-route-"));
  process.env={NODE_ENV:"test",VERCEL:"1",DATA_DIR:dir,SUPABASE_URL:"https://quota-fixture.invalid",
    SUPABASE_SECRET_KEY:"fixture",AIKEYS_API_KEY:"fixture-text",AIKEYS_BASE_URL:"https://text-fixture.invalid/v1"};
  t.after(async()=>{process.env=saved;await fs.rm(dir,{recursive:true,force:true});delete globalThis.__imageTierFixture;});
  let state=new Map(),calls=[],casReads=0,providerFailure=false,delay=false,textMode="none",textCalls=[];
  const key=(actor,kind)=>actor+"|"+kind;
  const slotState=(actor,kind)=>state.get(key(actor,kind))??null;
  const fixture={
    async authorize(token){
      if(delay&&token==="pro")await new Promise(r=>setTimeout(r,1400));
      if(!/^(?:free|pro|ultra)(?:-[a-z]+)?$/.test(token))return null;
      return {id:token+"-account",isJwt:true,token,signInProvider:"password",client:null};
    },
    async tier(user){
      if(delay&&user.id==="pro-account")await new Promise(r=>setTimeout(r,800));
      const tier=user.id.split("-")[0];return {tier,isUltra:tier==="ultra",isPro:tier!=="free",expiresAt:null};
    },
    async provider(args){
      calls.push({tier:args.tier,weak:args.forcePollinations,mode:args.mode,refs:args.referenceImages?.length??0});
      if(providerFailure)throw Error("Fixture provider rejected image");
      if(args.forcePollinations&&args.mode==="edit")throw Error("Weak model cannot edit reference images");
      return {tier:args.forcePollinations?"free":"pro",dataUrl:png,mimeType:"image/png",modelUsed:"fixture"};
    }
  };
  globalThis.__imageTierFixture=fixture;
  const mods={
    "memory-server":`const f=globalThis.__imageTierFixture;export const getUserFromToken=f.authorize;export const analyzeAndUpdateMemory=async()=>{};export const createMemory=async()=>{};export const deleteMemory=async()=>{};export const loadRelevantMemories=async()=>[];export const listAllMemories=async()=>[];export const updateMemory=async()=>{};`,
    "subscription-server":`export const resolveEffectiveUserTier=globalThis.__imageTierFixture.tier;`,
    "creator-access":`export const creatorAccessForUser=async()=>({role:"member",capabilities:[]});`,
    "openrouter-image":`export const generateImageWithOpenRouter=globalThis.__imageTierFixture.provider;`,
  };
  const bundle=await build({stdin:{contents:`export {handleChatPost} from "./src/routes/api/chat";export {routeImageGeneration,finishImageRoute,refundFailedImageRoute} from "./src/lib/image-tier-router";export {reserveImageSlot,refundImageSlot,completeImageSlot,finalizeImageSlot} from "./src/lib/image-quota-store";`,resolveDir:root},
    platform:"node",bundle:true,format:"cjs",write:false,logLevel:"error",packages:"external",define:{"import.meta.url":JSON.stringify("file://"+root+"src/lib/fixture.cjs")},plugins:[{name:"offline-route-dependencies",setup(b){
      b.onResolve({filter:/\/(memory-server|subscription-server|openrouter-image|creator-access)$/},a=>{
        if(!a.importer.endsWith("/routes/api/chat.ts"))return;
        const key=a.path.split("/").pop();return key in mods?{path:key,namespace:"fixture"}:undefined;
      });
      b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:mods[a.path]}));
    }}]});
  const box={exports:{}};
  new Function("module","exports","require","__dirname","__filename",bundle.outputFiles[0].text)(box,box.exports,createRequire(root+"package.json"),root,root+"fixture.cjs");
  const {handleChatPost,routeImageGeneration,finishImageRoute,refundFailedImageRoute,reserveImageSlot,refundImageSlot,completeImageSlot,finalizeImageSlot}=box.exports;
  t.mock.method(globalThis,"fetch",async(input,init)=>{
    const u=new URL(String(input));
    if(u.hostname==="text-fixture.invalid"){
      const body=JSON.parse(String(init.body)),names=(body.tools||[]).map(t=>t.function.name);
      textCalls.push(names);
      const tool=textMode==="generate"?"generate_image":textMode==="edit"?"edit_image":null;
      const call=tool&&names.includes(tool)&&!body.messages.some(m=>m.role==="tool")?
        {index:0,id:"fixture-tool",type:"function",function:{name:tool,arguments:JSON.stringify({title:"Fixture image",prompt:"A red fox"})}}:null;
      const choice=call?{finish_reason:"tool_calls",delta:{tool_calls:[call]}}:{finish_reason:"stop",delta:{content:"Ок."}};
      if(body.stream===false){
        if(call)return Response.json({choices:[{finish_reason:"tool_calls",message:{tool_calls:[call]}}]});
        return Response.json({choices:[{finish_reason:"stop",message:{content:"Ок."}}]});
      }
      return new Response("data: "+JSON.stringify({choices:[choice]})+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
    }
    assert.equal(u.hostname,"quota-fixture.invalid","no real providers called");
    assert.equal(u.pathname,"/rest/v1/rpc/igseek_image_quota_cas");
    const {p_actor,p_kind,p_previous,p_next}=JSON.parse(String(init.body)),k=key(p_actor,p_kind),before=state.get(k)??null;
    if(!p_next){casReads++;return Response.json(structuredClone(before));}
    if(JSON.stringify(p_previous)!==JSON.stringify(before))return Response.json(false);
    state.set(k,structuredClone(p_next));return Response.json(true);
  });
  const ask=async(tier,content="Сгенерируй фото лисы",extra={})=>{
    const res=await handleChatPost(new Request("https://fixture.invalid/api/chat",{method:"POST",
      headers:{"content-type":"application/json",authorization:"Bearer "+tier},
      body:JSON.stringify({workspace:"chat",messages:[{role:"user",content}],
        imageQuota:{used:0,resetAt:0},...extra})}));
    assert.equal(res.status,200);return await res.text();
  };
  const delivered=frames=>/^event: image$/m.test(frames);
  for(let i=0;i<5;i++)assert(delivered(await ask("free")));
  const freeLimit=await ask("free");assert.match(freeLimit,/event: image_limit/);
  assert(!delivered(freeLimit));assert.equal(calls.length,5);assert(calls.every(c=>c.tier==="free"&&c.weak));
  assert.equal(slotState("uid:free-account","free").slots.length,5);
  calls.length=0;
  delay=true;assert(delivered(await ask("pro")));delay=false;
  assert.equal(calls[0].tier,"pro");assert.equal(calls[0].weak,false,"auth/tier latency cannot downgrade paid request");
  providerFailure=true;assert.match(await ask("pro"),/event: image_error/);providerFailure=false;
  assert.equal(slotState("uid:pro-account","pro").slots.length,1,"definite failure refunds Pro");
  for(let i=0;i<4;i++)assert(delivered(await ask("pro")));
  const over=await ask("pro");assert(delivered(over));assert.match(over,/event: image_fallback_notice/);
  assert.equal(calls.at(-1).weak,true);assert.equal(calls.at(-1).tier,"pro");
  assert.equal(slotState("uid:pro-account","pro").slots.length,5);
  const edit=await ask("pro","Отредактируй фото",{imageMode:true,userAttachments:[{id:"fixture",name:"ref.png",type:"image/png",dataUrl:png}]});
  assert.match(edit,/event: image_error/);assert(!delivered(edit));assert.equal(calls.at(-1).mode,"edit");assert.equal(calls.at(-1).weak,true);
  assert.equal(slotState("uid:pro-account","pro").slots.length,5);
  const freeEdit=await ask("free-edit","Отредактируй фото",{imageMode:true,userAttachments:[{id:"fixture",name:"ref.png",type:"image/png",dataUrl:png}]});
  assert.match(freeEdit,/event: image_error/);assert(!delivered(freeEdit));assert.equal(calls.at(-1).mode,"edit");
  assert.equal(slotState("uid:free-edit-account","free").slots.length,0);
  const beforeUltra=casReads;calls.length=0;
  for(let i=0;i<7;i++)assert(delivered(await ask("ultra")));
  assert.equal(casReads,beforeUltra);assert(calls.every(c=>c.tier==="pro"&&!c.weak));assert.equal(slotState("uid:ultra-account","pro"),null);
  const beforeInvalid=calls.length;assert(!delivered(await ask("invalid")));assert.equal(calls.length,beforeInvalid);
  // The actual tool-dispatch path and model-ignores-tool recovery use the
  // same entitlement selection and one successful reservation as direct.
  calls.length=0;textCalls.length=0;textMode="generate";
  const toolImage=await ask("pro-tool","Нарисуй лису");
  assert(delivered(toolImage),toolImage);assert(textCalls.some(x=>x.includes("generate_image")));
  assert.equal(calls.length,1);assert.equal(calls[0].weak,false);
  assert.equal(slotState("uid:pro-tool-account","pro").slots.length,1);
  calls.length=0;textCalls.length=0;textMode="none";
  const recovered=await ask("free-recovery","Нарисуй лису");
  assert(delivered(recovered),recovered);assert(textCalls.some(x=>x.includes("generate_image")));
  assert.equal(calls.length,1);assert.equal(calls[0].weak,true);
  assert.equal(slotState("uid:free-recovery-account","free").slots.length,1);
  calls.length=0;textCalls.length=0;textMode="edit";
  const edited=await ask("ultra-edit","Перекрась фото в красный цвет",{userAttachments:[{id:"fixture",name:"ref.png",type:"image/png",dataUrl:png}]});
  assert(delivered(edited),edited);assert(textCalls.some(x=>x.includes("edit_image")));
  assert.equal(calls.length,1);assert.equal(calls[0].mode,"edit");assert.equal(calls[0].weak,false);
  assert.equal(slotState("uid:ultra-edit-account","pro"),null);
  // Preserve old timestamped slots despite old fixed resetAt. Only the oldest
  // slot expires at the exact rolling boundary; not all five at once.
  const now=Date.now(),window=7200000,actor="uid:rolling-fixture";
  let clock=now;t.mock.method(Date,"now",()=>clock);
  state.set(key(actor,"free"),{slots:[0,1,2,3,4].map(i=>({id:"old-"+i,at:now-window+1000+i*10000})),resetAt:now+86400000});
  let denied=await reserveImageSlot(actor,"free");assert.equal(denied.allowed,false);assert.equal(denied.resetAt,now+1000);
  clock=now+1000;let renewed=await reserveImageSlot(actor,"free");assert(renewed.allowed);assert.equal(renewed.used,5);assert.equal(renewed.resetAt,now+11000);
  assert(!(await reserveImageSlot(actor,"free")).allowed);
  completeImageSlot(renewed.id);await refundImageSlot(actor,"free",renewed.id);assert(!(await reserveImageSlot(actor,"free")).allowed);
  // Concurrency and CAS retries across both Free and Pro are real store code.
  for(const kind of ["free","pro"]){
    const who=randomUUID();const results=await Promise.all(Array.from({length:10},()=>reserveImageSlot(who,kind)));
    const accepted=results.filter(x=>x.allowed);assert.equal(accepted.length,5);
    await refundImageSlot(who,kind,accepted[0].id);await refundImageSlot(who,kind,accepted[0].id);
    assert((await reserveImageSlot(who,kind)).allowed);assert(!(await reserveImageSlot(who,kind)).allowed);
  }
  const finishedActor="success-clock";
  const initial=clock,successful=await reserveImageSlot(finishedActor,"pro");
  clock+=15*60000;
  await finalizeImageSlot(finishedActor,"pro",successful.id);completeImageSlot(successful.id);
  assert.equal(slotState(finishedActor,"pro").slots[0].at,clock);
  clock=initial+window;
  const stillReserved=await reserveImageSlot(finishedActor,"pro");
  assert.equal(stillReserved.used,2,"rolling successful slot is measured from delivery, not start");
  // An advanced dispatch aborted afterwards can have ambiguous delivery;
  // keep its slot, but safe pre-dispatch cancellation releases it.
  const r1=await routeImageGeneration("abort-case","pro");
  await refundFailedImageRoute("abort-case",r1,new DOMException("cancelled","AbortError"),true);
  assert.equal(slotState("abort-case","pro").slots.length,0);
  const r2=await routeImageGeneration("abort-case","pro");r2.providerStarted=true;
  await refundFailedImageRoute("abort-case",r2,new DOMException("cancelled","AbortError"),true);
  assert.equal(slotState("abort-case","pro").slots.length,1);
});
