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
    const url=String(input);
    if(url.includes('image.pollinations.ai'))return new Response(new Uint8Array(first));
    if(!fallback)return new Response('unavailable',{status:503});
    if(url.endsWith('/call/infer'))return Response.json({event_id:'mock'});
    if(url.endsWith('/call/infer/mock'))return new Response('event: complete\ndata: [{"url":"https://black-forest-labs-flux-1-schnell.hf.space/picture"}]\n');
    return new Response(new Uint8Array(fallback));
  };
  try {const result=await generateImageWithOpenRouter({prompt:'test image',tier:'free',signal});return {result,callCount};}
  finally { globalThis.fetch=original; }
}
test('real baseline/progressive JPEG, lossy/lossless/alpha/animated WebP, PNG still accepted',async()=>{
  for(const [name,data] of Object.entries(fixtures)){
    const bytes=Buffer.from(data,'base64');
    const {result,callCount}=await generate(bytes);
    assert.equal(callCount,1,name);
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
  assert.equal(callCount,4);
  assert.equal(result.mimeType,'image/png');
  assert.match(result.modelUsed,/flux/);
});
