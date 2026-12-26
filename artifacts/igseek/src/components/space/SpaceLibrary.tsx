import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  listSpaceCopies,
  getSpaceCopy,
  saveSpaceCopy,
  type MarketSimilarity,
  type MarketCopy,
  type SpaceOwnedCopy,
  type SpacePublicationDraft,
  type SpaceTokenProvider,
} from "@/lib/space-client";
import {
  DownloadCopy,
  Similarities,
  PrivateCopyEditor,
  copyToDraft,
  money,
  MarketOriginBlock,
  type Translate,
  type ImportSpaceChat,
} from "./SpaceMarket";
import { SnapshotPreview } from "./SpaceSnapshot";
export function SpaceLibrary({
  token,
  t,
  openCopy,
  similarities,
  onOpen,
  onRepublish,
  onImportChat,
  kind,
  refresh,
}: {
  token: SpaceTokenProvider;
  t: Translate;
  openCopy: string | null;
  similarities?: MarketSimilarity[];
  onOpen: (s: string | null) => void;
  onRepublish: (p: SpacePublicationDraft) => void;
  onImportChat?: ImportSpaceChat;
  kind: string;
  refresh: number;
}) {
  const [items, setItems] = useState<MarketCopy[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(false),
    [cursor, setCursor] = useState<string | null>(null),
    [more, setMore] = useState(false),
    [retry, setRetry] = useState(0);
  const [copy, setCopy] = useState<SpaceOwnedCopy | null>(null),
    [edit, setEdit] = useState(false),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(""),
    [detailFailed, setDetailFailed] = useState(false),
    [version, setVersion] = useState(0);
  const mounted = useRef(true),
    lock = useRef(false),
    seq = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const c = new AbortController();
    seq.current++;
    setLoading(true);
    setError(false);
    setMore(false);
    setItems([]);
    setCursor(null);
    void token()
      .then((v) => listSpaceCopies(v || "", c.signal))
      .then((result) => {
        if (!c.signal.aborted) {
          setItems(result.items);
          setCursor(result.nextCursor);
        }
      })
      .catch(() => {
        if (!c.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [token, retry, refresh]);
  async function next() {
    if (!cursor || more) return;
    const gen = seq.current;
    setMore(true);
    try {
      const page = await listSpaceCopies(
        (await token()) || "",
        undefined,
        cursor,
      );
      if (!mounted.current || gen !== seq.current) return;
      setItems((prev) => [
        ...prev,
        ...page.items.filter((v) => !prev.some((p) => p.id === v.id)),
      ]);
      setCursor(page.nextCursor);
    } catch {
      if (mounted.current && gen === seq.current) setError(true);
    } finally {
      if (mounted.current && gen === seq.current) setMore(false);
    }
  }
  useEffect(() => {
    setCopy(null);
    setEdit(false);
    setMsg("");
    setDetailFailed(false);
    if (!openCopy) return;
    const c = new AbortController();
    void token()
      .then((v) => getSpaceCopy(openCopy, v || "", c.signal))
      .then((v) => {
        if (!c.signal.aborted) setCopy(v);
      })
      .catch(() => {
        if (!c.signal.aborted) setDetailFailed(true);
      });
    return () => c.abort();
  }, [openCopy, version, token]);
  const visible = items.filter((c) => kind === "all" || c.kind === kind);
  return (
    <>
      <div className="ig-market-library">
        {loading ? (
          <p role="status">{t("Загружаем копии…", "Loading copies…")}</p>
        ) : error ? (
          <div role="alert">
            {t("Не удалось загрузить копии.", "Could not load copies.")}{" "}
            <button
              type="button"
              className="ig-space-button"
              onClick={() => setRetry((x) => x + 1)}
            >
              {t("Повторить", "Retry")}
            </button>
          </div>
        ) : visible.length ? (
          <div className="ig-space-grid">
            {visible.map((it) => (
              <button
                type="button"
                className="ig-space-card"
                key={it.id}
                data-space-library-copy={it.id}
                onClick={() => onOpen(it.id)}
              >
                <div className="ig-space-card-body">
                  <h3>{it.title}</h3>
                  <span>
                    {it.authorName} ·{" "}
                    {money(it.priceMinor, it.offer.currency, t)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <p role="status">
            {t(
              "Здесь будут ваши независимые копии.",
              "Your independent copies will appear here.",
            )}
          </p>
        )}
        {cursor && !error && (
          <button
            type="button"
            className="ig-space-button"
            onClick={() => void next()}
            disabled={more}
          >
            {t("Показать ещё", "Show more")}
          </button>
        )}
      </div>
      <Dialog
        open={!!openCopy}
        onOpenChange={(v) => {
          if (!v && !busy) onOpen(null);
        }}
      >
        {openCopy && (
          <DialogContent data-space-library-detail className="ig-space-dialog">
            <DialogTitle>
              {copy?.title || t("Моя копия", "My copy")}
            </DialogTitle>
            <DialogDescription>
              {t(
                "Только для вас. Изменения не затрагивают оригинал.",
                "Private to you. Edits do not change the original.",
              )}
            </DialogDescription>
            {detailFailed ? (
              <div role="alert">
                {t("Не удалось открыть копию.", "Could not open this copy.")}{" "}
                <button
                  type="button"
                  className="ig-space-button"
                  onClick={() => setVersion((v) => v + 1)}
                >
                  {t("Повторить", "Retry")}
                </button>
              </div>
            ) : !copy ? (
              <p role="status">{t("Загружаем…", "Loading…")}</p>
            ) : edit ? (
              <PrivateCopyEditor
                copy={copy}
                t={t}
                busy={busy}
                onCancel={() => setEdit(false)}
                onSave={async (title, snapshot) => {
                  if (lock.current) return;
                  lock.current = true;
                  setBusy(true);
                  setMsg("");
                  try {
                    const saved = await saveSpaceCopy(
                      copy.id,
                      title,
                      snapshot,
                      (await token()) || "",
                    );
                    if (!mounted.current) return;
                    setCopy(saved);
                    setItems((prev) =>
                      prev.map((i) =>
                        i.id === copy.id ? { ...i, title: title.trim() } : i,
                      ),
                    );
                    setEdit(false);
                    setMsg(t("Копия сохранена.", "Copy saved."));
                  } catch {
                    if (mounted.current)
                      setMsg(
                        t(
                          "Сохранение не подтверждено. Черновик остался открытым.",
                          "Save was not confirmed. Your draft is still open.",
                        ),
                      );
                  } finally {
                    lock.current = false;
                    if (mounted.current) setBusy(false);
                  }
                }}
              />
            ) : (
              <>
                <Similarities items={similarities} t={t} />
                <MarketOriginBlock origin={copy.offer} t={t} />
                <SnapshotPreview
                  snapshot={copy.snapshot}
                  title={copy.title}
                  t={t}
                />
                <div className="ig-space-actions">
                  <button
                    className="ig-space-button"
                    type="button"
                    onClick={() => {
                      setEdit(true);
                      setMsg("");
                    }}
                    disabled={busy}
                  >
                    {t("Изменить копию", "Edit copy")}
                  </button>
                  {copy.snapshot.kind === "chat" && onImportChat && (
                    <button
                      type="button"
                      className="ig-space-button"
                      disabled={busy}
                      onClick={async () => {
                        if (lock.current || copy.snapshot.kind !== "chat")
                          return;
                        lock.current = true;
                        setBusy(true);
                        setMsg("");
                        try {
                          await onImportChat({
                            id: copy.id,
                            title: copy.title,
                            snapshot: copy.snapshot,
                          });
                          if (mounted.current)
                            setMsg(
                              t(
                                "Копия добавлена в чаты.",
                                "Copy added to chats.",
                              ),
                            );
                        } catch (err) {
                          if (mounted.current)
                            setMsg(
                              err instanceof Error &&
                                err.message === "space_import_deleted"
                                ? t(
                                    "Вы удалили этот чат. Полученная копия осталась в коллекции.",
                                    "You deleted this chat. The acquired copy remains in your library.",
                                  )
                                : t(
                                    "Не удалось подтвердить открытие чата. Повторная попытка не создаст вторую копию.",
                                    "Chat import was not confirmed. Retrying will not create a duplicate.",
                                  ),
                            );
                        } finally {
                          lock.current = false;
                          if (mounted.current) setBusy(false);
                        }
                      }}
                    >
                      {t(
                        "Открыть исходную копию в чате",
                        "Open original copy in chat",
                      )}
                    </button>
                  )}
                  <DownloadCopy copy={copy} t={t} />
                  {copy.remainingQuantity > 0 && (
                    <button
                      type="button"
                      className="ig-space-button"
                      onClick={() => {
                        onOpen(null);
                        onRepublish(copyToDraft(copy));
                      }}
                      disabled={busy}
                    >
                      {t("Опубликовать версию", "Republish a version")}
                    </button>
                  )}
                </div>
              </>
            )}
            {msg && <p role="status">{msg}</p>}
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
