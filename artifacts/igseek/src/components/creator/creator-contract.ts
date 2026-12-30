/** Public UI contracts, not an authorization decision. Every operation still checks the server. */
export const creatorCapabilities = [
  "creator:dashboard", "creator:stats", "creator:ideas", "creator:posts",
  "creator:polls", "creator:customization",
] as const;
export type CreatorCapability = (typeof creatorCapabilities)[number];
export const CREATOR_CONSENT_VERSION = "creator-terms-v1" as const;
export type CreatorAccess = { role: "cofounder" | "member"; capabilities: CreatorCapability[]; consentRequired?: true; consentVersion?: typeof CREATOR_CONSENT_VERSION };
export function readCreatorAccess(value: unknown): CreatorAccess | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if ((v.role !== "cofounder" && v.role !== "member") || !Array.isArray(v.capabilities) ||
      !v.capabilities.every(c => typeof c === "string")) return null;
  if (v.consentRequired === true) {
    if(v.role!=="member"||v.consentVersion!==CREATOR_CONSENT_VERSION||v.capabilities.length!==0)return null;
    return {role:"member",capabilities:[],consentRequired:true,consentVersion:CREATOR_CONSENT_VERSION};
  }
  if (v.role === "member") return { role: "member", capabilities: [] };
  return {role: "cofounder", capabilities: creatorCapabilities.filter(c => v.capabilities && (v.capabilities as string[]).includes(c))};
}

export type ParticipantPoll = {delivery?:"optional"|"required"|"notice";id: string; title: string; kind: "choice" | "text"; options: string[]};
const plain = (s: unknown, limit: number): s is string => typeof s === "string" && s.trim().length > 0 && s.length <= limit;
export function readParticipantPoll(value: unknown): ParticipantPoll | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!plain(v.id, 100) || !plain(v.title, 280) || (v.kind !== "choice" && v.kind !== "text") ||
      !Array.isArray(v.options) || !v.options.every(option => plain(option, 120)) || v.options.length > 8 ||
      (v.kind === "choice" && v.options.length < 2) || (v.kind === "text" && v.options.length !== 0)) return null;
  if(v.delivery!==undefined && v.delivery!=="notice" && v.delivery!=="required" && v.delivery!=="optional")return null;
  if(v.delivery==="notice" && v.kind!=="text")return null;
  return {id:v.id,title:v.title,kind:v.kind,options: v.options as string[],...(v.delivery?{delivery:v.delivery}:{})};
}
export function readPollReply(value: unknown, action: "skip" | "vote" | "ack"): boolean {
  if (!value || typeof value !== "object") return false;
  const v=value as Record<string, unknown>;
  return v.ok===true && (v.submitted===action || v.alreadyHandled===true && ["skip","vote"].includes(String(v.submitted))) &&
    typeof v.alreadyHandled==="boolean";
}

export type CreatorStats = {totalUsers:number|null;activeUsers:number|null;subscriptions:
  {pro:number;ultra:number;total:number}|null;updatedAt:string|null};
const count=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
export function readCreatorStats(value:unknown):CreatorStats|null {
  if(!value||typeof value!=="object")return null;
  const v=value as Record<string,unknown>,metric=(m:unknown)=>{
    if(!m||typeof m!=="object")return null;
    const r=m as Record<string,unknown>;
    return r.available===true&&count(r.value)?r.value:null;
  };
  if(!v.totalUsers||!v.activeUsers||!v.subscriptions||typeof v.subscriptions!=="object")return null;
  const s=v.subscriptions as Record<string,unknown>;
  return {totalUsers:metric(v.totalUsers),activeUsers:metric(v.activeUsers),
    subscriptions:s.available===true&&(s.source==="verified_pg_entitlements"||s.source==="verified_rest_entitlements")&&count(s.pro)&&count(s.ultra)&&count(s.total)
      &&s.pro+s.ultra===s.total?{pro:s.pro,ultra:s.ultra,total:s.total}:null,
    updatedAt:typeof v.updatedAt==="string"&&Number.isFinite(Date.parse(v.updatedAt))?v.updatedAt:null};
}

export type TelegramDraft = {draftId:string;kind:"idea"|"post"};
export type TelegramPreview = {text:string;destinationLabel:string;destinationType:"private"|"channel";confirmationToken:string;expiresAt:string};
export function readTelegramPreview(value:unknown):TelegramPreview|null {
  if(!value||typeof value!=="object")return null;
  const v=value as Record<string,unknown>;
  if(v.ok!==true||!plain(v.text,10000)||!plain(v.destinationLabel,300)||!plain(v.confirmationToken,4096)
    ||!(v.destinationType==="private"||v.destinationType==="channel")||typeof v.expiresAt!=="string"||!Number.isFinite(Date.parse(v.expiresAt)))return null;
  return {text:v.text,destinationLabel:v.destinationLabel,destinationType:v.destinationType,confirmationToken:v.confirmationToken,expiresAt:v.expiresAt};
}
