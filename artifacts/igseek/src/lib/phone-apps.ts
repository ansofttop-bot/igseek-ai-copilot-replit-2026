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
    ? "\n\nTry «Open Telegram» or choose IGseek Action in the Assistant tools. Enable IGseek Action in Android Accessibility once if requested. In the updated APK, routine navigation is performed automatically; protected or consequential actions may require confirmation."
    : "\n\nПопробуйте «Открой Telegram» или выберите IGseek Action в инструментах Ассистента. При необходимости один раз включите IGseek Action в специальных возможностях Android. В обновлённом APK обычные переходы выполняются автоматически; защищённые и значимые действия могут требовать подтверждения.");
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

const namedApp = /^(?:телеграм[а-яё]*|telegram|tg|тг|whats\s?app|ва[тц]с?ап[а-яё]*|ютуб[а-яё]*|youtube|тикток[а-яё]*|tik\s?tok|инстаграм[а-яё]*|instagram|вконтакте|вк|vk|spotify|спотифай|discord|дискорд[а-яё]*|signal|звонк[аиов]*|телефон[ае]?|контакт[ыахов]*|галере[яюе]|камер[уае]|калькулятор[ае]?|заметк[иах]*|часы|будильник|dialer|phone|contacts|gallery|camera|calculator|notes|clock|яндекс[ .](?:музык[ауе]|карт[ыах]|такси)|google maps|play market|play store|chrome|хром|вайбер|viber|snapchat|zoom|d[еe][еe]ps[еe][еe]k|чатгпт|chatgpt)(?=$|[\s,.!?»"'])/iu;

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

const verbSource="открой(?:те)?|открыть|откроешь|открыл(?:а|и)?|запусти(?:те)?|запустить|запустишь|запустил(?:а|и)?|зайди|зайти|зайд[её]шь|заш(?:[её]л|ла|ли)|перейди|перейти|перейд[её]шь|переш(?:[её]л|ла|ли)|посмотри|посмотреть|посмотрел(?:а|и)?|проверь|проверить|проверил(?:а|и)?|проанализируй|проанализировать|прочитай|прочитать|прочитал(?:а|и)?|покажи|показать|показал(?:а|и)?|найди|найти|наш(?:[её]л|ла|ли)|нажми|нажать|нажал(?:а|и)?|введи|ввести|ввел(?:а|и)?|прокрути|прокрутить|пролистай|пролистать|напиши|написать|выбери|выбрать|поищи|поискать|переключи|переключить|включи|включить|включил(?:а)?|сделай|сделать|сделал(?:а)?|поставь|поставить|сохрани|сохранить|создай|создать|отметь|отметить|закрой|закрыть|выйди|выйти|отправь|отправить|open|launch|check|inspect|read|find|tap|type|scroll|show|go to|switch to|select|close|send";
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

type Row = { id: number; label: string; role: string; actions: string[]; checked?: boolean };
export type PhoneFrame = { frame: string; app: string; rows: Row[]; steps: number; last: string };
export type PhoneProposal = { op: "answer"; text: string } | { op: "type"; id: number; text: string }
  | { op: "tap" | "forward" | "backward"; id: number };

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const plain = (s: unknown, max: number): s is string => typeof s === "string" && s.length <= max &&
  !!s.trim() && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s);
const allowed = ["tap", "type", "forward", "backward"];

export function phoneFrame(value: unknown): PhoneFrame | null {
  if (!record(value) || Object.keys(value).length !== 5 ||
    typeof value.frame !== "string" || !/^[a-f0-9-]{36}$/i.test(value.frame) ||
    !plain(value.app, 60) || typeof value.steps !== "number" || !Number.isInteger(value.steps) ||
    value.steps < 0 || value.steps >= 1000 || (value.last !== "" && !plain(value.last, 360)) ||
    !Array.isArray(value.rows) || !value.rows.length || value.rows.length > 64) return null;
  for (const [i, row] of value.rows.entries()) {
    if (!record(row) || row.id !== i || !plain(row.label, 140) || !plain(row.role, 40) ||
      Object.keys(row).some(k => !["id", "label", "role", "actions", "checked"].includes(k)) ||
      (row.checked !== undefined && typeof row.checked !== "boolean") ||
      !Array.isArray(row.actions) || row.actions.length > 4 || row.actions.some(op => !allowed.includes(op))) return null;
  }
  return value as PhoneFrame;
}

export function phoneProposal(value: unknown, frame: PhoneFrame, goal: string): PhoneProposal | null {
  if (!record(value)) return null;
  const { op, id, text } = value;
  const count = Object.keys(value).length;
  if (op === "answer") {
    return count === 2 && typeof text === "string" && text.length <= 2000 && text.trim() &&
      !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(text)
      ? { op, text } : null;
  }
  if (typeof id !== "number" || !Number.isInteger(id) || typeof op !== "string" ||
    !frame.rows[id]?.actions.includes(op)) return null;
  if (op === "type") return count === 3 && plain(text, 140) && goal.includes(text) ? { op, id, text } : null;
  return count === 2 && (op === "tap" || op === "forward" || op === "backward") ? { op, id } : null;
}

export function phoneCompletion(result: unknown, screen: PhoneFrame, goal: string): PhoneProposal | null {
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
    return phoneProposal(normalized, screen, goal);
  } catch { return null; }
}
