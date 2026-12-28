import { useEffect, useState, type RefObject } from "react";

type Menu = "attach" | "plugins";

/** Retain only the visual shell for a closing in-conversation tool picker.
 * The caller renders it inert and removes its ARIA linkage immediately. New
 * chat stays on its own navigation/animation contract. No tool action waits. */
export function useToolPickerExit(menu: Menu | null, root: RefObject<HTMLFormElement | null>) {
  const [retained, setRetained] = useState<Menu | null>(null);
  useEffect(() => {
    const allowed = root.current?.closest('.seek-shell:is([data-page="assistant"],[data-page="chat"]:not([data-new-chat="true"]))')
      && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (menu || !allowed) {
      setRetained(allowed ? menu : null);
      return undefined;
    }
    if (retained) {
      // Fallback when a WebView suppresses animationend (e.g. background tab).
      const timeout = window.setTimeout(() => setRetained(null), 220);
      return () => window.clearTimeout(timeout);
    }
    return undefined;
  }, [menu, retained, root]);
  return { visibleMenu: menu || retained, clearExit: () => { if (!menu) setRetained(null); } };
}
