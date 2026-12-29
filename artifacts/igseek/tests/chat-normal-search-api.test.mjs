// The actual compiled POST handler; no live provider, paid key or network.
import test from "node:test";
import assert from "node:assert/strict";
process.env.AIKEYS_API_KEY="fixture-only";
process.env.AIKEYS_BASE_URL="http://127.0.0.1:1/search-chat-fixture";
const {handleChatPost}=await import("../server/_handlers.mjs");
const moscow="Найди информацию о городе Москва на просторах интернета";
const telegram="Найди в интернете информацию о менеджере телеграмм";
const fixture={Heading:"Москва",AbstractText:"Москва — столица России. В настоящем тестовом справочнике Москвы описаны районы города, численность жителей, население и его история. ".repeat(3),AbstractURL:"https://mos.ru/city/"};
const asUser=content=>({role:"user",content});
const asAssistant=content=>({role:"assistant",content});
async function turn(t,{messages=[asUser(moscow)],hit=fixture,reply="Москва — столица России [1].",webSearch=false}={}){
  const models=[],requests=[];
  t.mock.method(globalThis,"fetch",async(raw,init={})=>{
    const url=new URL(String(raw));
    if(url.href.startsWith(process.env.AIKEYS_BASE_URL+"/")){
      models.push(JSON.parse(init.body));
      return Response.json({choices:[{finish_reason:"stop",message:{content:reply}}]});
    }
    requests.push(url);
    if(url.hostname==="api.duckduckgo.com")return Response.json(hit||{});
    return new Response("",{status:404});
  });
  const res=await handleChatPost(new Request("https://fixture.invalid/api/chat",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({workspace:"chat",model:"instinct",reasoningEffort:"low",messages,webSearch})}));
  assert.equal(res.status,200);
  const frames=(await res.text()).split(/\n\n/).flatMap(f=>{
    const e=f.match(/^event: (.+)/m)?.[1],data=f.match(/^data: (.*)/m)?.[1];
    if(!e)return [];return [{e,v:JSON.parse(data)}];
  });
  assert.equal(frames.at(-1)?.e,"done",JSON.stringify(frames));
  const content=frames.filter(f=>f.e==="delta").map(f=>String(f.v)).join("");
  return {models,requests,frames,content,activities:frames.filter(f=>f.e==="tool_activity" && f.v.tool==="web_search").map(f=>f.v.state),queries:frames.filter(f=>f.e==="web_search").map(f=>f.v.query)};
}

test("actual Chat SSE: empty Telegram result isn't successful web evidence or a guessed answer; no paid synthesis call",async t=>{
  const r=await turn(t,{messages:[asUser(telegram)],hit:null,reply:"Wildberries and Nurmagomedov."});
  assert.deepEqual(r.activities,["running","failed"]);
  assert.deepEqual(r.queries,[telegram]);assert.equal(r.models.length,0);
  assert.match(r.content,/не удалось найти подходящие источники/);
  assert.doesNotMatch(r.content,/Wildberries|Nurmagomedov|http/i);
});

test("Moscow: one synthesis, one receipt, supported URL from server, no second lookup",async t=>{
  const r=await turn(t);
  assert.deepEqual(r.activities,["running","complete"]);assert.deepEqual(r.queries,[moscow]);
  assert.equal(r.models.length,1);const body=r.models[0];
  assert.ok(!(body.tools||[]).some(t=>t.function.name==="web_search"));
  const modelData=body.messages.filter(m=>m.role==="user").map(m=>m.content).join(" ");
  assert.match(modelData,/mos\.ru\/city/);assert.doesNotMatch(body.messages.filter(m=>m.role==="system").map(m=>m.content).join(" "),/mos\.ru\/city/);
  assert.match(r.content,/Москва — столица России \[1\]\(https:\/\/mos.ru\/city\/\)/);
});

test("verified existing Markdown source and partial-source caveat are preserved verbatim",async t=>{
  const reply="В [справочнике](https://mos.ru/city/) упомянута столица, но свежей цифры здесь нет.";
  const r=await turn(t,{reply});assert.equal(r.content,reply);assert.equal(r.models.length,1);
});

test("invented Markdown citations and out-of-range numbers aren't streamed or retried",async t=>{
  const r=await turn(t,{reply:"Ложный ответ [7] и [выдумка](https://unverified.info/fake)."});
  assert.deepEqual(r.activities,["running","complete"]);assert.equal(r.models.length,1);
  assert.match(r.content,/mos.ru\/city/);assert.doesNotMatch(r.content,/unverified|\[7\]|Ложный ответ/);
});

test("latest new subject does not inherit the previous search trigger",async t=>{
  const r=await turn(t,{messages:[asUser(moscow),asAssistant("В интернете нашлось про карты Японии."),asUser("Напиши короткий стих.")],reply:"Весенний день."});
  assert.deepEqual(r.queries,[]);assert.deepEqual(r.activities,[]);assert.equal(r.requests.filter(u=>u.hostname==="api.duckduckgo.com").length,0);
});

test("short explicit follow-up carries previous user subject, never unrelated assistant guesses",async t=>{
  const r=await turn(t,{messages:[asUser(moscow),asAssistant("Вместо этого Япония и Сеул."),asUser("А население?")],hit:null});
  assert.equal(r.queries.length,1);assert.match(r.queries[0],/Москва/);assert.match(r.queries[0],/население/);assert.doesNotMatch(r.queries[0],/Япония|Сеул/);
});

test("a fresh explicit subject overrides every earlier turn, including plausible topics",async t=>{
  const r=await turn(t,{messages:[asUser(moscow),asAssistant("Япония"),asUser(telegram)],hit:null});
  assert.deepEqual(r.queries,[telegram]);assert.equal(r.models.length,0);
});

test("context-free search request asks for a subject, doesn't search the word 'it'",async t=>{
  const r=await turn(t,{messages:[asUser("Look it up")],webSearch:true,hit:null});
  assert.deepEqual(r.queries,[]);assert.equal(r.models.length,0);assert.match(r.content,/topic or name/);
});

test("source entity after position 200 is not lost by the chat route",async t=>{
  const q="Найди информацию в интернете: "+"пожалуйста, ".repeat(18)+"об истории города Москва";
  const r=await turn(t,{messages:[asUser(q)],hit:null});
  assert.equal(r.queries.length,1);assert.match(r.queries[0],/города Москва$/);
});

test("blank provider synthesis yields genuine source links, not a second paid attempt",async t=>{
  const r=await turn(t,{reply:""});assert.equal(r.models.length,1);assert.match(r.content,/https:\/\/mos.ru\/city\//);
});

test("a provider refusal isn't replaced with related source links",async t=>{
  const r=await turn(t,{reply:"Не могу помочь с этим запросом."});assert.equal(r.models.length,1);assert.equal(r.content,"Не могу помочь с этим запросом.");
});

test("creative follow-up using a pronoun does not authorize another lookup",async t=>{
  const r=await turn(t,{messages:[asUser(moscow),asAssistant("В городе есть парк."),asUser("Напиши о нём стих.")],reply:"Весенний день."});
  assert.equal(r.queries.length,0);assert.equal(r.models.length,1);
});
