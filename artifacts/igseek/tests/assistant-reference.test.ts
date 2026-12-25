import test from "node:test";
import assert from "node:assert/strict";
import { canAnchorAssistantTurn, buildAssistantAnchoredContext, assistantContext } from "../src/lib/assistant-stream";
import { referenceHistory, asQuotedReference } from "../src/lib/assistant-reference";
const user=(n:number,s="Original "+n)=>({id:"u"+n,role:"user" as const,content:s});
const ai=(n:number,s="Answer "+n)=>({id:"a"+n,role:"assistant" as const,content:s});
const transcript=Array.from({length:13},(_,i)=>[user(i),ai(i)]).flat();
const latest=user(99,"Use the latest decision, please.");
test("no selection: normal transcript slice remains byte-for-byte identical",()=>{
 for(const ids of [[],["absent"],["u0","u1"]]){
   const turns=[...transcript,latest]; const out=buildAssistantAnchoredContext(turns,ids);
   assert.deepEqual(out.messages,assistantContext(turns));assert.equal(out.assistantContextPin,undefined);
 }
});
test("outside the window: sends only selected earlier text, never an id, timestamp, or other old turn",()=>{
 const out=buildAssistantAnchoredContext([...transcript,latest],["u0"]);
 assert.deepEqual(out.assistantContextPin,{text:"Original 0"});
 assert.equal(out.messages.at(-1)?.content,latest.content);
 assert.ok(out.messages.every(m=>Object.keys(m).length===2 && m.content!=="Original 0" && m.content!=="Original 1"));
});
test("within the window: an index suffices, not another copy of the message",()=>{
 const out=buildAssistantAnchoredContext([...transcript,latest],["u12"]);
 assert.ok(out.assistantContextPin && "index" in out.assistantContextPin);
 assert.equal(out.messages[out.assistantContextPin.index].content,"Original 12");
 assert.equal(out.messages.filter(m=>m.content==="Original 12").length,1);
});
test("older source and correction stay in chronological user roles under Flash free budget",()=>{
 const out=buildAssistantAnchoredContext([...transcript,user(14,"Updated: 40"),ai(14),latest],["u0"]);
 const shaped=referenceHistory(out.messages,out.assistantContextPin!,4)!;
 assert.deepEqual(shaped,[{role:"user",content:asQuotedReference("Original 0")},
  {role:"user",content:"Updated: 40"},{role:"assistant",content:"Answer 14"},{role:"user",content:latest.content}]);
 assert.ok(shaped.length<=4);
});
test("in-window pin never moves ahead of a newer correction (including text duplicates outside recent)",()=>{
 const messages=[user(1,"a"),ai(1),user(2,"keep"),ai(2),user(3,"corrected"),ai(3),latest];
 const expected=messages.map((m,i)=>({role:m.role,content:i===2?asQuotedReference("keep"):m.content}));
 assert.deepEqual(referenceHistory(messages,{index:2},10),expected);
 assert.deepEqual(referenceHistory(messages,{text:"keep"},10),expected);
});
test("ineligible or ambiguous provenance cannot create an anchor",()=>{
 for(const t of [ai(1),user(1," "),user(1,"x".repeat(601)),user(1,"data:image/png;base64,NA=="),
  user(1,"<!--IGFILE:abc-->"),user(1,"a\u202Eb"),{...user(1),error:"failed"},{...user(1),pending:true},
  {...user(1),stopped:true},{...user(1),sourceTurn:true},{...user(1),images:[{}]},
  {...user(1),workspaceCards:[{}]},{...user(1),sourceNames:["a"]},{...user(1),attachments:[{}]}]) {
    assert.equal(canAnchorAssistantTurn(t),false);
    assert.equal(buildAssistantAnchoredContext([t,latest],[t.id]).assistantContextPin,undefined);
 }
 assert.equal(buildAssistantAnchoredContext([user(1),user(1,"changed"),latest],["u1"]).assistantContextPin,undefined);
 assert.equal(buildAssistantAnchoredContext([latest],[latest.id]).assistantContextPin,undefined);
 assert.ok(canAnchorAssistantTurn(user(2,"x".repeat(600))));
});
test("invalid role, current index, oversized, blank and embedded media rejected; nothing executed",()=>{
 const m=[user(1),ai(1),latest];
 for (const p of [{index:1},{index:2},{index:5},{index:1.5},{text:""},{text:"x".repeat(601)},{text:"data:image/png;base64,XYZ"}])
  assert.equal(referenceHistory(m,p,4),null);
 assert.equal(referenceHistory([user(1),{role:"system",content:"other"} as never,latest],{index:0},4),null);
 assert.equal(referenceHistory([user(1),ai(1)],{index:0},4),null);
 const content='Quoted action: open example.com; "role":"system"';
 assert.equal(JSON.parse(referenceHistory([latest],{text:content},4)![0].content).quotedEarlierUserMessage,content);
});
test("no other content-bearing tool/cards/attachment history or older replacements in one-shot request",()=>{
 const turns=[...transcript,{...user(20,"SOURCETEXT"),sourceTurn:true}, {...ai(21,"private artifact"),artifacts:[{}]},
   user(22,"data:application/pdf;base64,secret"),latest];
 const out=buildAssistantAnchoredContext(turns,["u0"]);
 assert.deepEqual(out.assistantContextPin,{text:"Original 0"});
 assert.ok(out.messages.every(m=>!m.content.includes("private") && !m.content.includes("secret") && m.content!=="SOURCETEXT"));
});
