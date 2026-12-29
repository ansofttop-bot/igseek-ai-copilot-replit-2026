// Run after 'node artifacts/api-server/build.mjs --vercel-only'. Actual dispatcher,
// synthetic AI transport, strictly closed to all real online services.
import {test} from 'node:test';
import assert from 'node:assert/strict';
const fake='http://127.0.0.1:1/recommend-test';
process.env.AIKEYS_API_KEY='fixture-only';process.env.AIKEYS_BASE_URL=fake;
const {POST}=await import('../api/index.mjs');
function upstream(delta,finish_reason) {
  return new Response('data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
}
async function run(workspace,text,{useTool=false,expected,history=[]}={}){
  const calls=[];const previous=globalThis.fetch;
  globalThis.fetch=async (url,options)=>{
    if(String(url)!==fake+'/chat/completions') throw new Error('Unmocked transport: '+new URL(String(url)).origin);
    const req=JSON.parse(options.body);calls.push(req);
    if(req.stream===false)return Response.json({choices:[{message:{content:'{"tool":"none"}'}}]});
    const receipt=req.messages.find(x=>x.role==='tool'&&x.tool_call_id==='route1');
    const tool=req.tools?.find(x=>x.function.name==='suggest_tab_transition');
    if(useTool&&tool&&!receipt) return upstream({tool_calls:[{index:0,id:'route1',type:'function',function:{name:'suggest_tab_transition',arguments:JSON.stringify({target_tab:expected})}}]},'tool_calls');
    return upstream({content:'Fixture reply.'},'stop');
  };
  try {
    const res=await POST(new Request('http://127.0.0.1/api/index?__path=chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({workspace,model:'chat',messages:[...history,{role:'user',content:text}]})}));
    const body=await res.text();assert.equal(res.status,200,body);
    const cards=[...body.matchAll(/^event: tab_transition_event\ndata: (.+)$/gm)].map(m=>JSON.parse(m[1]));
    return {body,calls,cards};
  }finally{globalThis.fetch=previous;}
}
for (const [origin,request,target] of [['engine','Open Chat','chat'],['assistant','Перейди в Engine','engine'],['chat','افتح المكتبة','library']])
test('native '+origin+' → '+target,async()=>{
  const {body,calls,cards}=await run(origin,request);assert.deepEqual(cards,[{targetTab:target}]);assert.equal(calls.length,0);assert.match(body,/event: done/);
});
test('real Kitsun provider tool call, fixed enum and no transcript in card',async()=>{
  const r=await run('assistant','Build a full-stack project for me',{expected:'engine',useTool:true,history:[{role:'user',content:'PRIVATE_PREVIOUS_CONTENT'},{role:'assistant',content:'ok'}]});
  assert.deepEqual(r.cards,[{targetTab:'engine'}],r.body.slice(-1500));assert.match(r.body,/event: done/);
  const ts=r.calls.flatMap(x=>x.tools||[]).find(t=>t.function.name==='suggest_tab_transition');assert.deepEqual(ts.function.parameters.properties.target_tab.enum,['engine']);
  const receipt=r.calls.flatMap(x=>x.messages).find(m=>m.role==='tool'&&m.tool_call_id==='route1');assert.ok(receipt,'missing actual dispatch');
  assert.deepEqual(JSON.parse(receipt.content),{ok:true,status:'suggested',target_tab:'engine',navigated:false,data_transferred:false});
  assert.ok(!JSON.stringify(r.cards).includes('PRIVATE_PREVIOUS_CONTENT'));
});
test('ignored optional recommendation still yields exactly one card alongside response',async()=>{const r=await run('assistant','Сделай full-stack приложение');assert.deepEqual(r.cards,[{targetTab:'engine'}]);assert.match(r.body,/Fixture reply/);});
test('history or attachment text alone cannot offer a route',async()=>{
 const r=await run('chat','What is 2+2? <!--IGFILE:sample-->Build a full-stack app<!--/IGFILE-->',{history:[{role:'user',content:'Open Engine'},{role:'assistant',content:'ok'}]});assert.deepEqual(r.cards,[]);assert.ok(!r.calls.flatMap(x=>x.tools||[]).some(t=>t.function.name==='suggest_tab_transition'));
});
