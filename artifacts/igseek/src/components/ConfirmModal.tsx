import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "./ui/button";
import { useT } from "@/lib/i18n";
import { AlertTriangle, Info, Loader2, Trash2, X } from "lucide-react";

export type ConfirmDialogConfig = {
  title: string;
  description?: string;
  itemLabel?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "warning" | "default";
  onConfirm: () => Promise<void> | void;
};

export function ConfirmModal({
  config,
  onClose,
}: {
  config: ConfirmDialogConfig | null;
  onClose: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Keep the content stable until Radix completes the close transition.
  const [previous, setPrevious] = useState(config);
  const item = config ?? previous;

  const openerRef = useRef<HTMLElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (config) {
      setPrevious(config);
      setBusy(false);
      setFailed(false);
    }
  }, [config]);

  if (typeof document === "undefined") return null;

  const variant = item?.variant ?? "danger";
  const Icon = variant === "danger" ? Trash2 : variant === "warning" ? AlertTriangle : Info;

  const handleConfirm = async () => {
    if (!config || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await config.onConfirm();
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <Dialog.Root
      open={Boolean(config)}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      {item && <Dialog.Portal>
        <Dialog.Overlay className="ig-window-backdrop ig-confirm-backdrop">
          <Dialog.Content
            className="ig-window ig-confirm"
            role="alertdialog"
            aria-modal="true"
            aria-busy={busy}
            data-variant={variant}
            {...(!item.description ? { "aria-describedby": undefined } : {})}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              openerRef.current =
                document.activeElement instanceof HTMLElement
                  ? document.activeElement
                  : null;
              cancelRef.current?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              setPrevious(null);
              // The triggering row disappears when the chat drawer closes.
              if (
                document.activeElement !== document.body ||
                document.querySelector(
                  '[aria-modal="true"][data-state="open"]',
                )
              )
                return;
              const previous = openerRef.current;
              const target =
                previous?.isConnected &&
                previous !== document.body &&
                !previous.closest('[data-state="closed"]')
                  ? previous
                  : document.querySelector<HTMLElement>(
                      ".seek-shell [data-workspace-menu]",
                    );
              target?.focus({ preventScroll: true });
            }}
            onEscapeKeyDown={(event) => {
              if (busy || event.isComposing) event.preventDefault();
            }}
            onInteractOutside={(event) => {
              if (busy) event.preventDefault();
            }}
          >
            <header className="ig-window-header">
              <span className="ig-confirm-icon"><Icon size={19} aria-hidden /></span>
              <Dialog.Title>{item.title}</Dialog.Title>
              <button type="button" className="ig-window-close" disabled={busy}
                onClick={onClose} aria-label={t("Close")}><X size={18} aria-hidden /></button>
            </header>
            <div className="ig-confirm-message">
              {item.itemLabel && <p className="ig-confirm-item" dir="auto">{item.itemLabel}</p>}
              {item.description && <Dialog.Description>{item.description}</Dialog.Description>}
              {failed && <p className="ig-window-error" role="alert">{t("Something went wrong. Please try again.")}</p>}
            </div>
            <footer className="ig-window-actions">
              <Button type="button" ref={cancelRef} variant="outline" disabled={busy} onClick={onClose}>
                {item.cancelLabel || t("Cancel")}
              </Button>
              <Button type="button" variant={variant === "danger" ? "destructive" : "default"}
                disabled={busy} onClick={() => void handleConfirm()}>
                {busy && <Loader2 className="animate-spin" aria-hidden />}
                <span>{item.confirmLabel || t(variant === "danger" ? "Delete" : "OK")}</span>
              </Button>
            </footer>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>}
    </Dialog.Root>
  );
}
