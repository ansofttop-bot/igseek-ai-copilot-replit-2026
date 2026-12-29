import test from "node:test";
import assert from "node:assert/strict";
import { normalizeWebQuery } from "../src/lib/normal-search-query.ts";

test("both reported searches keep the whole subject and never select news", () => {
  for (const [q, subject] of [
    ["Найди информацию о городе Москва на просторах интернета", "город Москва"],
    ["Найди в интернете информацию о менеджере телеграмм", "менеджере телеграмм"],
  ]) assert.deepEqual(normalizeWebQuery(q), {query: subject, variants: [subject], isNews: false});
});

test("Russian and English wrappers preserve subject and freshness", () => {
  for (const [q, expected] of [
    ["Найди, пожалуйста, высоту Эйфелевой башни сегодня", "высоту Эйфелевой башни сегодня"],
    ["Please search the web for information about the city of York, not New York in 2024", "the city of York, not New York in 2024"],
    ["Найдите сведения об истории города Уфы после 1917 года", "истории города Уфы после 1917 года"],
    ["look up facts about privacy on the web", "privacy on the web"],
    ["Find Information Technology Act 2000", "Information Technology Act 2000"],
    ["Find online banking without a smartphone", "online banking without a smartphone"],
    ["Найди в сети магазинов сравнение цен", "в сети магазинов сравнение цен"],
    ["Найди в интернете вещей применение MQTT", "в интернете вещей применение MQTT"],
    ["Busca información sobre el mercado en México en 2025", "el mercado en México en 2025"],
    ["Cherche des informations sur les villes de Normandie", "les villes de Normandie"],
    ["Suche nach Informationen über Hall in Tirol", "Hall in Tirol"],
  ]) assert.equal(normalizeWebQuery(q).query, expected);
});

test("explicit information about a named city restores only the generic type word", () => {
  for (const [q, subject] of [
    ["Найди информацию о городе Санкт-Петербург, не область", "город Санкт-Петербург, не область"],
    ["Найди сведения о городе Ярославле после 1917 года", "город Ярославле после 1917 года"],
    ["Найди информацию о городе Москва в Айдахо, а не в России", "город Москва в Айдахо, а не в России"],
    ["Найди информацию о городе «Нижний Новгород» site:example.org filetype:pdf", "город «Нижний Новгород» site:example.org filetype:pdf"],
    ["Найди сведения о городе 東京", "город 東京"],
    ["Найди информацию о городе как явлении", "городе как явлении"],
    ["Найди сведения о «городе Москва»", "«городе Москва»"],
    ["Найди фильм «О городе Москва»", "фильм «О городе Москва»"],
    ["городе Москва", "городе Москва"],
    ["Найди в городе Москва больницу", "в городе Москва больницу"],
  ]) assert.equal(normalizeWebQuery(q).query, subject, q);
});

test("English find out about is one wrapper and never becomes the topic", () => {
  assert.deepEqual(normalizeWebQuery("Find out about AI"), {query:"AI",variants:["AI"],isNews:false});
  assert.equal(normalizeWebQuery("Could you please find out about AI in hospitals in 2024 site:example.org").query, "AI in hospitals in 2024 site:example.org");
  assert.equal(normalizeWebQuery('Find the podcast "Find out about AI"').query, 'the podcast "Find out about AI"');
});

test("no fuzzy substitutions, cross-language rewriting or partial-term fallback", () => {
  for (const q of ["東京 市町村 2025", "Новый Уренгой, а не Уренгой", "search engine quality without personalization",
    "7-Zip vs ZIP -ads site:example.org filetype:pdf before:2025-01-01", "город О", "C++", "R", "интернет вещей"]) {
    assert.deepEqual(normalizeWebQuery(q).variants,[q]);
  }
});

test("optional retries preserve every qualifier, quote and search operator", () => {
  assert.deepEqual(normalizeWebQuery('Найди «Северный поток» -газ site:example.org 2015').variants,
    ['«Северный поток» -газ site:example.org 2015','"Северный поток" -газ site:example.org 2015']);
  assert.deepEqual(normalizeWebQuery("what is Paris in Texas after 1970 site:example.org").variants,
    ["what is Paris in Texas after 1970 site:example.org","Paris in Texas after 1970 site:example.org"]);
  assert.equal(normalizeWebQuery("Найди фильм на просторах интернета «Заря»").query, "фильм на просторах интернета «Заря»");
  const whole = '«Найди меня на просторах интернета»';
  assert.equal(normalizeWebQuery("Найди " + whole).query,whole);
  assert.equal(normalizeWebQuery('найди "слова на просторах интернета').query,'"слова на просторах интернета');
  assert.equal(normalizeWebQuery('найди информацию о «профессии  будущего»').query,'«профессии  будущего»');
});

test("news requires a request for coverage, not just a fresh answer or a title", () => {
  for (const q of ["Найди последние новости о Берлине", "Свежие новости Чили", "сводка новостей", "latest news about Peru",
    "please find headlines about Delhi", "Berlin news today", "Últimas noticias sobre Argentina"]) assert.equal(normalizeWebQuery(q).isNews,true,q);
  for (const q of ["Москва сегодня", "newest Android version", "актуальный курс доллара", 'find "Latest News" app',
    "Прогноз погоды без новостей", "Córdoba no news", "проекты -news site:news.ru", "BBC News", "news agency directory"]) assert.equal(normalizeWebQuery(q).isNews,false,q);
});

test("empty, oversized, and command-only input cannot trigger a provider", () => {
  for (const q of ["", "  ", "\n", "найди", "PLEASE FIND!", "?","! ".repeat(2049)]) assert.deepEqual(normalizeWebQuery(q),{query:"",variants:[],isNews:false});
});
