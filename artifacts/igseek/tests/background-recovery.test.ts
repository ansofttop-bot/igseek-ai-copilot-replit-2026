import { test } from "node:test";
import assert from "node:assert/strict";
import { readRegisteredJobs, registerJob, forgetJobs, parseRecoveredBackground } from "../src/lib/background-recovery";
const id="8d079f8f-e69e-4abe-8fb4-870e4bfb9fe1";
const chatId="18ee8255-dcc4-4454-b346-13d155015292";
const meta={owner:"alice",id,chatId,position:1,createdAt:new Date().toISOString()};
const storage=()=>{const map=new Map<string,string>();return {getItem:(k:string)=>map.get(k)||null,setItem:(k:string,v:string)=>{map.set(k,v);}};};
test("dispatch registry survives reload, is owner/chat-scoped, deduplicates, and can be forgotten",()=>{
  const state=storage();
  registerJob(state,meta);registerJob(state,meta);
  assert.deepEqual(readRegisteredJobs(state,"alice",chatId),[meta]);
  assert.deepEqual(readRegisteredJobs(state,"bob",chatId),[]);
  assert.deepEqual(readRegisteredJobs(state,"alice","different"),[]);
  forgetJobs(state,"alice",{id});
  assert.deepEqual(readRegisteredJobs(state,"alice"),[]);
});
test("direct recovery validates message identity and browser preview, rejects active SVG",()=>{
  const data={status:"complete",deadline:new Date(Date.now()+1000).toISOString(),
    result:{id,chatId,role:"assistant",content:"Done.",background_preview:{status:"ready",url:"https://example.com/private/path",screenshot:"data:image/svg+xml;base64,AAAA"}}};
  const result=parseRecoveredBackground(data,meta);
  assert.equal(result?.content,"Done.");
  assert.equal(result?.browserPreview?.origin,"https://example.com");
  assert.equal(result?.browserPreview?.screenshot,undefined);
  assert.equal(parseRecoveredBackground({...data,result:{...data.result,chatId:"not-the-chat"}},meta),null);
});
test("a stale running job is rendered as expired, not endlessly spinning",()=>{
  const result=parseRecoveredBackground({status:"running",deadline:new Date(Date.now()-1000).toISOString(),result:{id,chatId,role:"assistant",content:""}},meta);
  assert.equal(result?.status,"failed");
  assert.match(result?.content||"",/не завершилась/);
});
test("local-only recovery keeps complete live answer if cloud commit fails, still scoped",async()=>{
  const {saveLocalBackground,readLocalBackground}=await import("../src/lib/background-recovery");
  const state=storage();
  const wire={status:"complete",deadline:new Date(Date.now()+1000).toISOString(),result:{id,chatId,role:"assistant",content:"Saved locally."}};
  assert.equal(saveLocalBackground(state,meta,wire),true);
  assert.equal(readLocalBackground(state,meta)?.localOnly,true);
  assert.equal(readLocalBackground(state,meta)?.content,"Saved locally.");
  assert.equal(readLocalBackground(state,{...meta,owner:"bob"}),null);
});
