// Cost/latency optimization only, never a tool authorization decision. Native
// calls are always handled by the normal dispatcher. This narrow positive gate
// is used only after a complete text answer on an otherwise ordinary Low turn.
// Ambiguous, compound, contextual and quantity/operation requests keep recovery.
export function isStandaloneExplanation(text: string): boolean {
  if (text.length > 240) return false;
  const s = text.trim().toLowerCase().replace(/[.!?]+$/u, "").trim();
  if (/^(?:привет|здравствуй(?:те)?|доброе утро|добрый (?:день|вечер)|спасибо(?: большое)?|hello|hi|good (?:morning|evening)|thanks|thank you)$/u.test(s)) return true;
  const q = s.replace(/^(?:пожалуйста,?\s+|please\s+)/u, "");
  const intro = /^(?:(?:объясни(?:те)?|расскажи(?:те)?)(?:\s+(?:мне|простыми словами|кратко|вкратце)){0,2},?\s+|что такое\s+|что (?:значит|означает)\s+|чем (?:различаются|отличаются)\s+|в ч[её]м разница между\s+|what (?:is|are)\s+|what['’]s\s+|explain(?: to me)?\s+|define\s+|why (?:is|are|do|does)\s+)/u;
  if (!intro.test(q)) return false;
  const subject = q.replace(intro, "");
  // One self-contained question. A quote, URL, punctuation within the subject,
  // unit expression, number, instruction sequence or reference to user state
  // is deliberately not treated as an ordinary explanation by this shortcut.
  if (!/^[\p{L}]+(?:[ -][\p{L}]+){0,23}$/u.test(subject)) return false;
  if (/(?:^| )(?:and|then|also|using|use|via|please|in|to|per|my|our|this|that|these|those|there|today|now|current|latest|сколько|в|во|на|из|через|используя|используй|сегодня|теперь|сейчас|здесь|там|мо[еёийя]|наш[аи]?|эту|этот|потом|также|и)(?: |$)/u.test(subject)) return false;
  if (/(?:конверт|перев[ео]д|единиц|оптимиз|штраф|дедлайн|порядок работ|субагент|подагент|агент[уа]|делег|преобразуй|пересчит|рассчитай|вычисли|convert|units?\b|schedul|optimi[sz]|deadline|jobs?\b|penalt|dependenc|duration|tardiness|работ[уы]|очер[её]дност|зависимост|длительност|sub.?agent|delegat|calculate|how many|how much)/u.test(subject)) return false;
  return true;
}
