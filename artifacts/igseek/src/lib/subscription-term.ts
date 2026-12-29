// 3650 is the conventional stored term code for ten years. Expiry is calculated
// as a calendar anniversary, not as 3650 fixed days (leap years matter).
export const TEN_YEAR_TERM = 3650;
export const LIFETIME_TERM = 36500;
const DAY_MS = 86400000;

export function addSubscriptionTerm(startMs: number, days: number): number {
  if (days !== TEN_YEAR_TERM) return startMs + days * DAY_MS;
  const start = new Date(startMs);
  const targetYear = start.getUTCFullYear() + 10;
  const month = start.getUTCMonth();
  const day = start.getUTCDate();
  const maxDay = new Date(Date.UTC(targetYear, month + 1, 0)).getUTCDate();
  start.setUTCFullYear(targetYear, month, Math.min(day, maxDay));
  return start.getTime();
}

export function isLifetimeTerm(term: { lastKeyId?: string | null; durationDays?: number | null }): boolean {
  return term.lastKeyId === "pro_lifetime" || (term.durationDays ?? 0) >= LIFETIME_TERM;
}

export function formatSubscriptionTerm(days: number, isRu: boolean): string {
  if (days === TEN_YEAR_TERM) return isRu ? "10 лет" : "10 years";
  return isRu ? `${days} дн.` : `${days} ${days === 1 ? "day" : "days"}`;
}
