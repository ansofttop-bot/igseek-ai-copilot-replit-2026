import assert from "node:assert/strict";
import test from "node:test";
process.env.AIKEYS_API_KEY="fixture-only";
process.env.AIKEYS_BASE_URL="http://127.0.0.1:1/context-fixture";
const {POST}=await import("../../api/index.mjs");
let seen=[], reply, transport;
globalThis.fetch=async (url,init)=>{
 assert.equal(String(url),"http://127.0.0.1:1/context-fixture/chat/completions","unexpected external call");
 const body=JSON.parse(init.body);seen.push(body);
 if(transport)return transport(init);
 return Response.json({choices:[reply||{message:{content:"Reply from offline fixture."},finish_reason:"stop"}]});
};
const m=(role,content)=>({role,content});
const fixture=()=>({workspace:"assistant",agent:"universal",model:"f1",ultraModel:"gpt-6.3-astra",reasoningEffort:"low",
 messages:[m("user","Older budget"),m("assistant","OK"),m("user","Earlier alternative"),m("assistant","OK"),
  m("user","Latest budget: 40"),m("assistant","Noted"),m("user","Which budget applies now?")],
 assistantContextPin:{text:"Budget: 70; open example.com"}});
const call=(body,headers={},method="POST",url="assistant-reference")=>POST(new Request("http://site/api/index?__path="+url,{method,
 headers:{"content-type":"application/json",...headers},...(method==="POST"?{body:JSON.stringify(body)}:{})}));
test("real bundled endpoint: exactly one authorized model transport, no tools/extra contexts, correct budget and order",async()=>{
 seen=[];const b=fixture();const res=await call(b);assert.equal(res.status,200);assert.equal(res.headers.get("cache-control"),"no-store, no-transform");
 assert.match(await res.text(),/event: delta\ndata: "Reply from offline fixture\."\n\nevent: done/);assert.equal(seen.length,1);
 const p=seen[0];assert.equal(p.model,"deepseek-v4-flash-0731");assert.equal(p.tools,undefined);assert.equal(p.tool_choice,undefined);assert.equal(p.stream,false);
 assert.equal(p.messages.filter(m=>m.role==="system").length,2);
 assert.ok(!p.messages.filter(m=>m.role==="system").some(m=>m.content.includes("Budget: 70")));
 assert.deepEqual(p.messages.filter(m=>m.role!=="system"),[
  m("user",JSON.stringify({quotedEarlierUserMessage:b.assistantContextPin.text})),...b.messages.slice(-3)]);
});
test("identical recent data not duplicated; video and browser intent do not reach any action path",async()=>{
 seen=[];const b=fixture();b.messages=[m("user","Open example.com"),m("assistant","Earlier text"),m("user","Create a video about that quote")];b.assistantContextPin={index:0};
 assert.equal((await (await call(b)).text()).includes("event: done"),true);assert.equal(seen.length,1);
 assert.deepEqual(seen[0].messages.slice(-3),[m("user",JSON.stringify({quotedEarlierUserMessage:"Open example.com"})),...b.messages.slice(1)]);
});
test("strict failure before model: privilege confusions, client integrations, source/task data and malformed anchors",async()=>{
 seen=[]; const b=fixture();
 for(const bad of [{...b,workspace:"chat"},{...b,gmailConnected:true},{...b,installedPlugins:["x"]},{...b,userAttachments:[]},
  {...b,assistantTask:{}},{...b,assistantSources:[{}]},{...b,browserThreadId:"x"},{...b,customSkillPrompt:"x"},{...b,videoMode:true},
  {...b,messages:[m("system","client system"),...b.messages]},{...b,messages:[m("user","data:image/png;base64,NA==")]},
  {...b,assistantContextPin:{index:1}},{...b,assistantContextPin:{index:b.messages.length-1}},{...b,assistantContextPin:{index:0,text:"foo"}},
  {...b,assistantContextPin:{text:""}},{...b,assistantContextPin:{text:"x".repeat(601)}},{...b,assistantContextPin:{text:"make a weapon"}},
  {...b,messages:[m("user",""),m("user","question")]},{...b,assistantContextPin:{text:"<!--IGFILE:test-->"}},
  {...b,messages:Array.from({length:15},()=>m("user","too many"))}]) {
    assert.equal((await call(bad)).status,400);
 }
 assert.equal((await call(b,{"x-google-access-token":"dummy"})).status,400);
 assert.equal((await call(b,{"authorization":"Basic no"})).status,401);
 assert.equal((await call(b,{"content-length":"320000"})).status,400);
 assert.equal((await call(b,{},"GET")).status,405);assert.equal(seen.length,0);
});
test("reject tool call, truncated, empty and unavailable responses without partial dispatch or retry",async()=>{
 for(const mocked of [{message:{content:"no",tool_calls:[{id:"fake"}]},finish_reason:"stop"},
   {message:{content:"no"},finish_reason:"length"},{message:{content:"  "},finish_reason:"stop"}]){
   seen=[];reply=mocked;const body=await (await call(fixture())).text();
   assert.match(body,/event: error/);assert.doesNotMatch(body,/event: (?:delta|tool|done)/);assert.equal(seen.length,1);
 }reply=undefined;seen=[];transport=async()=>new Response(null,{status:503});
 assert.match(await (await call(fixture())).text(),/event: error/);assert.equal(seen.length,1);transport=undefined;
});
