import { CAST_LIMITS, isCastText, castProposalSchema, type CastPersona, type CastProposal } from "./cast-contract";

export type CastIntent = "explicit" | "suggestion" | null;
const NO_CAST = /(?:\b(?:do not|don['’]t|never|stop|disable|cancel)\b[\s\S]{0,80}\bcast\b|(?:^|\s)(?:не|отмени|отключи|выключи|останови)\s+(?:(?:надо|нужно|хочу|пожалуйста)\s+)?(?:включ\p{L}*|запуск\p{L}*|запуст\p{L}*|созда\p{L}*|использ\p{L}*|никако\p{L}*|режим|cast|каст).{0,70}(?:cast|каст|группов|персонаж)|\bwithout\s+cast\b|(?:^|\s)без\s+(?:режима\s+)?(?:cast|каст\p{L}*)\b)/iu;
const INFO = /^(?:что\s+(?:такое|значит)|как\s+(?:работает|использовать|включить|запустить|создать|настроить)|расскажи\s+(?:о|про)|объясни\s+(?:что|как)|(?:what|how)\s+(?:is|are|does|do|to|can)|explain\s+(?:what|how))/iu;
const CAST_WORD = /(?:^|[^\p{L}\p{N}_])(?:cast|каст)(?![\p{L}\p{N}_])/iu;
const TECHNICAL = /\b(?:typecast|type cast|cast function|sql|typescript|javascript|python|java|cpp|c\+\+|casting director|screen mirroring|chromecast|movie cast|film cast|cast iron)\b|(?:приведени\p{L}*|преобразовани\p{L}*)\s+тип\p{L}*|кастинг|актёрск\p{L}*\s+состав/iu;
const EXPLICIT_START = /^(?:(?:пожалуйста[,\s]+|давай\s+|можешь(?:\s+ли)?(?:\s+ты)?\s+|я хочу\s+|можно\s+|please[,\s]+|can you\s+|could you\s+|let['’]s\s+|i want to\s+))*(?:включ\p{L}*|запуст\p{L}*|запуск\p{L}*|начн\p{L}*|нача\p{L}*|начни|активиру\p{L}*|созда\p{L}*|сдела\p{L}*|откро\p{L}*|устро\p{L}*|организу\p{L}*|собер\p{L}*|использу\p{L}*|turn on\b|enable\b|start\b|launch\b|activate\b|create\b|make\b|open\b|use\b|set up\b)/iu;
const GROUP_REQUEST = /(?:группов\p{L}*\s+(?:чат|диалог|разговор|бесед|обсужден)\p{L}*|(?:group|multi[- ]person(?:a)?)\s+(?:chat|dialogue|conversation|discussion)|(?:чат|диалог|бесед)\p{L}*\s+(?:с\s+)?(?:несколькими|двумя|тремя|четырьмя)\s+(?:ии[- ]?)?персонаж\p{L}*|(?:несколько|два|две|три|четыре)\s+(?:ии[- ]?)?персонаж\p{L}*|(?:multiple|several|two|three|four)\s+(?:ai\s+)?(?:personas|characters|agents))/iu;
const PERSPECTIVES = /(?:с\s+разных\s+(?:точек\s+зрения|сторон|позиций|ракурсов)|разн\p{L}*\s+точ\p{L}*\s+зрения|нескольк\p{L}*\s+(?:разных\s+)?(?:мнений|позиций|точек\s+зрения|перспектив)|разн\p{L}*\s+мнен\p{L}*\s+(?:эксперт|специалист)\p{L}*|спор\p{L}*\s+(?:между\s+)?(?:несколькими|двумя|тремя)\s+(?:эксперт|персонаж)\p{L}*|\b(?:different|multiple|several)\s+(?:perspectives|viewpoints|opinions)\b|\bdebate\s+between\b|(?:ролеплей|ролев\p{L}*\s+игр\p{L}*|roleplay|role-play)\s+(?:с\s+|with\s+)(?:несколькими|двумя|тремя|multiple|several|two|three))/iu;

/** Input is strictly the latest human instruction, not history or uploads. */
export function castIntent(input: unknown): CastIntent {
  if (typeof input !== "string" || !input.trim()) return null;
  const text = input.trim().slice(0, CAST_LIMITS.topic);
  if (/^["'«“`]/u.test(text) || (CAST_WORD.test(text)&&INFO.test(text)) || NO_CAST.test(text) ||
      /^(?:не\s|не\s+надо|не\s+нужно|не\s+хочу|отмена|cancel\b|don't\b|do not\b|переведи\s|цитата\s|проанализируй текст\s*:|translate\s|quote\s|analy[sz]e this text\s*:)/iu.test(text)) return null;
  const modeCommand=/^(?:(?:пожалуйста[,\s]+|давай\s+|можешь(?:\s+ли)?(?:\s+ты)?\s+|я хочу\s+|можно\s+|please[,\s]+|can you\s+|could you\s+|let['’]s\s+|i want to\s+))*(?:включ\p{L}*|активиру\p{L}*|запуст\p{L}*|начн\p{L}*|начни|созда\p{L}*|сдела\p{L}*|откро\p{L}*|использу\p{L}*|попробу\p{L}*|enable|activate|turn on|launch|start|create|make|open|use|switch to)\s+(?:(?:пожалуйста|мне|нам|для меня|режим|инструмент|please|me|an?|the|mode|tool)[,\s]+)*(?:cast|каст)(?![\p{L}\p{N}_])/iu;
  if (TECHNICAL.test(text) && !modeCommand.test(text)) return null;
  const groupAsArtifact=/(?:приложени\p{L}*|сайт\p{L}*|функци\p{L}*|дизайн\p{L}*|стать\p{L}*|код|программ\p{L}*|\b(?:app|website|function|design|article|code|program)\b)\s+(?:для|о|про|с|for|about|with)/iu;
  if (/^\/(?:cast|каст)(?:[\s:,.!?]|$)/iu.test(text) || /^(?:(?:давай|let['’]s)\s+)?(?:cast|каст)[\s.!?]*$/iu.test(text) ||
      modeCommand.test(text) || (EXPLICIT_START.test(text) && GROUP_REQUEST.test(text) && !groupAsArtifact.test(text))) return "explicit";
  // Pure, high-confidence multi-perspective/roleplay requests may get an
  // optional editable offer. Ordinary model generation still happens once.
  return PERSPECTIVES.test(text) ? "suggestion" : null;
}

function defaultPersonas(ru: boolean, roleplay: boolean): CastPersona[] {
  return (roleplay ? (ru ? [
    ["Персонаж 1", "Самостоятельный персонаж с собственной целью и манерой речи; реагирует на происходящее, не говорит за пользователя."],
    ["Персонаж 2", "Другой самостоятельный персонаж со своими мотивами; развивает сцену и отвечает собеседникам, не говорит за пользователя."],
  ] : [
    ["Character 1", "An independent character with their own goal and voice; reacts to the scene and never speaks for the user."],
    ["Character 2", "A different independent character with their own motives; advances the scene and responds without speaking for the user."],
  ]) : (ru ? [
    ["Инициатор", "Предлагает творческие варианты и замечает возможности."],
    ["Критик", "Проверяет допущения, возражает и оценивает риски."],
    ["Практик", "Оценивает выполнимость и предлагает конкретные следующие шаги."],
  ] : [
    ["Explorer", "Offers creative options and notices opportunities."],
    ["Critic", "Questions assumptions, raises objections and considers risks."],
    ["Pragmatist", "Evaluates feasibility and suggests concrete next steps."],
  ])).map(([name, role], i) => ({ id: `p${i+1}`, name, role }));
}
function namedPersonas(topic: string, ru: boolean): CastPersona[] | null {
  // Preserve a clearly enumerated roster instead of guessing character
  // identities from arbitrary text. The user can edit every description.
  const match = /(?:группов\p{L}*\s+(?:чат|диалог|разговор|бесед)\p{L}*\s+с\s+|персонаж\p{L}*\s*:\s*|(?:group\s+(?:chat|dialogue|conversation)\s+with\s+|(?:characters|personas)\s*:\s*))([^\n.!?]{3,260})/iu.exec(topic);
  if (!match) return null;
  const raw = match[1].split(/\s*(?:,|;|\s+и\s+|\s+and\s+)\s*/iu).map(v => v.trim()).filter(Boolean);
  if (raw.length < CAST_LIMITS.minPersonas || raw.length > CAST_LIMITS.maxPersonas ||
      new Set(raw.map(x=>x.toLocaleLowerCase())).size !== raw.length || raw.some(v => !isCastText(v, CAST_LIMITS.name, true) || !/^[\p{L}\p{N}][\p{L}\p{N}\s_'’()-]*$/u.test(v))) return null;
  return raw.map((name,i)=>({id:`p${i+1}`,name,role:ru?`Самостоятельная роль «${name}». Реагирует с собственной точки зрения; не говорит за других.`:`Independent role “${name}”. Responds from their own perspective; never speaks for others.`}));
}
export function createCastProposal(input: string, intent: Exclude<CastIntent, null>): CastProposal | null {
  const trimmed = input.trim().slice(0, CAST_LIMITS.topic);
  if (!isCastText(trimmed, CAST_LIMITS.topic)) return null;
  const ru = /[а-яё]/iu.test(trimmed);
  const roleplay = /(?:ролеплей|ролев\p{L}*\s+игр|roleplay|role-play|группов\p{L}*\s+(?:чат|диалог|бесед)\p{L}*|group\s+(?:chat|dialogue)|персонаж|characters)/iu.test(trimmed);
  const proposal = { version: 1 as const, topic: trimmed, personas: namedPersonas(trimmed,ru) || defaultPersonas(ru,roleplay), suggested: intent === "suggestion" };
  const checked = castProposalSchema.safeParse(proposal);
  return checked.success ? checked.data : null;
}
