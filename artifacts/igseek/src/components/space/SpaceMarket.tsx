import { useEffect, useRef, useState } from "react";
import type {
  MarketCurrency,
  MarketOffer,
  MarketOrigin,
  MarketView,
  SpaceOwnedCopy,
  MarketSimilarity,
  SpacePublicationDraft,
} from "@/lib/space-client";
import { getSpaceCases, isSpaceRasterDataUrl } from "@/lib/space-client";
import type { SpaceSnapshot } from "@/lib/space-contract";

export type Translate = (ru: string, en: string) => string;
export type ImportSpaceChat = (copy: {
  id: string;
  title: string;
  snapshot: Extract<SpaceSnapshot, { kind: "chat" }>;
}) => Promise<void>;
export const marketDefault = (): MarketOffer => ({
  priceMinor: 0,
  buyerLimit: 1,
  copyLimit: 1,
  terms: "",
});
export const money = (
  minor: number,
  currency: MarketCurrency | null | undefined,
  t: Translate,
) =>
  minor === 0
    ? t("Бесплатно", "Free")
    : currency
      ? new Intl.NumberFormat(t("ru", "en"), {
          style: "currency",
          currency,
        }).format(minor / 100)
      : t("Цена не указана", "Price unavailable");
const when = (date: string, t: Translate) =>
  new Intl.DateTimeFormat(t("ru", "en"), { dateStyle: "medium" }).format(
    new Date(date),
  );

export function MarketFields({
  value,
  change,
  t,
  busy,
  resale,
}: {
  value: MarketOffer;
  change: (v: MarketOffer) => void;
  t: Translate;
  busy: boolean;
  resale: boolean;
}) {
  const [paid, setPaid] = useState(value.priceMinor > 0),
    [raw, setRaw] = useState(
      value.priceMinor ? String(value.priceMinor / 100) : "",
    );
  return (
    <fieldset className="ig-market-fields" disabled={busy}>
      <legend>{t("Условия предложения", "Offer terms")}</legend>
      <label className="ig-space-field">
        {t("Доступ", "Access")}
        <select
          value={paid ? "paid" : "free"}
          onChange={(e) => {
            const p = e.target.value === "paid";
            setPaid(p);
            setRaw("");
            change({ ...value, priceMinor: p ? -1 : 0, currency: undefined });
          }}
        >
          <option value="free">{t("Бесплатно", "Free")}</option>
          <option value="paid">{t("Платно", "Paid")}</option>
        </select>
      </label>
      {paid && (
        <>
          <div className="ig-market-pair">
            <label className="ig-space-field">
              {t("Цена", "Price")}
              <input
                type="text"
                inputMode="decimal"
                maxLength={14}
                required
                value={raw}
                onChange={(e) => {
                  const text = e.target.value;
                  setRaw(text);
                  const n = /^\d+(?:[.,]\d{1,2})?$/.test(text)
                    ? Math.round(Number(text.replace(",", ".")) * 100)
                    : 0;
                  change({ ...value, priceMinor: n > 0 ? n : -1 });
                }}
              />
            </label>
            <label className="ig-space-field">
              {t("Валюта", "Currency")}
              <select
                required
                value={value.currency || ""}
                onChange={(e) =>
                  change({
                    ...value,
                    currency: e.target.value as MarketCurrency,
                  })
                }
              >
                <option value="">{t("Выберите", "Choose")}</option>
                {["RUB", "USD", "EUR"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          <p className="ig-space-muted">
            {t(
              "Пока оплата не подключена, купить платную работу нельзя. Списаний и выплат нет.",
              "Paid checkout is not connected. No charges or payouts are made.",
            )}
          </p>
        </>
      )}
      <div className="ig-market-pair">
        {(["buyerLimit", "copyLimit"] as const).map((field, index) => (
          <label className="ig-space-field" key={field}>
            {index === 0
              ? t("Покупателей", "Buyer limit")
              : t("Копий", "Copy limit")}
            <input
              type="number"
              min={1}
              max={10000}
              step={1}
              inputMode="numeric"
              required
              value={value[field] || ""}
              onChange={(e) =>
                change({ ...value, [field]: Number(e.target.value) })
              }
            />
          </label>
        ))}
      </div>
      <label className="ig-space-field">
        {t("Условия распространения", "Distribution terms")}
        <textarea
          maxLength={600}
          rows={2}
          placeholder={t(
            "Например, указывайте автора при публикации",
            "For example, credit the author when sharing",
          )}
          value={value.terms}
          onChange={(e) => change({ ...value, terms: e.target.value })}
        />
      </label>
      {resale && (
        <p className="ig-space-muted">
          {t(
            "Перепродажа передаёт право распространения, а не создаёт новые права. Исходная работа и её история останутся указаны.",
            "Resale transfers distribution rights rather than multiplying copies. The original and its history stay credited.",
          )}
        </p>
      )}
    </fieldset>
  );
}

export function MarketOriginBlock({
  origin,
  t,
  inheritedCurrency,
}: {
  origin: MarketOrigin;
  t: Translate;
  inheritedCurrency?: MarketCurrency | null;
}) {
  return (
    <details className="ig-market-origin">
      <summary>
        {t("Автор и история проекта", "Author and project history")}
      </summary>
      <div>
        <strong>{origin.rootTitle}</strong>
        <p>
          {origin.rootAuthor} · {when(origin.rootCreatedAt, t)} ·{" "}
          {money(origin.rootPriceMinor, origin.rootCurrency, t)}
        </p>
        <p>
          {t("Передач в истории: ", "Transfers on record: ")}
          {origin.history.filter((h) => h.transfer).length}
        </p>
        <ol>
          {origin.history.map((h, i) => (
            <li key={i + "-" + h.id}>
              <strong>{h.title}</strong>
              <span>
                {h.authorName} · {when(h.createdAt, t)} ·{" "}
                {money(h.priceMinor, h.currency || inheritedCurrency, t)}
              </span>
              {h.terms && (
                <span>
                  {t("Условия: ", "Terms: ")}
                  {h.terms}
                </span>
              )}
              {h.transfer && (
                <span>
                  {t("Получено копий: ", "Copies acquired: ")}
                  {h.transfer.quantity} · {when(h.transfer.acquiredAt, t)} ·{" "}
                  {money(h.transfer.priceMinor, h.transfer.currency, t)}
                </span>
              )}
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}
export function Similarities({
  items,
  t,
}: {
  items?: MarketSimilarity[];
  t: Translate;
}) {
  if (!items?.length) return null;
  return (
    <aside
      className="ig-market-warning"
      aria-label={t("Возможное сходство", "Possible similarity")}
    >
      <strong>{t("Есть похожие работы", "Similar projects found")}</strong>
      <p>
        {t(
          "Это повод для проверки, а не доказательство копирования. Вы можете обратиться к модератору.",
          "This calls for a closer look. It does not establish copying. You can ask a human moderator to review it.",
        )}
      </p>
      {items.map((s) => (
        <div key={s.id}>
          <strong>{s.title}</strong>
          <MarketOriginBlock origin={s} t={t} />
        </div>
      ))}
    </aside>
  );
}
export function OfferInfo({ offer, t }: { offer: MarketView; t: Translate }) {
  return (
    <div className="ig-market-offer">
      <div className="ig-market-price">
        <strong>{money(offer.priceMinor, offer.currency, t)}</strong>
        <span>
          {offer.soldOut
            ? t("Раскуплено", "Sold out")
            : `${t("Копий осталось", "Copies left")}: ${offer.remaining}`}
        </span>
      </div>
      <p>
        {t("Покупателей", "Buyers")}: {offer.buyers}/{offer.buyerLimit} ·{" "}
        {t("Копий", "Copies")}: {offer.sold}/{offer.copyLimit}
      </p>
      {offer.terms && (
        <p>
          <b>{t("Условия: ", "Terms: ")}</b>
          {offer.terms}
        </p>
      )}
      {offer.priceMinor > 0 && (
        <p>
          {t(
            "Оплата пока недоступна. Деньги не списываются.",
            "Paid checkout is not available. No money will be charged.",
          )}
        </p>
      )}
      <MarketOriginBlock
        origin={offer}
        t={t}
        inheritedCurrency={offer.currency}
      />
    </div>
  );
}

export function PrivateCopyEditor({
  copy,
  t,
  busy,
  onSave,
  onCancel,
}: {
  copy: SpaceOwnedCopy;
  t: Translate;
  busy: boolean;
  onSave: (title: string, s: SpaceSnapshot) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(copy.title),
    [snapshot, setSnapshot] = useState<SpaceSnapshot>(copy.snapshot),
    [imageError, setImageError] = useState(false);
  const pending = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return (
    <form
      className="ig-space-draft"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && !pending.current) onSave(title, snapshot);
      }}
    >
      <label className="ig-space-field">
        {t("Название копии", "Copy title")}
        <input
          required
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      {snapshot.kind === "chat" ? (
        snapshot.messages.map((m, i) => (
          <label className="ig-space-field" key={i}>
            {i + 1}. {m.role === "user" ? t("Пользователь", "User") : "IGseek"}
            <textarea
              required
              maxLength={8000}
              value={m.content}
              onChange={(e) =>
                setSnapshot({
                  ...snapshot,
                  messages: snapshot.messages.map((a, n) =>
                    n === i ? { ...a, content: e.target.value } : a,
                  ),
                })
              }
            />
          </label>
        ))
      ) : snapshot.kind === "app" ? (
        <label className="ig-space-field">
          HTML
          <textarea
            required
            rows={8}
            value={snapshot.html}
            onChange={(e) => setSnapshot({ kind: "app", html: e.target.value })}
          />
        </label>
      ) : (
        <label className="ig-space-field">
          {t("Заменить изображение (до 1 МБ)", "Replace image (up to 1 MB)")}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 1048576) {
                setImageError(true);
                return;
              }
              const reader = new FileReader();
              pending.current = true;
              reader.onloadend = () => {
                pending.current = false;
                if (!mounted.current) return;
                if (
                  typeof reader.result === "string" &&
                  isSpaceRasterDataUrl(reader.result)
                ) {
                  setSnapshot({ kind: "image", dataUrl: reader.result });
                  setImageError(false);
                } else setImageError(true);
              };
              reader.readAsDataURL(f);
            }}
          />
          {imageError && (
            <span role="alert">
              {t(
                "Нужен PNG, JPG или WebP до 1 МБ.",
                "Choose a PNG, JPG or WebP up to 1 MB.",
              )}
            </span>
          )}
        </label>
      )}
      <div className="ig-space-actions">
        <button
          type="submit"
          className="ig-space-button ig-space-button--primary"
          disabled={busy}
        >
          {t("Сохранить копию", "Save copy")}
        </button>
        <button
          type="button"
          className="ig-space-button"
          disabled={busy}
          onClick={onCancel}
        >
          {t("Отмена", "Cancel")}
        </button>
      </div>
    </form>
  );
}
export function copyToDraft(copy: SpaceOwnedCopy): SpacePublicationDraft {
  const count = Math.max(
    1,
    Math.min(copy.remainingQuantity, copy.offer.copyLimit),
  );
  return {
    title: copy.title,
    snapshot: copy.snapshot,
    sourceCopyId: copy.id,
    offer: {
      priceMinor: copy.priceMinor,
      ...(copy.offer.currency ? { currency: copy.offer.currency } : {}),
      buyerLimit: Math.min(count, copy.offer.buyerLimit),
      copyLimit: count,
      terms: copy.offer.terms,
    },
  };
}
export function DownloadCopy({
  copy,
  t,
}: {
  copy: SpaceOwnedCopy;
  t: Translate;
}) {
  const [url, setUrl] = useState("");
  const s = copy.snapshot;
  useEffect(() => {
    if (s.kind === "image") {
      setUrl(isSpaceRasterDataUrl(s.dataUrl) ? s.dataUrl : "");
      return;
    }
    const data =
      s.kind === "chat"
        ? JSON.stringify({ title: copy.title, messages: s.messages }, null, 2)
        : s.html;
    // HTML source is downloaded as plain text, never executed inside the workspace.
    const u = URL.createObjectURL(
      new Blob([data], {
        type:
          s.kind === "chat" ? "application/json" : "text/plain;charset=utf-8",
      }),
    );
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [copy.title, s]);
  const suffix =
    s.kind === "chat"
      ? "json"
      : s.kind === "app"
        ? "html.txt"
        : s.dataUrl.startsWith("data:image/jpeg")
          ? "jpg"
          : s.dataUrl.startsWith("data:image/webp")
            ? "webp"
            : "png";
  return url ? (
    <a className="ig-space-button" href={url} download={"space-copy." + suffix}>
      {t("Скачать копию", "Download copy")}
    </a>
  ) : null;
}
export function ReviewEvidence({
  id,
  token,
  t,
}: {
  id: string;
  token: () => Promise<string | null | undefined>;
  t: Translate;
}) {
  const [cases, setCases] = useState<Awaited<
      ReturnType<typeof getSpaceCases>
    > | null>(null),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    void token()
      .then((v) => getSpaceCases(id, v || "", c.signal))
      .then((v) => {
        if (!c.signal.aborted) setCases(v);
      })
      .catch(() => {
        if (!c.signal.aborted) setFailed(true);
      });
    return () => c.abort();
  }, [id, token]);
  return (
    <details className="ig-market-origin">
      <summary>{t("Материалы для модератора", "Moderator evidence")}</summary>
      <div>
        {failed
          ? t("Материалы не загрузились.", "Evidence could not be loaded.")
          : cases?.length
            ? cases.map((v, i) => (
                <p key={i}>
                  <b>{v.reason}</b> · {when(v.createdAt, t)}
                  <br />
                  {v.evidence}
                </p>
              ))
            : cases
              ? t("Обращений нет.", "No cases.")
              : "…"}
      </div>
    </details>
  );
}
