import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {generateImageWithOpenRouter} from "../src/lib/openrouter-image";

// Tiny genuine files encoded with Pillow; no network or paid provider is used.
const fixtures = {
  "jpeg": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAMDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDXooor4M+fP//Z",
  "jpeg-progressive": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wgARCAADAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUAQEAAAAAAAAAAAAAAAAAAAAF/9oADAMBAAIQAxAAAAGsAn//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAEFAn//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AX//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AX//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/An//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IX//2gAMAwEAAgADAAAAEPP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EH//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q==",
  "webp": "UklGRjwAAABXRUJQVlA4IDAAAADwAQCdASoDAAMAAUAmJaACdLoB+AAETAAA/uoq//2d36d36d3+Bj/5BcsLriMAAAA=",
  "webp-lossless": "UklGRh4AAABXRUJQVlA4TBEAAAAvAoAAAAdQ5JLVo/+BiOh/AAA=",
  "png": "iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAIAAADZSiLoAAAAF0lEQVR4nGNMOSHHwMDAwMDAxAADCBYAJNYBUKTiHw4AAAAASUVORK5CYII=",
  "webp-alpha": "UklGRmAAAABXRUJQVlA4WAoAAAAQAAAAAgAAAgAAQUxQSAoAAAABB9C+iAhERP8DVlA4IDAAAADwAQCdASoDAAMAAUAmJaACdLoB+AAETAAA/uoq//2d36d36d3+Bj/5BcsLriMAAAA=",
  "webp-animation": "UklGRsIAAABXRUJQVlA4WAoAAAACAAAAAgAAAgAAQU5JTQYAAAAAAAAAAABBTk1GSAAAAAAAAAAAAAIAAAIAAGQAAAJWUDggMAAAADABAJ0BKgMAAwABQCYloAADcAD+6ir///Z3f/9O7//p3f5Kv//yDH+7L/STiMAAAEFOTUZGAAAAAAAAAAAAAgAAAgAAZAAAAFZQOCAuAAAANAEAnQEqAwADAAAAJiWgAANwAP7z32f/xb9o/vbeP//76Af/30A//voB/XwAAA=="
};
const signal = new AbortController().signal;
const weakToken="sk_fixture-official-image";
const cfAccount="a".repeat(32),cfToken="fixture_workers_ai_token_123456789";
const hfToken="hf_fixture_readonly";
const envKeys=["IGSEEK_POLLINATIONS_IMAGE_TOKEN","IGSEEK_POLLINATIONS_FREE_MODEL","IGSEEK_CF_IMAGE_ACCOUNT_ID","IGSEEK_CF_IMAGE_TOKEN","IGSEEK_CF_IMAGE_FREE_PLAN","IGSEEK_HF_IMAGE_TOKEN"] as const;
function credentials(t: TestContext,providers:("weak"|"cf"|"hf")[]){
  const saved=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
  for(const key of envKeys)delete process.env[key];
  if(providers.includes("weak"))process.env.IGSEEK_POLLINATIONS_IMAGE_TOKEN=weakToken;
  if(providers.includes("cf"))Object.assign(process.env,{IGSEEK_CF_IMAGE_ACCOUNT_ID:cfAccount,IGSEEK_CF_IMAGE_TOKEN:cfToken,IGSEEK_CF_IMAGE_FREE_PLAN:"1"});
  if(providers.includes("hf"))process.env.IGSEEK_HF_IMAGE_TOKEN=hfToken;
  t.after(()=>{for(const key of envKeys){const value=saved[key];if(value===undefined)delete process.env[key];else process.env[key]=value;}});
}
const zeroModel=(name:string)=>({name,input_modalities:["text"],output_modalities:["image"],pricing:{currency:"USD",image:0}});
const catalog=[
  {...zeroModel("paid-flux-schnell"),pricing:{currency:"USD",image:"0.02"}},
  {name:"not-image",input_modalities:["text"],output_modalities:["text"],pricing:{currency:"USD",text:0}},
  zeroModel("flux-schnell")
];
function weakMock(t: TestContext,bytes:Buffer|(()=>Buffer),models:unknown[]=catalog){
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown,init:RequestInit)=>{
    const url=new URL(String(input));calls.push(url.href);
    assert.equal(url.origin,"https://gen.pollinations.ai");
    assert.equal(new Headers(init.headers).get("authorization"),"Bearer "+weakToken);
    assert.equal(init.redirect,"error");
    assert.ok(!url.href.includes(weakToken),"credential must stay in the authorization header");
    if(url.pathname==="/image/models"){
      assert.equal(url.searchParams.get("free"),"true");
      assert.equal(url.searchParams.get("source"),"official");
      return Response.json(models);
    }
    assert.ok(url.pathname.startsWith("/image/"));
    assert.equal(url.searchParams.get("model"),"flux-schnell");
    assert.match(url.searchParams.get("seed")??"",/^\d+$/);
    return new Response(new Uint8Array(typeof bytes==="function"?bytes():bytes));
  });
  return calls;
}
function classicMock(t:TestContext,bytes:Buffer|(()=>Buffer)){
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown,init:RequestInit)=>{
    const u=new URL(String(input));calls.push(u.href);
    assert.equal(u.origin,"https://image.pollinations.ai");
    assert.ok(u.pathname.startsWith("/prompt/"));
    assert.equal(u.searchParams.get("width"),"768");assert.equal(u.searchParams.get("height"),"768");assert.match(u.searchParams.get("seed")??"",/^\d+$/);
    assert.equal(new Headers(init.headers).has("authorization"),false);
    assert.equal(init.redirect,"error");
    return new Response(new Uint8Array(typeof bytes==="function"?bytes():bytes),{headers:{"x-model-used":"sana","x-cache":"MISS"}});
  });
  return calls;
}
test("genuine baseline/progressive JPEG, lossy/lossless/alpha/animated WebP, PNG are accepted from the documented free Classic SANA binary provider",async t=>{
  credentials(t,[]);
  let buffer=Buffer.from(fixtures.png,"base64");
  const calls=classicMock(t,()=>buffer);
  for(const [name,data] of Object.entries(fixtures)){
    buffer=Buffer.from(data,"base64");
    const result=await generateImageWithOpenRouter({prompt:"test image",tier:"free",signal});
    assert.equal(result.mimeType,"image/"+name.split("-")[0]);
    assert.deepEqual(Buffer.from(result.dataUrl.split(",")[1],"base64"),buffer,name);
    assert.match(result.modelUsed,/sana/i);
    assert.equal(result.tier,"free");
  }
  assert.equal(calls.length,Object.keys(fixtures).length);
});
test("header-only or truncated JPEG/WebP are not successful, and never invoke another provider",async t=>{
  credentials(t,["cf","hf"]);
  const jpeg=Buffer.from(fixtures.jpeg,"base64"), webp=Buffer.from(fixtures.webp,"base64");
  const oversizedChunk=Buffer.from(webp); oversizedChunk.writeUInt32LE(0xffffffff,16);
  let bytes=jpeg;const calls=classicMock(t,()=>bytes);
  const invalid=[
    Buffer.from([255,216,255]),Buffer.from([255,216,255,217]),
    jpeg.subarray(0,jpeg.length-2),webp.subarray(0,12),webp.subarray(0,webp.length-1),oversizedChunk
  ];
  for(const value of invalid){
    bytes=value;
    await assert.rejects(generateImageWithOpenRouter({prompt:"test",tier:"free",signal}),/недоступна/i);
  }
  assert.equal(calls.length,invalid.length);
});
test("weak model requires authentic official zero-price metadata and cannot use paid, empty or unknown prices",async t=>{
  credentials(t,["weak","cf","hf"]);
  let models:unknown[]=[
    ...catalog.slice(0,2),
    {...zeroModel("empty-pricing"),pricing:{}},
    {...zeroModel("currency-only"),pricing:{currency:"USD"}},
    {...zeroModel("blank-price"),pricing:{currency:"USD",image:""}},
    {...zeroModel("unknown-price"),pricing:{currency:"USD",image:"unknown"}},
  ];
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown,init:RequestInit)=>{
    const url=new URL(String(input));calls.push(url.href);
    assert.equal(url.hostname,"gen.pollinations.ai");assert.equal(url.pathname,"/image/models");
    assert.equal(new Headers(init.headers).get("authorization"),"Bearer "+weakToken);
    return Response.json(models);
  });
  await assert.rejects(generateImageWithOpenRouter({prompt:"red ball",tier:"free"}),/недоступна/i);
  models=catalog;process.env.IGSEEK_POLLINATIONS_FREE_MODEL="paid-flux-schnell";
  await assert.rejects(generateImageWithOpenRouter({prompt:"red ball",tier:"free"}),/недоступна/i);
  assert.equal(calls.length,2,"no generation calls or paid fallback");
});
test("optional authenticated official catalog selects a zero-price model and returns actual image bytes",async t=>{
  credentials(t,["weak"]);
  const calls=weakMock(t,Buffer.from(fixtures.png,"base64"));
  const result=await generateImageWithOpenRouter({prompt:"red ball",tier:"free"});
  assert.equal(result.tier,"free");assert.equal(result.modelUsed,"pollinations:flux-schnell");assert.equal(calls.length,2);
});
test("Pro overflow uses the same weak route, never an advanced edit",async t=>{
  credentials(t,["cf","hf"]);
  const calls=classicMock(t,Buffer.from(fixtures.png,"base64"));
  const result=await generateImageWithOpenRouter({prompt:"red ball",tier:"pro",forcePollinations:true});
  assert.equal(result.tier,"free");assert.match(result.modelUsed,/sana/i);assert.equal(calls.length,1);
  await assert.rejects(generateImageWithOpenRouter({prompt:"edit",tier:"pro",forcePollinations:true,mode:"edit",referenceImages:[{dataUrl:"data:image/png;base64,"+fixtures.png}]}),/не редактирует/i);
  assert.equal(calls.length,1);
});
test("Classic provider 429 reports the external quota without retries or advanced/paid fallback",async t=>{
  credentials(t,["cf","hf"]);
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown,init:RequestInit)=>{
    const u=new URL(String(input));calls.push(u.hostname);
    assert.equal(u.hostname,"image.pollinations.ai");assert.equal(new Headers(init.headers).has("authorization"),false);
    return new Response(null,{status:429});
  });
  await assert.rejects(generateImageWithOpenRouter({prompt:"red ball",tier:"free"}),/квот/i);
  assert.deepEqual(calls,["image.pollinations.ai"]);
});
test("Classic 200 without a verified SANA model receipt is not a successful image",async t=>{
  credentials(t,["cf","hf"]);
  const calls:string[]=[];let model:string|undefined;
  t.mock.method(globalThis,"fetch",async(input:unknown)=>{
    const u=new URL(String(input));calls.push(u.hostname);assert.equal(u.hostname,"image.pollinations.ai");
    return new Response(Buffer.from(fixtures.png,"base64"),{headers:model?{"x-model-used":model}:{}});
  });
  for(model of [undefined,"flux","unexpected"])await assert.rejects(generateImageWithOpenRouter({prompt:"red ball",tier:"free"}),/недоступна/i);
  assert.deepEqual(calls,Array(3).fill("image.pollinations.ai"));
});
test("advanced Cloudflare Klein uses authenticated multipart generation and uploads every reference",async t=>{
  credentials(t,["weak","cf","hf"]);
  const calls:FormData[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown,init:RequestInit)=>{
    const url=new URL(String(input));
    assert.equal(url.href,"https://api.cloudflare.com/client/v4/accounts/"+cfAccount+"/ai/run/@cf/black-forest-labs/flux-2-klein-4b");
    assert.equal(new Headers(init.headers).get("authorization"),"Bearer "+cfToken);
    assert.equal(init.method,"POST");assert.equal(init.redirect,"error");assert.ok(init.body instanceof FormData);
    assert.equal(new Headers(init.headers).has("content-type"),false,"let fetch set multipart boundary");
    const form=init.body as FormData;calls.push(form);
    assert.equal(form.get("width"),"1024");assert.equal(form.get("height"),"1024");assert.match(String(form.get("seed")),/^\d+$/);
    return Response.json({success:true,result:{image:fixtures.png}});
  });
  const result=await generateImageWithOpenRouter({prompt:"a sailboat",tier:"pro"});
  assert.equal(result.tier,"pro");assert.match(result.modelUsed,/flux-2-klein-4b/);assert.match(String(calls[0].get("prompt")),/^a sailboat/);
  assert.equal(calls[0].has("input_image_0"),false);
  const edited=await generateImageWithOpenRouter({prompt:"Replace background",tier:"pro",mode:"edit",referenceImages:[
    {dataUrl:"data:image/png;base64,"+fixtures.png}, {dataUrl:"data:image/jpeg;base64,"+fixtures.jpeg}
  ]});
  assert.equal(edited.mimeType,"image/png");assert.equal(calls.length,2);assert.equal(calls[1].get("prompt"),"Replace background");
  assert.deepEqual([...calls[1].keys()].filter(k=>k.startsWith("input_image_")),["input_image_0","input_image_1"]);
  for(let i=0;i<2;i++){const file=calls[1].get("input_image_"+i);assert.ok(file instanceof Blob);assert.equal(file.type,"image/png");const b=Buffer.from(await file.arrayBuffer());assert.equal(b.subarray(0,8).toString("hex"),"89504e470d0a1a0a");assert.ok(b.readUInt32BE(16)<=504&&b.readUInt32BE(20)<=504);}
});
test("advanced provider quota or auth errors never downgrade or switch to another endpoint",async t=>{
  credentials(t,["weak","cf","hf"]);
  let response=()=>new Response(null,{status:429});const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown)=>{const u=new URL(String(input));calls.push(u.hostname);assert.equal(u.hostname,"api.cloudflare.com");return response();});
  for(const failure of [()=>new Response(null,{status:429}),()=>new Response(null,{status:402}),()=>Response.json({success:false,errors:[{message:"free allocation neurons quota exhausted"}]})]){
    response=failure;await assert.rejects(generateImageWithOpenRouter({prompt:"red ball",tier:"pro"}),/квот/i);
  }
  response=()=>new Response(null,{status:401});await assert.rejects(generateImageWithOpenRouter({prompt:"red ball",tier:"pro"}),/авторизац/i);
  response=()=>Response.json({success:true,result:{image:"bm90IGFuaW1hZ2U="}});await assert.rejects(generateImageWithOpenRouter({prompt:"red ball",tier:"pro"}),/недоступна/i);
  assert.deepEqual(calls,Array(5).fill("api.cloudflare.com"));
});
test("a paid or unverified Cloudflare configuration must not start generation",async t=>{
  credentials(t,["cf"]);
  delete process.env.IGSEEK_CF_IMAGE_FREE_PLAN;
  let calls=0;t.mock.method(globalThis,"fetch",async()=>{calls++;throw Error("unexpected provider");});
  await assert.rejects(generateImageWithOpenRouter({prompt:"red ball",tier:"pro"}),/Cloudflare/i);
  assert.equal(calls,0);
});
test("legacy advanced HF is permitted only with verified free-account token; never anonymously or for a paid account",async t=>{
  credentials(t,["hf"]);
  let free=true;const urls:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown,init:RequestInit)=>{
    const u=new URL(String(input));urls.push(u.hostname);
    assert.equal(new Headers(init.headers).get("authorization"),"Bearer "+hfToken);assert.equal(init.redirect,"error");
    if(u.hostname==="huggingface.co")return Response.json({type:"user",isPro:!free});
    assert.equal(u.hostname,"black-forest-labs-flux-1-dev.hf.space");
    if(u.pathname.endsWith("/call/infer"))return Response.json({event_id:"fixture"});
    if(u.pathname.endsWith("/call/infer/fixture"))return new Response('event: complete\ndata: [{"url":"https://black-forest-labs-flux-1-dev.hf.space/picture"}]\n\n');
    return new Response(Buffer.from(fixtures.png,"base64"));
  });
  const result=await generateImageWithOpenRouter({prompt:"red ball",tier:"pro"});assert.match(result.modelUsed,/flux/);assert.equal(urls.length,4);
  free=false;await assert.rejects(generateImageWithOpenRouter({prompt:"red ball",tier:"pro"}),/Free Hugging Face account/);assert.equal(urls.length,5,"paid account cannot start generation");
});
test("verified HF GPU quota error stops instead of switching spaces or returning placeholder",async t=>{
  credentials(t,["hf","weak"]);
  const seen:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown,init:RequestInit)=>{
    const u=new URL(String(input));seen.push(u.hostname);assert.equal(new Headers(init.headers).get("authorization"),"Bearer "+hfToken);
    if(u.hostname==="huggingface.co")return Response.json({type:"user",isPro:false});
    assert.equal(u.hostname,"black-forest-labs-flux-1-dev.hf.space");
    if(u.pathname.endsWith("/call/infer"))return Response.json({event_id:"fixture"});
    return new Response('event: error\ndata: "You have exceeded your ZeroGPU runs limit"\n\n');
  });
  await assert.rejects(generateImageWithOpenRouter({prompt:"red ball",tier:"pro"}),/квота/i);
  assert.deepEqual(seen,["huggingface.co","black-forest-labs-flux-1-dev.hf.space","black-forest-labs-flux-1-dev.hf.space"]);
});
