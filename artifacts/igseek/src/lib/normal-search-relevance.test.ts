import assert from "node:assert/strict";
import { test } from "node:test";
import { selectNormalSearchHits as select } from "./normal-search-relevance.ts";

const hit=(title:string,snippet:string,path:string,source="fixture")=>({title,snippet,url:"https://example.org/"+path,source});
const urls=(query:string,hits:ReturnType<typeof hit>[],limit=6)=>select(query,hits,limit).hits.map(x=>x.url);
const city=hit("Москва — столица России","Обзор Москвы: история и районы города.","capital");
const cityQuery="Найди информацию о городе Москва на просторах интернета";
const noise=hit("Карты Японии","Карты городов Японии, информация о погоде и полезные ссылки в интернете.","moskva");

test("full utterance and focused city return only the city; late candidate wins before truncation",()=>{
  for(const q of [cityQuery,"городе Москва","города Москвы"]) {
    assert.deepEqual(urls(q,[noise,noise,noise,city],1),[city.url]);
  }
});
test("profession alone or platform alone is insufficient; retains both legitimate interpretations",()=>{
  const q="Найди в интернете информацию о менеджере телеграмм";
  const a=hit("Менеджер Telegram-канала","Что делает менеджер канала и как организовать работу в Telegram.","role");
  const b=hit("Телеграм-менеджер для нескольких аккаунтов","Инструмент управления аккаунтами в Telegram.","app");
  const bad=[hit("Менеджер Нурмагомедова дал интервью","Подписывайтесь на наш Telegram-канал.","sport"),
             hit("Вакансии менеджеров Wildberries","Условия работы с товарами.","retail"),
             hit("Новости Telegram","Мессенджер получил обновление.","telegram")];
  const r=select(q,[...bad,a,b],6); assert.deepEqual(new Set(r.hits),new Set([a,b])); assert.equal(r.discardedCount,3);
  assert.deepEqual(urls(q,bad),[]);
});
test("unrelated names aren't rescued by headline substrings, tracking URL, or source labels",()=>{
  const wrong=hit("Пермяк приехал в Самару","Новые карты города.","Москва","Москва");
  assert.deepEqual(urls("Москва",[wrong]),[]);
  assert.deepEqual(urls("Java",[hit("JavaScript","Useful JavaScript tooling.","javascript")]),[]);
  assert.deepEqual(urls("кот",[hit("Котел для воды","Выбор водонагревателей.","boiler")]),[]);
});
test("specific subjects have to match, not only shared modifiers",()=>{
  const yes=hit("Стоимость ремонта Leica Q3","Сколько стоит ремонт объективов камеры Leica Q3.","leica");
  const no=hit("Стоимость ремонта телефона Samsung","Тарифы на ремонт техники.","samsung");
  assert.deepEqual(urls("стоимость ремонта Leica Q3",[no,yes]),[yes.url]);
});
test("unseen entities, inflection and Cyrillic–Latin names",()=>{
  const yes=hit("Атлас Костромы","География и районы Костромы.","kostroma");
  assert.deepEqual(urls("найди информацию о городе Кострома",[noise,yes]),[yes.url]);
  const b=hit("Браузер Chromium","Новый релиз экспериментального браузера.","chromium");
  assert.deepEqual(urls("браузере Хромиум",[noise,b]),[]); // no speculative khromium → chromium dictionary
  const p=hit("Вулкан Etna","На Сицилии находится вулкан Этна.","etna");
  assert.deepEqual(urls("вулкане Этна",[noise,p]),[p.url]);
});
test("phrases in spaced and unspaced languages keep their subject, including technical tokens",()=>{
  const a=hit("Eiffel Tower tickets","How to buy Eiffel Tower tickets in Paris.","eiffel");
  assert.deepEqual(urls("find information about Eiffel Tower tickets",[hit("Cheap tickets","Tower attractions worldwide.","world"),a]),[a.url]);
  const c=hit("東京の天気","東京都の明日の天気予報。","tokyo");
  assert.deepEqual(urls("東京 天気",[hit("大阪の天気","大阪の予報。","osaka"),c]),[c.url]);
  const cpp=hit("C++ reference","The C++ language.","cpp");
  assert.deepEqual(urls("C++",[hit("C reference","The C language.","c"),cpp]),[cpp.url]);
});
test("best evidence survives tracking variants; distinct query IDs and case-sensitive paths survive",()=>{
  const frames=[
    hit("Botany","Alpine orchids.","field?id=2&utm_source=feed"),
    hit("Alpine orchids","Alpine orchids in mountainous regions.","field?id=2"),
    hit("Alpine orchids","A guide to alpine orchids.","field?id=3"),
    hit("Alpine orchids","Photos of alpine orchids.","Field?id=2")
  ];
  const r=select("alpine orchids",frames,8);
  assert.deepEqual(r.hits,frames.slice(1)); assert.equal(r.discardedCount,1);
});
test("site restrictions, quoted user alternatives, limits and rejected links",()=>{
  const x=hit("Orchids","Orchids grow here.","flora");
  const y={...x,url:"https://plants.other.org/entry"}; const z=hit("Lilies","Garden lilies.","lilies");
  assert.deepEqual(urls("orchids site:other.org",[x,y]),[y.url]);
  assert.deepEqual(urls("orchids OR lilies",[x,z]),[x.url,z.url]);
  assert.deepEqual(select("orchids",[x,y],0),{hits:[],discardedCount:0});
  assert.deepEqual(select("orchids",[x,y],1),{hits:[x],discardedCount:0});
  assert.deepEqual(urls("orchids",["javascript:void(0)","https://user:pass@example.org","http://127.0.0.1/x","https://www.google.com/search?q=orchids"].map(url=>({...x,url}))),[]);
});
test("provider query-echo or URL without actual text has no subject evidence",()=>{
  const q="Найди информацию о вулкане Этна";
  assert.deepEqual(urls(q,[hit(q,"Акции и скидки на компьютеры.","etna")]),[]);
});
