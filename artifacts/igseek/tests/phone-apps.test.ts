import test from "node:test";
import assert from "node:assert/strict";
import { explicitDialogueApp, makePhoneTaskContext, phoneContinuation, PHONE_CONTEXT_MS, routePhoneIntent, phoneAppCandidate, phoneCapabilityAnswer, phoneCapabilityIntent, phoneProductContext, phoneCompletion, phoneFrame, phoneIntent, phoneOnly, phonePrefix, phoneProposal } from "../src/lib/phone-apps.ts";
import { readActionBudget, actionBudgetText, phonePlanError } from "../src/lib/phone-action-budget.ts";
import { runPhoneTurn } from "../src/lib/phone-app-client.ts";
import { assistantContext } from "../src/lib/assistant-stream.ts";

const goal = "Открой приложение Заметки и введи яблоки";
const screen = {
  frame:crypto.randomUUID(), app:"Заметки", steps:0, last:"",
  rows:[
    {id:0, label:"Поиск", role:"EditText", actions:["type"]},
    {id:1, label:"Список", role:"ListView", actions:["forward","backward"]},
    {id:2, label:"Купить хлеб", role:"Button", actions:["tap"]},
  ],
};

test("phone intent handles natural commands without taking over browser, files or ordinary questions", () => {
  assert.equal(phonePrefix(), "IGseek Action: ");
  for (const prompt of [phonePrefix() + "открой Мой дневник", goal, "Открой мне там приложение звонки, посмотри номер", "Покажи журнал звонков",
    "Посмотри последние звонки", "Зайди в WhatsApp", "Открой Telegram и найди в нём Сашу", "Открой Яндекс Музыку",
    "В тг открой любой чат", "В Telegram открой любой чат", "Проверь сообщения в Telegram", "Проанализируй экран телефона", "На телефоне: открой Мой дневник",
    "Open Telegram and look in my chats", "Open my calculator", "Inspect the app on my phone", "/phone Open Foo"])
    assert.equal(phoneIntent(prompt), true, prompt);
  for (const prompt of ["Как открыть Telegram?", "Открой в браузере Telegram", "Открой https://example.org",
    "Открой Разбор намерения", "Найди информацию о телефоне", "Open the terminal", "Не открывай приложение",
    "Напиши приложение для Android", "Объясни, как работает камера", "Проверь сообщения в Gmail", "Открой задачу по файлам"])
    assert.equal(phoneIntent(prompt), false, prompt);
});

test("conversation-aware Action routing handles the reported wording and realistic variant requests",()=>{
  const direct=[
    "Привет! Открой приложение telegram и страницу открой моего профиля.",
    "Привет, Китсун! Не мог бы ты открыть Telegram и перейти в мой профиль?",
    "Слушай, мне нужно, чтобы ты сначала открыл ТГ, вышел из чата, а затем открыл мой профиль.",
    "Мне нужно, чтобы ты открыл приложение Telegram и нашёл мои настройки.",
    "Открой Telegram и найди сообщение со ссылкой https://example.com",
    "Сделай следующее: сначала зайди в WhatsApp, а затем открой любой чат.",
    "У меня просьба: хочу, чтобы ты открыл заметки и создал новую.",
    "В приложении Slack открой канал",
    "В Telegram, пожалуйста, открой настройки",
    "Мне нужно чтобы ты в Telegram открыл настройки",
    "Сможешь ли ты сейчас запустить TikTok?",
    "Мне открой на телефоне приложение Foo",
    "Hi! Could you open Telegram and go to my profile?",
    "Привет! В тг открой любой чат",
    "Здарова, открой телеграмм",
    "Telegram открой, пожалуйста",
    "Кицун, ТГ открой и зайди в мой профиль",
    "Открой мой профиль в Telegram",
    "Открой, пожалуйста, Telegram",
    "Откроешь мне ТГ?",
    "Мне надо открыть Telegram",
    "Если можешь, просто открой Telegram",
    "Можно попросить тебя открыть Telegram?",
    "Помоги мне открыть Telegram",
    "Я хочу чтобы ты открыл телеграм",
    "На моём телефоне открой Telegram",
    "Привет! Как дела? Открой Telegram",
    "Открой приложение Telegram и отправь текст «Привет! Открой другой чат»",
  ];
  for(const prompt of direct){const r=routePhoneIntent(prompt);assert.equal(r.kind,"direct",prompt);assert.equal(phoneIntent(r.goal),true,prompt+" normalized");}
  assert.equal(routePhoneIntent(direct[0]).goal,"Открой приложение telegram и страницу открой моего профиля.");
  assert.equal(routePhoneIntent("Привет! Открой Telegram").goal,"Открой Telegram");
  assert.equal(routePhoneIntent("Можешь открыть Telegram, пожалуйста?").goal,"Открой Telegram");
  const lookups=["Привет, можешь мне открыть Obsidian?","Я хочу, чтобы ты в Slack открыл канал","В Slack, пожалуйста, открой канал","Can you please open Slack and find my channel?","Открой Slack, потом Telegram","Сначала открой MyTracker, потом нажми на задачу","Obsidian открой"];
  for(const prompt of lookups){assert.equal(routePhoneIntent(prompt).kind,"lookup",prompt);assert.ok(phoneAppCandidate(prompt));}
  assert.equal(routePhoneIntent(lookups[4]).goal,lookups[4]);
  for(const prompt of ["Объясни, как открыть Telegram.","Переведи: «Привет! Открой Telegram»","Переведи: 'Привет! Открой Telegram'","Переведи текст: Привет! Открой Telegram","Открой Telegram в браузере","Открой сайт https://example.com","Не открывай Telegram","Напиши код, который откроет Telegram","Как открыть Telegram? Я сам сделаю.","Найди информацию о Telegram","В документе найди слово Telegram","Открой файл Telegram","Привет! Ты можешь управлять приложениями телефона?","Открой в браузере Telegram","Открой терминал"]){
    assert.equal(routePhoneIntent(prompt).kind,"none",prompt);
  }
  assert.equal(phoneCapabilityIntent("Привет! Ты можешь управлять приложениями телефона?"),true);
});
test("installed app lookup supports arbitrary labels without auto-routing unrelated requests",()=>{
  for(const text of ["В тг открой любой чат","В Slack открой канал","Открой МойТрекер","В Tasker нажми на задачу","Найди заметку в Obsidian"])
    assert.equal(phoneAppCandidate(text),true,text);
  for(const text of ["Что ты умеешь?","Найди информацию о Telegram","Открой сайт в браузере","Открой https://example.com"])
    assert.equal(phoneAppCandidate(text),false,text);
  assert.equal(phoneIntent("В тг открой любой чат"),true);
  assert.equal(phoneIntent("В Slack открой канал"),false); // resolved locally by Android
});

test("Assistant knows Action in Android, web and unknown platform without starting a session", () => {
  for (const prompt of [
    "Ты можешь управлять приложениями телефона?", "А умеешь ли ты открывать приложения?",
    "Что ты можешь делать на телефоне?", "Какие функции ты можешь выполнять на смартфоне?",
    "Как ты взаимодействуешь с телефоном?", "Что такое IGseek Action?",
    "Can you control apps on my phone?", "What is IGseek Action?"
  ]) {
    assert.equal(phoneCapabilityIntent(prompt), true, prompt);
    assert.equal(phoneIntent(prompt), false, prompt);
  }
  for (const prompt of ["Можешь ли ты открыть Telegram?", "Ты можешь открыть приложение Заметки?",
    "Зайди в приложение дневник", "На телефоне: открой Мой дневник"]) {
    assert.equal(phoneIntent(prompt), true, prompt);
    assert.equal(phoneCapabilityIntent(prompt), false, prompt);
  }
  for (const prompt of ["Как открыть Telegram?", "Напиши приложение для Android", "Объясни, как работает камера",
    "Открой в браузере Telegram", "Что умеешь?"]) assert.equal(phoneCapabilityIntent(prompt), false, prompt);
  assert.match(phoneCapabilityAnswer(false, true), /открывать установленные Android-приложения/);
  assert.doesNotMatch(phoneCapabilityAnswer(false, true), /доступна только/);
  assert.match(phoneCapabilityAnswer(false, false), /доступна только в Android-приложении/);
  assert.match(phoneProductContext("assistant", "android"), /Android device bridge/);
  assert.match(phoneProductContext("assistant", "web"), /web\/PWA/);
  assert.match(phoneProductContext("assistant", undefined), /platform is unknown/);
  assert.match(phoneProductContext("chat", undefined), /direct the user to Assistant/);
  assert.equal(phoneProductContext("engine", "android"), "");
});

test("only reviewed, bounded screen rows and supported actions can be proposed", () => {
  assert.deepEqual(phoneFrame(screen), screen);
  assert.deepEqual(phoneFrame({...screen,steps:12}), {...screen,steps:12});
  for (const invalid of [{...screen, raw:"secret"}, {...screen, rows:[]}, {...screen, steps:1000},
    {...screen, rows:[{...screen.rows[0], screenshot:"data:"}]}, {...screen, rows:[screen.rows[2]]},
    {...screen, rows:[{...screen.rows[0], actions:["launch"]}]}]) assert.equal(phoneFrame(invalid), null);
  const good = [{op:"type",id:0,text:"яблоки"},{op:"tap",id:2},{op:"forward",id:1},{op:"backward",id:1},{op:"answer", text:"Показаны заметки."}];
  for (const step of good) assert.deepEqual(phoneProposal(step, screen, goal), step);
  for (const step of [{op:"tap",id:0},{op:"tap",id:"2"},{op:"tap",id:10},{op:"tap",id:2,url:"bad"},
    {op:"type",id:0,text:"Купить хлеб"},{op:"type",id:0,text:"яблоки\n"},{op:"back"},{op:"answer",text:"",id:2},
    {op:"open",pkg:"other.app"}, good]) assert.equal(phoneProposal(step, screen, goal), null);
  const choice = {finish_reason:"stop", message:{content:JSON.stringify(good[1])}};
  assert.deepEqual(phoneCompletion({choices:[choice]}, screen, goal), good[1]);
  assert.deepEqual(phoneCompletion({choices:[{...choice,message:{content:'{"op":"tap","id":"2"}'}}]},screen,goal),good[1]);
  assert.equal(phoneCompletion({choices:[{...choice,message:{content:'{"op":"tap","id":"99"}'}}]},screen,goal),null);
  for (const c of [[choice,choice], [{...choice, finish_reason:"length"}], [{...choice, message:{...choice.message,tool_calls:[]}}],
    [{...choice,message:{content:"ok"}}]]) assert.equal(phoneCompletion({choices:c}, screen, goal), null);
});

const turn = () => ({goal, en:false, current:()=>true, status:()=>{},
  signal:new AbortController().signal, plan:async () => { throw Error("unexpected model request"); }});

test("website, Android browser, PWA and an APK-looking URL cannot send any model request", async () => {
  for (const win of [undefined, {}, {navigator:{standalone:true,userAgent:"Android"}}, {IGseekRuntime:"apk",location:{search:"?apk=1"}}]) {
    (globalThis as any).window = win;
    const result = await runPhoneTurn({...turn(),current:()=>false});
    assert.equal(result, "Эта опция доступна только в Android-приложении IGseek AI.");
    assert.equal(await runPhoneTurn({...turn(),en:true}), phoneOnly(true));
  }
  delete (globalThis as any).window;
});

function native(t: any, handler: (msg:any, send:(id:string,status:string,text?:string)=>void)=>void) {
  const events = new EventTarget();
  const send = (id:string,status:string,text="") => events.dispatchEvent(new MessageEvent("message",{data:JSON.stringify({id,status,text})}));
  const port = Object.assign(events, {postMessage(raw:string) {
    const data = JSON.parse(raw);
    queueMicrotask(() => handler(data, send));
  }});
  (globalThis as any).window = {IGseekDevice:port};
  t.after(() => { delete (globalThis as any).window; });
}

test("open-only and setup do not send screen information, legacy APK gets an update prompt", async t => {
  const states = ["opened","setup","unsupported"];
  native(t, (msg, send) => {assert.equal(msg.action, "phoneStart"); send(msg.id, states.shift()!, "Заметки");});
  assert.match(await runPhoneTurn(turn()), /открытие/);
  assert.match(await runPhoneTurn(turn()), /специальных возможностях/);
  assert.match(await runPhoneTurn(turn()), /Обновите/);
});

test("only native screens advance a session and only the terminal receipt becomes plain text", async t => {
  let start:any;
  const calls:string[] = [];
  native(t, (msg, send) => {
    calls.push(msg.action);
    if (msg.action === "phoneStart") {
      start=msg;
      send("unrelated", "opened", "wrong reply");
      send(msg.id, "partial", JSON.stringify(screen));
    } else {
      assert.equal(msg.session, start.session);
      send(msg.id,"ok");
      if (calls.length === 2) {
        assert.equal(msg.frame, screen.frame);
        assert.deepEqual(msg.proposal, {op:"type",id:0,text:"яблоки"});
        setImmediate(() => send(start.id, "partial", JSON.stringify({...screen,frame:crypto.randomUUID(),steps:1})));
      } else setImmediate(() => send(start.id,"answer","Найдено"));
    }
  });
  const result = await runPhoneTurn({...turn(),plan:async s => Response.json(s.steps
    ? {op:"answer",text:"Найдено"} : {op:"type",id:0,text:"яблоки"})});
  assert.equal(result, "Найдено");
  assert.deepEqual(calls, ["phoneStart","phoneStep","phoneStep"]);
  assert.deepEqual(assistantContext([{role:"user",content:goal,sourceTurn:true},
    {role:"assistant",content:result,sourceTurn:true}]), []);
});

test("cancellation aborts analysis, closes the exact session and never posts a late action", async t => {
  const controller = new AbortController();
  const calls:string[] = [];
  let start:any;
  native(t, (msg, send) => {
    calls.push(msg.action);
    if (msg.action === "phoneStart") {
      start = msg;
      send(msg.id,"partial",JSON.stringify(screen));
    } else {
      assert.equal(msg.session, start.session);
      send(start.id, "cancelled");
      send(msg.id,"ok");
    }
  });
  await assert.rejects(runPhoneTurn({...turn(),signal:controller.signal,plan:async (_, signal) => {
    controller.abort();
    assert.equal(signal.aborted, true);
    return Response.json({op:"tap",id:2});
  }}), {name:"AbortError"});
  assert.deepEqual(calls, ["phoneStart","phoneStop"]);
});

const budgetHeaders = {
  "x-igseek-action-tier":"free",
  "x-igseek-action-limit-seconds":"600",
  "x-igseek-action-remaining-seconds":"531",
  "x-igseek-action-reset-at":"2027-01-01T00:00:00.000Z",
};

test("Action displays only server-reported active time; waiting does not start a client clock", async t => {
  let start:any;
  const snapshots:unknown[] = [];
  let planned = 0;
  native(t, (msg, send) => {
    if (msg.action === "phoneStart") {
      start=msg;
      setImmediate(() => {
        assert.equal(planned, 0);
        assert.equal(snapshots.length, 0);
        send(msg.id, "partial", JSON.stringify(screen)); // explicit native approval
      });
    } else {
      assert.equal(msg.action, "phoneStep");
      assert.deepEqual(snapshots, [msg.quota]);
      assert.equal(msg.quota.remainingSeconds, 531);
      send(msg.id, "ok");
      setImmediate(() => send(start.id, "answer", "Готово"));
    }
  });
  assert.equal(await runPhoneTurn({...turn(), budget:v => snapshots.push(v), plan:async () => {
    planned++;
    return Response.json({op:"answer",text:"Готово"}, {headers:budgetHeaders});
  }}), "Готово");
  assert.equal(planned, 1);
  assert.match(actionBudgetText(readActionBudget(new Headers(budgetHeaders))!, false), /8 мин 51 с/);
  assert.equal(readActionBudget(new Headers({...budgetHeaders, "x-igseek-action-remaining-seconds":"601"})), undefined);
  assert.equal(readActionBudget(new Headers({...budgetHeaders, "x-igseek-action-remaining-seconds":""})), undefined);
  assert.match(actionBudgetText(readActionBudget(new Headers({"x-igseek-action-tier":"ultra"}))!, true), /no daily time limit/);
});

test("exhausted tier blocks native proposal, closes session and preserves actionable quota error", async t => {
  const calls:string[] = [];
  let start:any;
  native(t, (msg, send) => {
    calls.push(msg.action);
    if (msg.action === "phoneStart") {
      start = msg; send(msg.id,"partial",JSON.stringify(screen));
    } else {
      assert.equal(msg.action, "phoneStop");
      assert.equal(msg.session, start.session);
      assert.equal(msg.notice, "daily");
      send(start.id, "cancelled"); send(msg.id, "ok");
    }
  });
  await assert.rejects(runPhoneTurn({...turn(), plan:async () => Response.json({
    code:"action_daily_quota_exhausted", tier:"free", limitSeconds:600, resetAt:budgetHeaders["x-igseek-action-reset-at"],
  }, {status:429})}), /Время IGseek Action на сегодня закончилось.+00:00 UTC/);
  assert.deepEqual(calls, ["phoneStart", "phoneStop"]);
});

test("provider overload is not a daily quota, storage error and unauthorized have distinct guidance", async () => {
  const overloaded = await phonePlanError(new Response("", {status:429}), false);
  assert.equal(overloaded.notice, "unavailable");
  assert.match(overloaded.message, /Модель сейчас перегружена/);
  const inactive = await phonePlanError(Response.json({code:"action_quota_unavailable"}, {status:503}), true);
  assert.match(inactive.message, /couldn’t check your remaining time/);
  assert.match((await phonePlanError(new Response(null, {status:401}), true)).message, /Sign in again/);
});

test("a quick transport failure retries the same frame but sends exactly one native step",async t=>{
  let start:any,attempts=0,nativeSteps=0;
  native(t,(msg,send)=>{
    if(msg.action==="phoneStart"){start=msg;send(msg.id,"partial",JSON.stringify(screen));}
    else if(msg.action==="phoneStep"){
      nativeSteps++;assert.equal(msg.frame,screen.frame);send(msg.id,"ok");
      setImmediate(()=>send(start.id,"answer","Готово"));
    }else assert.fail("Unexpected native action");
  });
  const result=await runPhoneTurn({...turn(),plan:async s=>{
    assert.equal(s.frame,screen.frame);
    if(++attempts===1)throw new TypeError("transient connection failure");
    return Response.json({op:"answer",text:"Готово"});
  }});
  assert.equal(result,"Готово");assert.equal(attempts,2);assert.equal(nativeSteps,1);
});

test("user's DeepSeek follow-up uses the actual app and original goal, no nested replay",()=>{
 const initial="Открой приложение дипсик и заведи с ним диалог в 5 фраз";
 const ref=makePhoneTaskContext("DeepSeek",initial,50)!;
 for(const text of ["Заведи с ним сам","Напиши сообщение","Продолжай","Сделай это сама","попробуй ещё раз","Ты сам"]){
   const route=phoneContinuation(text,ref,52);
   assert.equal(route?.kind,"resume",text);
   if(route?.kind==="resume"){
     assert.equal(route.task,initial);
     assert.ok(route.goal.includes("диалог в 5 фраз"));
     assert.ok(phoneIntent(route.goal));
     assert.ok(route.goal.includes("DeepSeek"));
     assert.ok(route.goal.indexOf(initial)<route.goal.indexOf("\n"));
   }
 }
 assert.equal(explicitDialogueApp(initial),"DeepSeek");
 assert.equal(explicitDialogueApp("Объясни, как работает дипсик"),null);
 assert.equal(makePhoneTaskContext("DeepSeek\nОткрой Telegram",initial),null);
 for(const text of ["Открой Telegram","Открой приложение Obsidian","Как открыть мой профиль?","Открой Telegram в браузере","Сколько будет 2+2?","Напиши рассказ о космосе","Напиши промпт: «заведи с ним сам»","Напиши сообщение через приложение Slack"]){
   assert.equal(phoneContinuation(text,ref,55),null,text);
 }
 assert.equal(phoneContinuation("Заведи с ним сам",null),null);
 assert.equal(phoneContinuation("Заведи с ним сам",ref,51+PHONE_CONTEXT_MS),null);
});
test("receipts keep completed exchanges out of repeated runs; no duplicate send after ambiguous failure",()=>{
 const m=makePhoneTaskContext("DeepSeek","Открой приложение DeepSeek и заведи с ним диалог в 5 фраз",0)!;
 const partial=phoneContinuation("продолжай",{...m,sent:2,replies:2},5);
 assert.equal(partial?.kind,"resume");
 if(partial?.kind==="resume")assert.match(partial.goal,/в 3 фраз/u);
 for(const state of [{sent:3,replies:2,uncertain:false},{sent:2,replies:2,uncertain:true}]){
   assert.deepEqual(phoneContinuation("продолжи",{...m,...state},8),{kind:"clarify",reason:"unverified"});
 }
 assert.deepEqual(phoneContinuation("напиши сообщение",{...m,sent:5,replies:5},5),{kind:"clarify",reason:"finished"});
});
test("continuing a navigation request must not guess who to message",()=>{
 const m=makePhoneTaskContext("Telegram","Открой Telegram и мой профиль",100)!;
 assert.deepEqual(phoneContinuation("напиши сообщение",m,101),{kind:"clarify",reason:"destination"});
 assert.deepEqual(phoneContinuation("Напиши ему: Привет",m,101),{kind:"clarify",reason:"destination"});
 const r=phoneContinuation("Открой настройки",m,106);
 assert.equal(r?.kind,"resume");
 if(r?.kind==="resume"){assert.match(r.goal,/Telegram/u);assert.doesNotMatch(r.goal,/профиль/u);}
});
test("context status is local; word-form and interrupted exchanges never restart the full task",()=>{
 const c=makePhoneTaskContext("DeepSeek","Открой приложение дипсик и заведи с ним диалог в пять фраз",0)!;
 assert.deepEqual(phoneContinuation("Что удалось сделать?",c,1),{kind:"clarify",reason:"status"});
 const p=phoneContinuation("продолжай",{...c,sent:3,replies:3},1);
 assert.equal(p?.kind,"resume");if(p?.kind==="resume")assert.match(p.goal,/в 2 фраз/);
 const tg=makePhoneTaskContext("Telegram","Отправь сообщение Саше: привет в Telegram",0)!;
 assert.deepEqual(phoneContinuation("продолжай",tg,1),{kind:"clarify",reason:"unverified"});
 const specified=phoneContinuation("Напиши сообщение Маше: привет",tg,1);assert.equal(specified?.kind,"resume");
});
test("an explicit answer to the addressee/content clarification resumes only the intended app",()=>{
 const c=makePhoneTaskContext("Telegram","Открой Telegram и мой профиль",0)!;
 const a=phoneContinuation("@test_chat: Привет!",{...c,awaitingDetail:"destination"},1);
 assert.equal(a?.kind,"resume");if(a?.kind==="resume"){assert.match(a.goal,/Telegram: .*@test_chat: Привет!/u);assert.equal(a.inherited,false);}
 assert.equal(phoneContinuation("@test_chat: Привет!",c,1),null);
 assert.equal(phoneContinuation("Привет!",{...c,awaitingDetail:"task"},1),null);
 const b=phoneContinuation("«Привет!»",{...c,app:"DeepSeek",awaitingDetail:"task"},1);
 assert.equal(b?.kind,"resume");if(b?.kind==="resume"){assert.match(b.goal,/DeepSeek: Введи в поле сообщения: Привет!/u);assert.doesNotMatch(b.goal,/отправь/iu);}
});
test("resuming compound counts preserves quoted text and never replays verified turns",()=>{
 const task='Открой приложение DeepSeek и заведи с ним диалог в двадцать пять фраз на тему «пять фраз»';
 const c=makePhoneTaskContext("DeepSeek",task,1)!;
 const r=phoneContinuation("Заведи с ним сам",{...c,sent:4,replies:4},2);
 assert.equal(r?.kind,"resume");if(r?.kind==="resume"){assert.match(r.goal,/диалог в 21 фраз/);assert.match(r.goal,/«пять фраз»/);}
});
