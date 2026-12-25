// Exercise the compiled production /api/chat dispatcher. All provider traffic is local and mocked.
import {test} from "node:test";
import assert from "node:assert/strict";
const provider="http://127.0.0.1:1/vector-followup-fixture";
process.env.AIKEYS_API_KEY="fixture";process.env.AIKEYS_BASE_URL=provider;
delete process.env.KEYVAULT24_API_KEY;delete process.env.KEYVAULT24_BASE_URL;
const {POST}=await import("../../api/index.mjs");
const previous="Создай векторную анимацию мяча.";
const scene={title:"Ball",scene:{width:640,height:360,duration:3,layers:[{shapes:[{type:"circle",r:10}]}]}};
async function drive(t,workspace,current,previousPrompt=previous) {
  const vector=[],other=[];
  const mock=t.mock.method(globalThis,"fetch",async(target,opts)=>{
    assert.equal(String(target),provider+"/chat/completions");
    const body=JSON.parse(opts.body);
    if(body.messages[0].content.includes("vector animation generator")){
      vector.push(body.messages.at(-1).content);
      return Response.json({choices:[{message:{content:JSON.stringify(scene)},finish_reason:"stop"}]});
    }
    other.push(body);
    if(body.stream===false)return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]});
    return new Response('data: '+JSON.stringify({choices:[{finish_reason:"stop",delta:{content:"Обычный текстовый ответ."}}]})+'\n\ndata: [DONE]\n\n',{headers:{"content-type":"text/event-stream"}});
  });
  try{
    const user=content=>({role:"user",content}),assistant=content=>({role:"assistant",content});
    const res=await POST(new Request("http://127.0.0.1/api/index?__path=chat",{method:"POST",
      headers:{"content-type":"application/json"},body:JSON.stringify({workspace,model:"instinct",agent:"universal",
      messages:[user("www.example.com"),assistant("Браузер открыт."),user(previousPrompt),assistant("Анимация готова."),user(current)]})}));
    assert.equal(res.status,200);const wire=await res.text();assert.match(wire,/^event: done$/m);
    return {wire,vector,other};
  }finally{mock.mock.restore();}
}
for(const workspace of ["chat","assistant"]){
  test(workspace+": screenshot immediately after an animation remains a browser action",async t=>{
    const {wire,vector,other}=await drive(t,workspace,"Сделай скриншот");
    assert.equal(vector.length,0);assert.equal(other.length,0);
    assert.match(wire,/debian_browser/);assert.doesNotMatch(wire,/^event: artifact$/m);
  });
  test(workspace+": a new text task after an animation returns a text answer",async t=>{
    for (const prompt of ["Сделай краткое резюме текста: весной потеплело.","Сделай краткое описание векторной анимации.","Make a short description of the vector animation."]) {
      const {wire,vector,other}=await drive(t,workspace,prompt);
      assert.equal(vector.length,0);assert.ok(other.length>0);assert.match(wire,/Обычный текстовый ответ/);
      assert.doesNotMatch(wire,/create_vector_animation|^event: artifact$/m);
    }
  });
  test(workspace+": an actual animation edit still grants an artifact and retains its subject",async t=>{
    const {wire,vector}=await drive(t,workspace,"Сделай мяч синим.");
    assert.equal(vector.length,1);assert.ok(vector[0].includes(previous));
    assert.match(wire,/^event: artifact$/m);
  });
  test(workspace+": an explicitly new scene doesn't borrow the preceding scene",async t=>{
    const current="Создай векторную анимацию корабля.";
    const {wire,vector}=await drive(t,workspace,current);
    assert.equal(vector.length,1);assert.ok(vector[0].includes(current));
    assert.ok(!vector[0].includes(previous));
    assert.match(wire,/^event: artifact$/m);
  });
}
