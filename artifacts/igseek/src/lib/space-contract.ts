import { z } from "zod";

// Deliberately separate from the private ChatMessage / Engine models. A Space
// publication is an explicit, immutable copy of only the reviewed fields.
export const SPACE_TITLE_MAX = 120;
export const SPACE_DESCRIPTION_MAX = 500;
export const SPACE_AUTHOR_MAX = 48;
export const SPACE_MESSAGE_MAX = 8_000;
export const SPACE_CHAT_MESSAGES_MAX = 40;
export const SPACE_CHAT_BYTES_MAX = 48 * 1024;
export const SPACE_APP_BYTES_MAX = 160 * 1024;
export const SPACE_IMAGE_BYTES_MAX = 1024 * 1024;
export const SPACE_IMAGE_DATA_URL_MAX = Math.ceil(SPACE_IMAGE_BYTES_MAX / 3) * 4 + 30;
export const SPACE_REQUEST_BYTES_MAX = 1_500_000;
export const SPACE_MAX_IMAGE_DIMENSION = 2048;
export const SPACE_PAGE_MAX = 20;
export const SPACE_KINDS = ["chat", "app", "image"] as const;
export type SpaceKind = typeof SPACE_KINDS[number];
export const SPACE_STATUSES = ["public", "pending", "quarantined"] as const;
export type SpaceStatus = typeof SPACE_STATUSES[number];
export const SPACE_REPORT_REASONS = ["privacy", "harm", "spam", "other", "authorship", "appeal"] as const;
export type SpaceReportReason = typeof SPACE_REPORT_REASONS[number];
export const SPACE_MODERATION_DECISIONS = ["approve", "hide", "reject"] as const;
export type SpaceModerationDecision = typeof SPACE_MODERATION_DECISIONS[number];

const sizedText = (max: number, min = 0) => z.string().max(max).trim().min(min);
const byteLength = (v: string) => new TextEncoder().encode(v).byteLength;
// Reject rather than silently drop unknown fields: the caller must explicitly
// construct a publication copy, never serialize a whole private object.
export const spaceSnapshotSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("chat"),
    messages: z.array(z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string().min(1).max(SPACE_MESSAGE_MAX).refine(v => !!v.trim()),
    }).strict()).min(1).max(SPACE_CHAT_MESSAGES_MAX)
      .refine(items => items.reduce((len, m) => len + byteLength(m.content), 0) <= SPACE_CHAT_BYTES_MAX),
  }).strict(),
  z.object({
    kind: z.literal("app"),
    html: z.string().min(1).max(SPACE_APP_BYTES_MAX).refine(v => !!v.trim() && byteLength(v) <= SPACE_APP_BYTES_MAX),
  }).strict(),
  z.object({
    kind: z.literal("image"),
    dataUrl: z.string().min(30).max(SPACE_IMAGE_DATA_URL_MAX)
      .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
  }).strict(),
]);
export type SpaceSnapshot = z.infer<typeof spaceSnapshotSchema>;

export const spaceIdSchema = z.string().uuid().transform(id => id.toLowerCase());
export const SPACE_CURRENCIES = ["RUB","USD","EUR"] as const;
export type SpaceCurrency = typeof SPACE_CURRENCIES[number];
export const spaceOfferSchema = z.object({
  priceMinor:z.number().int().min(0).max(1_000_000_000), currency:z.enum(SPACE_CURRENCIES).nullable().optional(),
  buyerLimit:z.number().int().min(1).max(10000), copyLimit:z.number().int().min(1).max(10000),
  terms:sizedText(600),
}).strict().refine(o=>o.priceMinor===0||!!o.currency, {message:"Укажите валюту цены."});
export type SpaceOfferTerms=z.infer<typeof spaceOfferSchema>;
export type SpaceHistoryEntry={terms:string;transfer?:{acquiredAt:string;quantity:number;priceMinor:number;currency:SpaceCurrency|null};id:string;title:string;authorName:string;createdAt:string;priceMinor:number;currency:SpaceCurrency|null};
export type SpaceOfferView=Omit<SpaceOfferTerms,"currency">&{
  currency:SpaceCurrency|null;buyers:number;sold:number;remaining:number;soldOut:boolean;checkoutAvailable:false;
  rootId:string;rootTitle:string;rootAuthor:string;rootCreatedAt:string;rootPriceMinor:number;rootCurrency:SpaceCurrency|null;
  sourceId:string|null;history:SpaceHistoryEntry[];similarities?:SpaceSimilarityView[];
};
export type SpaceSimilarityView=Pick<SpaceOfferView,"rootId"|"rootTitle"|"rootAuthor"|"rootCreatedAt"|"rootPriceMinor"|"rootCurrency"|"history">&{id:string;title:string;reasons:string[]};
export type SpaceCopySummary={id:string;postId:string;title:string;kind:SpaceKind;authorName:string;acquiredAt:string;priceMinor:number;quantity:number;remainingQuantity:number;offer:SpaceOfferView};
export type SpaceCopy=SpaceCopySummary & {snapshot:SpaceSnapshot;originalSnapshot:SpaceSnapshot};
export const spaceAcquireSchema=z.object({action:z.literal("acquire"),id:spaceIdSchema,requestId:spaceIdSchema,confirmed:z.literal(true),quantity:z.number().int().min(1).max(10000)}).strict();
export const spaceEditCopySchema=z.object({action:z.literal("editCopy"),id:spaceIdSchema,title:sizedText(SPACE_TITLE_MAX,1),snapshot:spaceSnapshotSchema,confirmed:z.literal(true)}).strict();
export const spacePublishSchema = z.object({
  action: z.literal("publish"), confirmed: z.literal(true), title: sizedText(SPACE_TITLE_MAX, 1),
  description: sizedText(SPACE_DESCRIPTION_MAX).optional(),
  authorName: sizedText(SPACE_AUTHOR_MAX, 1).optional(), snapshot: spaceSnapshotSchema,
  offer:spaceOfferSchema.optional(), sourceCopyId:spaceIdSchema.optional(),
}).strict();
export type SpacePublishBody = z.infer<typeof spacePublishSchema>;
export const spaceReportSchema = z.object({
  action: z.literal("report"), id: spaceIdSchema, reason: z.enum(SPACE_REPORT_REASONS), evidence:sizedText(1500).optional(),
}).strict();
export type SpaceReportBody = z.infer<typeof spaceReportSchema>;
export const spaceModerationSchema = z.object({
  action: z.literal("moderate"), id: spaceIdSchema, decision: z.enum(SPACE_MODERATION_DECISIONS),
}).strict();
export type SpaceModerationBody = z.infer<typeof spaceModerationSchema>;
export const spaceMutationSchema = z.discriminatedUnion("action", [spacePublishSchema, spaceReportSchema, spaceModerationSchema,spaceAcquireSchema,spaceEditCopySchema]);

export type SpaceSummary = {
  creator?: true;
  origin?: true;
  id: string;
  kind: SpaceKind;
  title: string;
  description: string;
  authorName: string;
  createdAt: string;
  excerpt: string;
  mine: boolean;
  status: SpaceStatus;
  offer?:SpaceOfferView;
  similarities?:SpaceSimilarityView[];
};
export type SpacePost = SpaceSummary & { snapshot?: SpaceSnapshot };
export type SpaceListResult = { ok: true; items: SpaceSummary[]; nextCursor: string | null; canModerate: boolean };
export type SpacePostResult = { ok: true; post: SpacePost };
