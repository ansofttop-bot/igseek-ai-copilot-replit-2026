// Compiled /api/chat as used by the normal Assistant. Only the provider transport
// is replaced; no keys, real network, cloud data or external actions are needed.
import assert from "node:assert/strict";
import {test} from "node:test";
const up="http://127.0.0.1:1/assistant-low";
process.env.AIKEYS_API_KEY="INERT-FIXTURE";process.env.AIKEYS_BASE_URL=up;
const {POST}=await import("../../api/index.mjs");
const sse=(delta,finish_reason="stop")=>new Response("data: "+JSON.stringify({choices:[{delta,finish_reason}]})+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
async function turn(t,{text,model="instinct",effort="low",call=false,route=false,prior=[],assistantDevice}){
  const streams=[],routers=[],other=[];
  const cvt={name:"convert_units",arguments:'{"value":"36","from":"km/h","to":"m/s"}'};
  const mock=t.mock.method(globalThis,"fetch",async(u,o)=>{
    if(String(u)!==up+"/chat/completions"){other.push(String(u));throw Error("Non-fixture I/O");}
    const q=JSON.parse(o.body);
    if(q.stream===false){
      routers.push(q.messages.some(m=>String(m.content).includes("You are a tool router.")));
      return Response.json({choices:[{message:{content:JSON.stringify(route?{tool:"convert_units",arguments:JSON.parse(cvt.arguments)}:{tool:"none"})}}]});
    }
    streams.push(q);
    if(streams.length===1&&call)return sse({tool_calls:[{index:0,id:"native_convert",type:"function",function:cvt}]},"tool_calls");
    return sse({content:streams.length===1?"Here's an explanation.":"10 m/s"});
  });
  try {
    const r=await POST(new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",
      headers:{"content-type":"application/json"},body:JSON.stringify({workspace:"assistant",browserThreadId:"aede88cd-d282-4cfb-9042-75ba49dea981",agent:"universal",model,reasoningEffort:effort,...(assistantDevice?{assistantDevice}:{}),messages:[...prior,{role:"user",content:text}]})}));
    assert.equal(r.status,200);const frames=await r.text();
    assert.match(frames,/^event: done$/m);assert.deepEqual(other,[]);
    return {streams,routers,frames};
  }finally{mock.mock.restore();}
}
for(const model of ["f1","chat","instinct"])test(model+": complete explanation needs only its actual provider response",async t=>{
  const {streams,routers,frames}=await turn(t,{model,text:"Объясни простыми словами, что такое медиана."});
  assert.equal(streams.length,1);assert.deepEqual(routers,[]);assert.ok(streams[0].tools.some(x=>x.function.name==="convert_units"));
  assert.match(frames,/Here's an explanation/);assert.doesNotMatch(frames,/^event: tool_action$/m);
});
for(const [text,effort] of [["What is photosynthesis?","minimal"],["Привет!","none"],["Объясни простыми словами, чем медиана отличается от среднего.","low"]])test(text,async t=>{
  const {streams,routers}=await turn(t,{text,effort});assert.equal(streams.length,1);assert.deepEqual(routers,[]);
});
test("native function call is still executed unchanged even for a conceptual question",async t=>{
  const {streams,routers}=await turn(t,{text:"What is velocity?",call:true});assert.equal(streams.length,2);assert.deepEqual(routers,[]);
  const receipt=streams[1].messages.find(m=>m.role==="tool"&&m.tool_call_id==="native_convert");assert.equal(JSON.parse(receipt.content).value,"10");
});
for(const text of ["Переведи 36 км/ч в м/с.","How many meters per second is thirty six kilometers per hour?","What is a mile in feet?","Объясни скорость и переведи 36 км/ч в м/с."])test("explicit or implicit action retains real recovery: "+text,async t=>{
  const {streams,routers}=await turn(t,{text,route:true});assert.deepEqual(routers,[true]);assert.equal(streams.length,2);
  const receipt=streams[1].messages.find(m=>m.role==="tool");assert.equal(JSON.parse(receipt.content).value,"10");
});
test("ambiguous confirmation still takes the existing route",async t=>{
  const {routers}=await turn(t,{text:"Да",prior:[{role:"user",content:"Переведи 36 км/ч в м/с."},{role:"assistant",content:"Перевести?"}]});
  assert.deepEqual(routers,[true]);
});
test("higher effort remains unchanged",async t=>{
  const {routers}=await turn(t,{effort:"high",text:"What is photosynthesis?"});assert.deepEqual(routers,[true]);
});


test("Assistant's real model request includes accurate Android feature inventory and platform",async t=>{
  for(const [assistantDevice,pattern] of [["android", /Android device bridge/], ["web", /web\/PWA, with no Android device bridge/], [undefined,/current platform is unknown/]]){
    const {streams}=await turn(t,{text:"Что ты умеешь?",assistantDevice});
    const system=streams[0].messages.filter(m=>m.role==="system").map(m=>m.content).join("\n");
    assert.match(system,/IGseek Action exists in the Assistant/);
    assert.match(system,pattern);
    assert.match(system,/Free: 10 active agent minutes\/day; Pro: 3 active hours\/day; Ultra: no daily time limit/);
    assert.doesNotMatch(JSON.stringify(streams[0].tools),/phoneStart|phoneStep/);
  }
});
