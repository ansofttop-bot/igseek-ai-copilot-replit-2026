import test from "node:test";
import assert from "node:assert/strict";
import { runSubagentTask } from "../src/lib/subagent-runtime.ts";
const provider="http://127.0.0.1:1/delegation-fixture";
const input={scope:"fixture",role:"Researcher",task:"Collect European EV sales and charging statistics 2025, using search with sources.",agent:"universal",workspace:"assistant",useWebSearch:true};
const queryA="site:acea.auto Europe electric car registrations 2025";
const queryB="site:iea.org Europe electric charging infrastructure 2025";
const rows=[
  {title:"Europe electric car registrations 2025",url:"https://www.acea.auto/fixture/electric-2025/",snippet:"Fixture evidence: Europe electric car registrations 2025 by country."},
  {title:"Europe electric charging infrastructure 2025",url:"https://www.iea.org/fixture/charging-2025",snippet:"Fixture evidence: Europe electric charging infrastructure 2025 by country."}
];
const call=(id,query)=>({id,type:"function",function:{name:"web_search",arguments:JSON.stringify({query})}});
const answer=(message,finish_reason="stop")=>Response.json({choices:[{message,finish_reason}]});
const rss=row=>new Response(`<rss><channel><item><title>${row.title}</title><link>${row.url}</link><description>${row.snippet}</description></item></channel></rss>`);
function setup(t,callback){
  const before=Object.fromEntries(["AIKEYS_API_KEY","AIKEYS_BASE_URL"].map(k=>[k,process.env[k]]));
  process.env.AIKEYS_API_KEY="fixture";process.env.AIKEYS_BASE_URL=provider;
  t.after(()=>{for(const k in before){if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k];}});
  let n=0;
  t.mock.method(globalThis,"fetch",async(target,options)=>{
    const u=new URL(String(target));
    return callback(u,options,u.href===provider+"/chat/completions"?++n:0);
  });
  return()=>n;
}
test("two specialist web calls overlap, cite real supplied URLs, preserve reasoning and correlation",async t=>{
  const started=new Set();
  let resolveGate;
  const gate=new Promise(resolve=>{resolveGate=resolve});
  t.after(()=>resolveGate());
  const count=setup(t,async(u,init,n)=>{
    if(n===1)return answer({content:null,reasoning_content:"internal tool planning",tool_calls:[call("sales",queryA),call("charging",queryB)]},"tool_calls");
    if(n===2){
      const body=JSON.parse(init.body);
      const m=body.messages.find(m=>m.role==="assistant");
      assert.equal(m.reasoning_content,"internal tool planning");
      assert.deepEqual(body.messages.filter(m=>m.role==="tool").map(m=>m.tool_call_id),["sales","charging"]);
      const receipts=body.messages.filter(m=>m.role==="tool").map(m=>JSON.parse(m.content));
      assert.ok(receipts.every(r=>r.ok));
      assert.deepEqual(receipts.map(r=>r.results[0].url),rows.map(r=>r.url));
      return answer({content:"Retrieved two source excerpts; the data are not yet independently verified."});
    }
    if(u.hostname==="www.bing.com"){
      const i=u.searchParams.get("q").includes("acea.auto")?0:1;
      started.add(i);if(started.size===2)resolveGate();
      // Both searches must launch before either can finish.
      await Promise.race([gate,new Promise(r=>setTimeout(r,200))]);
      assert.equal(started.size,2,"selected web calls were executed serially");
      return rss(rows[i]);
    }
    assert.ok(["api.duckduckgo.com","html.duckduckgo.com","news.google.com","en.wikipedia.org","ru.wikipedia.org"].includes(u.hostname));
    return new Response(null,{status:503});
  });
  const result=await runSubagentTask(input);
  assert.equal(count(),2);
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(result.tool_receipts,{requested:2,succeeded:2,failed:0,not_executed:0});
  assert.deepEqual(result.web_evidence.map(x=>x.url),rows.map(r=>r.url));
  assert.doesNotMatch(JSON.stringify(result),/internal tool planning/);
});
test("followup provider HTTP failure preserves retrieved sources but never reports success",async t=>{
  const count=setup(t,async(u,init,n)=>{
    if(n===1)return answer({tool_calls:[call("sales",queryA)]},"tool_calls");
    if(n===2)return new Response("private provider details",{status:503});
    if(u.hostname==="www.bing.com")return rss(rows[0]);
    return new Response(null,{status:503});
  });
  const result=await runSubagentTask(input);
  assert.equal(count(),2);assert.equal(result.ok,false);
  assert.deepEqual(result.tool_receipts,{requested:1,succeeded:1,failed:0,not_executed:0});
  assert.equal(result.web_evidence[0].url,rows[0].url);
  assert.doesNotMatch(JSON.stringify(result),/private provider details/);
});
test("parent abort cancels all in-flight search providers and prevents further model calls",async t=>{
  const controller=new AbortController();
  const signals=[];
  const count=setup(t,async(u,opts,n)=>{
    if(n===1)return answer({tool_calls:[call("sales",queryA),call("charging",queryB)]},"tool_calls");
    signals.push(opts.signal);
    await new Promise(resolve=>{if(opts.signal.aborted)resolve();else opts.signal.addEventListener("abort",resolve,{once:true})});
    return new Response(null,{status:503});
  });
  setTimeout(()=>controller.abort(),30);
  const result=await runSubagentTask({...input,signal:controller.signal});
  assert.equal(count(),1);assert.equal(result.ok,false);assert.ok(signals.length>=2);
  assert.ok(signals.every(s=>s.aborted));
  assert.deepEqual(result.tool_receipts,{requested:2,succeeded:0,failed:2,not_executed:0});
});
test("non-DeepSeek override sends no unsupported reasoning parameter",async t=>{
  const count=setup(t,async(u,init,n)=>{
    assert.equal(n,1);const body=JSON.parse(init.body);
    assert.ok(!Object.hasOwn(body,"reasoning_effort"));return answer({content:"Complete."});
  });
  const result=await runSubagentTask({...input,useWebSearch:false,modelOverride:"fixture-nondeepseek"});
  assert.equal(count(),1);assert.equal(result.ok,true);
});
