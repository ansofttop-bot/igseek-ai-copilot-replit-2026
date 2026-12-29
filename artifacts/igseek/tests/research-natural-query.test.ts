import test from "node:test";
import assert from "node:assert/strict";
import {searchWebRich} from "../src/lib/web-search";
import {focusedResearchQuery, selectResearchHits} from "../src/lib/research-relevance";

const probes = [
  ["Найди информацию о городе Москва на просторах интернета",
    "Москва", "Москва — столица России; история Москвы, население и районы.",
    "Карты Японии: Осака и Токио", "Информация о городах Японии, путеводитель и карты по японским городам."],
  ["Найди в интернете информацию о менеджере телеграмм",
    "Менеджер Telegram-канала", "Менеджер Telegram-канала отвечает за контент и модерацию.",
    "Менеджер Нурмагомедова о бое", "Интервью менеджера команды по единоборствам. Новости спорта и деловая информация в интернете."],
  ["Найди в интернете информацию о спутнике Титан у Сатурна",
    "Титан, спутник Сатурна", "Титан является естественным спутником планеты Сатурн. Атмосфера Титана богата азотом.",
    "Титан, производство металла", "Информация о производстве металла титан и его сплавов на заводе."],
  ["Найди в интернете информацию про язык программирования Rust",
    "Язык программирования Rust", "Rust — язык системного программирования с контролем владения и заимствований.",
    "Rust: новости игры", "Игра Rust снова получила обновление. Информация об игровом процессе, бонусах и боевых сценах."],
] as const;
for(const [query,title,snippet,noiseTitle,noiseSnippet] of probes){
  for(const haveCorrect of [true,false]){
    test("research: "+query+(haveCorrect?" (relevant source available)":" (noise only)"),async t=>{
      t.mock.method(globalThis,"fetch",async(input:string|URL|Request)=>{
        const url=new URL(input instanceof Request?input.url:input);
        if(url.hostname==="html.duckduckgo.com"){
          return new Response(Array.from({length:6},(_,i)=>
            '<div class="result results_links"><a class="result__a" href="https://noise.example.org/'+i+'">'+noiseTitle+
            '</a><a class="result__snippet">'+noiseSnippet+'</a></div>').join(""));
        }
        if(url.hostname==="ru.wikipedia.org" || url.hostname==="en.wikipedia.org"){
          return Response.json({query:{search:haveCorrect?[{title,snippet}]:[]}});
        }
        if(["api.duckduckgo.com","www.bing.com","news.google.com"].includes(url.hostname))
          return new Response(null,{status:503});
        assert.fail("Unexpected external origin: "+url.origin);
      });
      const result=await searchWebRich(query,6,"research");
      assert.deepEqual(result.hits.map(h=>h.title),haveCorrect?[title]:[]);
      if(haveCorrect)assert.equal(result.hits[0].snippet,snippet);
    });
  }
}
test("a social footer does not turn an unrelated manager into a Telegram source",()=>{
  const noisy={title:"Менеджер спортсмена дал интервью",snippet:"Менеджер рассказал о бое. Подписывайтесь на наш Telegram.",url:"https://noise.example.org/sports",source:"fixture"};
  assert.deepEqual(selectResearchHits(probes[1][0],[noisy]).hits,[]);
});
test("public sources still require topical excerpts, with explicit domain restriction",()=>{
  const good={title:"Москва — столица России",snippet:"Население и районы Москвы.",url:"https://www.mos.ru/Guide/City",source:"fixture"};
  const result=selectResearchHits("Найди информацию о городе Москва на просторах интернета site:mos.ru",[
    {...good,snippet:"Image gallery."},
    {...good,url:"https://mos.ru.example.org/Guide/City"},
    {...good,url:"https://www.mos.ru/Guide/City#anchor"},
  ]);
  assert.deepEqual(result.hits.map(h=>h.url),[good.url]);
  assert.equal(result.hits[0].snippet,good.snippet);
});
test("natural research phrasing is removed without weakening city or brand intent",()=>{
  assert.equal(focusedResearchQuery(probes[0][0]),"город Москва");
  assert.equal(focusedResearchQuery(probes[1][0]),"менеджере телеграмм");
});
