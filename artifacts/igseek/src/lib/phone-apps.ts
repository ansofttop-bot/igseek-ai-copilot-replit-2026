// The browser and PWA have no native port. A user agent or ?apk=1 cannot unlock this tool.
export function phoneOnly(en: boolean) {
  return en ? "This option is available only in the IGseek AI Android app."
    : "Эта опция доступна только в Android-приложении IGseek AI.";
}

export const phonePrefix = (en: boolean) => en ? "On my phone: " : "На телефоне: ";

const namedApp = /^(?:телеграм[а-яё]*|telegram|tg|whats\s?app|ва[тц]с?ап[а-яё]*|ютуб[а-яё]*|youtube|тикток[а-яё]*|tik\s?tok|инстаграм[а-яё]*|instagram|вконтакте|вк|vk|spotify|спотифай|discord|дискорд[а-яё]*|signal|звонк[аиов]*|телефон[ае]?|контакт[ыахов]*|галере[яюе]|камер[уае]|калькулятор[ае]?|заметк[иах]*|часы|будильник|dialer|phone|contacts|gallery|camera|calculator|notes|clock|яндекс[ .](?:музык[ауе]|карт[ыах]|такси)|google maps|play market|play store|chrome|хром|вайбер|viber|snapchat|zoom|d[еe][еe]ps[еe][еe]k|чатгпт|chatgpt)(?=$|[\s,.!?»"'])/iu;

// Match explicit device tasks only. Never infer permission from a website, attachment or past turn.
export function phoneIntent(input: string): boolean {
  const text = input.trim();
  if (/^(?:\/phone(?:\s|$)|на (?:мо[её]м )?телефоне\s*[:—-]|on (?:my |the )?phone\s*[:—-])/iu.test(text)) return true;
  if (/(?:https?:\/\/|www\.|в браузере|на сайте|in (?:the )?browser|on the website)/iu.test(text)) return false;
  const command = text.replace(/^(?:(?:пожалуйста|можешь|ассистент|кицун|please|can you)[, ]+)+/iu, "");
  const verb = /^(?:открой(?:те)?|запусти(?:те)?|зайди|перейди|посмотри|проверь|проанализируй|прочитай|покажи|найди|нажми|введи|прокрути|напиши|open|launch|check|inspect|read|find|tap|type|scroll|show|go to)\s+/iu;
  if (!verb.test(command)) return false;
  const rest = command.replace(verb, "").replace(/^(?:мне |там |пожалуйста,? |для меня |my |the )+/iu, "");
  if (/(?:^|\s)(?:на (?:мо[её]м )?телефоне|в приложении|в установленном приложении|экран (?:моего )?телефона|журнал звонков|последни[ейх]+ звон[а-я]+|on (?:my |the )?phone|in the app|phone screen|call log)(?:$|[\s,.!?])/iu.test(rest)) return true;
  if (/^(?:открой(?:те)?|запусти(?:те)?|open|launch)\s/iu.test(command) &&
    /^(?:(?:установленное )?приложение(?:\s|$)|(?:installed )?app(?:\s|$)|сообщения$|messages$)/iu.test(rest)) return true;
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
    value.steps < 0 || value.steps >= 6 || (value.last !== "" && !plain(value.last, 360)) ||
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
    return phoneProposal(JSON.parse(json), screen, goal);
  } catch { return null; }
}
