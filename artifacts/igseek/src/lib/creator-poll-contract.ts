import { createHmac } from "node:crypto";

export class PollError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export type PollKind = "choice" | "text";
export type PollStatus = "draft" | "published" | "closed";
export type Delivery = "optional" | "required" | "notice";
export type Draft = { delivery?: Delivery; title: string; kind: PollKind; options: string[] };
export type Poll = Draft & {
  id: string;
  status: PollStatus;
  createdAt: string;
  publishedAt: string | null;
  closedAt: string | null;
};
export type Bucket = {
  disposition: "vote" | "skip";
  bucket: number | null;
  count: number;
};
export type Aggregate = {
  voted: number | null;
  skipped: number | null;
  choices:
    { label: string; count: number | null; percent: number | null }[] | null;
  summary: string | null;
  suppressed: boolean;
};
export type PollDetail = Poll & { result: Aggregate | null };
export type PollInput =
  | { id: string; action: "ack" }
  | { id: string; action: "skip" }
  | { id: string; action: "vote"; choice: number }
  | { id: string; action: "vote"; text: string };
export type CreatorPollInput =
  | ({ action: "draft"; requestId?: string } & Draft)
  | ({ action: "edit"; id: string } & Draft)
  | { action: "publish"; id: string; confirmed: true; expected: Draft }
  | { action: "close"; id: string; confirmed: true };
const malformed = () =>
  new PollError(
    400,
    "invalid_poll_arguments",
    "Проверьте параметры голосования.",
  );
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const isPollId = (id: unknown): id is string =>
  typeof id === "string" && uuid.test(id);
function object(v: unknown) {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw malformed();
  return v as Record<string, unknown>;
}
function keys(o: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(o).some((k) => !allowed.includes(k))) throw malformed();
}
const plain = (v: unknown, max: number): string => {
  if (typeof v !== "string") throw malformed();
  const t = v.trim();
  if (
    !t ||
    t.length > max ||
    /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\uD800-\uDFFF]/u.test(t)
  )
    throw malformed();
  return t;
};
// Public-facing prompts never need secret or contact details. This is a
// guardrail, not a guarantee of content moderation; do not treat text as HTML.
const sensitivePrompt =
  /(?:парол|секретн.{0,8}ключ|номер.{0,8}(?:телефон|паспорта|карт)|пин.?код|почтовый адрес|электронн.{0,8}почт|email address|phone number|password|api[ -]?key|secret token|social security|credit card|passport|your address)/iu;
function draft(o: Record<string, unknown>): Draft {
  const title = plain(o.title, 280);
  if (sensitivePrompt.test(title))
    throw new PollError(
      400,
      "sensitive_poll_prompt",
      "Не запрашивайте личные данные, пароли и секреты.",
    );
  const delivery = o.delivery;
  if (delivery !== undefined && delivery !== "optional" && delivery !== "required" && delivery !== "notice") throw malformed();
  if (delivery === "notice" && o.kind !== "text") throw malformed();
  const mode: Pick<Draft, "delivery"> = delivery ? { delivery } : {};
  if (o.kind !== "choice" && o.kind !== "text") throw malformed();
  if (o.kind === "text") {
    if (
      o.options !== undefined &&
      (!Array.isArray(o.options) || o.options.length)
    )
      throw malformed();
    return { ...mode, title, kind: "text", options: [] };
  }
  if (!Array.isArray(o.options) || o.options.length < 2 || o.options.length > 8)
    throw malformed();
  const options = o.options.map((v) => plain(v, 120));
  if (
    new Set(options.map((o) => o.normalize("NFKC").toLowerCase())).size !==
      options.length ||
    options.some((v) => sensitivePrompt.test(v))
  )
    throw malformed();
  return { ...mode, title, kind: "choice", options };
}
export function parseCreatorPoll(v: unknown): CreatorPollInput {
  const o = object(v);
  if (o.action === "draft") {
    keys(o, ["action", "requestId", "title", "kind", "options", "delivery"]);
    if (o.requestId !== undefined && !isPollId(o.requestId)) throw malformed();
    return {
      action: "draft",
      ...(o.requestId ? { requestId: String(o.requestId).toLowerCase() } : {}),
      ...draft(o),
    };
  }
  if (!isPollId(o.id)) throw malformed();
  const id = o.id.toLowerCase();
  if (o.action === "edit") {
    keys(o, ["action", "id", "title", "kind", "options", "delivery"]);
    return { action: "edit", id, ...draft(o) };
  }
  if (o.action === "publish" && o.confirmed === true) {
    keys(o, ["action", "id", "confirmed", "expected"]);
    const expected = object(o.expected);
    keys(expected, ["title", "kind", "options", "delivery"]);
    return {
      action: "publish",
      id,
      confirmed: true,
      expected: draft(expected),
    };
  }
  keys(o, ["action", "id", "confirmed"]);
  if (o.action === "close" && o.confirmed === true)
    return { action: "close", id, confirmed: true };
  if (o.action === "publish" || o.action === "close")
    throw new PollError(
      409,
      "confirmation_required",
      "Нужно явное подтверждение.",
    );
  throw malformed();
}
export function parsePollInput(v: unknown): PollInput {
  const o = object(v);
  if (!isPollId(o.id)) throw malformed();
  const id = o.id.toLowerCase();
  if (o.action === "skip" || o.action === "ack") {
    keys(o, ["id", "action"]);
    return { id, action: o.action };
  }
  if (o.action !== "vote") throw malformed();
  if ("choice" in o) {
    keys(o, ["id", "action", "choice"]);
    if (
      !Number.isInteger(o.choice) ||
      Number(o.choice) < 0 ||
      Number(o.choice) > 7
    )
      throw malformed();
    return { id, action: "vote", choice: Number(o.choice) };
  }
  keys(o, ["id", "action", "text"]);
  return {
    id,
    action: "vote",
    text: plain(
      typeof o.text === "string" ? o.text.replace(/\r?\n|\t/g, " ") : o.text,
      1000,
    ),
  };
}
const topics = [
  {
    label: "Интерфейс и оформление",
    pattern:
      /интерфейс|дизайн|оформлен|кнопк|экран|цвет|тем[ауые]|ui\b|design|theme|layout|interface/iu,
  },
  {
    label: "Скорость и стабильность",
    pattern:
      /скорост|медлен|загруз|сбо[йи]|ошибк|стабил|лаг|speed|slow|load|bug|crash|stable/iu,
  },
  {
    label: "Качество ответов и моделей",
    pattern: /ответ|модел|точност|ии\b|качеств|model|answer|quality|accuracy/iu,
  },
  {
    label: "Инструменты и интеграции",
    pattern:
      /инструмент|функци|браузер|плагин|интеграц|файл|engine|tool|plugin|browser|integration|file/iu,
  },
  {
    label: "Доступ и тарифы",
    pattern:
      /тариф|подписк|цен[ауы]|лимит|доступ|оплат|price|subscription|access|plan|payment/iu,
  },
  { label: "Другое", pattern: /$a/ },
];
// Deliberately retain only a fixed broad topic, never names, URLs, numbers,
// quotations, raw text, provider summaries, or arbitrary new labels.
export function responseBucket(
  kind: PollKind,
  options: string[],
  input: PollInput,
  delivery: Delivery = "optional",
): Omit<Bucket, "count"> {
  if (delivery === "notice") {
    if (input.action !== "ack") throw malformed();
    return { disposition: "vote", bucket: 0 };
  }
  if (input.action === "ack") throw malformed();
  if (delivery === "required" && input.action === "skip")
    throw new PollError(409, "answer_required", "Для этого опроса нужен ответ.");
  if (input.action === "skip") return { disposition: "skip", bucket: null };
  if (kind === "choice" && "choice" in input && input.choice < options.length)
    return { disposition: "vote", bucket: input.choice };
  if (kind === "text" && "text" in input) {
    const i = topics.findIndex((t) => t.pattern.test(input.text));
    return { disposition: "vote", bucket: i < 0 ? topics.length - 1 : i };
  }
  throw malformed();
}
export function voteKeyTag(secret: string) {
  return createHmac("sha256", secret)
    .update("igseek-polls-key-tag:v1")
    .digest("hex");
}
export function voterDigest(secret: string, id: string, uid: string) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["igseek-poll-response:v1", id, uid]))
    .digest("hex");
}
const K = 5;
const rare = (n: number) => n > 0 && n < K;
// No results until the poll is closed: repeated live reports would expose a
// new entrant's answer by differencing even when all groups are large.
export function aggregateClosed(
  poll: Poll,
  buckets: readonly Bucket[],
): Aggregate | null {
  if (poll.status !== "closed" || poll.delivery === "notice") return null;
  let voted = 0,
    skipped = 0;
  const labels =
      poll.kind === "choice" ? poll.options : topics.map((t) => t.label),
    counts = labels.map(() => 0);
  for (const b of buckets) {
    if (!Number.isSafeInteger(b.count) || b.count < 0)
      throw Error("Invalid count");
    if (b.disposition === "skip" && b.bucket === null) {
      skipped += b.count;
      continue;
    }
    if (
      b.disposition !== "vote" ||
      b.bucket === null ||
      !Number.isInteger(b.bucket) ||
      b.bucket < 0 ||
      b.bucket >= counts.length
    )
      throw Error("Invalid bucket");
    voted += b.count;
    counts[b.bucket] += b.count;
  }
  const hideTotals = voted + skipped < K || rare(voted) || rare(skipped);
  const hideChoices = voted < K || counts.some(rare);
  const hideTopics = voted < K || counts.some(rare);
  const choices =
    poll.kind === "choice"
      ? labels.map((label, i) => ({
          label,
          count: hideChoices ? null : counts[i],
          percent: hideChoices
            ? null
            : Math.round((1000 * counts[i]) / voted) / 10,
        }))
      : null;
  const repeated = labels.filter((_, i) => counts[i] >= K);
  const summary =
    poll.kind === "text" && voted >= K && repeated.length
      ? "Повторяющиеся темы: " + repeated.join(", ") + "."
      : null;
  return {
    voted: hideTotals ? null : voted,
    skipped: hideTotals ? null : skipped,
    choices,
    summary,
    suppressed:
      hideTotals || (poll.kind === "choice" ? hideChoices : hideTopics),
  };
}
