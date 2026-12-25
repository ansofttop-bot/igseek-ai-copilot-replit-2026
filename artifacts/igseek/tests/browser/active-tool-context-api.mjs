import {test} from 'node:test';
import assert from 'node:assert/strict';
const up="http://127.0.0.1:1/context-cycle-ten";
process.env.AIKEYS_API_KEY="INERT-FIXTURE";
process.env.AIKEYS_BASE_URL=up;
const {POST}=await import("../../api/index.mjs");
const sse=(...cs)=>new Response(cs.map(c=>"data: "+JSON.stringify({choices:[c]})+"\n\n").join("")+"data: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
const userText="Convert the values 36 km/h and 72 km/h, compare the units twice and preserve the exact project instruction QA_CONTEXT_MARKER_493.";
const call=(id,n)=>({index:0,id:"convert_"+id,type:"function",function:{name:"convert_units",arguments:JSON.stringify({value:String(36+36*n),from:"km/h",to:"m/s"})}});
for(const [model,rounds] of [["f1",3],["chat",5],["instinct",7]])test(model+" active user and tool receipts survive every bounded tool round",async t=>{
  const payloads=[]; let planner=0;
  const mock=t.mock.method(globalThis,"fetch",async(u,o)=>{
    assert.equal(String(u),up+"/chat/completions");
    const q=JSON.parse(o.body);
    if(q.stream===false){planner++;return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]})}
    payloads.push(q.messages); const n=payloads.length;
    const tools=(q.tools||[]).map(t=>t.function.name);
    if(n<=rounds && tools.includes("convert_units"))return sse({delta:{tool_calls:[call(n,n)]},finish_reason:"tool_calls"});
    return sse({delta:{content:"Return the computed units."},finish_reason:"stop"});
  }); t.after(()=>mock.mock.restore());
  const msgs=[{role:"user",content:"Earlier context."},{role:"assistant",content:"Okay."},{role:"user",content:userText}];
  const r=await POST(new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({workspace:"assistant",model,reasoningEffort:"low",messages:msgs})}));
  const frames=await r.text();
  assert.equal(r.status,200);assert.equal(planner,0);
  assert.match(frames,/event: done/); assert.equal(payloads.length,rounds+1,"no additional model calls");
  for(let i=0;i<payloads.length;i++){
    const q=payloads[i],users=q.filter(m=>m.role==="user").map(m=>m.content);
    assert.ok(users.includes(userText),`${model} round ${i} evicted the active user`);
    const tool=q.filter(m=>m.role==="tool").map(m=>m.tool_call_id);
    assert.deepEqual(tool,Array.from({length:i},(_,j)=>"convert_"+(j+1)));
  }
});
