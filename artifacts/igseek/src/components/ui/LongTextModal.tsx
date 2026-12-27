import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "./button";
import { Check, Copy, Eye, Maximize2, Pencil, RotateCcw, Save, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { AssistantMarkdown } from "../workspace/AssistantMarkdown";

export function stripAttachmentsForLineCount(text: string | undefined | null): string {
  if (!text) return "";
  return text
    .replace(/<!--IGFILE:[\s\S]*?<!--\/IGFILE-->/g, "")
    .replace(/!\[[^\]]*\]\(data:[^)]+\)/g, "")
    .replace(/data:image\/[a-z0-9+.-]+;base64,[A-Za-z0-9+/=]+/gi, "")
    .trim();
}

export function countTextLines(
  text: string | undefined | null,
  charsPerLine = 65
): number {
  const cleaned = stripAttachmentsForLineCount(text);
  if (!cleaned) return 0;
  const rawLines = cleaned.split(/\r?\n/);
  let visualLines = 0;
  for (const line of rawLines) {
    visualLines += Math.max(1, Math.ceil(line.length / charsPerLine));
  }
  return Math.max(rawLines.length, visualLines);
}

export function isLongTextOverLimit(
  text: string | undefined | null,
  maxLines = 5,
  charsPerLine = 65
): boolean {
  return countTextLines(text, charsPerLine) > maxLines;
}

export function LongTextButton({
  onClick,
  linesCount,
  label,
  variant = "default",
  className = "",
}: {
  onClick: () => void;
  linesCount?: number;
  label?: string;
  variant?: "default" | "user-bubble" | "terminal" | "compact";
  className?: string;
}) {
  const t = useT();
  const displayLabel = label ?? t("Full text");
  const styles =
    variant === "user-bubble"
      ? "border-zinc-300 dark:border-white/20 bg-zinc-100 hover:bg-zinc-200 dark:bg-white/10 dark:hover:bg-white/20 text-zinc-800 dark:text-zinc-100"
      : variant === "terminal"
      ? "border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
      : "border-zinc-200 dark:border-white/15 bg-white/90 hover:bg-zinc-100 dark:bg-white/5 dark:hover:bg-white/10 text-zinc-700 dark:text-zinc-200";

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-haspopup="dialog"
      className={`ig-read-more inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${styles} ${className}`}
      title={displayLabel}
    >
      <Maximize2 className="h-3 w-3 shrink-0" />
      <span>{displayLabel}</span>
      {typeof linesCount === "number" && linesCount > 0 && (
        <span className="opacity-65 font-mono text-[10px]">({linesCount} {t("lines")})</span>
      )}
    </button>
  );
}

type LongTextProps = {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  initialText: string;
  onClose: () => void;
  onSave?: (nextText: string) => void;
  onSaveAndRegenerate?: (nextText: string) => void;
  readOnly?: boolean;
  monospace?: boolean;
};

export function LongTextModal(props: LongTextProps) {
  // Each message has a reader. Allocate the editor and count lines only
  // inside the visible portal, including its short closing transition.
  return (
    <Dialog.Root open={props.isOpen} onOpenChange={open => { if (!open) props.onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="ig-window-backdrop">
          <TextWindow {...props} />
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TextWindow({
  title, subtitle, initialText, onClose, onSave, onSaveAndRegenerate, readOnly, monospace,
}: LongTextProps) {
  const t = useT();
  const opener = useRef<HTMLElement | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(initialText);
  const [editing, setEditing] = useState(!readOnly);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  useEffect(() => { setDraft(initialText); }, [initialText]);
  useEffect(() => {
    if (copyState === "idle") return;
    const timeout = window.setTimeout(() => setCopyState("idle"), 2000);
    return () => window.clearTimeout(timeout);
  }, [copyState]);

  const save = () => {
    if (!onSave || readOnly) return;
    onSave(draft);
    onClose();
  };
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  };

  const formattedReply = readOnly && !monospace;
  const lines = draft ? draft.split(/\r?\n/).length : 0;
  const copyLabel = copyState === "copied" ? t("Copied") : t("Copy");
  return (
    <Dialog.Content className="ig-window ig-reader"
      onOpenAutoFocus={event => {
        event.preventDefault();
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        (editor.current ?? preview.current)?.focus({ preventScroll: true });
      }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (opener.current?.isConnected && document.activeElement === document.body)
          opener.current.focus({ preventScroll: true });
      }}
      onEscapeKeyDown={event => { if (event.isComposing) event.preventDefault(); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.repeat || event.key !== "Enter") return;
        if ((event.metaKey || event.ctrlKey) && !readOnly && onSave) {
          event.preventDefault();
          event.stopPropagation();
          save();
        }
      }}
    >
      <header className="ig-window-header">
        <Dialog.Title>{title}</Dialog.Title>
        <Dialog.Close className="ig-window-close" aria-label={t("Close (Esc)")}>
          <X size={18} aria-hidden />
        </Dialog.Close>
        <Dialog.Description className="ig-reader-stats">
          {subtitle && <span dir="auto">{subtitle}</span>}
          <span>{t("Lines:")} {lines} ({t("vis. ~")}{countTextLines(draft)})</span>
          <span>{t("Chars:")} {draft.length}</span>
        </Dialog.Description>
      </header>

      {!readOnly && (
        <div className="ig-reader-modes" role="group" aria-label={title}>
          <button type="button" onClick={() => setEditing(false)} aria-pressed={!editing}>
            <Eye size={16} aria-hidden />{t("Preview")}
          </button>
          <button type="button" onClick={() => setEditing(true)} aria-pressed={editing}>
            <Pencil size={16} aria-hidden />{t("Edit")}
          </button>
        </div>
      )}

      {editing && !readOnly ? (
        <textarea ref={editor} className="ig-reader-body" data-mono={!!monospace}
          aria-label={title} value={draft} dir="auto" onChange={event => setDraft(event.target.value)}
          placeholder={t("Type or edit text…")} />
      ) : (
        <div ref={preview} tabIndex={0} role="region" aria-label={title}
          className="ig-reader-body" data-mono={!!monospace} data-literal={!formattedReply}>
          {!draft ? <span className="text-muted-foreground">{t("No text")}</span>
            : formattedReply ? <AssistantMarkdown content={draft} /> : draft}
        </div>
      )}

      {copyState === "error" && <p className="ig-window-error" role="alert">{t("Could not copy text")}</p>}
      <footer className="ig-window-actions">
        <div className="ig-reader-utilities">
          <Button type="button" variant="ghost" onClick={() => void handleCopy()} title={copyLabel} aria-label={copyLabel}>
            {copyState === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
            <span>{copyLabel}</span>
          </Button>
          {!readOnly && draft !== initialText && (
            <Button type="button" variant="ghost" title={t("Reset")} aria-label={t("Reset")}
              onClick={() => setDraft(initialText)}>
              <RotateCcw aria-hidden /><span>{t("Reset")}</span>
            </Button>
          )}
          <span className="sr-only" role="status">{copyState === "copied" ? copyLabel : ""}</span>
        </div>
        <Button type="button" variant="outline" onClick={onClose}>{readOnly ? t("Close") : t("Cancel")}</Button>
        {!readOnly && onSaveAndRegenerate && (
          <Button type="button" variant="secondary" disabled={!draft.trim()}
            onClick={() => { onSaveAndRegenerate(draft); onClose(); }}>
            {t("Save & regenerate")}
          </Button>
        )}
        {!readOnly && onSave && (
          <Button type="button" onClick={save}><Save aria-hidden /><span>{t("Save")}</span></Button>
        )}
      </footer>
    </Dialog.Content>
  );
}
