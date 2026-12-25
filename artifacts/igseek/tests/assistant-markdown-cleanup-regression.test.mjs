import assert from "node:assert/strict";
import test from "node:test";
import { cleanAssistantMarkdown as clean } from "../src/lib/assistant-markdown.ts";

test("a valid multiline strong span stays intact when the stream finishes", () => {
  for (const text of [
    "**Первая строка\nвторая строка**",
    "Пример: **первая\nвторая\nтретья**\n\nПродолжение.",
    "Текст\n\n**Жирный\nсо `вставкой` и концом**.",
  ]) {
    assert.equal(clean(text, { streaming: true }), text);
    assert.equal(clean(text), text);
  }
});

test("a genuinely incomplete final marker still repairs and fenced code stays unchanged", () => {
  assert.equal(clean("Текст **не дописан", { streaming: true }), "Текст **не дописан**");
  assert.equal(clean("Текст **не дописан"), "Текст **не дописан**");
  assert.equal(clean("**"), "");
  const code = "~~~md\n**Первая строка\nвторая строка**\n~~~";
  assert.equal(clean(code), code);
});

test("repair an unmatched opener before another line or a new Markdown block", () => {
  for (const next of [
    "остальной текст",
    "- Пункт",
    "- Пункт с отдельным **акцентом**",
    "Текст с отдельным **акцентом**",
    "> Цитата со своими **звёздочками**",
    "~~~md\nлитерал**\n~~~",
    "Код `кавычки**`",
    "",
  ]) {
    assert.equal(clean("**Заголовок\n" + next), "**Заголовок**\n" + next);
  }
});
