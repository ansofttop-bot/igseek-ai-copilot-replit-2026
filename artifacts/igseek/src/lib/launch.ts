const welcomeKey = "igseek:welcome-draft";

export function saveWelcomeDraft(value: string, storage = window.sessionStorage) {
  if (value.trim()) storage.setItem(welcomeKey, value);
  else storage.removeItem(welcomeKey);
}

export function takeWelcomeDraft(storage = window.sessionStorage) {
  const draft = storage.getItem(welcomeKey);
  if (draft !== null) storage.removeItem(welcomeKey);
  return draft ?? "";
}

// The server issues a future expiry even for lifetime keys. A cached day
// count describes the last sync and must never override the timestamp.
export function validTerm(sub: { expiresAt?: string | null; status?: string }, now = Date.now()) {
  return sub.status !== "expired" && !!sub.expiresAt && Date.parse(sub.expiresAt) > now;
}
