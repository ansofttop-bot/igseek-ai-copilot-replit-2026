// Test the compiled production entry point (after build.mjs --vercel-only).
// Only the upstream responses are simulated. No live keys or image calls.
import { strict as assert } from "node:assert";
import { test } from "node:test";
const host = "http://127.0.0.1:1/tool-routing-fixture";
process.env.AIKEYS_API_KEY = "local-routing-fixture";
process.env.AIKEYS_BASE_URL = host;
const {POST} = await import("../../api/index.mjs");
const sse = x => new Response("data: "+JSON.stringify({choices:[x]})+"\n\ndata: [DONE]\n\n",
  {headers:{"content-type":"text/event-stream"}});
import {png, mockSpace} from "../fixtures/image-provider.mjs";
const screenshotPrompt = "Сгенерируй мне много денег в текстовом файле используя свой терминал";
const u = content => ({role:"user",content});
const a = content => ({role:"assistant",content});
async function turn(t, messages, {allowImage=false, previousImage=false, rogue=false, imageMode=false}={}) {
  const calls = [], imageCalls = [], other = [];
  let checkedUnavailable = false;
  const space = mockSpace(() => png);
  const mock = t.mock.method(globalThis,"fetch", async (input,opts) => {
    const url = String(input);
    if(url.startsWith("https://image.pollinations.ai/prompt/") && allowImage) {
      imageCalls.push(decodeURIComponent(new URL(url).pathname.split("/prompt/")[1])); return new Response(null,{status:503});
    }
    if(allowImage && new URL(url).hostname.endsWith(".hf.space")) return space(new URL(url),opts);
    if(url !== host+"/chat/completions") {other.push(url);throw new Error("Unexpected request");}
    const body = JSON.parse(opts.body);
    const tools = (body.tools||[]).map(t=>t.function.name);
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
  assert.equal(result.imageCalls[0], "Realistic photograph of a tiger");
  assert.equal(result.calls.length,0);
  assert.ok(result.frames.includes("event: image\n"));
  assert.ok(result.frames.includes(png.toString("base64")));
});
