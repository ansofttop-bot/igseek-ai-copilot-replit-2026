import {test} from "node:test";
import assert from "node:assert/strict";
import {researchNotebook, receiptHits, type Notebook} from "../src/lib/research-notebook";
const evt=(name:string,data:unknown)=>`event: ${name}\r\ndata: ${JSON.stringify(data)}\r\n\r\n`;
const done=evt("done",1);
const sse=(body:string)=>new Response(body,{headers:{"content-type":"text/event-stream; charset=utf-8"}});
const src={title:"Plant study",url:"https://example.org/study#table",snippet:"Plants grow."};
const plan=evt("reasoning","Secret fixture rationale")+evt("delta","Plant growing study\nPlant nutrition study")+done;
const bogus=evt("delta","https://no-receipt.example.com/false");
const hit=evt("research_sources",{hits:[src]});
const empty=evt("research_sources",{hits:[]});
function run(search:(i:number)=>Response,report:()=>Response,signal=new AbortController().signal){
  let i=0,reportCalls=0,latest:Notebook;
  let dossier="";
  const result=researchNotebook({topic:"Study plants.",isRu:false,signal,request:async(s,body)=>{
    if(s==="plan")return sse(plan);
    if(s==="search")return search(i++);
    dossier=body;reportCalls++;return report();
  },publish:s=>{latest=s}});
  return {result,latest:()=>latest,reports:()=>reportCalls,dossier:()=>dossier};
}
test("normalize only safe public source hrefs; fragments deduplicated and query/path case preserved",()=>{
  assert.deepEqual(receiptHits([src,{...src,url:"https://example.org/study#other"},
    {...src,url:"javascript:alert(1)"},{...src,url:"https://user:pw@example.org/"},{...src,url:"https://127.0.0.1/"},{...src,url:"https://dev.local/"}]),
    [{...src,url:"https://example.org/study"}]);
});
test("notes and dossier contain typed search receipts, not prose, hidden reasoning or URLs invented by the model",async()=>{
  const r=run(i=>sse(bogus+hit+done),()=>sse(evt("delta","An illustrative report.")+done));
  const res=await r.result;
  assert.equal(r.latest().phase,"report");assert.deepEqual(r.latest().rounds.map(r=>r.status),["found","found"]);
  assert.equal(r.latest().sources.length,1);assert.equal(r.latest().rounds[0].sourceIds?.[0],r.latest().rounds[1].sourceIds?.[0]);
  assert.match(r.dossier(),/example.org\/study/);assert.doesNotMatch(r.dossier(),/no-receipt|Secret fixture/);
  assert.match(await res.text(),/illustrative/);assert.equal(r.latest().phase,"done");
});
test("prose-only or empty query results cannot produce a research report",async()=>{
  const r=run(i=>sse(i===0?bogus+done:empty+done),()=>sse(done));
  await assert.rejects(r.result,/No sources/);assert.deepEqual(r.latest().rounds.map(r=>r.status),["failed","empty"]);assert.equal(r.reports(),0);
});
test("partial coverage preserves successful sources; an error overrides a receipt and later done",async()=>{
  const r=run(i=>sse(i?hit+evt("error","Unavailable")+done:hit+done),()=>sse(evt("delta","Report")+done));
  await (await r.result).text();assert.deepEqual(r.latest().rounds.map(r=>r.status),["found","failed"]);assert.equal(r.latest().sources.length,1);
});
for(const [label,body] of [["partial",evt("delta","Partial")],["warning",evt("delta","Partial")+evt("stream_warning","partial")+done],["done without text",done],["error then done",evt("error","Failed")+done],["reasoning only",evt("reasoning","internal")+done]])test("final response not reported complete: "+label, async()=>{
  const r=run(()=>sse(hit+done),()=>sse(body));const res=await r.result;await res.text();assert.equal(r.latest().phase,"error");
});
test("cancelling the response body updates status without asking for another report",async()=>{
  const r=run(()=>sse(hit+done),()=>new Response(new ReadableStream({}),{headers:{"content-type":"text/event-stream"}}));
  const res=await r.result;await res.body!.cancel();assert.equal(r.latest().phase,"cancelled");assert.equal(r.reports(),1);
});
test("HTTP errors never look like a completed report",async()=>{
  const r=run(()=>sse(hit+done),()=>new Response(null,{status:503}));await assert.rejects(r.result);assert.equal(r.latest().phase,"error");
});

test("rejected candidate counts travel from typed receipt into round state; not into sources",async()=>{
  const filtered=evt("research_sources",{hits:[],discardedCount:4});
  const retained=evt("research_sources",{hits:[src],discardedCount:2});
  const r=run(i=>sse((i===0?filtered:retained)+done),()=>sse(evt("delta","Report")+done));
  await (await r.result).text();
  assert.deepEqual(r.latest().rounds.map(r=>[r.status,r.discardedCount]),[["empty",4],["found",2]]);
  assert.equal(r.latest().sources.length,1);
});
