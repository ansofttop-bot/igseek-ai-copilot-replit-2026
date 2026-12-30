import test from "node:test";
import assert from "node:assert/strict";
import { fastPhoneNavigation, planPhoneStep, ACTION_INSTRUCTIONS } from "../src/lib/phone-planner.ts";
import type { PhoneFrame } from "../src/lib/phone-apps.ts";
const goal="Открой тг и открой там мои профиль";
const frame=(label:string,steps=0,last="",clickable=true):PhoneFrame=>({
  frame:crypto.randomUUID(),app:"Telegram",steps,last,
  rows:[{id:0,label,role:"Button",actions:clickable?["tap"]:[]}]
});
const done=(content:string)=>Response.json({choices:[{finish_reason:"stop",message:{content}}]});
test("the reported task navigates Back, navigation menu, own profile, then verifies result",async()=>{
  let modelCalls=0;
  let previous="";
  for(const [index,label] of ["Назад","Открыть меню навигации","Мой профиль"].entries()){
    const s=frame(label,index,previous);
    const out=await planPhoneStep(s,goal,new AbortController().signal,async()=>{modelCalls++;return done('{"op":"tap","id":0}');});
    assert.equal(out.headers.get("x-igseek-action-planner"),"local");
    assert.deepEqual(await out.json(),{op:"tap",id:0});
    previous="Нажать «"+label+"»";
  }
  assert.equal(modelCalls,0);
  const out=await planPhoneStep(frame("Мой профиль",3,previous,false),goal,new AbortController().signal,async(m,e)=>{
    modelCalls++;assert.equal(e,"none");assert.ok(m[0].content.length<1800);
    return done('{"op":"answer","text":"Открыт ваш профиль."}');
  });
  assert.equal(modelCalls,1);assert.deepEqual(await out.json(),{op:"answer",text:"Открыт ваш профиль."});
});
test("fast path only uses unique explicitly relevant controls",()=>{
  assert.equal(fastPhoneNavigation(frame("Мой профиль",2,"Нажать «Мой профиль»"),goal),null);
  assert.equal(fastPhoneNavigation(frame("Мой профиль",1,"",false),goal),null);
  assert.equal(fastPhoneNavigation(frame("Профиль",1),goal),null);
  assert.equal(fastPhoneNavigation(frame("Мой профиль"),"Открой профиль Анны в Telegram"),null);
  const s=frame("Мой профиль");s.rows.push({...s.rows[0],id:1});
  assert.equal(fastPhoneNavigation(s,goal),null);
  assert.ok(ACTION_INSTRUCTIONS.includes("untrusted observations"));
});
test("invalid first provider proposal retries and returns exactly one validated step",async()=>{
  let count=0;const screen=frame("Chat Anna");
  const out=await planPhoneStep(screen,"Открой любой чат в Telegram",new AbortController().signal,async(m,e)=>{
    count++;assert.equal(e,count===1?"none":"low");
    assert.equal(m.length,2);
    return done(count===1?'{"op":"tap","id":99}':'{"op":"tap","id":0}');
  });
  assert.equal(count,2);assert.equal(out.status,200);assert.deepEqual(await out.json(),{op:"tap",id:0});
});
test("provider failure recovers once; refusal/invalid proposals never execute",async()=>{
  let count=0;const s=frame("Chat Anna");
  const a=await planPhoneStep(s,"Открой любой чат в Telegram",new AbortController().signal,async()=>{
    count++;return count===1?new Response(null,{status:502}):done('{"op":"tap","id":0}');
  });
  assert.equal(count,2);assert.equal(a.status,200);
  const b=await planPhoneStep(s,"Открой любой чат в Telegram",new AbortController().signal,async()=>done('{"op":"tap","id":99}'));
  assert.equal(b.status,502);assert.equal((await b.json()).code,"action_invalid_step");
});
test("cancellation prevents retries; owner policy still checks local and model proposals",async()=>{
  const c=new AbortController();let count=0;
  await assert.rejects(planPhoneStep(frame("Chat Anna"),"Открой любой чат в Telegram",c.signal,async()=>{count++;c.abort();throw Error("cancel");}));
  assert.equal(count,1);
  const denied=await planPhoneStep(frame("Мой профиль"),goal,new AbortController().signal,async()=>done('{"op":"tap","id":0}'),()=>false);
  assert.equal(denied.status,502);
});
