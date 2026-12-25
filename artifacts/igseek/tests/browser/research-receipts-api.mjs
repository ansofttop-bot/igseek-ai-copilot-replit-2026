// Use the compiled deployment entrypoint with deterministic search + provider transports.
// No external queries, authentication, user records, or paid calls in these fixtures.
import assert from "node:assert/strict";
import {test} from "node:test";
process.env.AIKEYS_API_KEY="research-fixture";
const provider="http://127.0.0.1:1/research-fixture";
process.env.AIKEYS_BASE_URL=provider;
const {POST}=await import("../../api/index.mjs");
const sources=[{url:"https://example.org/plant-pigments",title:"Plant pigments",snippet:"Plant pigments absorb different wavelengths of light."}];
async function run(t,stage,extra={},headers={},opts={}){
  const calls=[];
  const mock=t.mock.method(globalThis,"fetch",async(input,init)=>{
    const u=new URL(String(input));calls.push(u.href);
    if(u.hostname==="api.duckduckgo.com")return Response.json(opts.empty?{}:{AbstractURL:sources[0].url,Heading:sources[0].title,AbstractText:sources[0].snippet});
    if(["html.duckduckgo.com","www.bing.com","news.google.com","en.wikipedia.org","ru.wikipedia.org"].includes(u.hostname))return Response.json({});
    assert.equal(u.href,provider+"/chat/completions","unexpected service");
    const payload=JSON.parse(init.body);
    assert.ok(!payload.tools?.length,"research must not expose tools");
    if(!payload.stream)return Response.json({choices:[{message:{content:"Transport fixture"}}]});
    const result={choices:[{finish_reason:"stop",delta:{content:"Plant pigments evidence"}}]};
    return new Response("data: "+JSON.stringify(result)+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
  });
  try {
    const res=await POST(new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",
      headers:{"content-type":"application/json","x-igseek-internal-research":"1",...headers},
      body:JSON.stringify({workspace:"chat",researchStage:stage,model:"f1",messages:[{role:"user",content:"Plant pigments evidence"}],...extra})}));
    return {status:res.status,text:await res.text(),calls};
  }finally{mock.mock.restore();}
}
test("research search emits normalized real retrieval receipts and does not call an AI model",async t=>{
  const r=await run(t,"search");assert.equal(r.status,200);assert.ok(r.calls.some(x=>x.startsWith("https://api.duckduckgo.com")));
  assert.ok(!r.calls.some(x=>x.startsWith(provider)));assert.match(r.text,/event: research_sources/);assert.match(r.text,/example.org\/plant-pigments/);assert.match(r.text,/event: done/);
});
test("empty retrieval emits an explicit empty list, never a made-up citation",async t=>{
  const r=await run(t,"search",{}, {},{empty:true});assert.match(r.text,/event: research_sources\ndata: {"hits":\[\],"discardedCount":0}/);assert.match(r.text,/event: done/);
});
for (const stage of ["plan","report"])test(stage+" is a normal configured model response with no integrations or search actions",async t=>{
  const r=await run(t,stage);assert.equal(r.status,200);assert.match(r.text,/event: delta\ndata: "Plant pigments evidence"/);assert.match(r.text,/event: done/);
  assert.ok(r.calls.length>0&&r.calls.every(x=>x===provider+"/chat/completions"));
});
test("mixed workspace or attachments or missing stage header rejected before execution",async t=>{
  for(const [extra,headers] of [[{workspace:"engine"},{}],[{userAttachments:[{name:"notes",type:"text/plain",dataUrl:"data:text/plain,notes"}]},{}],[{},{"x-igseek-internal-research":""}]]){
    const r=await run(t,"search",extra,headers);assert.equal(r.status,400);assert.equal(r.calls.length,0);
  }
});

test("video terminology in a research query never generates video or bypasses research validation",async t=>{
  const extra={messages:[{role:"user",content:"How to generate video of plant growth"}]};
  const r=await run(t,"search",extra);assert.equal(r.status,200);assert.match(r.text,/event: research_sources/);assert.doesNotMatch(r.text,/Video Studio|video_event/);
  const rejected=await run(t,"search",extra,{"x-igseek-internal-research":""});assert.equal(rejected.status,400);
});

test("compiled search rejects six early distractors, ranks late thematic source, passes actual rejection counts",async t=>{
  const fetchCalls=[];
  const wrong=[
    ["NASA","https://www.nasa.gov/","NASA missions."],
    ["Roman telescope","https://www.nasa.gov/roman","Earth orbit telescope."],
    ["NOAA","https://www.noaa.gov/","National oceanographic agency."],
    ["Hurricane season","https://www.noaa.gov/hurricane","Atlantic hurricane season."],
    ["Diffchecker","https://diff.example.com/","Compare documents."],
    ["Compare dictionary","https://dict.example.com/compare","Meaning of compare."]
  ];
  const good=["Why do we have seasons?","https://spaceplace.nasa.gov/seasons/en/","Earth has seasons because its axis is tilted."];
  t.mock.method(globalThis,"fetch",async input=>{
    const u=new URL(String(input));fetchCalls.push(u);
    if(u.hostname==="api.duckduckgo.com")return Response.json({AbstractURL:wrong[0][1],Heading:wrong[0][0],AbstractText:wrong[0][2]});
    if(u.hostname==="html.duckduckgo.com")return new Response(wrong.slice(1).map(([title,url,snippet])=>`class="result results_links"><a class="result__a" href="${url}">${title}</a><a class="result__snippet">${snippet}</a>`).join(""));
    if(u.hostname==="www.bing.com")return new Response(`<rss><channel><item><title>${good[0]}</title><link>${good[1]}</link><description>${good[2]}</description></item></channel></rss>`);
    if(["news.google.com","en.wikipedia.org","ru.wikipedia.org"].includes(u.hostname))return Response.json({});
    assert.fail("Unexpected fetch "+u.href);
  });
  const reply=await POST(new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",
    headers:{"content-type":"application/json","x-igseek-internal-research":"1"},
    body:JSON.stringify({workspace:"chat",researchStage:"search",model:"f1",messages:[{role:"user",content:"compare NASA NOAA seasons Earth distance sun tilt"}]})}));
  const output=await reply.text();
  const data=JSON.parse(output.match(/event: research_sources\ndata: (.+)/)[1]);
  assert.deepEqual(data,{hits:[{url:good[1],title:good[0],snippet:good[2]}],discardedCount:6});
  assert.ok(fetchCalls.length<=6);
});
