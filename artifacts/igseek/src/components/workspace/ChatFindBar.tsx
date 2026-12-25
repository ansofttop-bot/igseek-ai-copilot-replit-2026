import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import type { LangCode } from "../../lib/i18n";
import { foldChatFind, indexChatFeed } from "../../lib/chat-find";
import "./chat-find.css";

const labels = {
  en: ["Find in this chat", "Previous match", "Next match", "Close search", "No matches"],
  ru: ["Найти в этом чате", "Предыдущее совпадение", "Следующее совпадение", "Закрыть поиск", "Совпадений нет"],
  es: ["Buscar en este chat", "Coincidencia anterior", "Siguiente coincidencia", "Cerrar búsqueda", "Sin coincidencias"],
  fr: ["Rechercher dans cette conversation", "Résultat précédent", "Résultat suivant", "Fermer la recherche", "Aucun résultat"],
  ar: ["بحث في هذه الدردشة", "النتيجة السابقة", "النتيجة التالية", "إغلاق البحث", "لا توجد نتائج"],
} as const;
export const chatFindTitle = (lang: LangCode) => labels[lang][0];
export type ChatFindHandle = { open: () => void };
type Props = { lang: LangCode; scope: RefObject<HTMLDivElement | null>; revision: unknown };

export const ChatFindBar = forwardRef<ChatFindHandle, Props>(function ChatFindBar({ lang, scope, revision }, ref) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<ReturnType<typeof indexChatFeed>>([]);
  const [index, setIndex] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [title, prev, next, closeLabel, none] = labels[lang];
  const needle = foldChatFind(query);
  const hits = useMemo(() => needle ? entries.filter(e => e.text.includes(needle)) : [], [entries, needle]);
  const position = Math.min(index, Math.max(hits.length - 1, 0));
  const active = hits[position]?.el;
  useImperativeHandle(ref, () => ({ open() {
    opener.current = scope.current?.closest(".seek-root")?.querySelector<HTMLElement>(".seek-head .seek-actions button[aria-haspopup]") || null;
    setOpen(true);
    field.current?.focus();
  }}), [scope]);

  useLayoutEffect(() => {
    if (open && scope.current) setEntries(indexChatFeed(scope.current));
  }, [open, scope, revision]);
  useLayoutEffect(() => {
    if (!open) return;
    // Radix may restore its trigger after the search input is already mounted.
    // Forward that specific restore once; do not steal subsequent deliberate focus.
    const trigger = opener.current;
    let frame = 0;
    const focusInput = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => field.current?.focus({ preventScroll: true })); };
    const cleanup = () => trigger?.removeEventListener("focus", focusInput);
    trigger?.addEventListener("focus", focusInput, {once:true});
    focusInput();
    const stopForwarding = () => cleanup();
    document.addEventListener("pointerdown", stopForwarding, {capture:true,once:true});
    document.addEventListener("keydown", stopForwarding, {capture:true,once:true});
    return () => {
      cancelAnimationFrame(frame); cleanup();
      document.removeEventListener("pointerdown",stopForwarding,true);
      document.removeEventListener("keydown",stopForwarding,true);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !active?.isConnected) return;
    active.dataset.chatFindSelected = "true";
    const tall = scope.current && active.offsetHeight > scope.current.clientHeight * 0.9;
    active.scrollIntoView({ block: tall ? "start" : "center", inline: "nearest", behavior: "instant" });
    return () => { delete active.dataset.chatFindSelected; };
  }, [open, active, scope]);
  const close = () => {
    setOpen(false); setQuery(""); setEntries([]); setIndex(0);
    if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
  };
  const move = (offset: number) => {
    if (hits.length) setIndex((position + offset + hits.length) % hits.length);
  };
  if (!open) return null;
  return <section role="search" aria-label={title} className="ig-chat-find" onKeyDown={e => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
  }}>
    <div className="ig-chat-find-inner">
      <label className="ig-chat-find-field"><Search size={16} aria-hidden="true" />
        <input ref={field} type="text" aria-label={title} placeholder={title} autoComplete="off" maxLength={1024}
          value={query} onChange={e => { setQuery(e.target.value); setIndex(0); }}
          onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); move(e.shiftKey ? -1 : 1); } }} />
      </label>
      <span className="ig-chat-find-count" role="status" aria-live="polite" aria-atomic="true">
        {needle ? hits.length ? (position + 1) + "/" + hits.length : none : ""}
      </span>
      <button type="button" aria-label={prev} title={prev} disabled={hits.length < 2} onClick={() => move(-1)}><ChevronUp size={18}/></button>
      <button type="button" aria-label={next} title={next} disabled={hits.length < 2} onClick={() => move(1)}><ChevronDown size={18}/></button>
      <button type="button" aria-label={closeLabel} title={closeLabel} onClick={close}><X size={18}/></button>
    </div>
  </section>;
});
