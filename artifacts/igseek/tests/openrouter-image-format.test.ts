import {test} from "node:test";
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
async function generate(first:Buffer, fallback?:Buffer) {
  const original=globalThis.fetch;
  let callCount=0;
  globalThis.fetch=async (input)=>{
    callCount++;
    const url=new URL(String(input));
    assert.match(url.hostname,/^black-forest-labs-flux-1-(?:schnell|dev)\.hf\.space$/);
    if(url.pathname.endsWith('/call/infer'))return Response.json({event_id:'mock'});
    if(url.pathname.endsWith('/call/infer/mock'))return new Response('event: complete\ndata: '+JSON.stringify([{url:url.origin+'/picture'}])+'\n\n');
    if(url.pathname==='/picture')return new Response(new Uint8Array(fallback&&url.hostname.includes('schnell')?fallback:first));
    throw Error('Unexpected image request');
  };
  try {const result=await generateImageWithOpenRouter({prompt:'test image',tier:fallback?'pro':'free',signal});return {result,callCount};}
  finally { globalThis.fetch=original; }
}
test('real baseline/progressive JPEG, lossy/lossless/alpha/animated WebP, PNG still accepted',async()=>{
  for(const [name,data] of Object.entries(fixtures)){
    const bytes=Buffer.from(data,'base64');
    const {result,callCount}=await generate(bytes);
    assert.equal(callCount,3,name);
    assert.equal(result.mimeType,'image/'+name.split('-')[0]);
    assert.deepEqual(Buffer.from(result.dataUrl.split(',')[1],'base64'),bytes,name);
  }
});
test('header-only or truncated JPEG/WebP are not successful image outputs',async()=>{
  const jpeg=Buffer.from(fixtures.jpeg,'base64'), webp=Buffer.from(fixtures.webp,'base64');
  const oversizedChunk=Buffer.from(webp); oversizedChunk.writeUInt32LE(0xffffffff,16);
  for(const invalid of [
    Buffer.from([255,216,255]),Buffer.from([255,216,255,217]),
    jpeg.subarray(0,jpeg.length-2),
    webp.subarray(0,12),webp.subarray(0,webp.length-1),oversizedChunk
  ]){
    await assert.rejects(generate(invalid),undefined,'malformed provider bytes must not be returned');
  }
});
test('malformed first response may use the existing fallback, but only return a valid image',async()=>{
  const {result,callCount}=await generate(Buffer.from([255,216,255]),Buffer.from(fixtures.png,'base64'));
  assert.equal(callCount,6);
  assert.equal(result.mimeType,'image/png');
  assert.match(result.modelUsed,/flux/);
});

test('provider free account authorization is checked before use; obsolete image host never called',async t=>{
 const old=process.env.IGSEEK_HF_IMAGE_TOKEN;process.env.IGSEEK_HF_IMAGE_TOKEN='hf_fixture_readonly';t.after(()=>{if(old===undefined)delete process.env.IGSEEK_HF_IMAGE_TOKEN;else process.env.IGSEEK_HF_IMAGE_TOKEN=old;});
 let free=true;const urls:string[]=[];t.mock.method(globalThis,'fetch',async(input:unknown,init:RequestInit)=>{const u=new URL(String(input));urls.push(u.hostname);assert.equal(new Headers(init.headers).get('authorization'),'Bearer hf_fixture_readonly');assert.equal(init.redirect,'error');if(u.hostname==='huggingface.co')return Response.json({type:'user',isPro:!free});assert.equal(u.hostname,'black-forest-labs-flux-1-schnell.hf.space');if(u.pathname.endsWith('/call/infer'))return Response.json({event_id:'fixture'});if(u.pathname.endsWith('/call/infer/fixture'))return new Response('event: complete\ndata: [{"url":"https://black-forest-labs-flux-1-schnell.hf.space/picture"}]\n\n');return new Response(Buffer.from(fixtures.png,'base64'));});
 const result=await generateImageWithOpenRouter({prompt:'red ball',tier:'free'});assert.match(result.modelUsed,/flux/);assert.equal(urls.length,4);free=false;await assert.rejects(generateImageWithOpenRouter({prompt:'red ball',tier:'free'}),/Free Hugging Face account/);assert.equal(urls.length,5,'paid account cannot start generation');
});
test('explicit GPU quota error stops instead of switching hosts or returning placeholder',async t=>{const seen:string[]=[];t.mock.method(globalThis,'fetch',async(input:unknown)=>{const u=new URL(String(input));seen.push(u.hostname);if(u.pathname.endsWith('/call/infer'))return Response.json({event_id:'fixture'});return new Response('event: error\ndata: "You have exceeded your ZeroGPU runs limit"\n\n');});await assert.rejects(generateImageWithOpenRouter({prompt:'red ball',tier:'pro'}),/квота/i);assert.equal(seen.length,2);assert.equal(new Set(seen).size,1);});
