/** Local appearance preference. The brand and ordinary chat stay IGseek. */
export type AssistantAppearance = "classic" | "kitsun";
export const DEFAULT_ASSISTANT_APPEARANCE: AssistantAppearance = "classic";
export const ASSISTANT_APPEARANCE_EVENT = "igseek:assistant-appearance-changed";

export function assistantAppearanceKey(ownerId: string | null) {
  return "igseek:assistant-appearance:v1:" + (ownerId === null ? "guest" : "user:" + encodeURIComponent(ownerId));
}

export function readAssistantAppearance(storage: Pick<Storage,"getItem">, ownerId: string | null): AssistantAppearance {
  try { return storage.getItem(assistantAppearanceKey(ownerId)) === "kitsun" ? "kitsun" : "classic"; }
  catch { return DEFAULT_ASSISTANT_APPEARANCE; }
}

export function writeAssistantAppearance(storage: Pick<Storage,"setItem"|"removeItem">, ownerId: string | null, appearance: AssistantAppearance): boolean {
  try {
    const key=assistantAppearanceKey(ownerId);
    if (appearance === "classic") storage.removeItem(key);
    else if (appearance === "kitsun") storage.setItem(key, appearance);
    else return false;
    return true;
  } catch { return false; }
}

export function defaultAssistantName(appearance: AssistantAppearance): string {
  return appearance === "kitsun" ? "Kitsun" : "IGseek";
}
