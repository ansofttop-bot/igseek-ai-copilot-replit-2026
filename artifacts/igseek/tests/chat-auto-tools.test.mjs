import test from "node:test";
import assert from "node:assert/strict";
import { optionalChatTools, declinesChatSearch } from "../src/lib/chat-auto-tools.ts";

test("ordinary chat and private material do not offer extra tools", () => {
  for (const prompt of ["Как дела?", "Спасибо!", "Объясни что такое корреляция",
    "Какой у меня сегодня пароль?", "Сегодня я устал", "Что сегодня у a@example.org?",
    "Что сегодня нового? <!--IGFILE:sample--> 12 kg to lb <!--/IGFILE-->"]) {
    assert.deepEqual([...optionalChatTools(prompt)], [], prompt);
  }
});

test("offer only relevant tools for the model to choose", () => {
  for (const [q, name] of [
    ["Какая сейчас последняя версия Node.js?", "web_search"],
    ["What is the latest stable version of Python?", "web_search"],
    ["72 км/ч в м/с", "convert_units"],
    ["Convert 32 °F to °C", "convert_units"],
    ["Выручка за год выросла со 100 до 130. На сколько процентов?", "analyze_data"],
    ["Весь результат одним файлом", "create_artifact"],
  ]) assert.deepEqual([...optionalChatTools(q)], [name], q);
});

test("web search opt-out covers prefetch and optional calls", () => {
  for (const q of ["Какая сейчас погода? Не ищи в сети", "Сколько стоит тариф без поиска?",
    "What is the latest version? Do not browse."]) {
    assert.equal(declinesChatSearch(q), true);
    assert.equal(optionalChatTools(q).has("web_search"), false);
  }
});
