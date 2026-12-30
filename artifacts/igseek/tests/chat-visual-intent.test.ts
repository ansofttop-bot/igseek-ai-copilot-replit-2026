import { strict as assert } from "node:assert";
import { test } from "node:test";
import { currentVisualRequest, chatVisualIntent } from "../src/lib/chat-visual-intent.ts";
import { wikiPhotoScope, boundedPhotoLookupQuery } from "../src/lib/photo-relevance.ts";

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

test("denied synthetic generation preserves explicit real photo lookup, in either language and stale image mode", () => {
  for (const [text, subject] of [
    ["Найди реальную фотографию Эйфелевой башни в Википедии, не генерируй изображение.", "Эйфелевой башни в Википедии"],
    ["Не генерируй изображение. Найди фото осла.", "осла"],
    ["Не генерируй картинку, а найди фото осла!", "осла"],
    ["Find a real photo of the Eiffel Tower on Wikipedia, do not generate an image.", "the Eiffel Tower on Wikipedia"],
    ["Don't generate an image. Find a photo of a tiger.", "a tiger"],
    ["Find a photo of a tiger, and don't generate a new image.", "a tiger"],
    ["Find a photo of a tiger and don't generate it.", "a tiger"],
  ]) {
    for (const imageMode of [false, true]) {
      assert.deepEqual(classify(text, true, imageMode), {direct:false, generate:false, edit:false, search:true, photo:subject}, text);
    }
  }
});

test("global visual and lookup denial, text work, quotation, and attachments do not become tools", () => {
  const none = {direct:false, generate:false, edit:false, search:false, photo:null};
  for (const text of [
    "Найди фото осла, но без картинок.",
    "Найди фото осла, не генерируй изображение и не показывай фото.",
    "Не ищи фото осла. Не генерируй картинку.",
    "Найди фото осла, но не присылай фото.",
    "Find a photo of a tiger, without images.",
    "Find a photo of a tiger, don't show photos.",
    "Don't find a photo of a tiger. Don't generate an image.",
    "Write an article about tigers, don't generate an image.",
    "Напиши описание, не генерируй изображение.",
    "Не генерируй изображение. Создай текстовый файл.",
    "Не генерируй изображение. Нарисуй лису.",
    "«Найди фото осла, не генерируй изображение». Что означает эта фраза?",
    "<!--IGFILE:meta-->Найди фото осла, не генерируй изображение.<!--/IGFILE-->\n\nОпиши файл.",
    "Покажи фото осла в текстовом файле, не генерируй изображение.",
  ]) assert.deepEqual(classify(text, true, true), none, text);
});

test("explicit retrieval overrides image mode; unqualified image prompts remain generation",()=>{
  for (const text of [
    "Поищи фото Эйфелевой башни в Википедии.", "Найди реальную фотографию осла.",
    "Search for a real photo of the Eiffel Tower on Wikipedia.", "Look for a photo of a tiger.",
    "Покажи реальное фото кота.", "Show a picture of a tiger from Wikipedia.",
  ]) for (const mode of [false,true]) {
    const result=classify(text,true,mode);
    assert.ok(result.search && result.photo,text); assert.equal(result.generate,false); assert.equal(result.edit,false);
  }
  for(const text of ["A fox beneath a tree","Покажи кота","Create a realistic image of a tiger","/img a tiger"])
    assert.equal(classify(text,true,true).generate,true,text);
  for(const text of ["Search for an image editor", "Search for a photo editor", "Look for a photo generator"])
    assert.equal(classify(text).search,false,text);
  assert.equal(classify("Search for a real photo of a tiger, without images.",false,true).search,false);
});

test("compound photo-display requests and photograph synonyms are explicit retrieval, never generation",()=>{
  for (const [text, subject] of [
    ["Find and show a real photograph of the Eiffel Tower from Wikimedia Commons. Do not generate any image.","the Eiffel Tower from Wikimedia Commons"],
    ["Find a real photograph of the Eiffel Tower from Wikimedia Commons. Do not generate any image.","the Eiffel Tower from Wikimedia Commons"],
    ["Find photographs of the Eiffel Tower on Wikipedia.","the Eiffel Tower on Wikipedia"],
    ["Search for and show a photograph of the Eiffel Tower from Wikimedia Commons.","the Eiffel Tower from Wikimedia Commons"],
    ["Найди и покажи настоящее фото Эйфелевой башни с Викисклада. Не генерируй изображение.","Эйфелевой башни с Викисклада"],
    ["Покажи реальное фото Эйфелевой башни из Wikimedia Commons.","Эйфелевой башни из Wikimedia Commons"],
  ]) for (const mode of [false,true]) assert.deepEqual(classify(text,true,mode),{direct:false,generate:false,edit:false,search:true,photo:subject},text);
  for(const text of [
    "Show me how to find a photograph of the Eiffel Tower.",
    "Find and show a photo editing app.",
    "Find and show a photo editing app. Do not generate any image.",
    "Find and show a photograph of the Eiffel Tower. Do not show photos.",
    "Find a photo of a tiger. No images, only text.",
    'Describe the phrase "Find and show a photograph of the Eiffel Tower".',
  ]) assert.deepEqual(classify(text,true),{direct:false,generate:false,edit:false,search:false,photo:null},text);
});

test("named Commons scope remains stricter than Wikipedia through alternate queries and clipping",()=>{
  for (const q of ["Eiffel Tower from Wikimedia Commons","Эйфелева башня с Викисклада","Eiffel Tower из Wikimedia Commons"]){
    const scope=wikiPhotoScope(q);
    assert.ok(scope.wikiOnly && scope.commonsOnly);
    assert.doesNotMatch(scope.subject,/Commons|Викисклад/);
  }
  const long=classify("Find and show a photo of the Eiffel Tower "+"Paris ".repeat(100)+"from Wikimedia Commons. Do not generate any image.");
  assert.ok(long.photo && wikiPhotoScope(long.photo).commonsOnly);
  assert.equal(classify("Find and show a photo editing app.",true,true).generate,false);
  for(const candidate of ["Eiffel Tower from Wikipedia","Eiffel Tower "+"Paris ".repeat(100)]){
    const q=boundedPhotoLookupQuery(candidate,"commons");
    assert.ok(q.length<=160);
    assert.ok(wikiPhotoScope(q).commonsOnly);
  }
});

test("explicit edit remains an edit in direct image mode, so a text-only model cannot silently replace the reference",()=>{
  const edited=chatVisualIntent("Отредактируй фото",true,true);
  assert.equal(edited.direct,true);
  assert.equal(edited.edit,true);
  assert.equal(edited.generate,false);
});
