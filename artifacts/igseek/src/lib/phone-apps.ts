import { dialogueRequest as authorizedDialogue, rewriteDialogueCount } from "./phone-dialogue.ts";
// The browser and PWA have no native port. A user agent or ?apk=1 cannot unlock this tool.
export function phoneOnly(en: boolean) {
  return en ? "This option is available only in the IGseek AI Android app."
    : "Эта опция доступна только в Android-приложении IGseek AI.";
}

export const phonePrefix = () => "IGseek Action: ";

export type AssistantDevice = "android" | "web";

// Product information, not execution permission. Native actions still enter through
// the Assistant's phoneIntent -> reviewed Android session -> metered API route.
export function phoneCapabilityAnswer(en: boolean, android: boolean): string {
  const overview = en
    ? "Yes. IGseek Action can open installed Android apps, inspect their visible interface, and perform supported taps, text entry and scrolling on your request."
    : "Да. IGseek Action умеет открывать установленные Android-приложения, анализировать их видимый интерфейс и по вашему запросу нажимать кнопки, вводить текст и прокручивать экран.";
  if (!android) return overview + "\n\n" + phoneOnly(en);
  return overview + (en
    ? "\n\nTry «Open Telegram» or choose IGseek Action in the Assistant tools. Enable IGseek Action in Android Accessibility once if requested. Routine navigation runs automatically. With APK 2.5 and Android 14 or later, you can also request visual mode and gestures. The app asks before analyzing that window. Important actions require confirmation."
    : "\n\nПопробуйте «Открой Telegram» или выберите IGseek Action в инструментах Ассистента. При необходимости один раз включите IGseek Action в специальных возможностях Android. Обычные переходы выполняются автоматически. В APK 2.5 на Android 14 и новее можно попросить визуальный режим и жесты. Для распознавания окна нужно отдельное согласие. Важные действия требуют подтверждения.");
}

// A capability question isn't a request to start a session. Concrete commands
// are matched by phoneIntent first, separately from this factual reply.
export function phoneCapabilityIntent(input: string): boolean {
  let text = input.trim();
  while (greeting.test(text)) text=text.replace(greeting,"").trimStart();
  if (/^(?:что такое|расскажи (?:мне )?про|как работает|what is|how does)\s+igseek action[\s?!.,]*$/iu.test(text)) return true;
  if (!/(?:телефон[а-яё]*|смартфон[а-яё]*|андроид[а-яё]*|android|приложени[а-яё]*|apps?|phone|igseek action)/iu.test(text)) return false;
  return /^(?:(?:а|ну|слушай|скаж[иите]+)[, ]+)*(?:(?:что|какие|как)\s+(?:(?:функции|действия|возможности)\s+)?(?:ты\s+)?(?:можешь|умеешь|доступн|возможност|работаешь|взаимодействуешь|управляешь)|(?:ты\s+)?(?:можешь|умеешь|способен|способна)(?:\s+ли)?(?:\s+ты)?\s+(?:управлять|взаимодействовать|работать|открывать|запускать|нажимать|анализировать|читать|пользоваться|использовать|делать|видеть)|(?:умеет|может)\s+ли\s+(?:igseek|ассистент|нейросеть)|(?:есть|доступна|доступен)\s+ли|what can (?:you|igseek)\b|can (?:you|igseek) (?:control|manage|interact|use|open apps|operate|access)|do you (?:support|have))/iu.test(text);
}

export function phoneProductContext(workspace: unknown, device: unknown): string {
  if (workspace !== "assistant" && workspace !== "chat") return "";
  const platform = workspace === "chat"
    ? "This is Chat, not the Assistant. For device tasks, direct the user to Assistant in the Android app."
    : device === "android"
      ? "The current Assistant client reports the Android device bridge. For a device task, the user can ask directly (e.g. «Открой Telegram») or select IGseek Action in the tools menu. Android itself reports app availability and permission status."
      : device === "web"
        ? "The current client is web/PWA, with no Android device bridge. Say the function is available only in the IGseek AI Android app."
        : "The current platform is unknown. Explain how to use IGseek Action in the Android app; do not assume the native bridge or permissions are active.";
  return "IGseek product capability: IGseek Action exists in the Assistant on the Android APK. It opens installed apps, inspects visible accessibility interface and performs supported taps, text entry and scrolling for the user's task. On the updated APK routine navigation runs automatically; consequential actions still require confirmation; it does not automatically have phone-wide data or system control. Do not say it lacks all Android app interaction. Free: 10 active agent minutes/day; Pro: 3 active hours/day; Ultra: no daily time limit. " + platform + " A normal text reply is not an execution receipt.";
}

const namedApp = /^(?:телеграм[а-яё]*|telegram|tg|тг|whats\s?app|ва[тц]с?ап[а-яё]*|ютуб[а-яё]*|youtube|тикток[а-яё]*|tik\s?tok|инстаграм[а-яё]*|instagram|вконтакте|вк|vk|spotify|спотифай|discord|дискорд[а-яё]*|signal|звонк[аиов]*|телефон[ае]?|контакт[ыахов]*|галере[яюе]|камер[уае]|калькулятор[ае]?|заметк[иах]*|часы|будильник|dialer|phone|contacts|gallery|camera|calculator|notes|clock|яндекс[ .](?:музык[ауе]|карт[ыах]|такси)|google maps|play market|play store|chrome|хром|вайбер|viber|snapchat|zoom|d[еe][еe]ps[еe][еe]k|дипсик[ае]?|чатгпт|chatgpt)(?=$|[\s,.!?»"'])/iu;

// Product routing is shared by the client and the phone-app API. The actual
// goal and quoted text stay intact; only conversational prefaces are removed.
const directPrefix = /^(?:igseek\s+action\s*[:—-]|\/phone(?:\s|$)|на (?:мо[её]м )?телефоне\s*[:—-]|on (?:my |the )?phone\s*[:—-])/iu;
const greeting = /^(?:привет(?:ик)?|здарова|здорово|хелло|здравствуй(?:те)?|доброе утро|добрый (?:день|вечер)|доброй ночи|доброго времени суток|хай|hello|hi|hey|good (?:morning|afternoon|evening)|как дела)(?=$|[\s!?,.:;—-])[\s!?,.:;—-]*/iu;
const preface = /^(?:(?:а|ну|слушай|значит|короче|просто|пожалуйста|ассистент|кицун|kitsun|игсик|igseek|давай|сначала|для начала|затем|потом|дальше|и затем|а затем|а теперь|и теперь|теперь|мне|для меня|please|kindly|now|first|then|and then|okay|ok)(?=$|[\s,.:;!—-])|(?:ты\s+)?(?:можешь|сможешь)(?:\s+ли)?(?:\s+ты)?(?:\s+сейчас)?(?=$|[\s,.:;!—-])|(?:не\s+)?мог(?:ла|ли)?\s+бы\s+(?:ты|вы)|can you|could you|would you|if you can|если (?:можешь|не сложно|не трудно)|буд(?:ь|ьте)\s+добр(?:а|ы|)|(?:я\s+)?(?:хочу|прошу|попрошу)\s*,?\s*(?:чтобы\s+(?:ты|вы)|тебя|вас)|(?:мне\s+)?(?:нужно|надо|хочется)\s*,?\s*(?:чтобы\s+(?:ты|вы))|(?:у\s+меня\s+(?:есть\s+)?просьба|задача такая|задача(?=\s*:)|сдела(?:й|л(?:а)?) следующее|вот что нужно сделать|помоги мне с этим)[\s:;,—-]*|можно(?:\s+ли)?\s+(?:тебя\s+)?попросить(?:\s+тебя)?|помоги(?:\s+мне)?(?=\s+(?:открыть|запустить|зайти|перейти)\s)|(?:мне\s+)?(?:нужно|надо|хочу|хочется)\s+(?=(?:открыть|запустить|зайти|перейти|посмотреть|проверить)\s)|i (?:want|need) you to|i'd like you to|i would like you to)\s*[,.:;!—-]*\s*/iu;

function stripConversationLead(raw:string):string {
  let text=raw.trim();
  // Repeated greetings and polite prefixes, e.g. "Привет! Слушай, не мог бы ты...".
  for(let i=0;i<16;i++){
    const next=text.replace(greeting,"").replace(preface,"").trimStart();
    if(next===text)break;
    text=next;
  }
  return text;
}

const verbSource="пройди|выполни|зачисти|удерживай|зажми|свайпни|коснись|сыграй|проведи пальцем|complete|hold|swipe|play|clear|открой(?:те)?|открыть|откроешь|открыл(?:а|и)?|запусти(?:те)?|запустить|запустишь|запустил(?:а|и)?|зайди|зайти|зайд[её]шь|заш(?:[её]л|ла|ли)|перейди|перейти|перейд[её]шь|переш(?:[её]л|ла|ли)|посмотри|посмотреть|посмотрел(?:а|и)?|проверь|проверить|проверил(?:а|и)?|проанализируй|проанализировать|прочитай|прочитать|прочитал(?:а|и)?|покажи|показать|показал(?:а|и)?|найди|найти|наш(?:[её]л|ла|ли)|нажми|нажать|нажал(?:а|и)?|введи|ввести|ввел(?:а|и)?|прокрути|прокрутить|пролистай|пролистать|напиши|написать|выбери|выбрать|поищи|поискать|переключи|переключить|включи|включить|включил(?:а)?|сделай|сделать|сделал(?:а)?|поставь|поставить|сохрани|сохранить|создай|создать|отметь|отметить|закрой|закрыть|выйди|выйти|отправь|отправить|open|launch|check|inspect|read|find|tap|type|scroll|show|go to|switch to|select|close|send";
const launchSource="открой(?:те)?|открыть|откроешь|открыл(?:а|и)?|запусти(?:те)?|запустить|запустишь|запустил(?:а|и)?|зайди|зайти|зайд[её]шь|заш(?:[её]л|ла|ли)|перейди|перейти|перейд[её]шь|переш(?:[её]л|ла|ли)|open|launch|go to|switch to";
const explicitAppVerb=new RegExp("^(?:"+verbSource+")(?:\\s*,\\s*|\\s+)","iu");
const launchVerb=new RegExp("^(?:"+launchSource+")(?:\\s*,\\s*|\\s+)","iu");
const leadingAppAction=new RegExp("^(?:в|in|inside|на)\\s+(.{2,85}?)\\s+("+verbSource+")\\s+","iu");
const bareAppAction=/^(.{2,55}?)[\s,:—-]+(открой(?:те)?|открывай|запусти(?:те)?|зайди|перейди|посмотри|проверь|покажи|найди|open|launch|check|show)(?=$|[\s,.!?])/iu;
const webDestination=/^(?:в браузере|через браузер|на сайте|in (?:the )?browser|on the website)(?:$|[\s,.!?])/iu;
const nonAppContext=/^(?:документ[а-яё]*|файл[а-яё]*|текст[а-яё]*|ответ[а-яё]*|таблиц[а-яё]*|код[а-яё]*|репозитор[а-яё]*|проект[а-яё]*|терминал[а-яё]*|интернет[а-яё]*|браузер[а-яё]*|сайт[а-яё]*|этот чат|этом чате|этом диалоге|document|file|text|answer|spreadsheet|code|repository|project|terminal|web|browser|website|this chat)(?:$|[\s,.!?])/iu;
const urlDestination=/^(?:https?:\/\/|www\.|(?:веб[ -]?)?сайт(?:\s|$)|website(?:\s|$)|web app(?:\s|$))/iu;
const metaIntent=/^(?:как\s+(?:мне\s+)?(?:открыть|запустить|зайти|перейти|проверить|найти)|как\s+(?:ты|это|работает)|почему|объясни|расскажи|покажи\s+(?:мне\s+)?как|подскажи\s+(?:мне\s+)?как|напиши\s+(?:код|инструкцию|программу|статью|текст\s+о)|составь\s+(?:инструкцию|руководство|промпт)|what is|how (?:do|can|to|does)|explain|tell me how|write (?:a |an )?(?:guide|tutorial|code|program)|не\s+(?:надо|нужно|открывай|запускай|заходи|хочу)|don['’]t\s+(?:open|launch|go|tap))/iu;
const deviceTarget=/(?:^|\s)(?:на (?:мо[её]м )?телефоне|на (?:мо[её]м )?смартфоне|в установленном приложении|в приложении|экран (?:моего )?телефона|журнал звонков|последни[ейх]+ звон[а-я]+|on (?:my |the )?phone|in the app|phone screen|call log)(?:$|[\s,.!?])/iu;
const appWord=/^(?:(?:в )?(?:установленное )?приложение(?:\s|$)|(?:installed )?app(?:\s|$)|сообщения$|messages$)/iu;
const cleanAppStart=(s:string)=>s.replace(/^(?:(?:в|на|in|inside|on|the|my|мне|там|пожалуйста|для меня|приложение|приложении|app)\s+|[«"])+/iu,"");
const appTargets=(s:string)=>s.split(/\s+(?:в|на|in|inside|on|через|из)\s+/iu)
  .some(part=>namedApp.test(cleanAppStart(part)));

// Clause offsets are preserved; never turn text inside quoted examples or
// fenced code into a real command. Normal app-name quotes remain usable.
function commandStarts(text:string):number[]{
  const starts=[0];
  let quote="", code=false;
  for(let i=0;i<text.length;i++){
    if(text.startsWith("```",i)){code=!code;i+=2;continue;}
    if(code)continue;
    const c=text[i];
    if(quote){if(c===quote)quote="";continue;}
    if(c==="«"){quote="»";continue;}
    if(c==='"'){quote='"';continue;}
    if(c==="‘"){quote="’";continue;}
    if(c==="'"&&(i===0||/[\s:=(,]/u.test(text[i-1]))){quote="'";continue;}
    if(c==="`"){quote="`";continue;}
    if(/[.!?;\n]/u.test(c)&&(c==="\n"||!text[i+1]||/\s/u.test(text[i+1]))){starts.push(i+1);continue;}
    if((i===0||/[\s,]/u.test(text[i-1]))&&/^(?:а потом|и потом|а затем|и затем|а теперь|и теперь|затем|потом|and then|then)\s+/iu.test(text.slice(i)))starts.push(i);
  }
  return starts;
}
type PhoneRoute={kind:"direct"|"lookup"|"none";goal:string};
const directGoal=(command:string)=>{
  // Canonicalize only the leading launch verb for the native open-only path.
  // Never alter text that the user wants typed or sent later in the goal.
  return command.replace(/^(?:открыл(?:а|и)?|открыть|откроешь)(?=\s|,)/iu,"Открой")
    .replace(/^(?:запустил(?:а|и)?|запустить|запустишь)(?=\s)/iu,"Запусти")
    .replace(/^(?:заш(?:[её]л|ла|ли)|зайти|зайд[её]шь)(?=\s)/iu,"Зайди")
    .replace(/^(?:переш(?:[её]л|ла|ли)|перейти|перейд[её]шь)(?=\s)/iu,"Перейди")
    .replace(/^(открой(?:те)?|запусти(?:те)?|зайди|перейди|open|launch|go to)\s*,?\s+(?:пожалуйста|please|просто)\s*,?\s+/iu,"$1 ")
    .replace(/^(открой(?:те)?|запусти(?:те)?|зайди|перейди|open|launch|go to)\s*,\s*/iu,"$1 ")
    .replace(/,\s*(?:пожалуйста|please)[.!?]*$/iu,"").trim();
};

export function routePhoneIntent(input:string):PhoneRoute {
  const text=input.trim();
  if(directPrefix.test(text))return {kind:"direct",goal:text};
  // Text transformations can contain unquoted example commands. Treat their
  // payload as text, not independent authorization to operate Android.
  if(/^(?:переведи|перефразируй|перепиши|процитируй|отредактируй|составь\s+(?:промпт|инструкцию)|напиши\s+(?:промпт|инструкцию|код)|translate|rewrite|rephrase|quote|summarize|write\s+(?:a |an )?(?:prompt|guide|code))(?:$|[\s:,.])/iu.test(stripConversationLead(text)))
    return {kind:"none",goal:text};
  // A standalone request to converse with an app may omit a launch verb.
  // Require a direct destination, never just an app name mentioned as a topic.
  const request=stripConversationLead(text);
  if (/^(?:в |in |(?:заведи|начни|проведи|поговори|пообщайся|start|have|continue)\s+)/iu.test(request) &&
      /(?:^|\s)(?:с|в|with|in)\s+(?:(?:приложении|приложением|the app)\s+)?[«"]?(?:deep\s?seek|дипсик[а-яё]*|chat\s?gpt|чат\s?гпт|claude|клод[а-яё]*)(?=$|[\s.,:;!?»"])/iu.test(request) &&
      ["DeepSeek","ChatGPT","Claude"].some(app=>authorizedDialogue(request,app)))
    return {kind:"direct",goal:request};
  let lookup:PhoneRoute|null=null;
  for(const start of commandStarts(text)){
    const command=stripConversationLead(text.slice(start).trim());
    if(!command || metaIntent.test(command)||webDestination.test(command))continue;
    if(directPrefix.test(command))return lookup??{kind:"direct",goal:command};
    // App-first expressions: "В Telegram открой…", "В приложении Foo нажми…".
    const contextual=command.match(leadingAppAction);
    if(contextual){
      if(webDestination.test(contextual[1])||nonAppContext.test(contextual[1]))continue;
      if(namedApp.test(cleanAppStart(contextual[1])) || /^(?:установленном )?приложении\s+/iu.test(contextual[1]) || /^(?:мо[её]м\s+)?(?:телефоне|смартфоне)$/iu.test(contextual[1]))
        return lookup??{kind:"direct",goal:command};
      lookup??={kind:"lookup",goal:command};
      continue;
    }
    const verb=command.match(explicitAppVerb);
    if(!verb){
      const bare=command.match(bareAppAction);
      // Subject-first: "Telegram открой" (including name in quotes). Limit
      // this to an app-shaped name or a known local target; no prose extraction.
      if(bare&&!nonAppContext.test(bare[1])&&/^[«"]?[\p{L}\p{N}\s._-]{2,45}[»"]?$/u.test(bare[1].trim())){
        const target=bare[1].trim(), operation=bare[2].toLowerCase()==="открывай"?"Открой":bare[2];
        const tail=command.slice(bare[0].length).trim().replace(/^[,.:!?]+\s*/u,"").replace(/^(?:пожалуйста|please)[.!?]*$/iu,"");
        const goal=directGoal(operation+" "+target+(tail?" "+tail:""));
        if(namedApp.test(cleanAppStart(target)))return lookup??{kind:"direct",goal};
        if(!/^(?:это|его|ее|её|они|он|она|этот|эту|я|ты|он мне|я тебе|в документе)(?:$|\s)/iu.test(target))
          lookup??={kind:"lookup",goal};
      }
      continue;
    }
    const rest=stripConversationLead(command.slice(verb[0].length).replace(/^(?:(?:там|my|the)\s+)+/iu,"").trim());
    // A link or explicit browser/site as the action's destination stays web.
    // URLs later in an actual Android app task are legitimate task data.
    const firstDestination=rest.split(/\s+(?:и|а потом|затем|потом|and|then)\s+/iu,1)[0];
    if(webDestination.test(rest)||urlDestination.test(rest)||nonAppContext.test(rest)||
      /(?:^|\s)(?:в браузере|через браузер|на сайте|in (?:the )?browser|on the website)(?:$|[\s,.!?])/iu.test(firstDestination))continue;
    if(deviceTarget.test(rest)||((launchVerb.test(command))&&appWord.test(rest)))
      return lookup??{kind:"direct",goal:directGoal(command)};
    if(appTargets(rest)){
      // Asking for an explanation/text about an app is not a request to operate it.
      if(/^(?:информацию|сведения|статью|текст|код|инструкцию)\s+(?:о|об|про|about)\s+/iu.test(rest))continue;
      return lookup??{kind:"direct",goal:directGoal(command)};
    }
    if(launchVerb.test(command)||/\s(?:в|на|in|inside|on|через)\s+/iu.test(rest))
      lookup??={kind:"lookup",goal:directGoal(command)};
  }
  return lookup??{kind:"none",goal:text};
}

export function phoneAppCandidate(input:string):boolean{return routePhoneIntent(input).kind!=="none";}
export function phoneIntent(input:string):boolean{return routePhoneIntent(input).kind==="direct";}

// Device work is deliberately absent from normal chat history. Carry only the
// user's task and a verified launcher label, in the mounted conversation, not
// screen text, app responses, sensitive UI state, or historical model output.
export type PhoneTaskContext = {app:string; task:string; touched:number; sent:number; replies:number; uncertain:boolean; awaitingDetail?:"destination"|"task"};
export const PHONE_CONTEXT_MS = 15 * 60_000;
export type PhoneContinuation = {kind:"resume";goal:string;task:string;inherited:boolean} |
  {kind:"clarify";reason:"destination"|"task"|"length"|"finished"|"unverified"|"status"|"quantity"};
const aiChatApp = /^(?:deepseek|дипсик|chatgpt|чатгпт|claude|gemini|perplexity|grok)(?:\s*[-–·:]\s*(?:ai|chat|assistant|chatbot|ассистент).*)?$/iu;
const delegation = /^(?:(?:ты\s+)?(?:сам(?:а)?|лично\s+ты)(?:\s+(?:это\s+)?(?:сделай|заведи|начни|продолжи))?|(?:заведи|начни|продолжи|веди|поговори|пообщайся)(?:\s+(?:этот\s+)?(?:диалог|разговор|переписку))?\s+(?:с\s+(?:ним|ней)|сам(?:а)?)(?:\s+(?:сам(?:а)?|лично\s+ты))?|(?:сделай|выполни|продолжи|попробуй)(?:\s+это)?\s+сам(?:а)?|(?:продолжай|продолжи|попробуй ещё раз|попробуй еще раз|повтори|ещ[ёе] раз|доделай|закончи|continue|try again|do it yourself|you do it|keep going))\s*[.!?]*$/iu;
const messageAction = /^(?:напиши|набери|введи|отправь|пошли|ответь|задай|спроси|скажи|напечатай|type|send|reply|ask|write)(?=$|\s|:)/iu;
const messageBody = /^(?:(?:ему|ей|туда|там|в (?:этом |этот )?чат[е]?)\s+)?(?:сообщени[ея]|ответ|вопрос|фразу|реплику|текст\s*[:«"]|a message|a reply|a question|message|him|her|it)(?=$|[\s:«"!?])/iu;
const namedDestination = /(?:^|\s)(?:@[\p{L}\p{N}_]{3,}|(?:контакту|пользователю|в чат(?:е)?|получатель|recipient|contact|to)\s+[^\s:«"]+)(?:\s|$|:)/iu;
const namedRecipientAndText = /(?:сообщение|message)\s+(?:для\s+)?(?:[А-ЯЁA-Z][\p{L}.-]+(?:\s+[А-ЯЁA-Z][\p{L}.-]+){0,2})\s*:\s*\S/u;
const openPanel = /^(?:(?:открой(?:те)?|покажи|перейди (?:в|на)|зайди (?:в|на)|open|show|go to)\s+(?:(?:мо[йиёю]|моего|сво[йиюё]|его|там|теперь|мне|my|the)\s+)*(?:профиль|профиля|настройки|меню|мой аккаунт|историю|новый чат|profile|settings|menu|new chat)(?:\s*[.!?])?$|(?:прокрути|пролистай|листай|scroll)\s+(?:вниз|вверх|ниже|выше|дальше|up|down)|(?:нажми|выбери|тапни|tap|select)\s+(?:(?:там|кнопку|пункт|button)\s+|[«"])[^\n]{1,120}$|(?:вернись|перейди|выйди)\s+(?:назад|из чата)|go back)/iu;

export function makePhoneTaskContext(app:string,task:string,now=Date.now()):PhoneTaskContext|null {
  const clean=app.trim();
  // Never interpolate arbitrary frame content or delimiter/control characters.
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .&+_()'’:-]{0,59}$/u.test(clean) &&
    task.trim().length>0 && task.trim().length<=1600 ? {app:clean,task:task.trim(),touched:now,sent:0,replies:0,uncertain:false} : null;
}

// If a native failure precedes the very first frame, retain an app only when
// the user's own direct launcher command unambiguously specified a known AI app.
export function explicitDialogueApp(goal:string):string|null {
  const cmd=stripConversationLead(goal.replace(directPrefix,"").trim());
  const m=cmd.match(/^(?:открой(?:те)?|запусти(?:те)?|зайди в|open|launch)\s+(?:(?:приложение|app|the app)\s+)?[«"]?(дипсик|deepseek|chatgpt|чатгпт|claude|gemini|perplexity|grok)(?=$|[\s.,!?»"])/iu);
  return m?(/^(deepseek|дипсик)$/iu.test(m[1])?"DeepSeek":m[1]):null;
}
// Null = no inherited Action. In particular a fresh chat, ordinary writing,
// explanations, websites and explicit app switches never inherit an old task.
export function phoneContinuation(input:string,ctx:PhoneTaskContext|null,now=Date.now()):PhoneContinuation|null {
  if(!ctx || !Number.isFinite(ctx.touched) || now<ctx.touched || now-ctx.touched>PHONE_CONTEXT_MS)return null;
  const raw=input.trim(), command=stripConversationLead(raw);
  if(/^(?:что (?:ты )?(?:уже )?(?:сделал[аи]?|успел[аи]?|удалось сделать)|что (?:уже )?(?:готово|получилось)|на чём остановил(?:ся|ась|ись)|сколько (?:реплик|сообщений) (?:ты )?отправил[аи]?|what (?:did you (?:do|finish)|got done)|how far did you get)[?! .]*$/iu.test(command))
    return {kind:"clarify",reason:"status"};
  // If our *immediately preceding* local question asked for an addressee or
  // literal text, consume only an explicit, unambiguous answer to that question.
  const addressed=ctx.awaitingDetail==="destination" ? raw.match(/^(?:в чат\s+)?(@[\p{L}\p{N}_]{3,48}|«[^«»\n]{1,60}»|"[^"\n]{1,60}")\s*:\s*(\S[\s\S]*)$/iu):null;
  const literal=ctx.awaitingDetail==="task" ? raw.match(/^(?:текст(?: сообщения)?\s*:\s*(\S[\s\S]*)|«([^«»]+)»|"([^"]+)")$/iu) : null;
  if(addressed||literal){
    const task=addressed?"Напиши сообщение в чат "+addressed[1]+": "+addressed[2]:
      "Введи в поле сообщения: "+(literal![1]||literal![2]||literal![3]);
    const goal=phonePrefix()+"В приложении "+ctx.app+": "+task;
    return goal.length<=1600?{kind:"resume",goal,task,inherited:false}:{kind:"clarify",reason:"length"};
  }
  if(!command || directPrefix.test(raw) || metaIntent.test(command) || webDestination.test(command) ||
    /(?:^|\s)(?:через браузер|в браузере|на сайте|in (?:the )?browser|on the website|здесь|в этом диалоге|в этом чате со мной)(?=$|[\s,.!?])/iu.test(command))return null;
  if(routePhoneIntent(raw).kind==="direct")return null;
  const head=command.match(messageAction)?.[0]??"";
  const rest=command.slice(head.length).trim();
  const delegate=delegation.test(command) ||
    /^(?:сам(?:а)?|самостоятельно|лично ты)\s+(?:заведи|продолжи|начни|веди)(?: с (?:ним|ней))?(?: (?:диалог|разговор|беседу))?[.!?]*$/iu.test(command);
  const compose=!!head && (messageBody.test(rest) ||
    /^(?:ему|ей|там|туда)(?=$|[\s:,])/iu.test(rest) || /^(?:[«"]|:)/u.test(rest));
  // An explicit new destination, even an unfamiliar installed app, belongs
  // to the normal direct/launcher-lookup route, not to the previous app.
  if(compose && /\s(?:в приложении|через приложение|using the app|in the app)\s/iu.test(" "+rest+" "))return null;
  if(!delegate&&!compose&&!openPanel.test(command))return null;
  const ai=aiChatApp.test(ctx.app), authorized=ai?authorizedDialogue(ctx.task,ctx.app):null;
  const bareMessage=compose && /^(?:(?:ему|ей|там|туда)\s+)?(?:сообщение|ответ|вопрос|фразу|реплику|a message|message)(?:\s+(?:сам(?:а)?|лично ты))?[.!?]*$/iu.test(rest);
  // Never turn "send a message" after browsing a messenger into "send to
  // whoever is on screen". Let the person explicitly name a destination.
  if(compose && !ai && !namedDestination.test(command) && !namedRecipientAndText.test(command))return {kind:"clarify",reason:"destination"};
  if(bareMessage && !authorized)return {kind:"clarify",reason:"task"};
  const inherit=delegate || bareMessage;
  if (inherit && ctx.uncertain) return {kind:"clarify",reason:"unverified"};
  // If the only previous operation was a launch, "start a conversation with it"
  // supplies a new command. Never upgrade a generic retry, a draft or a veto.
  if (delegate && ai && !authorized && /^(?:заведи|начни) (?:диалог |разговор )?с (?:ним|ней) сам(?:а)?[.!?]*$/iu.test(command) &&
      /^(?:открой|запусти|open|launch)\s+(?:(?:приложение|app|the app)\s+)?[«"]?(?:deepseek|дипсик|chatgpt|чатгпт|claude|клод)[»"]?[.!?]*$/iu.test(ctx.task)) {
    const task="В приложении "+ctx.app+": начни с ним диалог";
    if(authorizedDialogue(task,ctx.app))return {kind:"resume",task,goal:phonePrefix()+task,inherited:false};
  }
  if(delegate && !ai && /(?:заведи|пообщайся|поговори|веди).*(?:с ним|с ней)/iu.test(command) &&
    !namedDestination.test(ctx.task))return {kind:"clarify",reason:"destination"};
  if(inherit && !authorized && /(?:^|[\s,:;])(?:отправь|пошли|опубликуй|перешли|позвони|send|publish|forward)(?=$|[\s,:;])/iu.test(ctx.task))
    return {kind:"clarify",reason:"unverified"};
  const task=inherit?ctx.task:raw;
  // Keep old *goals* only on a real continuation, never reattach previous
  // screen observations, and never concatenate nested/generated goal strings.
  if(inherit && authorized) {
    if(ctx.uncertain || ctx.sent>ctx.replies)return {kind:"clarify",reason:"unverified"};
    const total=authorized.turns;
    if(!Number.isSafeInteger(total)||total<1)return {kind:"clarify",reason:"quantity"};
    if(ctx.replies>=total)return {kind:"clarify",reason:"finished"};
  }
  // The planner counts verified receipts per native run. Replace only the
  // requested count (not quoted draft text) so an explicit retry can finish
  // three remaining turns instead of sending all five again.
  const remainingTask=inherit && authorized && ctx.replies>0
    ? rewriteDialogueCount(task,ctx.app,authorized.turns-ctx.replies) : task;
  if(remainingTask===null)return {kind:"clarify",reason:"quantity"};
  const goal=phonePrefix()+(inherit && (routePhoneIntent(remainingTask).kind==="direct" || authorized)
    ? remainingTask+"\nПриложение: "+ctx.app+". Продолжай с текущего состояния."
    : "В приложении "+ctx.app+": "+remainingTask);
  return goal.length<=1600?{kind:"resume",goal,task,inherited:inherit}:{kind:"clarify",reason:"length"};
}

import { dialogueRequest, safeComposedText } from "./phone-dialogue.ts";

export type PhoneProgress = {
  v:1; canCompose:boolean; typed:number; sent:number; replies:number;
  awaiting:"idle"|"draft"|"echo"|"reply"; waits:number;
  trail:{op:"tap"|"type"|"compose"|"forward"|"backward"|"wait"|"gesture";id:number;outcome:"accepted"|"stale"|"failed"}[];
  composerId?:number; sendId?:number; replyRow?:number;
};
type Row = { id: number; label: string; role: string; actions: string[]; checked?: boolean; box?: number[] };
export type PhoneFrame = { frame: string; app: string; rows: Row[]; steps: number; last: string; progress?:PhoneProgress; visual?:{v:1;width:number;height:number;scanMs:number} };
export type PhoneProposal = { op: "answer"|"incomplete"; text: string } | { op:"wait" } | { op: "type"|"compose"; id: number; text: string }
  | { op:"gesture"; id:number; ms:number; paths:number[][] }
  | { op: "tap" | "forward" | "backward"; id: number };

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const plain = (s: unknown, max: number): s is string => typeof s === "string" && s.length <= max &&
  !!s.trim() && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s);
const allowed = ["tap", "type", "forward", "backward"];

const natural=(x:unknown,max=1000):x is number=>typeof x==="number"&&Number.isInteger(x)&&x>=0&&x<=max;

function validProgress(x:unknown,rows:Row[]):boolean {
  if(!record(x)||x.v!==1||typeof x.canCompose!=="boolean"||
      !natural(x.typed)||!natural(x.sent)||!natural(x.replies)||!natural(x.waits)||
      x.sent>x.typed||x.replies>x.sent||
      (typeof x.awaiting!=="string"||!["idle","draft","echo","reply"].includes(x.awaiting))||
      !Array.isArray(x.trail)||x.trail.length>24||
      Object.keys(x).some(k=>!["v","canCompose","typed","sent","replies","waits","awaiting","trail","composerId","sendId","replyRow"].includes(k)))return false;
  if(!x.trail.every(t=>record(t)&&Object.keys(t).length===3&&
    typeof t.op==="string"&&["tap","type","compose","forward","backward","wait","gesture"].includes(t.op)&&
    (t.op==="wait"?t.id===-1:natural(t.id,63))&&typeof t.outcome==="string"&&["accepted","stale","failed"].includes(t.outcome)))return false;
  for(const [key,op] of [["composerId","type"],["sendId","tap"],["replyRow",""]] as const){
    const id=x[key];if(id===undefined)continue;
    if(!x.canCompose||!natural(id,rows.length-1)||(op&&!rows[id].actions.includes(op)))return false;
  }
  return (x.composerId===undefined||x.awaiting==="idle") && (x.sendId===undefined||x.awaiting==="draft");
}

export function phoneFrame(value: unknown): PhoneFrame | null {
  if (!record(value) || (Object.keys(value).length !== (5+Number(value.progress!==undefined)+Number(value.visual!==undefined))) ||
    typeof value.frame !== "string" || !/^[a-f0-9-]{36}$/i.test(value.frame) ||
    !plain(value.app, 60) || typeof value.steps !== "number" || !Number.isInteger(value.steps) ||
    value.steps < 0 || value.steps >= 1000 || (value.last !== "" && !plain(value.last, 360)) ||
    !Array.isArray(value.rows) || !value.rows.length || value.rows.length > 64) return null;
  const view=value.visual;
  if(view!==undefined && (!record(view)||Object.keys(view).length!==4||view.v!==1||
      !natural(view.width,32768)||view.width<100||!natural(view.height,32768)||view.height<100||
      !natural(view.scanMs,60000)||!record(value.progress)||value.progress.canCompose!==false||
      value.progress.awaiting!=="idle"))return null;
  for (const [i, row] of value.rows.entries()) {
    if (!record(row) || row.id !== i || !plain(row.label, 140) || !plain(row.role, 40) ||
      !Array.isArray(row.actions))return null;
    if(view){
      const box=row.box;
      if(Object.keys(row).length!==5 || !Array.isArray(box)||box.length!==4||!box.every(n=>natural(n))||
        box[0]>=box[2]||box[1]>=box[3]||row.actions.length!==1||row.actions[0]!=="gesture"||
        (i===value.rows.length-1 ? row.role!=="VisualCanvas"||row.label!=="Canvas"||box.join()!=="0,0,1000,1000"
          : !["VisualShape","VisualText"].includes(row.role)))return null;
      continue;
    }
    if (Object.keys(row).some(k => !["id", "label", "role", "actions", "checked"].includes(k)) ||
      (row.checked !== undefined && typeof row.checked !== "boolean") ||
      row.actions.length > 4 || row.actions.some(op => !allowed.includes(op))) return null;
  }
  if(value.progress!==undefined && !validProgress(value.progress,value.rows as Row[]))return null;
  return value as PhoneFrame;
}

export function phoneProposal(value: unknown, frame: PhoneFrame, goal: string): PhoneProposal | null {
  if (!record(value)) return null;
  const { op, id, text } = value;
  const count = Object.keys(value).length;
  if (op === "wait") return count===1 && frame.progress ? {op} : null;
  if (op === "incomplete" && !frame.progress) return null;
  if (op === "answer" || op === "incomplete") {
    const p=frame.progress, task=p && dialogueRequest(goal,frame.app);
    if(op==="answer" && p && task && (!task.turns || p.awaiting!=="idle" || p.sent<task.turns || p.replies<task.turns))return null;
    return count === 2 && typeof text === "string" && text.length <= 2000 && text.trim() &&
      !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(text)
      ? { op, text } : null;
  }
  if (typeof id !== "number" || !Number.isInteger(id) || typeof op !== "string" ||
    !frame.rows[id]?.actions.includes(op==="compose"?"type":op)) return null;
  if(op==="gesture"){
    const {ms,paths}=value,box=frame.rows[id].box;
    if(!frame.visual||!box||count!==4||!natural(ms,1500)||ms<45||!Array.isArray(paths)||
       paths.length<1||paths.length>2||!paths.every(p=>Array.isArray(p)&&p.length===4&&p.every(n=>natural(n,975)&&n>=25)))return null;
    const [x,y]=paths[0];
    if(x<box[0]||y<box[1]||x>=box[2]||y>=box[3]||(paths.length===2&&x===paths[1][0]&&y===paths[1][1]))return null;
    return {op,id,ms,paths};
  }
  const scope=frame.progress;
  if(scope?.canCompose&&dialogueRequest(goal,frame.app)){
    // Even a malformed or replayed planner response cannot repeat an external
    // action during receipt verification or select a different Send control.
    if(scope.awaiting==="echo"||scope.awaiting==="reply"||scope.sent>scope.replies)return null;
    if(scope.awaiting==="draft" && !(op==="tap"&&id===scope.sendId))return null;
    if(op==="type")return null;
  }
  if (op === "compose") {
    const p=frame.progress, task=dialogueRequest(goal,frame.app);
    return count===3 && p?.canCompose && task && task.turns>0 && task.turns<=100 &&
      p.awaiting==="idle" && p.composerId===id && p.sent===p.replies && p.sent<task.turns &&
      safeComposedText(text) ? {op,id,text} : null;
  }
  if (op === "type") return count === 3 && plain(text, 140) && text===text.trim() && !/\s{2,}/u.test(text) &&
    !/(?:парол|пин[- ]?код|одноразов|код (?:из|входа|доступа|подтверждения)|\b(?:password|passcode|otp|pin|cvv|cvc|verification code|seed phrase)\b|\b(?:\d[ -]?){13,19}\b)/iu.test(text) &&
    goal.includes(text) ? { op, id, text } : null;
  return count === 2 && (op === "tap" || op === "forward" || op === "backward") ? { op, id } : null;
}

export function readPhoneModelOutput(result:unknown):unknown {
  if (!record(result) || !Array.isArray(result.choices) || result.choices.length !== 1) return null;
  const choice = result.choices[0];
  if (choice?.finish_reason !== "stop" || choice.message?.refusal || choice.message?.tool_calls ||
    choice.message?.function_call || typeof choice.message?.content !== "string") return null;
  const raw = choice.message.content.trim();
  if (raw.length > 8192) return null;
  try {
    const json = raw.match(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i)?.[1] ?? raw;
    const parsed:unknown=JSON.parse(json);
    // Some compatible gateways serialize numeric ids as strings. Normalize
    // only canonical integer strings; the same row/action validator still applies.
    const normalized=record(parsed)&&typeof parsed.id==="string"&&/^(?:0|[1-9]\d?)$/.test(parsed.id)
      ? {...parsed,id:Number(parsed.id)} : parsed;
    return normalized;
  } catch { return null; }
}

export function phoneCompletion(result:unknown,screen:PhoneFrame,goal:string):PhoneProposal|null {
  return phoneProposal(readPhoneModelOutput(result),screen,goal);
}
