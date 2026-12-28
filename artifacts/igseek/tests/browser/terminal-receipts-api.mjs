// Build the Vercel handlers before running. Only the provider is simulated.
// Terminal fixtures execute harmless builtins in explicitly enabled local test mode.
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import {owner, accountHeaders, localAuthority} from "../fixtures/tool-account.mjs";
const provider = "http://127.0.0.1:1/terminal-receipts";
process.env.AIKEYS_API_KEY = "local-receipt-fixture";
process.env.AIKEYS_BASE_URL = provider;
process.env.NODE_ENV = "test";
process.env.IGSEEK_LOCAL_TERMINAL = "1";
const { POST } = await import("../../api/index.mjs");
const sse = x => new Response("data: "+JSON.stringify({choices:[x]})+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
const call = (name,args) => ({name,args});
const cmd = command => call("debian_terminal",{command});
async function turn(t,{prompt="Выполни команды в терминале и проверь результат.",calls,prose,prelude="",childCalls=[],failFollowup=false}) {
  const receipts=[];
  const requests={parent:0,child:0,router:0};
  const mock=t.mock.method(globalThis,"fetch", async (input,opts) => {
    const local=localAuthority(input);if(local)return local;
    assert.equal(String(input),provider+"/chat/completions","fixture must not use a real provider");
    const {messages,tools,stream}=JSON.parse(opts.body);
    if (!stream && messages[0]?.content?.includes("SUBAGENT EXECUTION CONTRACT")) {
      requests.child++;
      const feedback=messages.some(m=>m.role==="tool");
      if (feedback) {
        const toolResponseIds=messages.filter(m=>m.role==="tool").map(m=>m.tool_call_id);
        const declaredIds=messages.filter(m=>m.role==="assistant").flatMap(m=>(m.tool_calls||[]).map(c=>c.id));
        assert.deepEqual(toolResponseIds,declaredIds);
      }
      const message = !feedback && childCalls.length ? {content:"",tool_calls:childCalls.map(({name,args},i)=>({
        id:"child_"+i,type:"function",function:{name,arguments:JSON.stringify(args)}
      }))} : {content:"Child says terminal succeeded."};
      return Response.json({choices:[{message}]});
    }
    if (!stream) { requests.router++; return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]}); }
    requests.parent++;
    const feedback=messages.filter(m=>m.role==="tool" && m.tool_call_id.startsWith("receipt_"));
    if (!feedback.length && calls.length) {
      for (const {name} of calls) assert.ok(tools.some(t=>t.function.name===name),name+" must be offered");
      return sse({finish_reason:"tool_calls",delta:{content:prelude,tool_calls:calls.map(({name,args},i)=>({
        index:i,id:"receipt_"+i,type:"function",function:{name,arguments:JSON.stringify(args)}
      }))}});
    }
    receipts.push(...feedback.map(m=>JSON.parse(m.content)));
    // A real transport failure, never an alternative model answer.
    if (failFollowup && requests.parent>1) return new Response("fixture upstream failure",{status:403});
    return sse({finish_reason:"stop",delta:{content:prose}});
  });
  try {
    const res=await POST(new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",
      headers:{"content-type":"application/json",...accountHeaders()},body:JSON.stringify({workspace:"assistant",model:"instinct",messages:[{role:"user",content:prompt}]})}));
    assert.equal(res.status,200);
    const raw=await res.text();
    const events=Array.from(raw.matchAll(/^event: ([\w_]+)\ndata: (.+)$/gm),m=>({type:m[1],data:JSON.parse(m[2])}));
    assert.equal(events.at(-1)?.type,"done",raw.slice(-250));
    return {answer:events.filter(e=>e.type==="delta").map(e=>e.data).join(""),events,receipts,requests};
  } finally { mock.mock.restore(); }
}
test("terminal progress sends only its generic name for both successful and unavailable commands",async t=>{
  const before=process.env.K_SERVICE;
  t.after(()=>{if(before===undefined)delete process.env.K_SERVICE;else process.env.K_SERVICE=before;});
  for (const [hosted,state] of [[false,"complete"],[true,"failed"]]) {
    if (hosted) process.env.K_SERVICE="hosted-fixture"; else delete process.env.K_SERVICE;
    const result=await turn(t,{calls:[cmd("printf harmless_marker_7")],prose:"Result."});
    const activity=result.events.filter(e=>e.type==="tool_activity" && e.data.tool==="debian_terminal").map(e=>e.data);
    assert.deepEqual(activity.map(a=>a.state),["running",state]);
    assert.ok(activity.every(a=>a.detail===undefined));
    assert.doesNotMatch(JSON.stringify(activity),/printf|harmless_marker/);
  }
});
test("a real file write survives two failed terminal checks; false preamble and conclusion never reach the chat",async t=>{
  const path="receipt-"+randomUUID()+".txt";
  t.after(()=>unlink("/tmp/igseek_debian/home/"+owner+"/workspace/"+path).catch(()=>{}));
  const result=await turn(t,{calls:[call("debian_files",{action:"write",path,content:"receipt fixture"}),cmd("exit 7"),cmd("exit 8")],
    prelude:"Both verifications succeeded.",prose:"I verified the file in the terminal twice."});
  assert.deepEqual(result.receipts.map(x=>x.ok),[true,false,false]);
  assert.match(result.answer,/Файл записан в рабочую папку/);
  assert.match(result.answer,/успешно — 0, без подтверждения успеха — 2/);
  assert.doesNotMatch(result.answer,/verif|прикреплён/i);
});
test("a failed check and real successful retry are both counted", async t=>{
  const result=await turn(t,{calls:[cmd("exit 2"),cmd("printf QA-437")],prose:"Both checks succeeded."});
  assert.deepEqual(result.receipts.map(x=>x.exitCode),[2,0]);
  assert.equal(result.receipts[1].stdout,"QA-437");
  assert.match(result.answer,/успешно — 1, без подтверждения успеха — 1/);
  assert.doesNotMatch(result.answer,/Both/);
});
test("successful terminal results and ordinary explanations are preserved exactly once",async t=>{
  const good=await turn(t,{calls:[cmd("printf QA-437")],prose:"QA-437"});
  assert.equal(good.receipts[0].stdout,"QA-437"); assert.equal(good.answer,"QA-437");
  const ordinary=await turn(t,{prompt:"Что такое терминал?",calls:[],prose:"Терминал позволяет вводить команды."});
  assert.equal(ordinary.answer,"Терминал позволяет вводить команды.");
});
test("explicit action with a fake success but no terminal tool call is not reported as completed",async t=>{
  const result=await turn(t,{calls:[],prose:"I ran it and verified everything."});
  assert.equal(result.receipts.length,0);
  assert.match(result.answer,/не вызывался/); assert.doesNotMatch(result.answer,/verified/);
  const english=await turn(t,{prompt:"Run printf in the terminal.",calls:[],prose:"Done!"});
  assert.match(english.answer,/not called/); assert.doesNotMatch(english.answer,/Done/);
});

test("delegated hosted terminal failure stays unavailable even if both models claim success",async t=>{
  const before=process.env.K_SERVICE;
  process.env.K_SERVICE="hosted-fixture"; t.after(()=>{if(before===undefined)delete process.env.K_SERVICE;else process.env.K_SERVICE=before;});
  const result=await turn(t,{prompt:"Делегируй проверку.", calls:[call("spawn_subagent",{role:"QA",task:"Run printf in the terminal.",use_debian:true})],
    childCalls:[cmd("printf harmless-fixture")],prose:"Parent says it succeeded."});
  assert.equal(result.receipts.length,1);
  const [child]=result.receipts;
  assert.equal(child.ok,false); assert.equal(child.terminal.failed,1); assert.equal(child.terminal.unavailable,true);
  assert.doesNotMatch(child.output,/Child says/);
  assert.match(result.answer,/Изолированный терминал недоступен/);
  assert.match(result.answer,/успешно — 0, без подтверждения успеха — 1/);
  assert.doesNotMatch(result.answer,/says/);
});
test("no nested command and actual nested success remain distinguishable",async t=>{
  const calls=[call("spawn_subagent",{role:"QA",task:"Run printf in the terminal.",use_debian:true})];
  const none=await turn(t,{prompt:"Делегируй проверку.",calls,prose:"All commands verified."});
  assert.equal(none.receipts[0].terminal.notCalled,true);
  assert.match(none.answer,/подзадаче терминал не вызывался/); assert.doesNotMatch(none.answer,/verified/);
  const good=await turn(t,{calls,childCalls:[cmd("printf QA-437")],prose:"QA-437"});
  assert.equal(good.receipts[0].ok,true); assert.equal(good.receipts[0].terminal.passed,1); assert.equal(good.answer,"QA-437");
});

test("parent dispatcher reports failed specialist activity for known unexecuted overflow",async t=>{
  const childCalls=Array.from({length:5},()=>call("convert_units",{value:"36",from:"km/h",to:"m/s"}));
  const result=await turn(t,{prompt:"Делегируй проверку перевода единиц.",calls:[call("spawn_subagent",{role:"QA",task:"Convert 36 km/h to m/s.",use_debian:true})],
    childCalls,prose:"Specialist did not execute every requested call."});
  assert.equal(result.receipts.length,1);
  const receipt=result.receipts[0];
  assert.equal(receipt.ok,false);
  assert.deepEqual(receipt.tool_receipts,{requested:5,succeeded:4,failed:0,not_executed:1});
  assert.match(receipt.output,/not executed/);
  const activity=result.events.filter(e=>e.type==="tool_activity" && e.data.tool==="spawn_subagent").map(e=>e.data);
  assert.deepEqual(activity.map(a=>a.state),["running","failed"]);
});

test("explicit delegation: false preamble and parent success do not supersede failed nonterminal child receipts",async t=>{
  const childCalls=Array.from({length:5},()=>call("convert_units",{value:"36",from:"km/h",to:"m/s"}));
  const r=await turn(t,{prompt:"Делегируй проверку перевода единиц.",calls:[call("spawn_subagent",{role:"QA",task:"Convert 36 km/h to m/s.",use_debian:true})],childCalls,
    prelude:"All five conversions confirmed!",prose:"Every delegated operation succeeded!"});
  assert.deepEqual(r.receipts[0].tool_receipts,{requested:5,succeeded:4,failed:0,not_executed:1});
  assert.doesNotMatch(r.answer,/All five|Every delegated/);
  assert.match(r.answer,/подтверждено: 4/); assert.match(r.answer,/не выполнено: 1/);
  assert.deepEqual(r.requests,{parent:2,child:2,router:0},"no repair call");
  assert.deepEqual(r.events.filter(e=>e.type==="tool_activity").map(e=>e.data.state),["running","failed"]);
  assert.equal(r.events.filter(e=>e.type==="delta").length,1);
});

test("successful explicit delegation releases the final text exactly once without a repair call",async t=>{
  const childCalls=[call("convert_units",{value:"36",from:"km/h",to:"m/s"})];
  const r=await turn(t,{prompt:"Please delegate this calculation.",calls:[call("spawn_subagent",{role:"QA",task:"Convert 36 km/h to m/s.",use_debian:true})],
    childCalls,prelude:"Working on a possibly different result.",prose:"36 km/h is 10 m/s."});
  assert.equal(r.receipts[0].ok,true);
  assert.equal(r.answer,"36 km/h is 10 m/s.");
  assert.deepEqual(r.requests,{parent:2,child:2,router:0});
});
test("an absent specialist, an explicit failure, and a plain question are kept distinct",async t=>{
  const missing=await turn(t,{prompt:"Делегируй проверку.",calls:[],prose:"Субагент всё проверил."});
  assert.match(missing.answer,/вызов субагента не подтверждён/);
  assert.doesNotMatch(missing.answer,/всё проверил/);
  const failure=await turn(t,{prompt:"Delegate the conversion.",calls:[call("spawn_subagent",{role:"QA",task:"Do the conversion",use_debian:true})],
    childCalls:[call("convert_units",{value:"36",from:"seconds",to:"kilograms"})],prose:"Everything worked."});
  assert.equal(failure.receipts[0].ok,false);
  assert.match(failure.answer,/0 confirmed; 1 failed; 0 not executed/);
  assert.doesNotMatch(failure.answer,/Everything|Child says/);
  const ordinary=await turn(t,{prompt:"Что такое субагент?",calls:[],prose:"Субагент помогает с отдельной задачей."});
  assert.equal(ordinary.answer,"Субагент помогает с отдельной задачей.");
});
test("one incomplete specialist does not convert an independently completed one into a failure",async t=>{
  const r=await turn(t,{prompt:"Запусти двух субагентов для проверки.",calls:[
    call("spawn_subagent",{role:"A",task:"Convert a quantity.",use_debian:true}),
    call("spawn_subagent",{role:"B",task:" "})
  ],childCalls:[call("convert_units",{value:"36",from:"km/h",to:"m/s"})],prose:"Both completed.",prelude:"I verified both."});
  assert.deepEqual(r.receipts.map(x=>x.ok),[true,false]);
  assert.match(r.answer,/завершено: 1; без подтверждения завершения: 1/);
  assert.match(r.answer,/подтверждено: 1/);
  assert.doesNotMatch(r.answer,/Both|verified both/i);
});

test("negatives, quoted commands, and explanatory uses do not trigger the explicit-delegation gate",async t=>{
  for (const prompt of [
    "Не делегируй проверку. Ответь сам.",
    "«Делегируй проверку». Что значит эта фраза?",
    "Explain what a subagent is.",
    "Delegate is a .NET type. Explain it.",
    "Please do not delegate this."
  ]) {
    const r=await turn(t,{prompt,calls:[],prose:"Ordinary unmodified answer."});
    assert.equal(r.answer,"Ordinary unmodified answer.",prompt);
  }
});
test("parent upstream failure after a failed specialist retains the actual receipt instead of the preamble",async t=>{
  const r=await turn(t,{prompt:"Delegate this conversion.",calls:[call("spawn_subagent",{role:"QA",task:"Check two units",use_debian:true})],
    childCalls:[call("convert_units",{value:"36",from:"seconds",to:"kilograms"})],prose:"Wrong.",prelude:"All done!",failFollowup:true});
  assert.match(r.answer,/0 confirmed; 1 failed; 0 not executed/);
  assert.doesNotMatch(r.answer,/All done|Wrong/);
  assert.equal(r.events.filter(e=>e.type==="delta").length,1);
});
