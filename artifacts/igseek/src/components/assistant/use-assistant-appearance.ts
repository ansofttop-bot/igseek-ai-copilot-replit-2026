import { useCallback, useSyncExternalStore } from "react";
import { assistantAppearanceKey, ASSISTANT_APPEARANCE_EVENT, DEFAULT_ASSISTANT_APPEARANCE, readAssistantAppearance, writeAssistantAppearance, type AssistantAppearance } from "../../lib/assistant-appearance";

const serverAppearance = () => DEFAULT_ASSISTANT_APPEARANCE;

export function useAssistantAppearance(ownerId: string | null) {
  const key = assistantAppearanceKey(ownerId);
  const subscribe = useCallback((update: () => void) => {
    const changedHere = (event: Event) => {
      if ((event as CustomEvent<string>).detail === key) update();
    };
    const changedElsewhere = (event: StorageEvent) => {
      if (event.key === null || event.key === key) update();
    };
    window.addEventListener(ASSISTANT_APPEARANCE_EVENT, changedHere);
    window.addEventListener("storage",changedElsewhere);
    return () => {
      window.removeEventListener(ASSISTANT_APPEARANCE_EVENT, changedHere);
      window.removeEventListener("storage",changedElsewhere);
    };
  }, [key]);
  const read = useCallback(() => {
    try { return readAssistantAppearance(window.localStorage,ownerId); }
    catch { return DEFAULT_ASSISTANT_APPEARANCE; }
  },[ownerId]);
  return useSyncExternalStore(subscribe,read,serverAppearance);
}

export function setAssistantAppearance(ownerId: string | null, appearance: AssistantAppearance): boolean {
  try {
    if (!writeAssistantAppearance(window.localStorage,ownerId,appearance)) return false;
    window.dispatchEvent(new CustomEvent(ASSISTANT_APPEARANCE_EVENT,{detail:assistantAppearanceKey(ownerId)}));
    return true;
  } catch { return false; }
}
