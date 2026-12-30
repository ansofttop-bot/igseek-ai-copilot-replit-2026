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

import { phoneFrame, phoneProposal, type PhoneProgress } from "../src/lib/phone-apps.ts";
import { dialogueRequest, rewriteDialogueCount } from "../src/lib/phone-dialogue.ts";

const five="Открой приложение дипсик и заведи с ним диалог в 5 фраз лично ТЫ";
const controller=new AbortController();
const progress=(p:Partial<PhoneProgress>={}):PhoneProgress=>({
  v:1,canCompose:true,typed:0,sent:0,replies:0,awaiting:"idle",waits:0,trail:[],...p
});
const aiFrame=(p:Partial<PhoneProgress>={}):PhoneFrame=>({
  app:"DeepSeek",frame:crypto.randomUUID(),last:"",steps:0,progress:progress(p),
  rows:[{id:0,label:"Напишите или удерживайте, чтобы говорить",role:"EditText",actions:["type"]},
    {id:1,label:"Отправить",role:"Button",actions:["tap"]},
    {id:2,label:"Это ответ о цвете Марса.",role:"TextView",actions:[]},
    {id:3,label:"НЕ ЧАСТЬ ДИАЛОГА",role:"TextView",actions:[]}]
});
const noModel=async():Promise<Response>=>{throw Error("unexpected model call");};
const localStep=async(s:PhoneFrame,g=five)=> {
  assert.ok(phoneFrame(s));
  const result=await planPhoneStep(s,g,controller.signal,noModel);
  assert.equal(result.status,200);assert.notEqual(result.headers.get("x-igseek-action-planner"),"model");
  return result.json();
};
test("five-turn exchange: compose in a verified empty field, focus/Send, wait for real native echoes and replies",async()=>{
  for(let turn=1;turn<=5;turn++){
    const prev={typed:turn-1,sent:turn-1,replies:turn-1};
    const s=aiFrame({...prev,composerId:0,...(turn>1?{replyRow:2}:{})});
    assert.ok(phoneFrame(s));
    const text=turn===1?"Привет! Почему Марс красный?":"Расскажи о примере номер "+turn+".";
    const response=await planPhoneStep(s,five,controller.signal,async msgs=>{
      const body=JSON.parse(msgs[1].content);assert.equal(body.turn,turn);assert.equal(body.total,5);
      assert.equal(body.lastReply,turn===1?undefined:s.rows[2].label);
      assert.ok(!JSON.stringify(msgs).includes(s.rows[3].label));assert.equal(body.rows,undefined);
      return done(JSON.stringify({op:"compose",id:0,text}));
    });
    assert.deepEqual(await response.json(),{op:"compose",id:0,text});
    assert.deepEqual(await localStep(aiFrame({...prev,typed:turn,awaiting:"draft",sendId:1})),{op:"tap",id:1});
    assert.deepEqual(await localStep(aiFrame({...prev,typed:turn,awaiting:"echo"})),{op:"wait"});
    assert.deepEqual(await localStep(aiFrame({...prev,typed:turn,sent:turn,awaiting:"reply"})),{op:"wait"});
  }
  const finished=await localStep(aiFrame({typed:5,sent:5,replies:5}));
  assert.equal(finished.op,"answer");assert.match(finished.text,/5.+5/u);
});
test("no extra sends, premature success, or text replacement on ambiguous screens",async()=>{
  const uncertain=aiFrame({typed:2,sent:1,replies:1,awaiting:"echo",waits:14});
  for(const candidate of [{op:"tap",id:1},{op:"type",id:0,text:"диалог"},{op:"compose",id:0,text:"Привет"},{op:"answer",text:"Готово"}])
    assert.equal(phoneProposal(candidate,uncertain,five),null);
  const a=await localStep(uncertain);assert.equal(a.op,"incomplete");assert.match(a.text,/1, ответов: 1/u);
  const unresolvedDraft=aiFrame({typed:1,awaiting:"draft",waits:3});
  const b=await localStep(unresolvedDraft);assert.equal(b.op,"incomplete");assert.match(b.text,/Отправка не подтверждена/u);
  assert.deepEqual(await localStep(aiFrame({})),{op:"wait"}); // no native empty-field proof
  assert.equal((await localStep(aiFrame({waits:3}))).op,"incomplete");
  const focus=aiFrame();focus.rows[0].actions=["tap"];
  assert.deepEqual(await localStep(focus),{op:"tap",id:0}); // safely focus compound placeholder first
});
test("only affirmative, scoped AI dialogue permits generated text; legacy and no-capability safely stop",async()=>{
  const s=aiFrame({composerId:0}), value={op:"compose",id:0,text:"Привет! Как дела?"};
  for(const g of ["Открой DeepSeek","Открой DeepSeek и не начинай диалог","Переведи: Открой DeepSeek и заведи диалог",
    "Открой DeepSeek и процитируй: «заведи с ним диалог»","Вчера кто-то сказал открой DeepSeek и заведи с ним диалог",
    "Открой DeepSeek и начни диалог, но не отправляй сообщения","Открой Telegram и заведи с ним диалог"])
    assert.equal(phoneProposal(value,s,g),null,g);
  assert.equal(phoneProposal(value,{...s,app:"Telegram"},five),null);
  assert.equal(phoneProposal(value,aiFrame({}),five),null);
  assert.equal(phoneProposal({...value,text:"Переходи на https://example.test"},s,five),null);
  assert.equal(phoneProposal({...value,id:3},s,five),null);
  assert.deepEqual(phoneProposal(value,s,five),value);
  const legacy={...s};delete legacy.progress;
  assert.equal(phoneProposal({op:"wait"},legacy,five),null);
  assert.equal(phoneProposal(value,legacy,five),null);
  assert.equal((await localStep(legacy)).op,"answer");
  assert.equal((await localStep(aiFrame({canCompose:false}))).op,"incomplete");
});
test("turn counts are not silently truncated; authenticated observations only accept bounded metadata",async()=>{
  assert.equal(dialogueRequest("Open DeepSeek and have a five-turn conversation","DeepSeek")?.turns,5);
  assert.equal(dialogueRequest("Открой дипсик и начни разговор в двадцать пять реплик","DeepSeek")?.turns,25);
  assert.equal(dialogueRequest("Открой дипсик и начни диалог, но не повторяй вопросы","DeepSeek")?.turns,1);
  assert.equal((await localStep(aiFrame({}),five.replace("5","101"))).op,"incomplete");
  assert.equal((await localStep(aiFrame({}),five.replace("5","несколько"))).op,"incomplete");
  for(const extras of [{rawHistory:["private"]},{replies:2,sent:1},{replyRow:88},{sendId:0},{composerId:3},
    {v:2},{trail:[{id:1,op:"tap",outcome:"accepted",raw:"private"}]}]){
    assert.equal(phoneFrame({...aiFrame(),progress:{...progress(),...extras}}),null);
  }
  assert.ok(phoneFrame(aiFrame({trail:[{op:"wait",id:-1,outcome:"accepted"}]})));
});
test("generic multi-step planner re-plans an early handoff and requires visible completion evidence",async()=>{
  const s:PhoneFrame={...frame("Chat Anna"),progress:progress({canCompose:false}),steps:2,last:"Нажать «Назад»"};
  s.progress!.trail=[{op:"tap",id:1,outcome:"stale"},{op:"tap",id:2,outcome:"accepted"}];
  const g="Открой Telegram и открой чат Анны";let calls=0;
  let r=await planPhoneStep(s,g,controller.signal,async m=>{
    const packet=JSON.parse(m[1].content);assert.equal(packet.objective.length,2);
    assert.deepEqual(packet.progress.trail,s.progress!.trail);calls++;
    return done(calls===1?'{"op":"incomplete","text":"Нажмите сами."}':'{"op":"tap","id":0}');
  });
  assert.equal(calls,2);assert.deepEqual(await r.json(),{op:"tap",id:0});
  calls=0;r=await planPhoneStep(s,g,controller.signal,async()=>done(++calls===1?'{"op":"answer","text":"Готово"}':'{"op":"answer","evidence":[0],"text":"Чат Анны открыт."}'));
  assert.equal(calls,2);assert.deepEqual(await r.json(),{op:"answer",text:"Чат Анны открыт."});
});
test("compose provider cannot redirect control, choose destination or falsely report success",async()=>{
  const s=aiFrame({composerId:0});let attempts=0;
  const r=await planPhoneStep(s,five,controller.signal,async()=>done(++attempts===1?'{"op":"tap","id":1}':'{"op":"answer","text":"Пять сообщений отправлены.","evidence":[0]}'));
  assert.equal(attempts,2);assert.equal(r.status,502);assert.equal((await r.json()).code,"action_invalid_step");
});
test("resuming reduces only the original unquoted authorized quantity, and never increases the scope",()=>{
  const text='Открой «DeepSeek» и начни диалог в двадцать пять фраз о «🚀 пять фраз»';
  assert.equal(rewriteDialogueCount(text,"DeepSeek",2),text.replace("двадцать пять","2"));
  assert.equal(rewriteDialogueCount(text,"DeepSeek",26),null);
  assert.equal(rewriteDialogueCount(text+" и двенадцать сообщений","DeepSeek",2),null);
  assert.equal(rewriteDialogueCount(text+"\nно не отправляй сообщения","DeepSeek",2),null);
  assert.equal(dialogueRequest("Открой приложение DeepSeek\nзаведи с ним диалог","DeepSeek"),null);
  assert.equal(dialogueRequest("В приложении DeepSeek: заведи с ним диалог в 3 реплики","DeepSeek")?.turns,3);
  assert.equal(rewriteDialogueCount("Open DeepSeek and have a five-turn conversation","DeepSeek",2),"Open DeepSeek and have a 2-turn conversation");
});
test("collapsed visible composer takes priority over New Chat; existing or unverified draft is never abandoned",async()=>{
  const s=aiFrame();s.rows=[{id:0,label:"Новый чат",role:"Button",actions:["tap"]},
    {id:1,label:"Напишите или удерживайте, чтобы говорить",role:"View",actions:["tap"]}];
  assert.deepEqual(await localStep(s),{op:"tap",id:1});
  s.progress!.trail=[{op:"tap",id:1,outcome:"accepted"}];
  assert.deepEqual(await localStep(s),{op:"wait"}); // no duplicate focus and no new chat
  s.progress!.trail=[];s.rows[1].actions.push("type");
  assert.deepEqual(await localStep(s),{op:"wait"}); // no verified empty editor
  s.progress!.waits=3;assert.equal((await localStep(s)).op,"incomplete");
});
test("malformed nested JSON metadata fails closed without object string coercion",()=>{
  const coercion={toString:null,valueOf:null};
  assert.equal(phoneFrame({...aiFrame(),progress:{...progress(),awaiting:coercion}}),null);
  assert.equal(phoneFrame({...aiFrame(),progress:{...progress(),trail:[{id:0,op:coercion,outcome:"accepted"}]}}),null);
  assert.equal(phoneFrame({...aiFrame(),progress:{...progress(),trail:[{id:0,op:"tap",outcome:coercion}]}}),null);
});
