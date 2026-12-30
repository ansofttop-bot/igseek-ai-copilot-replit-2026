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
  const text = input.trim();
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

const leadingAppAction = /^(?:в|in|inside)\s+(.{2,85}?)\s+(?:открой(?:те)?|открыть|зайди|зайти|перейди|посмотри|проверь|прочитай|покажи|найди|нажми|введи|прокрути|напиши|open|check|read|find|tap|type|scroll|show)\s+/iu;
const explicitAppVerb = /^(?:открой(?:те)?|открыть|запусти(?:те)?|запустить|зайди|зайти|перейди|посмотри|проверь|проанализируй|прочитай|покажи|найди|нажми|введи|прокрути|напиши|open|launch|check|inspect|read|find|tap|type|scroll|show|go to)\s+/iu;
const stripPolite = (text: string) => text.replace(/^(?:(?:пожалуйста|(?:ты\s+)?можешь(?:\s+ли)?(?:\s+ты)?|ассистент|кицун|please|can you)[, ]+)+/iu, "");
const browserIntent = /(?:https?:\/\/|www\.|в браузере|на сайте|in (?:the )?browser|on the website)/iu;

// Unknown app names are resolved against the actual installed launcher list, on
// the Android device, without transmitting the inventory or starting an app.
export function phoneAppCandidate(input: string): boolean {
  const text = stripPolite(input.trim());
  return !browserIntent.test(text) && (leadingAppAction.test(text) || /^(?:открой(?:те)?|открыть|запусти(?:те)?|запустить|зайди|зайти|перейди|перейти|open|launch|go to)\s+/iu.test(text) || (explicitAppVerb.test(text) && /\s(?:в|на|in|inside|on)\s+/iu.test(text)));
}

// Match explicit device tasks only. Never infer permission from a website, attachment or past turn.
export function phoneIntent(input: string): boolean {
  const text = input.trim();
  if (/^(?:igseek\s+action\s*[:—-]|\/phone(?:\s|$)|на (?:мо[её]м )?телефоне\s*[:—-]|on (?:my |the )?phone\s*[:—-])/iu.test(text)) return true;
  if (browserIntent.test(text)) return false;
  const command = stripPolite(text);
  const contextual = command.match(leadingAppAction);
  if (contextual && (namedApp.test(contextual[1].replace(/^[«"]/u,"")) ||
    /^(?:установленном )?приложении\s+/iu.test(contextual[1]))) return true;
  const verb = /^(?:открой(?:те)?|открыть|запусти(?:те)?|запустить|зайди|зайти|перейди|перейти|посмотри|посмотреть|проверь|проверить|проанализируй|проанализировать|прочитай|прочитать|покажи|показать|найди|найти|нажми|нажать|введи|ввести|прокрути|прокрутить|напиши|написать|open|launch|check|inspect|read|find|tap|type|scroll|show|go to)\s+/iu;
  if (!verb.test(command)) return false;
  const rest = command.replace(verb, "").replace(/^(?:мне |там |пожалуйста,? |для меня |my |the )+/iu, "");
  if (/(?:^|\s)(?:на (?:мо[её]м )?телефоне|в приложении|в установленном приложении|экран (?:моего )?телефона|журнал звонков|последни[ейх]+ звон[а-я]+|on (?:my |the )?phone|in the app|phone screen|call log)(?:$|[\s,.!?])/iu.test(rest)) return true;
  if (/^(?:открой(?:те)?|открыть|запусти(?:те)?|запустить|зайди|зайти|перейди|перейти|open|launch|go to)\s/iu.test(command) &&
    /^(?:(?:в )?(?:установленное )?приложение(?:\s|$)|(?:installed )?app(?:\s|$)|сообщения$|messages$)/iu.test(rest)) return true;
  return rest.split(/\s+(?:в|in|inside|on)\s+/iu).some(part =>
    namedApp.test(part.replace(/^(?:в |in |on |the |«|")+/iu, "")));
}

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
