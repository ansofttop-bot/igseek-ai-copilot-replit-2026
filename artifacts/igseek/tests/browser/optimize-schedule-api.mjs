// Run after the production Vercel handler build. Mock ONLY the upstream model.
// This uses the same workspace, route, model and SSE protocol as AssistantChatView.
import { test } from "node:test";
import assert from "node:assert/strict";
const provider = "http://127.0.0.1:1/computation-fixture";
process.env.AIKEYS_API_KEY = "local-computation-fixture";
process.env.AIKEYS_BASE_URL = provider;
const {POST} = await import("../../api/index.mjs");
const sse = x => new Response("data: "+JSON.stringify({choices:[x]})+"\n\ndata: [DONE]\n\n",
  {headers:{"content-type":"text/event-stream"}});

async function ask(t,prompt,tool,args,answer, shouldSucceed=true) {
  const calls = [], receipts = [], rejectedTargets = [];
  t.mock.method(globalThis,"fetch",async (target,init) => {
    if(String(target) !== provider+"/chat/completions") { rejectedTargets.push(String(target)); throw new Error("Network disabled in fixture"); }
    const body = JSON.parse(init.body);
    if(body.stream === false) return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]});
    const names = (body.tools||[]).map(t=>t.function.name);
    calls.push(names);
    const feedback = body.messages.find(m=>m.role==="tool"&&m.tool_call_id==="verified_result");
    if(feedback) {
      const result = JSON.parse(feedback.content); receipts.push(result);
      return sse({finish_reason:"stop",delta:{content:answer(result)}});
    }
    // Return a terminal answer if the tool is missing, so a failed routing assertion
    // doesn't trigger retries or a test hang.
    if(!names.includes(tool) || calls.length>2)
      return sse({finish_reason:"stop",delta:{content:"No verified computation."}});
    return sse({finish_reason:"tool_calls",delta:{tool_calls:[{index:0,id:"verified_result",type:"function",
      function:{name:tool,arguments:JSON.stringify(args)}}]}});
  });
  const req = new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",
    headers:{"content-type":"application/json"},body:JSON.stringify({workspace:"assistant",model:"instinct",
      agent:"universal",reasoningEffort:"low",messages:[{role:"user",content:prompt}]})});
  const response = await POST(req); assert.equal(response.status,200);
  const frames = await response.text();
  assert.deepEqual(rejectedTargets,[]);
  assert.ok(calls[0]?.includes(tool),"tool offered in ordinary Assistant conversation");
  assert.equal(calls.length,2,"exactly one tool decision and one verified answer, no new model pass");
  assert.equal(receipts.length,1); assert.equal(receipts[0].ok,shouldSucceed);
  const activity = [...frames.matchAll(/^event: tool_activity\ndata: (.+)$/gm)].map(m=>JSON.parse(m[1])).filter(e=>e.tool===tool);
  assert.deepEqual(activity.map(e=>e.state),["running",shouldSucceed ? "complete" : "failed"]);
  assert.ok(activity.every(e=>typeof e.detail==="undefined"),"no private arguments in progress frames");
  assert.match(frames,/^event: done$/m);
  return {frames,result:receipts[0]};
}
test("Assistant offers the exact optimizer, dispatches model arguments and streams a receipt-based answer", async t => {
  const {result,frames}=await ask(t,"Find the lowest weighted tardiness order for jobs A (duration 3, due 6), B (duration 1, due 1).",
    "optimize_schedule",{jobs:[{id:"A",duration:3,due:6},{id:"B",duration:1,due:1}],candidate:["A","B"]},
    r=>"Order: "+r.optimal.order.join(", ")+". Penalty: "+r.optimal.penalty+".");
  const artifacts=[...frames.matchAll(/^event: artifact\ndata: (.+)$/gm)].map(m=>JSON.parse(m[1]));
  assert.equal(artifacts.length,1); assert.equal(artifacts[0].kind,"schedule_scenario");
  assert.equal(artifacts[0].language,"igseek-schedule-scenario"); assert.equal(artifacts[0].id,"verified_result");
  assert.deepEqual(JSON.parse(artifacts[0].content),{version:1,input:{jobs:[
    {id:"A",duration:3,due:6,weight:1},{id:"B",duration:1,due:1,weight:1}],setup:0,precedence:[]}});
  assert.deepEqual(result.optimal.order,["B","A"]); assert.equal(result.optimal.penalty,0);
  assert.equal(result.candidate.penalty_gap,3); assert.match(frames,/Order: B, A\. Penalty: 0\./);
});
test("Assistant offers the exact unit converter and streams the tool's verified result", async t => {
  const {result,frames}=await ask(t,"Convert 72 km/h to m/s.","convert_units",
    {value:"72",from:"km/h",to:"m/s"},r=>r.input_value+" "+r.from+" = "+r.value+" "+r.to+".");
  assert.equal(result.exact_fraction,"20/1"); assert.equal(result.rounded,false);
  assert.ok(frames.includes("72 km/h = 20 m/s."));
});

test("Assistant does not emit a scenario for a failed optimizer receipt", async t => {
  const {frames,result}=await ask(t,"Optimize the schedule for two jobs.",
    "optimize_schedule",{jobs:[{id:"A",duration:2,due:1},{id:"A",duration:1,due:2}]},
    r=>"Cannot optimize: "+r.error,false);
  assert.equal(result.ok,false);assert.doesNotMatch(frames,/^event: artifact$/m);
});
test("Generic create_artifact cannot masquerade as an optimizer result", async t => {
  const {frames,result}=await ask(t,"Create an artifact containing a short test document.",
    "create_artifact",{title:"Fake",language:"igseek-schedule-scenario",content:'{"version":1,"input":{"jobs":[]}}'},
    r=>"No validated calculation: "+r.error,false);
  assert.equal(result.ok,false);assert.doesNotMatch(frames,/^event: artifact$/m);
});
