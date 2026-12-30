import { spacePublishSchema, spaceSnapshotSchema, SPACE_IMAGE_DATA_URL_MAX, type SpaceKind, type SpaceSnapshot, type SpaceSummary as BaseSummary } from "./space-contract.ts";

import {readCopy, readOffer, readSimilarities, type MarketCopy, type MarketOffer, type MarketView, type MarketSimilarity} from "./space-market-read.ts";
export type SpaceSummary=Omit<BaseSummary,"offer"|"similarities"> & {offer?:MarketView};
export type SpacePost=SpaceSummary & {snapshot?:SpaceSnapshot;similarities?:MarketSimilarity[]};
export type SpaceOwnedCopy=MarketCopy & {snapshot:SpaceSnapshot};
export type {MarketOffer,MarketCopy,MarketView,MarketOrigin,MarketSimilarity,MarketCurrency} from "./space-market-read.ts";
function validateRead<T>(f:()=>T):T { try {return f()} catch {throw new SpaceRequestError(502)} }

/** Drafts are explicit, local snapshots, not references to private chats/files. */
export interface SpacePublicationDraft {
  title: string;
  description?: string;
  authorName?: string;
  snapshot: SpaceSnapshot;
  offer?: MarketOffer;
  sourceCopyId?:string;
}
export interface SpacePage { items: SpaceSummary[]; nextCursor: string | null; canModerate: boolean }
export type SpaceReportReason = "privacy" | "harm" | "spam" | "other" | "authorship" | "appeal";
export type SpaceTokenProvider = () => Promise<string | null | undefined>;

export class SpaceRequestError extends Error {
  readonly status: number;
  readonly code?:string;
  constructor(status: number,code?:string) {
    super("Space request failed (" + status + ")");
    this.name = "SpaceRequestError";
    this.status = status;this.code=code;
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
    ...(value.creator===true?{creator:true as const}:{}),
    ...(value.origin===true?{origin:true as const}:{}),
    authorName: value.authorName, createdAt: value.createdAt, excerpt: value.excerpt,
    mine: value.mine, status: value.status, ...(value.offer==null?{}:{offer:validateRead(()=>readOffer(value.offer))}),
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
  const snapshot = value.snapshot == null && summary.offer ? undefined : readSnapshot(value.snapshot);
  if (snapshot && snapshot.kind !== summary.kind) throw new SpaceRequestError(502);
  const matches=value.similarities??(isRecord(value.offer)?value.offer.similarities:undefined);
  return {...summary,...(snapshot?{snapshot}:{}),...(matches==null?{}:{similarities:validateRead(()=>readSimilarities(matches))})};
}

function preparePublication(draft: SpacePublicationDraft) {
  return spacePublishSchema.safeParse({
    action: "publish", confirmed: true, title: draft.title,
    description: draft.description?.trim() || undefined,
    authorName: draft.authorName?.trim() || undefined, snapshot: draft.snapshot, ...(draft.offer?{offer:draft.offer}:{}), ...(draft.sourceCopyId?{sourceCopyId:draft.sourceCopyId}:{}),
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
  if(!response.ok){
    let code:string|undefined;
    try{const b:unknown=await response.json();if(isRecord(b)){const raw=b.code??(isRecord(b.error)?b.error.code:undefined);if(typeof raw==="string"&&/^[a-z_]{1,48}$/.test(raw))code=raw}}catch{/* non-JSON upstream */}
    throw new SpaceRequestError(response.status,code);
  }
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

export async function getSpacePost(id: string, token?: string | null, signal?: AbortSignal, checkSimilarity=false): Promise<SpacePost> {
  const result = await request("/api/space?" + new URLSearchParams(checkSimilarity && token ? {id,similarity:"1"} : {id}), token, {signal});
  const post = readPost(result.post);
  if(result.similarities!=null){
    const matches=validateRead(()=>readSimilarities(result.similarities));
    post.similarities=[...new Map([...(post.similarities||[]), ...matches].map(m=>[m.id,m] as const)).values()];
  }
  if (post.id !== id || (!token && post.status !== "public") || (post.offer && !post.mine && post.snapshot && !token)) throw new SpaceRequestError(502);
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
export async function reportSpacePost(id: string, reason: SpaceReportReason, token: string, evidence?:string): Promise<void> {
  await request("/api/space", token, {method: "POST", auth: true, json: {action: "report", id, reason, ...(evidence?.trim()?{evidence:evidence.trim()}: {})}});
}

export async function moderateSpacePost(id: string, decision: "approve" | "hide" | "reject", token: string): Promise<void> {
  await request("/api/space", token, {method: "POST", auth: true, json: {action: "moderate", id, decision}});
}

export async function listSpaceCopies(token:string,signal?:AbortSignal,cursor?:string):Promise<{items:MarketCopy[];nextCursor:string|null}> {
  const r=await request("/api/space?"+new URLSearchParams({library:"1",...(cursor?{cursor}:{})}),token,{signal,auth:true});
  if(!Array.isArray(r.items)||r.items.length>200||(r.nextCursor!=null&&typeof r.nextCursor!=="string"))throw new SpaceRequestError(502);
  return {items:r.items.map(it=>validateRead(()=>readCopy(it))),nextCursor:r.nextCursor as string|null ?? null};
}
export async function getSpaceCopy(id:string,token:string,signal?:AbortSignal):Promise<SpaceOwnedCopy> {
  const r=await request("/api/space?"+new URLSearchParams({copy:id}),token,{signal,auth:true});
  const copy=validateRead(()=>readCopy(r.copy));
  if(!isRecord(r.copy)||copy.id!==id)throw new SpaceRequestError(502);
  const snapshot=readSnapshot(r.copy.snapshot);
  if(snapshot.kind!==copy.kind)throw new SpaceRequestError(502);
  return {...copy,snapshot};
}
export async function acquireSpace(id:string,quantity:number,requestId:string,token:string):Promise<MarketCopy & {similarities?:MarketSimilarity[]}> {
  const r=await request("/api/space",token,{method:"POST",auth:true,json:{action:"acquire",id,quantity,requestId,confirmed:true}});
  const copy=validateRead(()=>readCopy(r.copy));
  if(copy.postId!==id || copy.quantity!==quantity)throw new SpaceRequestError(502);
  return {...copy,...(r.similarities==null?{}:{similarities:validateRead(()=>readSimilarities(r.similarities))})};
}
export async function saveSpaceCopy(id:string,title:string,snapshot:SpaceSnapshot,token:string):Promise<SpaceOwnedCopy> {
  const validated=spaceSnapshotSchema.safeParse(snapshot);
  if(!title.trim()||title.length>120||!validated.success)throw new SpaceRequestError(400);
  const r=await request("/api/space",token,{method:"POST",auth:true,json:{action:"editCopy",id,title:title.trim(),snapshot:validated.data,confirmed:true}});
  if(!isRecord(r.copy))throw new SpaceRequestError(502);
  const c=validateRead(()=>readCopy(r.copy)),saved=readSnapshot(r.copy.snapshot);
  if(c.id!==id||saved.kind!==c.kind)throw new SpaceRequestError(502);
  return {...c,snapshot:saved};
}
export async function getSpaceCases(id:string,token:string,signal:AbortSignal) {
  const r=await request("/api/space?"+new URLSearchParams({cases:id}),token,{signal,auth:true});
  if(!Array.isArray(r.items))throw new SpaceRequestError(502);
  return r.items.map(it=>{if(!isRecord(it)||typeof it.reason!=="string"||typeof it.evidence!=="string"||typeof it.createdAt!=="string")throw new SpaceRequestError(502);return {reason:it.reason,evidence:it.evidence,createdAt:it.createdAt};});
}
