import assert from "node:assert/strict";
import {test} from "node:test";
const host="http://127.0.0.1:1/engine-fixture";
process.env.AIKEYS_API_KEY="engine-fixture";process.env.AIKEYS_BASE_URL=host;
const {POST}=await import("../../api/index.mjs");
const sse=x=>new Response("data: "+JSON.stringify({choices:[x]})+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
async function turn(t,{workspace="engine",prompt,name,args,docsQuery}){
 const catalogs=[],receipts=[],external=[];
 const mock=t.mock.method(globalThis,"fetch",async(input,opts)=>{
  const url=String(input);if(url!==host+"/chat/completions"){external.push(url);if(docsQuery&&/^(?:api|html)\.duckduckgo\.com$|^(?:www\.bing\.com|news\.google\.com|(?:en|ru)\.wikipedia\.org)$/.test(new URL(url).hostname))return new Response(new URL(url).hostname==="api.duckduckgo.com"?JSON.stringify({AbstractText:"Documentation fixture.",Heading:"GitHub Actions",AbstractURL:"https://docs.github.com/actions"}):"",{status:200});throw Error("offline fixture");}
  const body=JSON.parse(opts.body);if(body.stream===false)return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]});
  catalogs.push((body.tools??[]).map(t=>t.function.name));
  const last=body.messages.find(m=>m.role==="tool"&&m.tool_call_id==="case-1");
  if(last)receipts.push(JSON.parse(last.content));else if(name)return sse({finish_reason:"tool_calls",delta:{tool_calls:[{index:0,id:"case-1",type:"function",function:{name,arguments:JSON.stringify(args)}}]}});
  return sse({finish_reason:"stop",delta:{content:"Ready."}});
 });
 try{
 const res=await POST(new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({workspace,agent:"coder",model:"instinct",messages:[{role:"user",content:prompt}]})}));
 assert.equal(res.status,200);const frames=await res.text();assert.match(frames,/event: done/);
 if(docsQuery){assert.ok(external.length>0);assert.ok(external.every(url=>!decodeURIComponent(url).includes("PRIVATE_FIXTURE")));}else assert.deepEqual(external,[]);
 return {catalogs,receipts,frames};
 }finally{mock.mock.restore();}
}
test("Engine's real handler returns sample-derived type, contrast and unit-conversion receipts",async t=>{
 for(const[name,args,check]of [["engine_infer_json_type",{json:'[{"id":1},{"id":2,"name":"fixture"}]'},r=>assert.match(r.typescript,/"name"\?: string/)],["engine_check_contrast",{foreground:"#fff",background:"#000"},r=>assert.equal(r.ratio,21)],["convert_units",{value:"180",from:"ms",to:"s"},r=>assert.equal(r.value,"0.18")]]){
  const v=await turn(t,{prompt:"Help with this UI code.",name,args});assert.ok(v.catalogs[0].includes(name));assert.ok(!v.catalogs[0].includes("web_search"));assert.equal(v.receipts[0].ok,true);check(v.receipts[0]);
 }
});
test("docs-only turn grants only search, and ignores model-suggested private data",async t=>{
 const v=await turn(t,{prompt:"Search the web for documentation: GitHub Actions",name:"web_search",args:{query:"PRIVATE_FIXTURE"},docsQuery:"GitHub Actions"});
 assert.deepEqual(v.catalogs[0],["web_search"]);assert.equal(v.receipts[0].query,"GitHub Actions");assert.equal(v.receipts[0].ok,true);assert.doesNotMatch(v.frames,/PRIVATE_FIXTURE/);
});
test("ordinary chat cannot invoke the Engine-only tool",async t=>{
 const v=await turn(t,{workspace:"chat",prompt:"Hello there.",name:"engine_check_contrast",args:{foreground:"#fff",background:"#000"}});assert.ok(!v.catalogs[0].includes("engine_check_contrast"));assert.equal(v.receipts[0].error,"tool_unavailable_for_this_turn");
});
