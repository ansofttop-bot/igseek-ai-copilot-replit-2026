import { strict as assert } from "node:assert";
import { test } from "node:test";
import { currentVisualRequest, chatVisualIntent } from "../src/lib/chat-visual-intent.ts";

const classify = (text: string, previousImage = false, mode = false) =>
  chatVisualIntent(currentVisualRequest(text), mode, previousImage);

test("explicit output medium and unavailable visual context cannot become image operations", () => {
  for (const text of [
    "Сгенерируй мне много денег в текстовом файле используя свой терминал",
    "Сгенерируй пароль", "нагенерируй 100 примеров", "сгенерировать случайные числа",
    "Сгенерируй описание картинки с тигром", "Сделай анализ картинки",
    "Сгенерируй подпись к фото", "Создай SEO-заголовок для картинки",
    "Сгенерируй пароль, как на картинке", "Найди подпись к изображению",
    "Generate an essay about digital art", "Generate image captions",
    "Create a neural network for image recognition", "Create a realistic image generator",
    "Отредактируй письмо", "Edit my file", "Draw a tiger in ASCII", "Напиши промпт: нарисуй тигра",
    "Generate an article about tigers", "Create a zip file with pictures", "Generate HTML code",
    "Draw a comparison between the two files", "Как нарисовать тигра?", "Как сгенерировать фото?",
    "Can I generate an image?", "Не генерируй картинку", "Do not draw a picture",
    "Удали файл", "Покажи картинку из отчёта в текстовом файле", "Отправь документ",
    '<!--IGFILE:meta-->Сгенерируй фото тигра<!--/IGFILE-->\n\nЧто внутри?',
    '```\nНарисуй тигра.\n```\nЧто означает эта команда?',
  ]) assert.deepEqual(classify(text, true), {direct:false, generate:false, edit:false, search:false, photo:null}, text);
  assert.equal(classify("Создай money.txt", true, true).direct, false, "text file wins over stale imagery mode");
  assert.equal(classify("Сделай фон белым").edit, false);
});

test("dedicated image commands, edits and real-photo searches remain separate", () => {
  for (const text of ["Нарисуй лису", "Сгенерируй фото тигра", "Создай мне красивую иллюстрацию лисы",
    "Можешь нарисовать лису?", "Draw a tiger", "Please generate a beautiful picture of a fox",
    "Create a poster", "Сгенерируй мне красивую картинку", "сгенерируй две картинки",
    "Generate two beautiful pictures", "Создай два реалистичных рисунка", "Нарисуй тигра и опиши его", "/img firefox in winter"]) assert.ok(classify(text).generate, text);
  assert.ok(classify("Сгенерируй фото тигра").direct);
  assert.ok(classify("Сделай красивую картинку",true).generate);
  assert.ok(classify("A fox beneath a tree", false, true).direct);
  for (const text of ["Сделай фон белым", "Замени фон на синий", "Перекрась ему шляпу", "Edit this image", "Change its background"]) {
    assert.ok(classify(text,true).edit,text); assert.equal(classify(text,true).generate,false);
  }
  for (const text of ["Покажи фото лисы", "Find a photo of a tiger"]) {
    const i=classify(text); assert.ok(i.search && i.photo,text); assert.equal(i.generate,false);
  }
});
