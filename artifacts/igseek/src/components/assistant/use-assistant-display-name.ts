import { useCallback, useSyncExternalStore } from "react";
import { assistantNameKey, DEFAULT_ASSISTANT_NAME, readAssistantName } from "../../lib/assistant-display-name";

const changeEvent = "igseek:assistant-name-changed";
const serverName = () => DEFAULT_ASSISTANT_NAME;

/** Only the local Assistant's nickname. This is display state, never a prompt or account identity. */
export function useAssistantDisplayName(ownerId: string | null) {
  const key = assistantNameKey(ownerId);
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
    try { return readAssistantName(window.localStorage, ownerId); }
    catch { return DEFAULT_ASSISTANT_NAME; }
  }, [ownerId]);
  return useSyncExternalStore(subscribe, read, serverName);
}
export function notifyAssistantDisplayName(ownerId: string | null) {
  window.dispatchEvent(new CustomEvent(changeEvent, {detail: assistantNameKey(ownerId)}));
}
