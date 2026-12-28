// Exercise the real child dispatcher with a synthetic upstream. No provider traffic,
// credentials, local terminal execution, or browser sandbox startup.
import assert from "node:assert/strict";
import test from "node:test";
import { runSubagentTask } from "../src/lib/subagent-runtime.ts";
import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
const provider = "http://127.0.0.1:1/air-subagent";
const call = (id, name="convert_units", args={value:"36",from:"km/h",to:"m/s"}) =>
  ({id,type:"function",function:{name,arguments:JSON.stringify(args)}});
const scope = "air_"+randomUUID();
const input = {scope,role:"QA",task:"Check actual tool results.",agent:"universal",workspace:"assistant",useDebian:true};
function fixture(t, responder) {
  const keys = ["AIKEYS_API_KEY","AIKEYS_BASE_URL"];
  const before = Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  process.env.AIKEYS_API_KEY="air-fixture"; process.env.AIKEYS_BASE_URL=provider;
  t.after(()=>{ for(const k of keys) { if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k]; } });
  let calls=0;
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    if(["api.duckduckgo.com","html.duckduckgo.com","www.bing.com","news.google.com","en.wikipedia.org","ru.wikipedia.org"].includes(new URL(String(url)).hostname)) return new Response(null,{status:503});
    assert.equal(String(url),provider+"/chat/completions");
    calls++;
    const body=JSON.parse(init.body);
    const msg=await responder(body,calls);
    return Response.json({choices:[{...msg}]});
  });
  return ()=>calls;
}
const response = (content,tool_calls,finish_reason) => ({message:{content,...(tool_calls!==undefined?{tool_calls}:{})},finish_reason});
test("plain answer remains exactly one inference request and unchanged text",async t=>{
  const count=fixture(t,()=>response("10 m/s",undefined,"stop"));
  const r=await runSubagentTask({...input,useDebian:false});
  assert.equal(count(),1);
  assert.equal(r.ok,true);
  assert.equal(r.output,"10 m/s");
  assert.equal(r.tool_receipts,undefined);
});
test("compatible stop with fully validated tool calls executes and receives correlated results",async t=>{
  const count=fixture(t,(body,n)=>{
    if(n===1)return response("",[call("stop-with-tool")],"stop");
    const results=body.messages.filter(m=>m.role==="tool");
    assert.equal(results.length,1);
    assert.equal(results[0].tool_call_id,"stop-with-tool");
    assert.equal(JSON.parse(results[0].content).ok,true);
    return response("10 m/s",undefined,"stop");
  });
  const result=await runSubagentTask(input);
  assert.equal(count(),2);
  assert.equal(result.ok,true);
  assert.equal(result.output,"10 m/s");
  assert.deepEqual(result.tool_receipts,{requested:1,succeeded:1,failed:0,not_executed:0});
});
test("a specialist passes a conversion to a file and returns its verified path to the parent",async t=>{
  const path="chained-"+randomUUID()+".txt";
  t.after(()=>unlink("/tmp/igseek_debian/home/"+scope+"/workspace/"+path).catch(()=>{}));
  const count=fixture(t,(body,n)=>{
    if(n===1)return response("",[
      call("number"),
      call("save","debian_files",{action:"write",path,content:"{{result:@number.value}}"}),
      call("verify","debian_files",{action:"read",path:"{{result:debian_files.path}}"}),
    ],"tool_calls");
    const results=body.messages.filter(m=>m.role==="tool").map(m=>JSON.parse(m.content));
    assert.equal(results[2].content,"10");
    return response("10 m/s",undefined,"stop");
  });
  const result=await runSubagentTask(input);
  assert.equal(count(),2);
  assert.equal(result.ok,true);
  assert.deepEqual(result.workspace_files,["/workspace/"+path]);
  assert.deepEqual(result.tool_receipts,{requested:3,succeeded:3,failed:0,not_executed:0});
});
test("length or content_filter with otherwise valid tool calls never executes",async t=>{
  const count=fixture(t,(_,n)=>response("Not final",[call("incomplete-tool")],n===1?"length":"content_filter"));
  for(let i=0;i<2;i++){
    const result=await runSubagentTask(input);
    assert.equal(result.ok,false);
    assert.deepEqual(result.tools_used,[]);
    assert.deepEqual(result.tool_receipts,{requested:1,succeeded:0,failed:0,not_executed:1});
  }
  assert.equal(count(),2);
});
test("five declared IDs all receive correlated valid JSON, only four execute",async t=>{
  const path="overflow-"+randomUUID()+".txt";
  t.after(()=>unlink("/tmp/igseek_debian/home/"+scope+"/workspace/"+path).catch(()=>{}));
  const arr=[...Array.from({length:4},(_,i)=>call("id"+i)),call("id4","debian_files",{action:"write",path,content:"should never be written"})];
  const count=fixture(t,(body,n)=>{
    if(n===1)return response("All tools worked.",arr,"tool_calls");
    const assistant=body.messages.find(m=>m.role==="assistant");
    const results=body.messages.filter(m=>m.role==="tool");
    assert.deepEqual(assistant.tool_calls.map(x=>x.id),arr.map(x=>x.id));
    assert.deepEqual(results.map(x=>x.tool_call_id),arr.map(x=>x.id));
    assert.ok(results.slice(0,4).every(x=>JSON.parse(x.content).ok===true));
    assert.equal(JSON.parse(results[4].content).ok,false);
    return response("Four unit results equal 10 m/s.",undefined,"stop");
  });
  const result=await runSubagentTask(input);
  assert.equal(count(),2);
  assert.equal(result.ok,false);
  assert.deepEqual(result.tool_receipts,{requested:5,succeeded:4,failed:0,not_executed:1});
  assert.deepEqual(result.tools_used,["convert_units"]);
  assert.match(result.output,/not fully confirmed/);
  assert.match(result.output,/10 m\/s/);
  assert.doesNotMatch(result.output,/All tools worked/);
});
for(const [label,calls] of [
  ["duplicate", [call("dup"),call("dup")]],
  ["invalid JSON", [call("valid"),{...call("bad"),function:{name:"convert_units",arguments:"{"}}]],
  ["non-object args", [call("ok"),call("arr","convert_units",[])]],
  ["malformed function", [call("ok"),{id:"bad",type:"function"}]],
  ["oversized batch", Array.from({length:17},(_,i)=>call("id"+i))],
]){
  test(label+" batch fails before execution or second provider call",async t=>{
    const count=fixture(t,()=>response("Everything complete.",calls,"tool_calls"));
    const r=await runSubagentTask(input);
    assert.equal(count(),1);
    assert.equal(r.ok,false);
    assert.deepEqual(r.tools_used,[]);
    assert.deepEqual(r.tool_receipts,{requested:calls.length,succeeded:0,failed:0,not_executed:calls.length});
    assert.doesNotMatch(r.output,/Everything complete/);
  });
}
test("a replayed ID in a second round cannot repeat side effects",async t=>{
  const count=fixture(t,(_,n)=>response("Not final", [call("repeat")],"tool_calls"));
  const r=await runSubagentTask(input);
  assert.equal(count(),2);
  assert.equal(r.ok,false);
  assert.deepEqual(r.tool_receipts,{requested:2,succeeded:1,failed:0,not_executed:1});
});
test("last round does not execute or publish preamble as final output",async t=>{
  const count=fixture(t,(_,n)=>response("Completed everything.", [call("call"+n)],"tool_calls"));
  const r=await runSubagentTask(input);
  assert.equal(count(),4);
  assert.equal(r.ok,false);
  assert.deepEqual(r.tool_receipts,{requested:4,succeeded:3,failed:0,not_executed:1});
  assert.doesNotMatch(r.output,/Completed everything/);
  assert.match(r.output,/not run/);
});
test("only hidden thought, empty final answer, or length stop never count as completed",async t=>{
  const count=fixture(t,(_,n)=>n===1?response("<think>not an answer</think>",undefined,"stop"):
    n===2?response("<think>incomplete hidden reasoning",undefined,"stop"):
    response("Truncated output",undefined,"length"));
  for(let i=0;i<3;i++){const r=await runSubagentTask({...input,useDebian:false});assert.equal(r.ok,false);assert.doesNotMatch(r.output,/hidden reasoning|Truncated output|not an answer/);}
  assert.equal(count(),3);
});
test("empty web result is a failed receipt; no new model calls",async t=>{
  const count=fixture(t,(body,n)=>{
    if(n===1)return response("",[call("web","web_search",{query:"test"})],"tool_calls");
    const receipt=JSON.parse(body.messages.find(m=>m.role==="tool").content);
    assert.equal(receipt.ok,false);
    assert.deepEqual(receipt.results,[]);
    return response("No search results.",undefined,"stop");
  });
  const r=await runSubagentTask({...input,useDebian:false,useWebSearch:true});
  assert.equal(count(),2);
  assert.equal(r.ok,false);
  assert.deepEqual(r.tool_receipts,{requested:1,succeeded:0,failed:1,not_executed:0});
});
test("long actual file receipt remains valid bounded JSON",async t=>{
  const path="large-"+randomUUID()+".txt";
  t.after(()=>unlink("/tmp/igseek_debian/home/"+scope+"/workspace/"+path).catch(()=>{}));
  const count=fixture(t,(body,n)=>{
    if(n===1)return response("",[call("write","debian_files",{action:"write",path,content:"test ".repeat(6000)}),call("read","debian_files",{action:"read",path})],"tool_calls");
    const results=body.messages.filter(m=>m.role==="tool");
    assert.equal(results.length,2);
    const receipt=JSON.parse(results[1].content);
    assert.equal(receipt.ok,true); assert.equal(receipt.truncated,true);
    assert.ok(results[1].content.length<=12000);
    return response("Read file.",undefined,"stop");
  });
  const r=await runSubagentTask(input);
  assert.equal(count(),2);
  assert.equal(r.ok,true,JSON.stringify(r));
  assert.deepEqual(r.tool_receipts,{requested:2,succeeded:2,failed:0,not_executed:0});
});
test("pre-cancelled task does not make an upstream request",async t=>{
  const count=fixture(t,()=>response("Never called",undefined,"stop"));
  const c=new AbortController(); c.abort();
  const r=await runSubagentTask({...input,signal:c.signal});
  assert.equal(count(),0); assert.equal(r.ok,false);
});
