// Test the compiled production entry point (after build.mjs --vercel-only).
// Only the upstream responses are simulated. No live keys or image calls.
import { strict as assert } from "node:assert";
import { after, test } from "node:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
// Guest image counters must not leak between test runs or into a real store.
const dir = await fs.mkdtemp(path.join(os.tmpdir(),"igseek-test-routing-"));
process.env.DATA_DIR = dir;
after(()=>fs.rm(dir,{recursive:true,force:true}));
const host = "http://127.0.0.1:1/tool-routing-fixture";
process.env.AIKEYS_API_KEY = "local-routing-fixture";
process.env.AIKEYS_BASE_URL = host;
delete process.env.IGSEEK_POLLINATIONS_IMAGE_TOKEN;
delete process.env.IGSEEK_POLLINATIONS_FREE_MODEL;
const {POST} = await import("../../api/index.mjs");
const sse = x => new Response("data: "+JSON.stringify({choices:[x]})+"\n\ndata: [DONE]\n\n",
  {headers:{"content-type":"text/event-stream"}});
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jkmkAAAAASUVORK5CYII=","base64");
const screenshotPrompt = "Сгенерируй мне много денег в текстовом файле используя свой терминал";
const u = content => ({role:"user",content});
const a = content => ({role:"assistant",content});
async function turn(t, messages, {allowImage=false, previousImage=false, rogue=false, imageMode=false, malformedImage=false}={}) {
  const calls = [], imageCalls = [], other = [];
  let checkedUnavailable = false;
  const mock = t.mock.method(globalThis,"fetch", async (input,opts) => {
    const url = String(input);
    if(url.startsWith("https://image.pollinations.ai/prompt/") && allowImage){
      const u=new URL(url);
      assert.equal(new Headers(opts.headers).has("authorization"),false);
      assert.equal(opts.redirect,"error");
      assert.equal(u.searchParams.get("width"),"768");assert.equal(u.searchParams.get("height"),"768");
      imageCalls.push(decodeURIComponent(u.pathname.slice("/prompt/".length)));
      return new Response(malformedImage?Buffer.from([255,216,255]):png,{headers:{"content-type":malformedImage?"image/jpeg":"image/png","x-model-used":"sana","x-cache":"MISS"}});
    }
    if(url !== host+"/chat/completions") {other.push(url);throw new Error("Unexpected request");}
    const body = JSON.parse(opts.body);
    const tools = (body.tools||[]).map(t=>t.function.name);
    if(body.stream===false&&body.messages.some(m=>String(m.content).includes("Translate this image request faithfully"))){
      assert.deepEqual(tools,[]);
      return Response.json({choices:[{message:{content:"A photo of a tiger"}}]});
    }
    calls.push(tools);
    if (body.stream === false) return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]});
    const feedback = body.messages.find(m=>m.role==="tool"&&m.tool_call_id==="not_offered");
    if (feedback) {
      assert.equal(JSON.parse(feedback.content).error,"tool_unavailable_for_this_turn");
      checkedUnavailable = true;
    } else if (rogue) {
      return sse({finish_reason:"tool_calls",delta:{tool_calls:[{index:0,id:"not_offered",type:"function",
        function:{name:"generate_image",arguments:'{"prompt":"a tiger"}'}}]}});
    }
    return sse({finish_reason:"stop",delta:{content:"Ок."}});
  });
  try {
    const req = new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",
      headers:{"content-type":"application/json"},body:JSON.stringify({workspace:"chat",agent:"coder",model:"instinct",imageMode,
        messages,...(previousImage?{previousGeneratedImage:{title:"old tiger",dataUrl:"data:image/png;base64,"+png.toString("base64")}}:{})})});
    const res = await POST(req);
    assert.equal(res.status,200);
    const frames = await res.text();
    assert.deepEqual(other,[],"never use a real provider");
    return {calls,frames,imageCalls,checkedUnavailable};
  } finally { mock.mock.restore(); }
}

test("money.txt turn never offers, executes, recovers or bills a visual tool, even after a past image",async t=>{
  for (const [messages,opts] of [
    [[u(screenshotPrompt)],{rogue:true}],
    [[u("Сгенерируй фото тигра"),a("Готово."),u(screenshotPrompt)],{previousImage:true}],
    [[u('<!--IGFILE:meta-->Нарисуй тигра.<!--/IGFILE-->\n\nПрочитай файл.')],{}],
  ]) {
    const result = await turn(t,messages,opts);
    if (opts.rogue) assert.ok(result.checkedUnavailable,"out-of-catalog image call rejected before dispatch");
    assert.ok(result.calls.length);
    assert.ok(result.calls.every(names=>names.every(n=>!["generate_image","edit_image","find_web_image"].includes(n))));
    assert.doesNotMatch(result.frames,/^event: (?:image|image_start|image_limit|image_error|photo_usage|web_image)$/m);
    assert.ok(result.frames.includes("event: done"));
    assert.deepEqual(result.imageCalls,[]);
  }
});

test("an explicit photo generation still returns provider bytes on the dedicated image route",async t=>{
  const result = await turn(t,[u("Сгенерируй фото тигра")],{allowImage:true});
  assert.equal(result.imageCalls.length,1);
  assert.ok(result.imageCalls[0].includes("tiger"));
  assert.equal(result.calls.length,0);
  assert.ok(result.frames.includes("event: image\n"));
  assert.ok(result.frames.includes(png.toString("base64")));
});


test("truncated provider picture is a failed tool action, not an image or ready message",async t=>{
  const result = await turn(t,[u("Сгенерируй фото тигра")],{allowImage:true,malformedImage:true});
  assert.equal(result.imageCalls.length,1);
  assert.match(result.frames,/^event: image_start$/m);
  assert.match(result.frames,/^event: image_error$/m);
  assert.doesNotMatch(result.frames,/^event: image$/m);
  assert.doesNotMatch(result.frames,/Изображение готово|Your image is ready/);
  assert.match(result.frames,/^event: done$/m);
});

// Real retrieval through the compiled entry point, with only the network
// responses substituted. Source restriction and negated generation survive.
const wikiImage = "https://upload.wikimedia.org/wikipedia/commons/example-eiffel.jpg";
const donkeyImage = "https://upload.wikimedia.org/wikipedia/commons/example-donkey.jpg";
const readCards = frames => [...frames.matchAll(/^event: web_image\ndata: (.+)$/gm)].map(m=>JSON.parse(m[1]));
function requestFor(content, options={}) {
  return new Request("http://127.0.0.1/api/index?__path=chat", {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({workspace:"chat",agent:"coder",model:"instinct",reasoningEffort:"low",messages:[u(content)],...options})});
}

test("explicit real Wikipedia photo: direct receipt regardless of image mode or denial, zero model or generation calls", async t=>{
  const queries=[];let modelCalls=0;let otherCalls=0;let checks=0;
  const mock=t.mock.method(globalThis,"fetch",async (input,opts)=>{
    const url=new URL(String(input));
    if(url.href===host+"/chat/completions"){modelCalls++;return sse({finish_reason:"stop",delta:{content:"Wrong route"}});}
    if(url.hostname==="upload.wikimedia.org"&&url.pathname.startsWith("/wikipedia/")){checks++;return new Response(null,{headers:{"content-type":"image/jpeg"}});}
    if(["ru.wikipedia.org","en.wikipedia.org","commons.wikimedia.org"].includes(url.hostname)){
      const queried=url.searchParams.get("gsrsearch")||decodeURIComponent(url.pathname.split("/").at(-1)).replaceAll("_"," ");
      queries.push(queried);
      if(url.pathname.includes("/summary/")) return new Response(null,{status:404});
      const title=/[а-яё]/i.test(queried)?"Эйфелева башня":"Eiffel Tower";
      const page=url.hostname==="commons.wikimedia.org"?{title:`File:${title}.jpg`,imageinfo:[{width:800,mime:"image/jpeg",url:wikiImage}]}:{title,index:1,original:{source:wikiImage}};
      return Response.json({query:{pages:{"1":page}}});
    }
    otherCalls++;throw new Error("Unexpected request");
  });
  try {
    for (const [content,imageMode] of [
      ["Найди реальную фотографию Эйфелевой башни в Википедии, не генерируй изображение.",true],
      ["Don't generate an image. Find a real photo of the Eiffel Tower on Wikipedia.",false],
      ["Найди реальную фотографию Эйфелевой башни в Википедии.",true],
      ["Поищи фото Эйфелевой башни в Википедии.",false],
      ["Search for a real photo of the Eiffel Tower on Wikipedia.",true],
      ["Look for a photo of the Eiffel Tower on Wikipedia.",false],
    ]) {
      const response=await POST(requestFor(content,{imageMode}));assert.equal(response.status,200);
      const frames=await response.text();
      const cards=readCards(frames);assert.equal(cards.length,1,frames);
      assert.deepEqual(cards[0].images.map(p=>p.url),[wikiImage]);
      assert.match(frames,/find_web_image/);assert.match(frames,/^event: done$/m);
      assert.doesNotMatch(frames,/^event: (?:image|image_start|image_error|image_limit)$/m);
    }
    assert.equal(modelCalls,0);assert.equal(otherCalls,0);assert.ok(checks>=2);
    assert.ok(queries.length>=4);
    assert.ok(queries.every(q=>/^(?:эйфелевой башни|eiffel tower)$/iu.test(q)),JSON.stringify(queries));
  }finally{mock.mock.restore();}
});

test("direct scoped photo chat: show the canonical indexed article, not a landmark replica", async t=>{
  const checked=[];const unexpected=[];
  t.mock.method(globalThis,"fetch",async input=>{
    const url=new URL(String(input));
    if(url.pathname.includes("/summary/")) return new Response(null,{status:404});
    if(url.hostname==="ru.wikipedia.org") return Response.json({query:{pages:[
      {title:"Эйфелева башня (Харьков)",index:1,original:{source:wikiImage.replace("eiffel","replica")}},
      {title:"Эйфелева башня",index:2,original:{source:wikiImage}}
    ]}});
    if(url.hostname==="commons.wikimedia.org")return Response.json({batchcomplete:""});
    if(url.hostname==="upload.wikimedia.org"){checked.push(url.href);return new Response(null,{headers:{"content-type":"image/jpeg"}});}
    unexpected.push(url.href); throw new Error("Unrequested provider");
  });
  const response=await POST(requestFor("Найди реальную фотографию Эйфелевой башни в Википедии, не генерируй изображение."));
  assert.equal(response.status,200);
  const frames=await response.text();
  assert.deepEqual(readCards(frames).flatMap(card=>card.images.map(p=>p.url)),[wikiImage]);
  assert.match(frames,/^event: done$/m);assert.deepEqual(checked,[wikiImage]);assert.deepEqual(unexpected,[]);
});

test("named Wikipedia source never falls back to unrelated catalog or image generator", async t=>{
  const unexpected=[];
  const mock=t.mock.method(globalThis,"fetch",async input=>{
    const url=new URL(String(input));
    if(["ru.wikipedia.org","en.wikipedia.org","commons.wikimedia.org"].includes(url.hostname))
      return url.pathname.includes("/summary/")?new Response(null,{status:404}):Response.json({batchcomplete:""});
    unexpected.push(url.href);throw new Error("Unexpected request");
  });
  try {
    const res=await POST(requestFor("Find a photo of a tiger on Wikipedia, don't generate an image."));
    assert.equal(res.status,200);
    const frames=await res.text();assert.deepEqual(unexpected,[]);const cards=readCards(frames);
    assert.equal(cards.length,1,frames);assert.deepEqual(cards[0].images,[]);
    assert.match(frames,/No matching photos could be verified/);assert.doesNotMatch(frames,/^event: image$/m);
  }finally{mock.mock.restore();}
});

for (const [prompt, imageMode] of [["Покажи фото осла и расскажи о нём.", false], ["Поищи фото осла и расскажи о нём.", true]]) test("first photo prefetch misses, actually offered alternate lookup is executable and emits verified card: "+prompt,async t=>{
  let modelCalls=0;let alternateSearches=0;const receipts=[];const unexpected=[];
  const mock=t.mock.method(globalThis,"fetch",async(input,opts)=>{
    const url=new URL(String(input));
    if(url.href===host+"/chat/completions") {
      const body=JSON.parse(opts.body);modelCalls++;
      assert.equal(body.stream,true,"Low must not add a verification pass");
      const names=(body.tools||[]).map(t=>t.function.name);
      if(modelCalls===1){assert.ok(names.includes("find_web_image"));assert.ok(!names.includes("generate_image"));return sse({finish_reason:"tool_calls",delta:{tool_calls:[{index:0,id:"photo_alt",type:"function",function:{name:"find_web_image",arguments:'{"query":"donkey"}'}}]}});}
      const receipt=body.messages.find(m=>m.role==="tool"&&m.tool_call_id==="photo_alt");
      if(receipt) receipts.push(JSON.parse(receipt.content));
      assert.ok(!names.includes("find_web_image"),"do not repeat successful lookup");
      return sse({finish_reason:"stop",delta:{content:"Осел — домашнее животное."}});
    }
    if(url.hostname==="upload.wikimedia.org"&&url.pathname.startsWith("/wikipedia/"))return new Response(null,{headers:{"content-type":"image/jpeg"}});
    if(["ru.wikipedia.org","en.wikipedia.org","commons.wikimedia.org"].includes(url.hostname)){
      const query=url.searchParams.get("gsrsearch")||decodeURIComponent(url.pathname.split("/").at(-1));
      const alternate=/^donkey$/i.test(query);
      if(alternate){alternateSearches++;if(url.pathname.includes("/summary/"))return Response.json({title:"Donkey",type:"standard",originalimage:{source:donkeyImage}});return Response.json({query:{pages:{"1":{title:"Donkey",original:{source:donkeyImage},imageinfo:[{width:800,mime:"image/jpeg",url:donkeyImage}]}}}});}
      return url.pathname.includes("/summary/")?new Response(null,{status:404}):Response.json({batchcomplete:""});
    }
    if(["www.bing.com","api.openverse.org","duckduckgo.com"].includes(url.hostname))return new Response(null,{status:503});
    unexpected.push(url.href);throw new Error("Unexpected request");
  });
  try {
    const res=await POST(requestFor(prompt,{imageMode}));assert.equal(res.status,200);
    const frames=await res.text();const cards=readCards(frames);
    assert.deepEqual(unexpected,[]);assert.ok(alternateSearches>0);assert.equal(modelCalls,2);
    assert.equal(receipts[0]?.ok,true,JSON.stringify(receipts));assert.equal(receipts[0]?.count,1);
    assert.equal(cards.length,1,frames);assert.equal(cards[0].images[0].url,donkeyImage);
    assert.doesNotMatch(frames,/tool_unavailable_for_this_turn/);assert.match(frames,/^event: done$/m);
  }finally{mock.mock.restore();}
});

test("AIR Low plain question makes exactly one streaming upstream model call", async t=>{
  const calls=[];
  const mock=t.mock.method(globalThis,"fetch",async (input,opts)=>{
    assert.equal(String(input),host+"/chat/completions");const body=JSON.parse(opts.body);calls.push(body.stream);
    return body.stream===false?Response.json({choices:[{message:{content:"A prior verification pass should not run at Low."}}]}):sse({finish_reason:"stop",delta:{content:"45"}});
  });
  try {
    const response=await POST(requestFor("Объясни простыми словами, почему число сорок пять нечётное."));assert.equal(response.status,200);const frames=await response.text();
    assert.deepEqual(calls,[true]);assert.match(frames,/45/);assert.match(frames,/^event: done$/m);
  }finally{mock.mock.restore();}
});

test("long model alternate photo query stays within original Wikipedia restriction and bounding", async t=>{
  const outside=[];const receipts=[];let calls=0;
  const mock=t.mock.method(globalThis,"fetch",async(input,opts)=>{
    const url=new URL(String(input));
    if(url.href===host+"/chat/completions") {
      const body=JSON.parse(opts.body);calls++;
      if(calls===1){
        assert.ok((body.tools||[]).some(t=>t.function.name==="find_web_image"));
        return sse({finish_reason:"tool_calls",delta:{tool_calls:[{index:0,id:"photo_long",type:"function",function:{name:"find_web_image",arguments:JSON.stringify({query:"donkey "+ "farm ".repeat(45)})}}]}});
      }
      const receipt=body.messages.find(m=>m.role==="tool"&&m.tool_call_id==="photo_long");
      if(receipt)receipts.push(JSON.parse(receipt.content));
      return sse({finish_reason:"stop",delta:{content:"Не найдено."}});
    }
    if(["ru.wikipedia.org","en.wikipedia.org","commons.wikimedia.org"].includes(url.hostname))
      return url.pathname.includes("/summary/")?new Response(null,{status:404}):Response.json({batchcomplete:""});
    outside.push(url.href);return new Response(null,{status:503});
  });
  try {
    const res=await POST(requestFor("Покажи фото осла в Википедии и расскажи о нём."));assert.equal(res.status,200);
    const frames=await res.text();
    assert.deepEqual(outside,[]);assert.equal(calls,2);assert.equal(receipts[0]?.ok,false);
    assert.ok(receipts[0]?.query.length<=160);assert.match(receipts[0]?.query,/ from Wikipedia$/);
    assert.equal(readCards(frames).flatMap(c=>c.images).length,0);assert.match(frames,/^event: done$/m);
  }finally{mock.mock.restore();}
});

test("direct Commons photograph: compound command and source restriction survive without any model or generation call", async t=>{
  const prompt="Find and show a real photograph of the Eiffel Tower from Wikimedia Commons. Do not generate any image.";
  const requests=[];
  t.mock.method(globalThis,"fetch",async input=>{
    const url=new URL(String(input));requests.push(url);
    if(url.href===host+"/chat/completions")return sse({finish_reason:"stop",delta:{content:"Wrong route"}});
    if(url.hostname==="commons.wikimedia.org"){
      assert.equal(url.searchParams.get("gsrsearch"),"eiffel tower");
      return Response.json({query:{pages:[
        {title:"File:Eiffel Tower.jpg",imageinfo:[{width:800,mime:"image/jpeg",url:wikiImage}]}
      ]}});
    }
    if(url.href===wikiImage)return new Response(null,{headers:{"content-type":"image/jpeg"}});
    throw Error("Unexpected route");
  });
  for (const imageMode of [false,true]){
    requests.length=0;
    const response=await POST(requestFor(prompt,{imageMode}));assert.equal(response.status,200);
    const frames=await response.text();
    const cards=readCards(frames);assert.equal(cards.length,1,frames);
    assert.deepEqual(cards[0].images.map(p=>({url:p.url,source:p.source})),[{url:wikiImage,source:"commons.wikimedia.org"}]);
    assert.deepEqual(requests.map(url=>url.hostname),["commons.wikimedia.org","upload.wikimedia.org"]);
    assert.match(frames,/find_web_image/);assert.match(frames,/^event: done$/m);
    assert.doesNotMatch(frames,/^event: (?:image|image_start|image_error|image_limit)$/m);
  }
});

test("failed direct Commons search reports empty or unavailable with no alternative-source or generator call",async t=>{
  let unavailable=false;
  const requests=[];
  t.mock.method(globalThis,"fetch",async input=>{
    const url=new URL(String(input));requests.push(url.hostname);
    if(url.hostname==="commons.wikimedia.org")return unavailable?new Response(null,{status:503}):Response.json({batchcomplete:""});
    throw Error("Source escape");
  });
  for(unavailable of [false,true]){
    requests.length=0;
    const res=await POST(requestFor("Find and show a real photograph of the Eiffel Tower from Wikimedia Commons. Do not generate any image."));
    assert.equal(res.status,200);const frames=await res.text();const cards=readCards(frames);
    assert.deepEqual(requests,["commons.wikimedia.org"]);assert.equal(cards.length,1,frames);
    assert.deepEqual(cards[0].images,[]);assert.equal(Boolean(cards[0].unavailable),unavailable);
    assert.match(frames,unavailable?/temporarily unavailable/:/No matching photos could be verified/);
    assert.doesNotMatch(frames,/^event: image$/m);assert.match(frames,/^event: done$/m);
  }
});

test("model alternate from a different catalog cannot loosen explicit Commons-only scope",async t=>{
  const contacts=[];let calls=0,lookups=0;
  t.mock.method(globalThis,"fetch",async(input,opts)=>{
    const url=new URL(String(input));contacts.push(url.hostname);
    if(url.href===host+"/chat/completions"){
      const body=JSON.parse(opts.body);calls++;
      if(calls===1){
        assert.ok(body.tools.some(t=>t.function.name==="find_web_image"));
        assert.ok(!body.tools.some(t=>t.function.name==="generate_image"));
        return sse({finish_reason:"tool_calls",delta:{tool_calls:[{index:0,id:"commons_alt",type:"function",function:{name:"find_web_image",arguments:'{"query":"Eiffel Tower from Wikipedia"}'}}]}});
      }
      const receipt=body.messages.find(m=>m.role==="tool"&&m.tool_call_id==="commons_alt");
      assert.equal(JSON.parse(receipt.content).ok,true);
      assert.match(JSON.parse(receipt.content).query,/ from Wikimedia Commons$/);
      return sse({finish_reason:"stop",delta:{content:"Eiffel Tower."}});
    }
    if(url.hostname==="commons.wikimedia.org"){
      assert.equal(url.searchParams.get("gsrsearch"),"eiffel tower");
      return ++lookups===1?Response.json({batchcomplete:""}):Response.json({query:{pages:[{title:"File:Eiffel Tower.jpg",imageinfo:[{width:800,mime:"image/jpeg",url:wikiImage}]}]}});
    }
    if(url.href===wikiImage)return new Response(null,{headers:{"content-type":"image/jpeg"}});
    throw Error("Source escape");
  });
  const result=await POST(requestFor("Find and show a real photograph of the Eiffel Tower from Wikimedia Commons and explain what the tower is. Do not generate any image."));
  assert.equal(result.status,200);const frames=await result.text();
  assert.equal(calls,2);assert.equal(lookups,2);
  assert.deepEqual(new Set(contacts),new Set(["commons.wikimedia.org","upload.wikimedia.org","127.0.0.1"]));
  assert.deepEqual(readCards(frames).flatMap(c=>c.images.map(p=>p.url)),[wikiImage]);assert.match(frames,/^event: done$/m);
});
