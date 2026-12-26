import { spacePublishSchema, spaceSnapshotSchema, SPACE_IMAGE_DATA_URL_MAX, type SpaceKind, type SpacePost, type SpaceSnapshot, type SpaceSummary } from "./space-contract.ts";

/** Drafts are explicit, local snapshots, not references to private chats/files. */
export interface SpacePublicationDraft {
  title: string;
  description?: string;
  authorName?: string;
  snapshot: SpaceSnapshot;
}
export interface SpacePage { items: SpaceSummary[]; nextCursor: string | null; canModerate: boolean }
export type SpaceReportReason = "privacy" | "harm" | "spam" | "other";
export type SpaceTokenProvider = () => Promise<string | null | undefined>;

export class SpaceRequestError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("Space request failed (" + status + ")");
    this.name = "SpaceRequestError";
    this.status = status;
  }
}

const KINDS = new Set(["chat", "app", "image"]);
const STATUSES = new Set(["public", "pending", "quarantined"]);

/** Use only bounded inline raster images. No remote URLs, SVG, HTML or srcset. */
export function isSpaceRasterDataUrl(value: unknown): value is string {
  return typeof value === "string" && value.length >= 30 && value.length <= SPACE_IMAGE_DATA_URL_MAX && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readSummary(value: unknown): SpaceSummary {
  if (!isRecord(value) || typeof value.id !== "string" || value.id.length > 100 || !value.id ||
    typeof value.kind !== "string" || !KINDS.has(value.kind) ||
    typeof value.title !== "string" || !value.title || value.title.length > 120 ||
    typeof value.description !== "string" || value.description.length > 500 ||
    typeof value.authorName !== "string" || value.authorName.length > 48 ||
    typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt)) ||
    typeof value.excerpt !== "string" || value.excerpt.length > 1000 ||
    typeof value.mine !== "boolean" || typeof value.status !== "string" || !STATUSES.has(value.status)) {
    throw new SpaceRequestError(502);
  }
  // Reconstruct rather than preserve arbitrary extra fields from the response.
  return {
    id: value.id, kind: value.kind, title: value.title, description: value.description,
    authorName: value.authorName, createdAt: value.createdAt, excerpt: value.excerpt,
    mine: value.mine, status: value.status,
  } as SpaceSummary;
}

function readSnapshot(value: unknown): SpaceSnapshot {
  const parsed = spaceSnapshotSchema.safeParse(value);
  if (!parsed.success) throw new SpaceRequestError(502);
  return parsed.data;
}

function readPost(value: unknown): SpacePost {
  const summary = readSummary(value);
  if (!isRecord(value)) throw new SpaceRequestError(502);
  const snapshot = readSnapshot(value.snapshot);
  if (snapshot.kind !== summary.kind) throw new SpaceRequestError(502);
  return {...summary, snapshot} as SpacePost;
}

function preparePublication(draft: SpacePublicationDraft) {
  return spacePublishSchema.safeParse({
    action: "publish", confirmed: true, title: draft.title,
    description: draft.description?.trim() || undefined,
    authorName: draft.authorName?.trim() || undefined, snapshot: draft.snapshot,
  });
}
export function validateSpaceDraft(draft: SpacePublicationDraft): boolean {
  return preparePublication(draft).success;
}

async function request(
  url: string,
  token: string | null | undefined,
  options: { method?: "GET" | "POST" | "DELETE"; json?: unknown; signal?: AbortSignal; auth?: boolean } = {},
): Promise<Record<string, unknown>> {
  if (options.auth && !token) throw new SpaceRequestError(401);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  if (options.json !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(url, {
    method: options.method ?? "GET", headers, body: options.json === undefined ? undefined : JSON.stringify(options.json),
    signal: options.signal, cache: "no-store", credentials: "omit", redirect: "error",
  });
  if (!response.ok) throw new SpaceRequestError(response.status);
  const result: unknown = await response.json();
  if (!isRecord(result) || result.ok !== true) throw new SpaceRequestError(502);
  return result;
}

export async function listSpace(
  token: string | null | undefined,
  options: { kind?: SpaceKind; mine?: boolean; review?: boolean; cursor?: string; signal?: AbortSignal; limit?: number } = {},
): Promise<SpacePage> {
  const params = new URLSearchParams({limit: String(options.limit ?? 20)});
  if (options.kind) params.set("kind", options.kind);
  if (options.mine) params.set("mine", "1");
  if (options.review) params.set("review", "1");
  if (options.cursor) params.set("cursor", options.cursor);
  const result = await request("/api/space?" + params, token, {signal: options.signal, auth: options.mine || options.review});
  if (!Array.isArray(result.items) || result.items.length > 20 ||
    (result.nextCursor !== null && typeof result.nextCursor !== "string")) throw new SpaceRequestError(502);
  const items = result.items.map(readSummary);
  if (options.mine && items.some(item => !item.mine)) throw new SpaceRequestError(502);
  if (!options.mine && !options.review && items.some(item => item.status !== "public")) throw new SpaceRequestError(502);
  return {items, nextCursor: result.nextCursor as string | null, canModerate: result.canModerate === true};
}

export async function getSpacePost(id: string, token?: string | null, signal?: AbortSignal): Promise<SpacePost> {
  const result = await request("/api/space?" + new URLSearchParams({id}), token, {signal});
  const post = readPost(result.post);
  if (post.id !== id || (!token && post.status !== "public")) throw new SpaceRequestError(502);
  return post;
}

export async function publishSpace(draft: SpacePublicationDraft, token: string): Promise<SpacePost> {
  const prepared = preparePublication(draft);
  if (!prepared.success) throw new SpaceRequestError(400);
  const result = await request("/api/space", token, {method: "POST", auth: true, json: prepared.data});
  return readPost(result.post);
}

export async function deleteSpacePost(id: string, token: string): Promise<void> {
  await request("/api/space?" + new URLSearchParams({id}), token, {method: "DELETE", auth: true});
}
export async function reportSpacePost(id: string, reason: SpaceReportReason, token: string): Promise<void> {
  await request("/api/space", token, {method: "POST", auth: true, json: {action: "report", id, reason}});
}

export async function moderateSpacePost(id: string, decision: "approve" | "hide" | "reject", token: string): Promise<void> {
  await request("/api/space", token, {method: "POST", auth: true, json: {action: "moderate", id, decision}});
}
