import { useEffect, useRef, useState } from "react";

/** No source or working draft is stored on the parent or in browser storage. */
export function AssistantSlideStudio({ en, admit }: { en: boolean; admit:()=>boolean }) {
  const panel = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    if (!open || !panel.current) return;
    const host = panel.current;
    const source = host.parentElement?.parentElement?.querySelector<HTMLElement>(":scope > [data-deck-source] .prose");
    let active = true;
    let dispose: (() => void) | undefined;
    function close() { setOpen(false); setError(""); button.current?.focus(); }
    const hide = () => { active = false; dispose?.(); dispose = undefined; setOpen(false); setError(""); };
    window.addEventListener("pagehide", hide);
    void import("./deck/deck-view.mjs").then(({ mountDeck }) => {
      if (!active) return;
      if (!source) throw new Error("no-visible-text");
      dispose = mountDeck(host, source, en, close);
    }).catch((e: unknown) => {
      if (!active) return;
      setError(e instanceof RangeError
        ? (en ? "This reply exceeds the 16-slide or text limit. Choose a shorter reply." : "Ответ превышает лимит текста или 16 слайдов. Выберите более короткий ответ.")
        : (en ? "Could not open a slide draft for this reply." : "Не удалось открыть черновик слайдов для этого ответа."));
    });
    return () => { active = false; dispose?.(); window.removeEventListener("pagehide", hide); };
  }, [open, en]);
  return <div className="w-full min-w-0 max-w-xl">
    <button type="button" ref={button} aria-expanded={open}
      className="min-h-9 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground"
      onClick={() => { if(!open && !admit())return; setError(""); setOpen(v => !v); }}>
      {open ? (en ? "Close slide draft" : "Закрыть черновик слайдов") : (en ? "Make slides" : "Собрать слайды")}
      {!open && <small className="ig-minimum-plan ms-1">Pro</small>}
    </button>
    {open && <div ref={panel} />}
    {open && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
