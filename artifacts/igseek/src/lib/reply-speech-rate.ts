export const replySpeechRates = [0.75, 1, 1.25, 1.5, 2] as const;
type Rate = (typeof replySpeechRates)[number];
const key = "igseek:reply-speech-rate:v1", changed = "igseek:reply-speech-rate-changed";
const allowed = (n: number): n is Rate => replySpeechRates.some(r => r === n);
let sessionRate: Rate | undefined;

export function readReplySpeechRate(): Rate {
  if (typeof window === "undefined") return 1;
  if (sessionRate !== undefined) return sessionRate;
  try { const n = Number(window.localStorage.getItem(key)); return allowed(n) ? n : 1; }
  catch { return 1; }
}
export function setReplySpeechRate(value: number) {
  if (!allowed(value) || typeof window === "undefined") return;
  try { window.localStorage.setItem(key, String(value)); sessionRate = undefined; }
  catch { sessionRate = value; }
  window.dispatchEvent(new Event(changed));
}
export function subscribeReplySpeechRate(notify: () => void) {
  const onStorage = (e: StorageEvent) => { if (e.key === key || e.key === null) notify(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(changed, notify);
  return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(changed, notify); };
}
