import {test} from "node:test";
import assert from "node:assert/strict";
const provider="http://127.0.0.1:1/vector-fixture";
process.env.AIKEYS_API_KEY="vector-test-key";process.env.AIKEYS_BASE_URL=provider;
delete process.env.KEYVAULT24_API_KEY;delete process.env.KEYVAULT24_BASE_URL;
const {POST}=await import("../../api/index.mjs");
const scene={title:"Moving ball",scene:{width:640,height:360,duration:3,layers:[{shapes:[{type:"circle",cx:40,cy:150,r:20,fill:"#ff0000",keyframes:[{at:0,cx:40},{at:1,cx:600}]}]}]},reply:"## Ready\n**Move the slider.**"};
for(const workspace of ["chat","assistant","engine"])test("Production SSE generates a real vector artifact in "+workspace,async t=>{
  let calls=0;
  t.mock.method(globalThis,"fetch",async(target,init)=>{
    assert.equal(String(target),provider+"/chat/completions");
    const b=JSON.parse(init.body);calls++;
    assert.equal(b.stream,false);assert.equal(b.tools,undefined);assert.equal(b.max_tokens,6000);
    assert.ok(b.messages[0].content.includes("vector animation generator"));
    return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(scene)}}]});
  });
  const req=new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({workspace,model:"instinct",agent:"universal",reasoningEffort:"low",messages:[{role:"user",content:"Создай интерактивную векторную анимацию красного мячика."}]})});
  const response=await POST(req);assert.equal(response.status,200);const wire=await response.text();
  const matches=[...wire.matchAll(/^event: artifact\ndata: (.+)$/gm)];assert.equal(matches.length,1,wire.slice(0,2000));
  const artifact=JSON.parse(matches[0][1]);assert.equal(artifact.language,"vector-animation");
  const parsed=JSON.parse(artifact.content);assert.equal(parsed.layers[0].shapes[0].keyframes[1].cx,600);
  assert.match(wire,/^event: done$/m);assert.equal(calls,1);
});
