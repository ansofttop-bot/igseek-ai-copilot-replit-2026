import test from "node:test";
import assert from "node:assert/strict";
import { phoneCompletion, phoneFrame, phoneIntent, phoneOnly, phonePrefix, phoneProposal } from "../src/lib/phone-apps.ts";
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
    "Проверь сообщения в Telegram", "Проанализируй экран телефона", "На телефоне: открой Мой дневник",
    "Open Telegram and look in my chats", "Open my calculator", "Inspect the app on my phone", "/phone Open Foo"])
    assert.equal(phoneIntent(prompt), true, prompt);
  for (const prompt of ["Как открыть Telegram?", "Открой в браузере Telegram", "Открой https://example.org",
    "Открой Разбор намерения", "Найди информацию о телефоне", "Open the terminal", "Не открывай приложение",
    "Напиши приложение для Android", "Объясни, как работает камера", "Проверь сообщения в Gmail", "Открой задачу по файлам"])
    assert.equal(phoneIntent(prompt), false, prompt);
});

test("only reviewed, bounded screen rows and supported actions can be proposed", () => {
  assert.deepEqual(phoneFrame(screen), screen);
  for (const invalid of [{...screen, raw:"secret"}, {...screen, rows:[]}, {...screen, steps:6},
    {...screen, rows:[{...screen.rows[0], screenshot:"data:"}]}, {...screen, rows:[screen.rows[2]]},
    {...screen, rows:[{...screen.rows[0], actions:["launch"]}]}]) assert.equal(phoneFrame(invalid), null);
  const good = [{op:"type",id:0,text:"яблоки"},{op:"tap",id:2},{op:"forward",id:1},{op:"backward",id:1},{op:"answer", text:"Показаны заметки."}];
  for (const step of good) assert.deepEqual(phoneProposal(step, screen, goal), step);
  for (const step of [{op:"tap",id:0},{op:"tap",id:"2"},{op:"tap",id:10},{op:"tap",id:2,url:"bad"},
    {op:"type",id:0,text:"Купить хлеб"},{op:"type",id:0,text:"яблоки\n"},{op:"back"},{op:"answer",text:"",id:2},
    {op:"open",pkg:"other.app"}, good]) assert.equal(phoneProposal(step, screen, goal), null);
  const choice = {finish_reason:"stop", message:{content:JSON.stringify(good[1])}};
  assert.deepEqual(phoneCompletion({choices:[choice]}, screen, goal), good[1]);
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
  const result = await runPhoneTurn({...turn(),plan:async s => s.steps
    ? {op:"answer",text:"Найдено"} : {op:"type",id:0,text:"яблоки"}});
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
    return {op:"tap",id:2};
  }}), {name:"AbortError"});
  assert.deepEqual(calls, ["phoneStart","phoneStop"]);
});
