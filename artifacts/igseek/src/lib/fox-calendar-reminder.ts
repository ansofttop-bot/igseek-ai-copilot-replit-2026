/** A calendar document to import, not an instruction to run a task or a scheduled push. */
export type ReminderTime = { ok: true; at: number } | { ok: false; reason: "invalid" | "gap" | "overlap" | "past" };

export function parseReminderTime(value: string, now: number): ReminderTime {
  const match = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(value);
  if (!match) return { ok: false, reason: "invalid" };
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate() || hour > 23 || minute > 59) return { ok: false, reason: "invalid" };
  const local = new Date(year, month - 1, day, hour, minute);
  const sameWallTime = (d: Date) => d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day && d.getHours() === hour && d.getMinutes() === minute;
  if (!sameWallTime(local)) return { ok: false, reason: "gap" };
  // JS chooses the first occurrence of a repeated local time. Do not silently book it.
  const tomorrow = new Date(local);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const repeatedMinutes = tomorrow.getTimezoneOffset() - local.getTimezoneOffset();
  if (repeatedMinutes > 0 && sameWallTime(new Date(+local + repeatedMinutes * 60_000))) return { ok: false, reason: "overlap" };
  if (+local <= now) return { ok: false, reason: "past" };
  return { ok: true, at: +local };
}

function calendarText(value: string) {
  return Array.from(value).slice(0, 200).join("").replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, " ").trim()
    .replace(/\\/g, "\\\\").replace(/[;,]/g, c => "\\" + c);
}

// RFC 5545 limits content lines to 75 octets, including continuation whitespace.
function fold(line: string) {
  const encoder = new TextEncoder();
  const out: string[] = [];
  let part = "", used = 0;
  for (const cp of line) {
    const bytes = encoder.encode(cp).length;
    if (used + bytes > 75) { out.push(part); part = " "; used = 1; }
    part += cp;
    used += bytes;
  }
  out.push(part);
  return out.join("\r\n");
}

function stamp(ms: number) {
  if (!Number.isFinite(ms)) throw new Error("Invalid reminder date");
  const iso = new Date(ms).toISOString();
  if (!/^\d{4}-/.test(iso)) throw new Error("Invalid reminder year");
  return iso.slice(0, 19).replace(/[-:]/g, "") + "Z";
}

export function buildFoxReminder(title: string, at: number, createdAt: number, uid: string) {
  if (at <= createdAt || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(uid)) throw new Error("Invalid reminder");
  const summary = calendarText(title) || "IGseek";
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//IGseek//Task reminder//EN", "BEGIN:VEVENT",
    "UID:" + uid + "@igseek.invalid", "DTSTAMP:" + stamp(createdAt), "DTSTART:" + stamp(at),
    "SUMMARY:" + summary, "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0M", "DESCRIPTION:" + summary,
    "END:VALARM", "END:VEVENT", "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
