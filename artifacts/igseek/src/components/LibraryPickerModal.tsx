import { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { BookOpen, Check, Code2, FileText, Image as ImageIcon, Loader2, Search, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import {
  addFileToUnifiedLibrary,
  fetchUnifiedLibraryItems,
  toBase64DataUrlFromItem,
  type UnifiedLibraryItem,
} from "@/lib/unified-library";

export function LibraryPickerModal({
  open,
  onClose,
  onSelect,
  userId,
  chats,
  projects,
  t = (s: string) => s,
  actionLabel,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (item: UnifiedLibraryItem & { resolvedDataUrl?: string }) => void;
  userId?: string | null;
  chats?: Array<{ id: string; title: string }>;
  projects?: Array<{ id: string; name: string }>;
  t?: (k: string) => string;
  actionLabel?: string;
}) {
  const [items, setItems] = useState<UnifiedLibraryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<"all" | "doc" | "artifact" | "image">("all");
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const reload = async () => {
    setLoading(true);
    try {
      const list = await fetchUnifiedLibraryItems({ userId, chats, projects });
      setItems(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void reload();
    const onUpdated = () => void reload();
    window.addEventListener("igseek:library-updated", onUpdated);
    return () => window.removeEventListener("igseek:library-updated", onUpdated);
  }, [open, userId]);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      const q = query.trim().toLowerCase();
      const matchQ =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.chatTitle.toLowerCase().includes(q) ||
        (item.content && item.content.toLowerCase().includes(q));
      const matchC = category === "all" || item.type === category;
      return matchQ && matchC;
    });
  }, [items, query, category]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const added = await addFileToUnifiedLibrary(file, { taskTitle: t("Library") });
      toast.success(t("Added to Library:"), { description: file.name });
      await reload();
      const resolvedDataUrl = toBase64DataUrlFromItem(added);
      onSelect({ ...added, resolvedDataUrl });
      onClose();
    } catch (err: any) {
      toast.error(err?.message || t("Failed to upload file to Library"));
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="ig-window-backdrop ig-library-backdrop">
          <Dialog.Content
            onOpenAutoFocus={event => {
              event.preventDefault();
              openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
              searchRef.current?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={event => {
              event.preventDefault();
              if (openerRef.current?.isConnected && document.activeElement === document.body)
                openerRef.current.focus({ preventScroll: true });
            }}
            className="ig-window ig-library-picker"
          >
            <header className="ig-window-header">
              <Dialog.Title>{t("Library")}</Dialog.Title>
              <Dialog.Close className="ig-window-close" aria-label={t("Close")}>
                <X size={18} aria-hidden />
              </Dialog.Close>
              <Dialog.Description className="ig-window-description">
                {t("Select a file, report, artifact, or image from your Library")}
              </Dialog.Description>
            </header>
            <div className="ig-library-picker-actions">
              <label>
                <Search size={16} aria-hidden />
                <input
                  type="search"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder={t("Search Library files…")}
                  ref={searchRef}
                  aria-label={t("Search Library files…")}
                />
              </label>
              <input ref={uploadInputRef} type="file" hidden onChange={handleUpload} />
              <Button type="button" variant="outline" aria-label={t("Upload")} title={t("Upload")}
                disabled={uploading} aria-busy={uploading} onClick={() => uploadInputRef.current?.click()}>
                {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
                <span>{t("Upload")}</span>
              </Button>
            </div>
            <div className="ig-library-filters">
              {([
                { id: "all", label: t("All") },
                { id: "doc", label: t("Documents") },
                { id: "artifact", label: t("Code & Data") },
                { id: "image", label: t("Images") },
              ] as const).map(tabItem => (
                <button
                  key={tabItem.id}
                  type="button"
                  aria-pressed={category === tabItem.id}
                  onClick={() => setCategory(tabItem.id)}
                >
                  {tabItem.label}
                </button>
              ))}
            </div>
            <div className="ig-library-results" aria-busy={loading}>
              {loading ? (
                <div role="status" className="ig-library-empty">
                  <Loader2 className="animate-spin" aria-hidden />
                  <span>{t("Loading Library…")}</span>
                </div>
              ) : filtered.length === 0 ? (
                <div role="status" className="ig-library-empty">
                  <BookOpen size={26} aria-hidden />
                  <strong>{t("No files found in Library")}</strong>
                  <p>{t("Upload a file above or create one in Chat, Assistant plans or Engine.")}</p>
                </div>
              ) : (
                filtered.map((item) => {
                  const Icon =
                    item.type === "image" ? ImageIcon : item.type === "artifact" ? Code2 : FileText;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        const resolvedDataUrl = toBase64DataUrlFromItem(item);
                        onSelect({ ...item, resolvedDataUrl });
                        onClose();
                      }}
                      className="ig-library-item"
                    >
                      {item.type === "image" && item.dataUrl ? (
                        <img src={item.dataUrl} alt="" className="ig-library-icon" />
                      ) : (
                        <span className="ig-library-icon"><Icon size={18} aria-hidden /></span>
                      )}
                      <span className="min-w-0">
                        <span className="ig-library-name">
                          <strong dir="auto">{item.name}</strong>
                          <small>{item.source}</small>
                        </span>
                        <span className="ig-library-snippet" dir="auto">{item.snippet || item.chatTitle}</span>
                      </span>
                      <span className="ig-library-select">
                        <Check size={16} aria-hidden />
                        <span>{actionLabel || t("Select")}</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
