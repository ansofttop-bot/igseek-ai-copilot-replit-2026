import { useCallback, useSyncExternalStore } from "react";
import { assistantNameKey, DEFAULT_ASSISTANT_NAME, readAssistantName } from "../../lib/assistant-display-name";
import { defaultAssistantName } from "../../lib/assistant-appearance";
import { useAssistantAppearance } from "./use-assistant-appearance";

const changeEvent = "igseek:assistant-name-changed";
const serverName = () => DEFAULT_ASSISTANT_NAME;

/** Only the local Assistant's nickname. This is display state, never a prompt or account identity. */
export function useAssistantDisplayName(ownerId: string | null) {
  const key = assistantNameKey(ownerId);
  const appearance = useAssistantAppearance(ownerId);
  const subscribe = useCallback((update: () => void) => {
    const changedHere = (event: Event) => {
      if ((event as CustomEvent<string>).detail === key) update();
    };
    const changedElsewhere = (event: StorageEvent) => {
      if (event.key === null || event.key === key) update();
    };
    window.addEventListener(changeEvent, changedHere);
    window.addEventListener("storage", changedElsewhere);
    return () => {
      window.removeEventListener(changeEvent, changedHere);
      window.removeEventListener("storage", changedElsewhere);
    };
  }, [key]);
  const read = useCallback(() => {
    try { return readAssistantName(window.localStorage, ownerId, appearance); }
    catch { return defaultAssistantName(appearance); }
  }, [ownerId, appearance]);
  return useSyncExternalStore(subscribe, read, serverName);
}
export function notifyAssistantDisplayName(ownerId: string | null) {
  window.dispatchEvent(new CustomEvent(changeEvent, {detail: assistantNameKey(ownerId)}));
}
