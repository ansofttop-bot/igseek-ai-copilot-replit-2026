import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BLANK, DRAFT_LIMIT, FIELD_LIMIT, LABELS, BRIEF_FIELDS, addBriefToDraft, briefKey, changeBrief, loadBrief, previewBrief } from "../src/lib/assistant-brief.ts";

const storeFactory=()=>{
  const data=new Map<string,string>();
  return {data,getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v)},removeItem:(k:string)=>{data.delete(k)}};
};
const k=briefKey("owner-fixture","thread-1");
const note={goal:"Release A",decisions:"Keep blue",constraints:"No spending"};
test("new chat starts empty; storage is not written automatically",()=>{
  const s=storeFactory();assert.deepEqual(loadBrief(()=>s,k),{ok:true,raw:null,value:BLANK});assert.equal(s.data.size,0);
});
test("manual save, reload, edit, remove; previous saved text not included after removal",()=>{
  const s=storeFactory(),get=()=>s;assert.equal(changeBrief(get,k,null,note),"ok");
  const raw=s.getItem(k)!;assert.deepEqual(loadBrief(get,k),{ok:true,raw,value:note});
  assert.equal(changeBrief(get,k,raw,{...note,decisions:"Keep red"}),"ok");
  assert.doesNotMatch(s.getItem(k)!,/Keep blue/);
  assert.equal(changeBrief(get,k,s.getItem(k),null),"ok");assert.equal(s.data.size,0);
});
test("scoped to device/account/chat; delimiter tuples cannot collide and anonymous missing scope rejected",()=>{
  assert.throws(()=>briefKey("","t"));assert.throws(()=>briefKey("a",""));
  const keys=[k,briefKey("owner-fixture","thread-2"),briefKey("second-user","thread-1"),briefKey("A:B","C"),briefKey("A","B:C")];
  const s=storeFactory();changeBrief(()=>s,k,null,note);assert.equal(new Set(keys).size,keys.length);
  for(const key of keys.slice(1))assert.deepEqual(loadBrief(()=>s,key),{ok:true,raw:null,value:BLANK});
});
test("missing, corrupt, oversize or unrecognized stored briefs reveal no contents",()=>{
  const s=storeFactory();for(const raw of ["null","[]","not JSON","x".repeat(10_001),JSON.stringify({v:2,fields:note}),JSON.stringify({v:1,fields:{...note,goal:42}}),JSON.stringify({v:1,fields:{...note,extra:"unexpected"}})]) {
    s.setItem(k,raw);const loaded=loadBrief(()=>s,k);assert.deepEqual(loaded,{ok:false,reason:"corrupt",raw});
    assert.equal(changeBrief(()=>s,k,raw,null),"ok");
  }
});
test("blocked web storage never reports a read or save success",()=>{
  const bad=()=>{throw Error("blocked")};
  assert.deepEqual(loadBrief(bad,k),{ok:false,reason:"unavailable"});assert.equal(changeBrief(bad,k,null,note),"failed");
});
test("discarded writes/deletes/quota errors never report success",()=>{
  const s=storeFactory();assert.equal(changeBrief(()=>({...s,setItem(){}}),k,null,note),"failed");
  assert.equal(changeBrief(()=>({...s,setItem(){throw Error("quota")}}),k,null,note),"failed");
  changeBrief(()=>s,k,null,note);assert.equal(changeBrief(()=>({...s,removeItem(){}}),k,s.getItem(k),null),"failed");
});
test("another window's saved change cannot be overwritten/deleted by a known stale snapshot",()=>{
  const s=storeFactory();changeBrief(()=>s,k,null,note);const before=s.getItem(k);
  assert.equal(changeBrief(()=>s,k,null,{...note,goal:"stale"}),"changed");assert.equal(changeBrief(()=>s,k,null,null),"changed");assert.equal(s.getItem(k),before);
});
test("only explicit nonempty selected sections, ordered and labeled, without rewriting unicode",()=>{
  const fields={goal:"  Цель 🦊 ",decisions:"Проверено",constraints:"   "};
  assert.equal(previewBrief(fields,["constraints","goal","goal"],false),"Памятка диалога\nЦель: Цель 🦊");
  assert.equal(previewBrief(fields,[],true),"");assert.equal(previewBrief(fields,["constraints"],false),"");
  assert.equal(previewBrief(note,["constraints","goal"],true),"Conversation brief\nGoal: Release A\nConstraints: No spending");
});
test("invalid field length rejected, not silently truncated; bounded preview matches original limit",()=>{
  const s=storeFactory();const tooLarge={...note,goal:"x".repeat(FIELD_LIMIT+1)};
  assert.equal(changeBrief(()=>s,k,null,tooLarge),"failed");assert.equal(previewBrief(tooLarge,["goal"],true),"");
  assert.equal(changeBrief(()=>s,k,null,BLANK),"failed");assert.equal(s.data.size,0);
  const max=Object.fromEntries(BRIEF_FIELDS.map(key=>[key,"x".repeat(FIELD_LIMIT)])) as typeof note;
  const maxSize=Object.values(LABELS.en).reduce((a,label)=>a+label.length+2+FIELD_LIMIT+1,0)+"Conversation brief".length;
  assert.equal(previewBrief(max,BRIEF_FIELDS,true).length,maxSize);
});
test("composer append preserves the exact current text, rejects duplicate tail and overbudget insertion",()=>{
  const block=previewBrief(note,["goal"],true);
  assert.equal(addBriefToDraft("Draft \n",block),"Draft \n\n\n"+block);
  assert.equal(addBriefToDraft("",block),block);assert.equal(addBriefToDraft(block,block),null);
  assert.equal(addBriefToDraft("Draft\n\n"+block,block),null);assert.equal(addBriefToDraft("Draft",""),null);
  const exact="a".repeat(DRAFT_LIMIT-block.length-2);assert.equal(addBriefToDraft(exact,block)?.length,DRAFT_LIMIT);assert.equal(addBriefToDraft(exact+"a",block),null);
});
test("assistant integration is a signed-in per-thread inline action; insertion only updates visible composer",()=>{
  const view=readFileSync(new URL("../src/components/assistant/AssistantChatView.tsx",import.meta.url),"utf8");
  const wiring=view.split("const inlineTool=(slot:InlineAction)=>{")[1]?.split("// Direct local access")[0];
  assert.ok(wiring);assert.match(wiring,/if\(!uid\|\|isGuest\|\|slot\.owner!==uid\|\|slot\.scope!==routeScope\)return null/);
  assert.match(wiring,/case "brief":return <AssistantBrief inline onClose=\{closeInline\} uid=\{uid\} thread=\{threadId\}/);
  assert.match(view,/<AssistantThreadView key=\{history\.activeId\}/);
  const insertion=view.split("const insertDraft=(block:string)=>{")[1]?.split("const inlineTool=")[0];
  assert.ok(insertion);assert.match(insertion,/auth\.currentUser\?\.uid!==uid/);assert.match(insertion,/addBriefToDraft\(input,block\)/);
  assert.match(insertion,/setInput\(next\);clearConversationAction\(true,/);
  assert.doesNotMatch(insertion,/sendMessage|fetch\(|saveAssistantTurn|chatWithGitHub/);
  const feature=readFileSync(new URL("../src/components/assistant/AssistantBrief.tsx",import.meta.url),"utf8");
  assert.match(feature,/briefKey\(uid,thread\)/);assert.doesNotMatch(feature,/fetch\(|sendBeacon|XMLHttpRequest|navigator\.clipboard|firebase/);
});
