export const DEFAULT_ASSISTANT_NAME = "IGseek";
export const ASSISTANT_NAME_MAX = 32;

export function assistantNameKey(ownerId: string | null) {
  return "igseek:assistant-name:v1:" + (ownerId === null ? "guest" : "user:" + encodeURIComponent(ownerId));
}

/** The nickname is plain display text, never an instruction or an account name. */
export function normalizeAssistantName(value: string): string | null {
  const name = value.trim().replace(/\s+/gu, " ");
  // No control characters or bidi overrides. Real RTL and Unicode names are fine.
  if (!name || Array.from(name).length > ASSISTANT_NAME_MAX || /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(name)) return null;
  return name;
}

export function readAssistantName(storage: Pick<Storage,"getItem">, ownerId: string | null): string {
  try {
    return normalizeAssistantName(storage.getItem(assistantNameKey(ownerId)) ?? "") ?? DEFAULT_ASSISTANT_NAME;
  } catch { return DEFAULT_ASSISTANT_NAME; }
}

export function writeAssistantName(storage: Pick<Storage,"setItem"|"removeItem">, ownerId: string | null, raw: string): string | null {
  const name=normalizeAssistantName(raw);
  if (!name) return null;
  try {
    const key=assistantNameKey(ownerId);
    if (name===DEFAULT_ASSISTANT_NAME) storage.removeItem(key);
    else storage.setItem(key,name);
    return name;
  } catch { return null; }
}
