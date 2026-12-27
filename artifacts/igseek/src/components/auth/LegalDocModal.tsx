import { useEffect, useRef, useState } from "react";
import { Loader2, X, ExternalLink, FileText } from "lucide-react";
import { isEmbeddedWebView } from "@/lib/firebase-service";
import { Button } from "../ui/button";
import { useT } from "@/lib/i18n";

export type LegalDocType = "terms" | "privacy" | "ai";

interface LegalDocModalProps {
  docType: LegalDocType | null;
  fallbackTitle: string;
  externalUrl: string;
  onClose: () => void;
}

export function LegalDocModal({
  docType,
  fallbackTitle,
  externalUrl,
  onClose,
}: LegalDocModalProps) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!docType || !dialog.current) return;
    const element = dialog.current;
    const trigger = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [docType]);
  const [loading, setLoading] = useState(false);
  const [title, setTitle] = useState(fallbackTitle);
  const [body, setBody] = useState("");
  const inWebView = isEmbeddedWebView();

  useEffect(() => {
    if (!docType) return;
    let cancelled = false;
    setLoading(true);
    setTitle(fallbackTitle);
    setBody("");

    fetch(`/api/legal?type=${encodeURIComponent(docType)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        if (cancelled) return;
        if (data?.title) setTitle(String(data.title));
        if (data?.body) setBody(String(data.body));
      })
      .catch(() => {
        if (cancelled) return;
        setBody(
          docType === "privacy"
            ? "IGseek уважает конфиденциальность пользователей. Данные аккаунта используются исключительно для работы сервиса и авторизации."
            : "Используя IGseek, вы соглашаетесь соблюдать правила платформы и использовать сервис ответственно.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [docType, fallbackTitle]);

  if (!docType) return null;

  return (
    <dialog
      ref={dialog}
      className="ig-terms-sheet"
      aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) onClose();
      }}
    >
      <div
        className="relative flex max-h-[min(85dvh,var(--ig-window-room))] w-full max-w-lg flex-col overflow-auto text-start"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border ps-5 pe-2 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="h-4 w-4 shrink-0 text-[var(--brand)]" />
            <h3 className="ig-window-title text-base font-semibold">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="ig-window-close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div tabIndex={0} role="region" aria-label={title} aria-busy={loading}
          className="flex-1 min-h-20 overflow-y-auto overscroll-contain px-5 py-4 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:-outline-offset-2">
          {loading ? (
            <div role="status" className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--brand)]" />
              <span>{t("Loading document...")}</span>
            </div>
          ) : (
            body
          )}
        </div>

        <div className="ig-window-actions border-t border-border px-4 py-3">
          {!inWebView && (
            <Button asChild variant="outline">
              <a href={externalUrl} target="_blank" rel="noopener noreferrer">
                <span>{t("Open")}</span>
                <ExternalLink aria-hidden />
              </a>
            </Button>
          )}
          <Button type="button" onClick={onClose}>{t("Close")}</Button>
        </div>
      </div>
    </dialog>
  );
}
