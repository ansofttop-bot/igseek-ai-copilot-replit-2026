// Actual compiled chat handler, synthetic signed account + model + network
// fixtures. Never invoke a production provider or account.
import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
process.env.AIKEYS_API_KEY="fixture-only";
process.env.AIKEYS_BASE_URL="http://127.0.0.1:1/compound-provider";
process.env.FIREBASE_PROJECT_ID="compound-fixture";
delete process.env.IGSEEK_LOCAL_TERMINAL;
delete process.env.VERCEL;
delete process.env.IGSEEK_TERMINAL_BACKEND;
delete process.env.IGSEEK_BROWSER_BACKEND;
const {handleChatPost}=await import("../server/_handlers.mjs");
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const now=Math.floor(Date.now()/1000),owner="compound-fixture-owner",project="compound-fixture";
const encode=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
const unsigned=encode({alg:"RS256",kid:"compound-cert"})+"."+encode({sub:owner,iat:now,exp:now+3600,iss:"https://securetoken.google.com/"+project,aud:project,firebase:{sign_in_provider:"password"}});
const token=unsigned+"."+sign("RSA-SHA256",Buffer.from(unsigned),privateKey).toString("base64url");
const mkCall=(id,name,args)=>({id,type:"function",function:{name,arguments:JSON.stringify(args)}});
const completion=(content,tool_calls)=>Response.json({choices:[{finish_reason:tool_calls?"tool_calls":"stop",message:{content,...(tool_calls?{tool_calls}:{})}}]});
const prompt="Проведи комплексное исследование рынка электромобилей в Европе. Через веб-поиск найди отчёты ACEA, IEA; запусти Deep Research; открой источники в браузере Chromium; с помощью микроинструментов рассчитай процентные изменения; создай файлы ev_market.md и ev_sales.csv; в терминале Debian сконвертируй CSV и заархивируй папку; делегируй субагентам анализ рынка; сохрани выводы в память; в конце отправь push-уведомление.";
const calls=[];
test("compiled Assistant route preserves useful final reply after failed terminal and specialists, calculates data, sends exact two files",async t=>{
  let parentCalls=0,childCalls=0;
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    const dest=String(url);
    if(dest.endsWith("/jwk/securetoken@system.gserviceaccount.com"))return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"compound-cert",alg:"RS256"}]});
    if(dest.startsWith("https://api.duckduckgo.com/"))return Response.json({Heading:"ACEA EV market Europe",AbstractText:"Synthetic market evidence: verified fixture figure 100 to 120 registrations. This is a local non-production test, not real market data. ".repeat(2),AbstractURL:"https://acea.auto/fixture"});
    if(dest.startsWith("http://127.0.0.1:1/compound-provider/")){
      const body=JSON.parse(String(init.body));
      if(body.messages.some(m=>String(m.content).includes("SUBAGENT EXECUTION CONTRACT"))){childCalls++;return completion("",undefined);}
      parentCalls++;
      const names=body.tools?.map(x=>x.function.name)||[];calls.push(names);
      if(parentCalls===1){
        for(const name of ["web_search","deep_research","debian_terminal","debian_browser","create_microtool","analyze_data","debian_files","share_workspace_file","share_workspace_zip","spawn_subagent","manage_memory"])assert.ok(names.includes(name),name);
        assert.ok(!names.includes("manage_gmail")&&!names.includes("send_push_notification"),names.join(","));
        return completion("Непроверенный план",[
          mkCall("w","web_search",{query:"ACEA EV market Europe"}),
          mkCall("t","debian_terminal",{command:"definitely-unavailable-fixture"}),
          mkCall("f1","debian_files",{action:"write",path:"ev_market.md",content:"Fixture: market report."}),
          mkCall("f2","debian_files",{action:"write",path:"ev_sales.csv",content:"Country,2024,2025\nFixture,100,120"}),
          mkCall("a","analyze_data",{rows:[{label:"Fixture",previous:100,current:120}],metrics:["growth"]}),
          mkCall("child1","spawn_subagent",{role:"Test specialist A",task:"Evaluate fixture one",use_debian:false,use_web_search:false}),
          mkCall("child2","spawn_subagent",{role:"Test specialist B",task:"Evaluate fixture two",use_debian:false,use_web_search:false}),
        ]);
      }
      if(parentCalls===2){
        const result=Object.fromEntries(body.messages.filter(m=>m.role==="tool").map(m=>[m.tool_call_id,JSON.parse(m.content)]));
        assert.equal(result.t?.ok,false);
        assert.equal(result.w?.ok,true);
        assert.equal(result.f1?.ok,true);assert.equal(result.f2?.ok,true);
        assert.equal(result.a?.rows?.[0]?.growth_percent,20);
        assert.equal(result.child1?.ok,false);assert.equal(result.child2?.ok,false);
        return completion("",[
          mkCall("d1","share_workspace_file",{path:"ev_market.md"}),
          mkCall("d2","share_workspace_file",{path:"ev_sales.csv"}),
        ]);
      }
      return completion("Подтверждённый полезный результат: 20% роста по тестовым числам. Аналитический пакет не полностью готов; архив отсутствует.");
    }
    // Explicit fixture-only network adapter: no real I/O on this test.
    return new Response("",{status:404});
  });
  const request=new Request("https://fixture.invalid/api/chat",{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+token},body:JSON.stringify({workspace:"assistant",browserThreadId:"assistant_"+owner,messages:[{role:"user",content:prompt}],model:"instinct",reasoningEffort:"low"})});
  const response=await handleChatPost(request);
  assert.equal(response.status,200);
  const frames=(await response.text()).split(/\n\n/).flatMap(chunk=>{const event=chunk.match(/^event: (.+)/m)?.[1];const data=chunk.match(/^data: (.+)/m)?.[1];if(!event)return [];try{return [{event,data:JSON.parse(data)}]}catch{return [{event,data}]}});
  const text=frames.filter(f=>f.event==="delta").map(f=>String(f.data)).join("");
  assert.match(text,/Подтверждённый полезный результат: 20% роста/);
  assert.match(text,/Терминал: подтверждено 0, ошибок 1/);
  assert.match(text,/Субагенты: подтверждено 0, ошибок 2/);
  assert.match(text,/Работа выполнена частично/);
  assert.doesNotMatch(text,/Непроверенный план/);
  const files=frames.filter(f=>f.event==="workspace_file"&&f.data.op==="start").map(f=>f.data.filename);
  assert.deepEqual(files,["ev_market.md","ev_sales.csv"]);
  assert.equal(frames.filter(f=>f.event==="notification_event").length,1);
  assert.equal(frames.at(-1).event,"done");
  assert.ok(childCalls>=2);
  assert.ok(parentCalls>=3);
});
