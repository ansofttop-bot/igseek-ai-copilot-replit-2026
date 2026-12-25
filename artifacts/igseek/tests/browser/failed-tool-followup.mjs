// Production-shaped /api/chat, mocked provider transport only. No account or real upstream.
import assert from "node:assert/strict";
import {test} from "node:test";

const endpoint = "http://127.0.0.1:1/prior-image-test";
process.env.AIKEYS_API_KEY = "local-fixture";
process.env.AIKEYS_BASE_URL = endpoint;
const {POST} = await import("../../api/index.mjs");
const previousGeneratedImage = {dataUrl:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jkmkAAAAASUVORK5CYII=",messageIndex:1};
const encoder = (delta, finish_reason) => new Response("data: "+JSON.stringify({choices:[{delta,finish_reason}]})+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
async function turn(t, {prior=false, tool=false, fail=true, args, ru=false, cancel=false}) {
  const calls=[], foreign=[];
  const ctl = new AbortController();
  const fake = t.mock.method(globalThis,"fetch",async (input,opts)=>{
    const url = String(input); if(url !== endpoint + "/chat/completions") {foreign.push(url);throw Error("Non-fixture I/O");}
    calls.push(JSON.parse(opts.body));
    if(tool && calls.length===1)
      return encoder({tool_calls:[{index:0,id:"native_convert",type:"function",function:{name:"convert_units",arguments:JSON.stringify(args??{value:"36",from:"km/h",to:"m/s"})}}]},"tool_calls");
    if(cancel){ctl.abort();throw new DOMException("cancelled","AbortError");}
    if(fail)throw Error("keyvault24_header_timeout");
    return encoder({content:"Complete answer."},"stop");
  });
  const req = new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",signal:ctl.signal,headers:{"content-type":"application/json"},
    body:JSON.stringify({workspace:tool?"assistant":"chat",agent:tool?"universal":"coder",model:"instinct",reasoningEffort:"low",
      messages:[{role:"user",content:"Draw a flower."},{role:"assistant",content:"Here it is."},{role:"user",content:tool?(ru?"Переведи 36 км/ч в м/с.":"Convert 36 km/h to m/s."):"What is a median?"}],
      ...(prior?{previousGeneratedImage}:{})})});
  try {
    const r=await POST(req);assert.equal(r.status,200);const raw=await r.text();assert.deepEqual(foreign,[]);
    const frames=[...raw.matchAll(/^event: ([\w_]+)\ndata: ([^\n]*)$/gm)].map(([,event,data])=>({event,data:JSON.parse(data)}));
    return {calls,frames,events:frames.map(x=>x.event),text:frames.filter(x=>x.event==="delta").map(x=>x.data).join("")};
  } finally { fake.mock.restore(); }
}
for(const prior of [true,false]){
  test("timeout before any output is an error; prior image="+prior,async t=>{
    const {events,calls}=await turn(t,{prior});assert.deepEqual(events,["error"]);assert.equal(calls.length,1);
  });
  test("a complete reply is unaffected; prior image="+prior,async t=>{
    const {events,calls,text}=await turn(t,{prior,fail:false});assert.deepEqual(events,["delta","done"]);assert.equal(text,"Complete answer.");assert.equal(calls.length,1);
  });
  test("failed final explanation preserves actual conversion and marks partial; prior image="+prior,async t=>{
    const {events,calls,text,frames}=await turn(t,{prior,tool:true});assert.equal(calls.length,2);
    assert.deepEqual(frames.filter(x=>x.event==="tool_activity").map(x=>x.data.state),["running","complete"]);
    // Assistant treats stream_warning as terminal; a fallback arriving later is invisible.
    assert.deepEqual(events.slice(-3),["delta","stream_warning","done"]);
    assert.match(text,/36 km\/h = 10 m\/s/);assert.match(text,/No final answer/);assert.doesNotMatch(text,/Image created/);assert.ok(!events.includes("image"));
  });
}
test("a failed conversion yields no invented numerical result or image",async t=>{
  const {events,calls,text,frames}=await turn(t,{tool:true,prior:true,ru:true,args:{value:"36",from:"km",to:"K"}});
  assert.equal(calls.length,2);assert.ok(events.includes("stream_warning"));assert.ok(frames.some(x=>x.event==="tool_activity"&&x.data.state==="failed"));
  assert.equal(text,"Итоговый ответ после вызова инструмента не получен.");assert.doesNotMatch(text,/Image created|[=≈]/);
});
test("rounded conversion uses an approximate sign, not false exactness",async t=>{
  const {text}=await turn(t,{tool:true,args:{value:"1",from:"km/h",to:"m/s",decimal_places:2}});
  assert.match(text,/1 km\/h ≈ 0\.28 m\/s/);
});
test("successful synthesis does not add fallback or partial warning",async t=>{
  const {events,calls,text}=await turn(t,{tool:true,prior:true,fail:false});assert.equal(calls.length,2);
  assert.equal(text,"Complete answer.");assert.ok(!events.includes("stream_warning"));
});
test("a deliberate cancellation does not fabricate or retry a final answer",async t=>{
  const {calls,text,events}=await turn(t,{tool:true,prior:true,cancel:true});assert.equal(calls.length,2);
  assert.equal(text,"");assert.ok(!events.includes("error")&&!events.includes("stream_warning")&&!events.includes("done"));
});
