// Plan visual operations once, from the human's current instruction. A generic
// "generate" says nothing about the output medium. Never use a previous answer,
// an attached document's contents, or a filename as an image-generation prompt.
import { explicitPhotoSubject, noPhotoLookup, stripPhotoCreationDenial, wikiPhotoScope } from "./photo-relevance.ts";

const visualNoun = /(?:^|[^\p{L}\p{N}])(?:картин(?:к[а-яё]*|[ауые])|изображени[а-яё]*|фото(?:графи[а-яё]*)?|фотк[а-яё]*|сним[ко][а-яё]*|арт(?:ы|а)?|открытк[а-яё]*|лого(?:тип[а-яё]*)?|аватар[а-яё]*|постер[а-яё]*|обложк[а-яё]*|иллюстраци[а-яё]*|баннер[а-яё]*|рисун[а-яё]*|портрет[а-яё]*|drawings?|sketches?|images?|pictures?|photos?|photographs?|art|artwork|logos?|illustrations?|posters?|portraits?|banners?|avatars?|cover art)(?![\p{L}\p{N}])/iu;
const typedOutput = /(?:\.(?:txt|csv|tsv|md|json|yaml|yml|zip|pdf|docx?|pptx?|xlsx?|html?)(?![\p{L}\p{N}])|(?:текстов[а-яё]*|скачиваем[а-яё]*)\s+(?:файл|документ)|(?:в|как)\s+(?:одн[а-яё]*\s+)?(?:файл|таблиц|документ|архив)|\b(?:text|markdown|csv|json|zip)\s+(?:file|document|archive)\b|\b(?:in|as|into)\s+(?:a |an?\s+downloadable\s+)?(?:file|document|spreadsheet|archive)\b)/iu;
const terminalCommand = /(?:через|в|использу[а-яё]*|запусти)\s+(?:(?:сво[а-яё]*|тво[а-яё]*|встроенн[а-яё]*)\s+)?терминал|\b(?:use|using|via|in|through)\s+(?:(?:your|a|the|built-in)\s+)*terminal\b/iu;
const asksForWords = /^(?:напиши|опиши|переведи|объясни|расскажи|проанализируй|объясните|поясни|составь\s+(?:список|описание)|(?:сгенерируй|создай|сделай|придумай)\s+(?:мне\s+)?(?:текст|код|промпт|файл|архив|таблиц|анализ|подпис[ьи]|заголовок|список|описание|рассказ|историю|документ|отч[её]т)|\b(?:write|describe|translate|explain|analyse|analyze|summari[sz]e)\b|\b(?:generate|create|make)\s+(?:(?:me|a|an|some|the)\s+)*(?:prompt|code|text|list|story|description|report|script|document|spreadsheet|file|archive)\b)/iu;
const noVisual = /(?:не\s+(?:(?:надо|нужно|хочу)\s+)?(?:рису[а-яё]+|нарис[а-яё]+|генерир[а-яё]+|создава[а-яё]+|изобража[а-яё]+)|без\s+(?:картин|изображ|фото|рисунк)|\b(?:do not|don't|don’t|never)\s+(?:draw|generate|create|edit|make)\b|\b(?:no|without)\s+(?:an?\s+)?(?:images?|pictures?|photos?|illustrations?)\b)/iu;
const imageCommand = /^\/(?:img|imagine)(?:\s|$)/iu;
const noVisualTask = /^(?:что (?:такое|значит)|как (?:нарисовать|рисовать|сгенерировать|создать|сделать|отредактировать)|(?:расскажи|объясни),?\s+как|how (?:to|do i|can i)|what (?:is|does)|can (?:i|one)\b)/iu;
const draw = /^(?:нарисуй(?:те)?|изобрази(?:те)?|сфоткай(?:те)?|визуализируй(?:те)?|draw|paint|illustrate|sketch)\s+\S/iu;
const generate = /^(?:сгенерируй(?:те)?|нагенерируй(?:те)?|создай(?:те)?|сделай(?:те)?|генерируй(?:те)?|generate|create|make|design)\s+/iu;
const edit = /^(?:отредактируй|поменяй|измени|перекрась|убери|удали|добавь|замени|отретушируй|улучши|сделай|перерисуй|дорисуй|edit|modify|change|remove|add|replace|restyle|retouch|make)\s+/iu;
const visualChange = /(?:\b(?:retouch|restyle)\b|перекрась|дорисуй|перерисуй|отретушируй|(?:^|\s)(?:фон[а-яё]*|цвет[а-яё]*|лиц[оаеу]|глаз[а-яё]*|волос[а-яё]*|шляп[а-яё]*|одежд[а-яё]*|надпис[а-яё]*|ярче|темнее|светлее|размыт[а-яё]*|неб[оае]|на (?:н[её]м|ней)|ему|ей|на фото|в стиле|background|colou?rs?|face|hair|eyes?|clothes|hat|brighter|darker|blurred|sky|lighting|contrast|saturation)(?:\s|[,.!?]|$))/iu;
const lookUp = /^(?:покажи|найди|поищи|скинь|пришли|отправь|выведи|прикрепи|show|find|search(?:\s+for)?|look\s+for|send)\s+/iu;
// Between a generic creation verb and its object allow modifiers, not arbitrary
// nouns or prepositions: "two beautiful pictures" but not "a caption for a picture".
const modifier = /^(?:мне|нам|ещ[её]|эту|это|этот|эти|моё|мою|мой|пожалуйста|од(?:но|ну|ин)|дв[еа]|три|четыре|пять|несколько|пару|много|очень|[а-яё]+(?:ую|юю|ое|ее|ие|ые|ый|ий|ой|ых|их)|me|us|please|an?|the|this|these|that|my|our|some|another|one|two|three|four|five|several|new|real|realistic|actual|beautiful|cute|red|blue|green|golden|white|black|dark|light|colourful|colorful|pixel|digital|abstract|detailed|watercolou?r|cinematic|photorealistic|stylized|high-resolution|high-quality|vector|3d|\d{1,3})$/iu;
const textAsMedium = /(?:\b(?:ascii|unicode|text)[- ]art\b|\bascii\b|(?:символами|в виде текста|текстом|в тексте)(?:$|[\s.!?]))/iu;
const editNonVisualObject = /^(?:редактируй|отредактируй|измени|поменяй|обнови|добавь|убери|edit|modify|change|update|add|remove)\s+(?:(?:этот|мо[йёю]|мне|my|a|the|this|your)\s+)*(?:файл|таблиц|текст|код|письм|задач|заметк|запис|анализ|тест|документ|архив|\b(?:file|text|spreadsheet|script|code|function|email|task|note|document|test|archive)\b)/iu;

function visualDeliverable(afterVerb: string): boolean {
  const match = visualNoun.exec(afterVerb);
  if (!match) return false;
  const before = afterVerb.slice(0, match.index).trim().split(/\s+/u).filter(Boolean);
  if (before.length > 7 || !before.every(token => modifier.test(token))) return false;
  // English compound nouns where the "image" only modifies the real output.
  return !/^\s+(?:analysis|captions?|titles?|prompts?|descriptions?|metadata|generator|generation|models?|classifiers?|editor|editing|search|viewer|recognition|sources?|urls?|links?|files? list)\b/iu.test(afterVerb.slice(match.index+match[0].length));
}
const noVisualResult = { direct:false, generate:false, edit:false, search:false, photo:null } as const;

export function currentVisualRequest(raw: string): string {
  return raw.replace(/<!--IGFILE:[^>]*-->[\s\S]*?(?:<!--\/IGFILE-->|$)/gu, " ")
    .replace(/!\[[^\]]*\]\(data:image\/[^)]*\)/giu, " ")
    .replace(/```[\s\S]*?(?:```|$)/gu, " ")
    .trim();
}

export function chatVisualIntent(instruction: string, imageMode: boolean, hasEditableImage: boolean) {
  const clean = instruction.trim();
  const text = clean.replace(/^(?:(?:пожалуйста|ладно|тогда|просто|please|just|hey)[,\s]+)*(?:(?:можешь|можете|можно|давай|can you|could you|would you)\s+)?(?:(?:пожалуйста|please)[,\s]+)?/iu, "")
    .replace(/^нарисовать\s+/iu, "нарисуй ").replace(/^сгенерировать\s+/iu, "сгенерируй ");
  const lookupText = stripPhotoCreationDenial(text);
  const creationDenied = lookupText !== text;
  if (!lookupText || noVisual.test(lookupText) || noPhotoLookup.test(lookupText) || noVisualTask.test(clean)) return noVisualResult;
  if (creationDenied) {
    // A real photo request is a separate operation: never let the user's
    // negation turn into a generation prompt (including stale image mode).
    // Only explicit lookups may survive removal of a creation denial.
    if (typedOutput.test(lookupText) || terminalCommand.test(lookupText) ||
        asksForWords.test(lookupText) || editNonVisualObject.test(lookupText) || textAsMedium.test(lookupText)) return noVisualResult;
    const photo = explicitPhotoSubject(lookupText);
    const search = Boolean(photo) || lookUp.test(lookupText) && visualDeliverable(lookupText.replace(lookUp, ""));
    return {...noVisualResult, search, photo:search ? photo : null};
  }
  // Slash mode explicitly requests a picture; ordinary UI mode must not
  // silently reinterpret a new text-file instruction or a negation.
  if (imageCommand.test(text)) return {...noVisualResult, direct:true, generate:true};
  if (typedOutput.test(text) || terminalCommand.test(text) || asksForWords.test(text) || editNonVisualObject.test(text) || textAsMedium.test(text)) return noVisualResult;
  const photo = explicitPhotoSubject(text);
  const noun = visualNoun.test(text);
  const wantsEdit = hasEditableImage && edit.test(text) &&
    (visualChange.test(text) || noun && !/^(?:сделай|make)\s/iu.test(text) && visualDeliverable(text.replace(edit,"")));
  // A mode is a fallback for open-ended prompts, not permission to synthesize
  // a picture that the user explicitly asked us to retrieve from a source.
  if (imageMode) {
    // Preserve an actual editing instruction on the direct image lane. This
    // prevents text-only quota fallback from silently replacing the reference.
    if(wantsEdit)return {...noVisualResult,direct:true,edit:true};
    const retrieval = /^(?:найди|поищи|find|search\s+for|look\s+for)\s/iu.test(text)
      || /(?:реальн[а-яё]*|\breal\b|википеди[а-яё]*|\bwikipedia\b)/iu.test(text);
    if (photo && (retrieval || wikiPhotoScope(photo).wikiOnly))
      return {...noVisualResult, search:true, photo};
    // A non-visual search for a photo editor/app is not license to draw one.
    if (!photo && /^(?:найди|поищи|find|search\s+for|look\s+for)\s/iu.test(text) &&
        !visualDeliverable(text.replace(lookUp, ""))) return noVisualResult;
    return {...noVisualResult, direct:true, generate:true};
  }
  const search = !wantsEdit && (Boolean(photo) || lookUp.test(text) && visualDeliverable(text.replace(lookUp, "")));
  const wantsGeneration = !wantsEdit && !search && (
    draw.test(text) && !/^draw (?:a )?(?:conclusions?|comparisons?|parallels?|lots|money|funds)\b/iu.test(text) ||
    generate.test(text) && visualDeliverable(text.replace(generate,""))
  );
  // Keep the existing fast lane for simple explicit, standalone image commands.
  const direct = wantsGeneration && /^(?:сгенерируй|создай|нарисуй|generate|create|draw)\s+(?:(?:мне|me|an?)\s+)*(?:фото|картинк[уи]|изображение|иллюстрацию|image|picture|photo)\s+/iu.test(text);
  return {direct, generate:wantsGeneration, edit:wantsEdit, search, photo:search ? photo : null};
}
