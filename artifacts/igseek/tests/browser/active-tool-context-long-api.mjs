import test from "node:test";
import assert from "node:assert/strict";
const provider="http://127.0.0.1:1/context-qa";
process.env.AIKEYS_API_KEY="fixture";
process.env.AIKEYS_BASE_URL=provider;
const {POST}=await import("../../api/index.mjs");
const sse=x=>new Response("data: "+JSON.stringify({choices:[x]})+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
for(const model of ["f1","chat","instinct"]) test(model+": latest user instructions remain visible after multi-call rounds", async t=>{
  const prompt="Review this reference context for the conversions. " + "A neutral reference sentence. ".repeat(175) + "Convert 18, 36, 54, and 72 km/h to m/s. Output the four values followed by marker QA-CONTEXT-82, no extra prose.";
  const calls=[];
  t.mock.method(globalThis,"fetch",async (u,o)=>{
    assert.equal(String(u),provider+"/chat/completions");
    const body=JSON.parse(o.body);
    if(!body.stream)return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]});
    calls.push(body);
    if(calls.length===1){
      assert.ok(body.tools.some(x=>x.function.name==="convert_units"));
      return sse({finish_reason:"tool_calls",delta:{tool_calls:[18,36,54,72].map((n,i)=>({index:i,id:"conversion"+i,type:"function",function:{name:"convert_units",arguments:JSON.stringify({value:String(n),from:"km/h",to:"m/s"})}}))}});
    }
    const feedback=body.messages.filter(m=>m.role==="tool").map(m=>JSON.parse(m.content));
    assert.deepEqual(feedback.map(x=>x.ok),[true,true,true,true]);
    assert.deepEqual(feedback.map(x=>x.exact_fraction),["5/1","10/1","15/1","20/1"]);
    return sse({finish_reason:"stop",delta:{content:body.messages.some(m=>m.role==="user"&&JSON.stringify(m).includes("QA-CONTEXT-82"))?"5, 10, 15, 20 QA-CONTEXT-82":"5, 10, 15, 20"}});
  });
  const reply=await POST(new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({workspace:"assistant",model,reasoningEffort:"low",messages:[{role:"user",content:prompt}]})}));
  const frames=await reply.text();
  assert.equal(reply.status,200);assert.equal(calls.length,2);
  assert.match(frames,/QA-CONTEXT-82/,"Final inference must retain original latest question even when tool receipts exceed history window.");
});
