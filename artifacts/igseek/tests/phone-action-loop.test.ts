import {test} from "node:test";
import assert from "node:assert/strict";
import {phoneFrame, phoneProposal, routePhoneIntent, makePhoneTaskContext, phoneContinuation, type PhoneFrame, type PhoneProgress, type PhoneProposal} from "../src/lib/phone-apps.ts";
import {dialogueRequest} from "../src/lib/phone-dialogue.ts";
import {PhoneRun, type PhoneTrace} from "../src/lib/phone-run.ts";
import {objectives, replay} from "../src/lib/phone-navigation.ts";
import {planPhoneStep} from "../src/lib/phone-planner.ts";

const state=(p:Partial<PhoneProgress>={}):PhoneProgress=>({
  v:1,canCompose:false,typed:0,sent:0,replies:0,awaiting:"idle",waits:0,trail:[],...p
});
const frame=(rows:[string,string[]?,string?][],steps=0,p:Partial<PhoneProgress>={},app="Notes"):PhoneFrame=>({
  frame:crypto.randomUUID(),app,steps,last:"",progress:state(p),
  rows:rows.map(([label,actions=[],role="View"],id)=>({label,actions,role,id}))
});
const ok=(proposal:unknown)=>Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(proposal)}}]});
const signal=new AbortController().signal;

async function local(screen:PhoneFrame,goal:string,trace:PhoneTrace) {
  assert.ok(phoneFrame(screen));
  let called=false;
  const result=await planPhoneStep(screen,goal,signal,async()=>{called=true;throw Error("Unexpected model request");},()=>true,trace);
  assert.equal(called,false,JSON.stringify({goal,screen,trace}));
  assert.equal(result.status,200);
  return await result.json() as PhoneProposal;
}

test("verified navigation reaches a personal profile from a chat without any model calls or reused ids",async()=>{
  const goal="Открой Telegram, выйди из чата и открой мой профиль";
  const run=new PhoneRun(goal);
  const screens:[string,string[]?][][]=[
    [["Личное содержание старого чата"],["Назад",["tap"]]],
    [["Открыть меню навигации",["tap"]],["Другой чат",["tap"]]],
    [["Избранное",["tap"]],["Мой профиль",["tap"]]],
    [["Назад",["tap"]],["Мой профиль"]],
  ];
  let trail:PhoneProgress["trail"]=[];
  for(const [index,rows] of screens.entries()){
    const s=frame(rows,index,{trail},"Telegram");
    const trace=run.observe(s);
    assert.doesNotMatch(JSON.stringify(trace),/Личное содержание|Другой чат/);
    const step=await local(s,goal,trace);
    if(index===3){assert.equal(step.op,"answer");break;}
    assert.deepEqual(step,{op:"tap",id:[1,0,1][index]});
    if(step.op!=="tap")throw new Error("Expected tap");
    run.sentStep(s,step);
    trail=[...trail,{...step,outcome:"accepted"}];
  }
});

test("a delayed profile view can use account evidence, never a generic contact card",async()=>{
  const goal="Открой Telegram и открой мой профиль";
  const run=new PhoneRun(goal);
  const a=frame([["Мой профиль",["tap"]]],0,{},"Telegram");
  run.sentStep(a,await local(a,goal,run.observe(a)));
  const b=frame([["Мой профиль",["tap"]]],1,{trail:[{op:"tap",id:0,outcome:"accepted"}]},"Telegram");
  const wait=await local(b,goal,run.observe(b));
  assert.equal(wait.op,"wait");run.sentStep(b,wait);
  const c=frame([["Изменить профиль",["tap"]],["Имя пользователя"]],1,{waits:1},"Telegram");
  const trace=run.observe(c);
  assert.equal((await local(c,goal,trace)).op,"answer");
  const contact=frame([["Изменить",["tap"]],["Имя пользователя"]],1,{waits:1},"Telegram");
  const result=await planPhoneStep(contact,goal,signal,async()=>ok({op:"answer",text:"Открыт профиль",evidence:[1]}),()=>true,trace);
  assert.equal(result.status,502);
});

test("the writer receives the topic only and retries a valid JSON handoff before typing",async()=>{
  const goal="Открой DeepSeek и самостоятельно веди с ним диалог из пяти обменов о планетах.\nПриложение: DeepSeek. Продолжай с текущего состояния.";
  const s=frame([["Сообщение",["type"]]],0,{canCompose:true,composerId:0},"DeepSeek");
  const attempt=(text:string)=>({op:"compose",id:0,text});
  const refusal="Сам открыть DeepSeek и вести диалог о планетах не могу — это делает IGseek Action в Assistant.";
  assert.equal(phoneProposal(attempt(refusal),s,goal),null);
  const question="Какая планета ближе всего к Солнцу?";
  const seen:string[]=[];
  const result=await planPhoneStep(s,goal,signal,async msgs=>{
    seen.push(msgs[1].content);
    return ok(attempt(seen.length===1?refusal:question));
  });
  assert.deepEqual(await result.json(),attempt(question));
  assert.equal(seen.length,2);
  for(const brief of seen){assert.match(brief,/планетах/iu);assert.doesNotMatch(brief,/DeepSeek|открой|продолжай/iu);}
});

test("ordered literal tasks work in arbitrary apps, quotes stay intact, stale targets cannot advance",async()=>{
  const goal="IGseek Action: В приложении Notes нажми «Новая заметка», затем введи «Выбери, открой и нажми» и нажми «Готово»";
  assert.deepEqual(objectives(goal),["В приложении Notes","нажми «Новая заметка»","введи «Выбери, открой и нажми»","нажми «Готово»"]);
  const run=new PhoneRun(goal);
  const a=frame([["Новая заметка",["tap"]],["Готово",["tap"]]]);
  const next=await local(a,goal,run.observe(a));
  assert.deepEqual(next,{op:"tap",id:0});run.sentStep(a,next);
  const stale=frame([["Другое"],["Новая заметка",["tap"]]],0,{trail:[{op:"tap",id:0,outcome:"stale"}]});
  const retry=await local(stale,goal,run.observe(stale));
  assert.deepEqual(retry,{op:"tap",id:1});run.sentStep(stale,retry);
  const b=frame([["Готово",["tap"]],["Текст",["type"]]],1,{trail:[{op:"tap",id:1,outcome:"accepted"}]});
  const input=await local(b,goal,run.observe(b));
  assert.deepEqual(input,{op:"type",id:1,text:"Выбери, открой и нажми"});run.sentStep(b,input);
  const c=frame([["Готово",["tap"]],["Текст",["type"]]],2,{trail:[{op:"type",id:1,outcome:"accepted"}]});
  const trace=run.observe(c);
  assert.equal(replay(input,c,trace),true);
  assert.deepEqual(await local(c,goal,trace),{op:"tap",id:0});
  assert.throws(()=>run.observe({...c,app:"Another app"}));
  assert.throws(()=>run.observe({...c,steps:1}));
});

test("loading and accepted actions that have not redrawn wait without replaying a tap",async()=>{
  const goal="Открой приложение Notes и нажми «Архив»";
  const run=new PhoneRun(goal);
  for(const [waits,op] of [[0,"wait"],[4,"incomplete"]] as const) {
    const s=frame([["Назад",["tap"]],["Загрузка…",[],"ProgressBar"]],0,{waits});
    assert.equal((await local(s,goal,run.observe(s))).op,op);
  }
  const a=frame([["Архив",["tap"]]]),step=await local(a,goal,run.observe(a));run.sentStep(a,step);
  const b=frame([["Архив",["tap"]]],1,{trail:[{op:"tap",id:0,outcome:"accepted"}]});
  const trace=run.observe(b);
  assert.equal(replay(step,b,trace),true);
  assert.deepEqual(await local(b,goal,trace),{op:"wait"});
  const busy=frame([["Загрузка результатов"],["Результат",["tap"]]],0);
  const p=await planPhoneStep(busy,goal,signal,async()=>ok({op:"wait"}));
  assert.deepEqual(await p.json(),{op:"wait"});
});

test("duplicates, existing drafts, secret input and multiple indistinguishable controls fail closed",async()=>{
  const goal="Открой приложение Notes и нажми «Архив»";
  const s=frame([["Архив",["tap"]],["Архив",["tap"]]]);
  let calls=0;
  const r=await planPhoneStep(s,goal,signal,async()=>{calls++;return ok({op:"incomplete",text:"Два варианта."});},()=>true,new PhoneRun(goal).observe(s));
  assert.equal((await r.json()).op,"incomplete");assert.equal(calls,2);
  const input=frame([["Email",["type"]]]);
  for(const text of ["Код подтверждения 111111","OTP 1234","4111 1111 1111 1111","foo  bar"])
    assert.equal(phoneProposal({op:"type",id:0,text},input,"Введи "+text),null);
  const send=frame([["Отправить",["tap"]]]);
  assert.ok(replay({op:"tap",id:0},send,{recent:[{op:"tap",target:"submit",changed:true,outcome:"accepted"}],questions:[]}));
});

test("Russian natural dialogue requests keep authority, topic and count across a continuation",()=>{
  for(const phrase of [
    "Открой DeepSeek и самостоятельно веди диалог из пяти обменов",
    "Открой приложение DeepSeek, а затем сам начни с ним разговор на пять реплик",
    "Зайди в DeepSeek и проведи с ним короткий диалог из пяти сообщений",
    "Заведи диалог с DeepSeek на пять сообщений",
    "Открой DeepSeek и пообщайся с ним пять раз",
    "В приложении DeepSeek самостоятельно проведи с ним диалог из пяти обменов",
    "Привет! Слушай, можешь открыть приложение DeepSeek и сам заведи с ним диалог из пяти обменов про «первый полёт», каждый раз дождись ответа.",
  ]){
    const route=routePhoneIntent(phrase);
    assert.equal(route.kind,"direct",phrase);
    assert.equal(dialogueRequest(route.goal,"DeepSeek")?.turns,5,phrase);
    const memo=makePhoneTaskContext("DeepSeek",route.goal)!;
    const result=phoneContinuation("Заведи с ним сам",{...memo,sent:2,replies:2});
    assert.equal(result?.kind,"resume");
    if(result?.kind==="resume")assert.equal(dialogueRequest(result.goal,"DeepSeek")?.turns,3);
  }
  const m=makePhoneTaskContext("DeepSeek","Открой DeepSeek")!;
  const start=phoneContinuation("Заведи с ним сам",m);
  assert.equal(start?.kind,"resume");
  if(start?.kind==="resume")assert.equal(dialogueRequest(start.goal,"DeepSeek")?.turns,1);
  assert.deepEqual(phoneContinuation("Продолжай",{...m,uncertain:true}),{kind:"clarify",reason:"unverified"});
  for(const g of ["Объясни, как поговорить с DeepSeek","Переведи: «Начни разговор с DeepSeek»","Не начинай диалог с DeepSeek"])
    assert.equal(routePhoneIntent(g).kind,"none",g);
});

test("the next composition is grounded in one actual reply and verified questions, without other screen text",async()=>{
  const goal="Открой DeepSeek и самостоятельно веди диалог из пяти обменов";
  const run=new PhoneRun(goal);
  const a=frame([["Сообщение",["type"]]],0,{canCompose:true,composerId:0},"DeepSeek");
  const message={op:"compose" as const,id:0,text:"Как мы видим Луну?"};
  run.observe(a);run.sentStep(a,message);
  const b=frame([["Сообщение",["type"]],["Отправить",["tap"]]],1,
    {canCompose:true,typed:1,awaiting:"draft",sendId:1,trail:[{op:"type",id:0,outcome:"accepted"}]},"DeepSeek");
  const send=await local(b,goal,run.observe(b));run.sentStep(b,send);
  const c=frame([["Закрытые сведения"],["Отражённый свет."],["Сообщение",["type"]]],2,
    {canCompose:true,typed:1,sent:1,replies:1,replyRow:1,composerId:2,trail:[{op:"tap",id:1,outcome:"accepted"}]},"DeepSeek");
  const trace=run.observe(c);
  assert.deepEqual(trace.questions,[message.text]);
  assert.throws(()=>run.sentStep(c,message));
  let calls=0;
  const r=await planPhoneStep(c,goal,signal,async msgs=>{
    assert.ok(!JSON.stringify(msgs).includes("Закрытые сведения"));
    const body=JSON.parse(msgs[1].content);
    assert.equal(body.lastReply,"Отражённый свет.");assert.deepEqual(body.earlierQuestions,[message.text]);
    return ok({...message,id:2,text:++calls===1?message.text:"А почему меняются фазы Луны?"});
  },()=>true,trace);
  assert.equal((await r.json()).text,"А почему меняются фазы Луны?");
  assert.equal(calls,2);
  delete c.progress!.replyRow;
  assert.deepEqual(await local(c,goal,trace),{op:"wait"});
});
