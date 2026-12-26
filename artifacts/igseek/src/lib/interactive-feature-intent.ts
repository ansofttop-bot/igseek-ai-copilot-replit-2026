export type InteractiveFeature = 'quiz' | 'editor' | 'audit' | 'microtool';
/** The prompt, not any uploaded document or older message, decides the action. */
export function interactiveFeatureIntent(value:string): InteractiveFeature|null {
  if(typeof value !== 'string'||!value.trim()) return null;
  const head = value.trim().split(/(?:\n|<!--IGFILE:|\[📎|\[file:)/iu,1)[0].slice(0,600);
  if (/^["'«“`]|^(?:не\s|не надо|не нужно|do not\b|don't\b|what is\b|как работает|что такое|расскажи о|объясни что такое)/iu.test(head))return null;
  const q=head.toLowerCase().replace(/\s+/gu,' ').trim();
  const command = /^(?:(?:пожалуйста[, ]+|можешь(?: ли ты)?\s+|можете\s+|давай\s+|мне\s+|я хочу\s+|please[, ]+|can you\s+|could you\s+|i (?:want|need)(?: you to| to)\s+))*(?:созда|сдела|состав|собер|подготов|сгенер|проверь|оцени|проанализируй|разбер|оформи|отредактируй|исправь|проведи|запусти|начни|дай|устро|спроси|потренируй|нуж|хочу|create\b|make\b|build\b|generate\b|prepare\b|edit\b|format\b|review\b|audit\b|analy[sz]e\b|check\b|test me\b|quiz me\b|start\b|run\b|i (?:want|need)\b|need\b|give me\b)/iu;
  if(!command.test(q))return null;
  // Technical tests and requests for source code belong to ordinary coding tools.
  const technical=/\b(?:unit tests?|integration tests?|pytest|jest|vitest|benchmark|test suite|api|python|javascript|typescript|react|html|sql)\b|(?:юнит.?тест|интеграционн\p{L}* тест|тест\p{L}* (?:апи|сайт|код|программ|бэкенд)|\bкод\b|кодом|на питон|на языке программ)/iu;
  const hits:InteractiveFeature[]=[];
  if(!technical.test(q)&&/\b(?:quiz|flashcards?|test me|practice test|adaptive test|test on|test about|test from)\b|(?:тест|викторин|блиц|вопрос)\p{L}*(?:\s|[,:.!?]|$)|(?:опроси|потренируй).{0,80}(?:по|тему)|карт\p{L}* пробел/iu.test(q)&&!/медицинск\p{L}* тест|тест\p{L}* на (?:беременност|вич|ковид|наркотик)|diagnostic test|pregnancy test/iu.test(q))hits.push('quiz');
  if (/(?:оформ|редактир|отредактир|проверь|исправь|привед|ГОСТ|format|edit|revise|proofread)/iu.test(q)&&/(?:реферат|курсов|диплом|черновик|документ|проектн\p{L}* работ|научн\p{L}* работ|титульн|список литературы|ГОСТ|essay\b|thesis\b|coursework\b|research paper|draft|bibliography)/iu.test(q))hits.push('editor');
  if (/(?:аудит|проверь|разбер|проанализируй|оцени|проведи|review|audit|analy[sz]e|check)/iu.test(q)&&/(?:договор|контракт|тендер|смет|техническ\p{L}* задан|\bтз\b|contract\b|tender\b|estimate\b|statement of work)/iu.test(q))hits.push('audit');
  if (!technical.test(q)&&!/жив(?:ая|ую|ой) формул|live formula/iu.test(q)&&/(?:калькулятор|микроинструмент|микро.?виджет|интерактивн\p{L}* (?:виджет|форм|инструмент)|мини.?виджет|\bcalculator\b|\bmicrotool\b|\bwidget\b|\binteractive form\b)/iu.test(q))hits.push('microtool');
  return hits.length===1?hits[0]:null;
}
export function isInteractiveFeatureLanguage(language:string):boolean {
  return ['igseek_quiz','igseek_document','igseek_audit','igseek_microtool'].includes(language);
}
