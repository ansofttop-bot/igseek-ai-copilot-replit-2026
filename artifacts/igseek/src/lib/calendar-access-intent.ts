// This only decides whether to *suggest* signing in after a plain Assistant
// reply. Real calendar_event frames remain authoritative. Prefer no card on
// ambiguity: a production schedule, lesson timetable or printable calendar
// does not require access to a user's Google account.
export function requestsCalendarAccess(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/gu, ' ');
  if (!t || t.length > 4096) return false;
  if (/\b(?:how (?:do|can|to)|explain|without|do not|don't|don’t)\b|(?:^|\s)(?:как (?:мне |можно )?(?:добавить|создать|подключить|пользоваться)|объясни|расскажи|не (?:используй|использовать|добавляй|подключай)|без (?:доступа|календаря))/.test(t)) return false;
  // An explicit appointment action, not the noun «расписание» / schedule.
  if (/(?:^|[\s,;.!?])(?:назначь|перенеси|отмени|запланируй)\s+(?:(?:мою|нашу|следующую)\s+)?встречу(?:\s|$|[,.!?])|\b(?:reschedule|schedule|cancel|book) (?:a |an |my |the |our )?(?:meeting|appointment)\b/.test(t)) return true;
  // Access verbs must actually target the user's schedule/calendar, not just
  // occur next to an unrelated general planning question.
  if (/(?:^|[\s,;.!?])(?:покажи|проверь|открой|прочитай|посмотри)\s+(?:мое расписание|мой календарь)(?:\s|$|[,.!?])|\b(?:show|check|open|read|view) (?:me )?my (?:calendar|schedule)\b/.test(t)) return true;
  if (/что (?:у меня |там )?в моем календаре|\bwhat(?:'s|’s| is) on my calendar\b/.test(t)) return true;
  const explicitCalendar=/(?:\bgoogle (?:calendar\b|календар)|(?:мой|моем|моего) календар|\bmy calendar\b)/.test(t);
  if (!explicitCalendar) return false;
  return /(?:^|[\s,;.!?])(?:открой|покажи|проверь|подключи|добавь|запиши|внеси|удали|запланируй)(?:\s|$)|\b(?:open|show|check|connect|add|put|schedule|remove)\b/.test(t);
}
