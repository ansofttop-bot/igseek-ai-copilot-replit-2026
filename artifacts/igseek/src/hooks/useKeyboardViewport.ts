import { useEffect } from "react";
import { isApkRuntime } from "@/lib/app-runtime";

/** Only adjust our APK shell, and only while a text editor is focused. */
export function useKeyboardViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!isApkRuntime() || !viewport) return;
    const root = document.documentElement;
    const sync = () => {
      const focused = document.activeElement;
      const editing = focused instanceof HTMLElement && (focused.matches("textarea,input:not([type=button]):not([type=checkbox]):not([type=radio]):not([type=submit]),[contenteditable=true]"));
      if (editing && viewport.scale === 1 && window.innerHeight - viewport.height > 100) root.style.setProperty("--ig-keyboard-height", Math.round(viewport.height) + "px");
      else root.style.removeProperty("--ig-keyboard-height");
    };
    viewport.addEventListener("resize", sync);
    document.addEventListener("focusin", sync);
    let focusFrame = 0;
    const afterBlur = () => { cancelAnimationFrame(focusFrame); focusFrame = requestAnimationFrame(sync); };
    document.addEventListener("focusout", afterBlur);
    window.addEventListener("resize", sync);
    sync();
    return () => { viewport.removeEventListener("resize", sync); document.removeEventListener("focusin", sync); document.removeEventListener("focusout", afterBlur); cancelAnimationFrame(focusFrame); window.removeEventListener("resize", sync); root.style.removeProperty("--ig-keyboard-height"); };
  }, []);
}
