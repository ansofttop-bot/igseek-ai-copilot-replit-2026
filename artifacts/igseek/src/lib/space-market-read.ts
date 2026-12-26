import type { SpaceKind } from "./space-contract.ts";

export type MarketCurrency = "RUB" | "EUR" | "USD";
export type MarketOffer = {
  priceMinor: number;
  currency?: MarketCurrency;
  buyerLimit: number;
  copyLimit: number;
  terms: string;
};
export type MarketHistory = {
  terms?: string;
  transfer?: {
    acquiredAt: string;
    quantity: number;
    priceMinor: number;
    currency: MarketCurrency | null;
  };
  id: string;
  title: string;
  authorName: string;
  createdAt: string;
  priceMinor: number;
  currency: MarketCurrency | null;
};
export type MarketOrigin = {
  rootId: string;
  rootTitle: string;
  rootAuthor: string;
  rootCreatedAt: string;
  rootPriceMinor: number;
  rootCurrency: MarketCurrency | null;
  history: MarketHistory[];
};
export type MarketView = MarketOrigin & {
  priceMinor: number;
  currency: MarketCurrency | null;
  buyerLimit: number;
  copyLimit: number;
  terms: string;
  buyers: number;
  sold: number;
  remaining: number;
  soldOut: boolean;
  checkoutAvailable: boolean;
  sourceId: string | null;
};
export type MarketSimilarity = MarketOrigin & {
  id: string;
  title: string;
  reasons: string[];
};
export type MarketCopy = {
  id: string;
  postId: string;
  title: string;
  kind: SpaceKind;
  authorName: string;
  acquiredAt: string;
  priceMinor: number;
  quantity: number;
  remainingQuantity: number;
  offer: MarketView;
};

const fail = (): never => {
  throw new Error("Invalid Space response");
};
const record = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : fail();
const str = (v: unknown, max: number): string =>
  typeof v === "string" && v.length <= max ? v : fail();
const id = (v: unknown): string =>
  typeof v === "string" && /^[a-z0-9-]{1,100}$/i.test(v) ? v : fail();
const date = (v: unknown): string =>
  typeof v === "string" && v.length < 50 && Number.isFinite(Date.parse(v))
    ? v
    : fail();
const num = (v: unknown): number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : fail();
const curr = (v: unknown): MarketCurrency | null =>
  v == null ? null : v === "RUB" || v === "USD" || v === "EUR" ? v : fail();
const list = <T>(v: unknown, max: number, parse: (x: unknown) => T): T[] =>
  Array.isArray(v) && v.length <= max ? v.map(parse) : fail();
function origin(v: Record<string, unknown>): MarketOrigin {
  return {
    rootId: id(v.rootId),
    rootTitle: str(v.rootTitle, 120),
    rootAuthor: str(v.rootAuthor, 48),
    rootCreatedAt: date(v.rootCreatedAt),
    rootPriceMinor: num(v.rootPriceMinor),
    rootCurrency: curr(v.rootCurrency),
    history: list(v.history, 128, (item) => {
      const h = record(item),
        tr = h.transfer == null ? null : record(h.transfer);
      return {
        ...(h.terms == null ? {} : { terms: str(h.terms, 600) }),
        ...(tr
          ? {
              transfer: {
                acquiredAt: date(tr.acquiredAt),
                quantity: num(tr.quantity),
                priceMinor: num(tr.priceMinor),
                currency: curr(tr.currency),
              },
            }
          : {}),
        id: id(h.id),
        title: str(h.title, 120),
        authorName: str(h.authorName, 48),
        createdAt: date(h.createdAt),
        priceMinor: num(h.priceMinor),
        currency: curr(h.currency),
      };
    }),
  };
}
export function readOffer(input: unknown): MarketView {
  const v = record(input);
  if (typeof v.soldOut !== "boolean") fail();
  return {
    ...origin(v),
    priceMinor: num(v.priceMinor),
    currency: curr(v.currency),
    buyerLimit: num(v.buyerLimit),
    copyLimit: num(v.copyLimit),
    terms: str(v.terms, 600),
    buyers: num(v.buyers),
    sold: num(v.sold),
    remaining: num(v.remaining),
    soldOut: v.soldOut === true,
    checkoutAvailable: v.checkoutAvailable === true,
    sourceId: v.sourceId == null ? null : id(v.sourceId),
  };
}
export function readSimilarities(input: unknown): MarketSimilarity[] {
  return list(input, 100, (v) => {
    const s = record(v);
    return {
      ...origin(s),
      id: id(s.id),
      title: str(s.title, 120),
      reasons: list(s.reasons, 40, (x) => str(x, 500)),
    };
  });
}
export function readCopy(input: unknown): MarketCopy {
  const v = record(input);
  if (v.kind !== "chat" && v.kind !== "app" && v.kind !== "image") fail();
  return {
    id: id(v.id),
    postId: id(v.postId),
    title: str(v.title, 120),
    kind: v.kind as SpaceKind,
    authorName: str(v.authorName, 48),
    acquiredAt: date(v.acquiredAt),
    priceMinor: num(v.priceMinor),
    quantity: num(v.quantity),
    remainingQuantity: num(v.remainingQuantity),
    offer: readOffer(v.offer),
  };
}
