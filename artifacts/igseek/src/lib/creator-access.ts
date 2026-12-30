// Server-only cofounder authorization. Neither roles nor capabilities can be
// supplied by a client, an AI prompt, a subscription proof or an email address.
import { getUserFromToken, type AuthedUser } from "./memory-server";
import { getPostgresPool, isPostgresConfigured } from "../db/postgres";
import { isSupabaseRestConfigured, supabaseRestSelect, supabaseRestInsertAtomic } from "./supabase-rest";
import { readManagedRole, readManagedConsent, recordManagedConsent } from "./owner-management-store";

export const CREATOR_CAPABILITIES = [
  "creator:dashboard",
  "creator:stats",
  "creator:ideas",
  "creator:posts",
  "creator:polls",
  "creator:customization",
] as const;
export type CreatorCapability = (typeof CREATOR_CAPABILITIES)[number];
// Increment when the creator entry policy/linked legal agreement changes.
export const CREATOR_CONSENT_VERSION = "creator-terms-v1" as const;
export type CreatorAccess = {
  role: "member" | "cofounder"; capabilities: CreatorCapability[];
  consentRequired?: true; consentVersion?: typeof CREATOR_CONSENT_VERSION;
};

type GrantRow = {
  user_id: unknown;
  role: unknown;
  capabilities: unknown;
  revoked_at: unknown;
};
export type CreatorAccessDependencies = {
  verify: (token: string) => Promise<AuthedUser | null>;
  readGrant: (uid: string) => Promise<GrantRow | null>;
  readConsent: (uid: string) => Promise<boolean>;
  recordConsent: (uid: string) => Promise<void>;
};

export class CreatorAccessError extends Error {
  constructor(public readonly status: 401 | 403 | 503) {
    super(status === 401 ? "Authentication required" : status === 403 ? "Creator capability required" : "Creator authorization unavailable");
    this.name = "CreatorAccessError";
  }
}

const capabilities = new Set<string>(CREATOR_CAPABILITIES);
const member = (): CreatorAccess => ({ role: "member", capabilities: [] });
export function validCreatorUid(uid: unknown): uid is string {
  return typeof uid === "string" && /^[\p{L}\p{N}_-]{1,128}$/u.test(uid);
}
function authenticated(user: AuthedUser | null): user is AuthedUser {
  return Boolean(user?.isJwt === true && validCreatorUid(user.id) &&
    typeof user.signInProvider === "string" && !!user.signInProvider && user.signInProvider !== "anonymous");
}
async function readGrant(uid: string): Promise<GrantRow | null> {
  // Disabled/unprovisioned manager leaves the established authorization intact.
  // Once active, any stored override (including revocation) takes precedence.
  // Read errors propagate instead of resurrecting a formerly revoked grant.
  const ownerOverride=await readManagedRole(uid);
  if(ownerOverride)return ownerOverride.enabled?{
    user_id:uid,role:"cofounder",capabilities:ownerOverride.capabilities,revoked_at:null,
  }:null;

  // Read only rows explicitly provisioned by the authorized database operator.
  // The documented schema revokes public/anonymous/client access and grants
  // only SELECT to the existing server service-role credential.
  if (isSupabaseRestConfigured()) {
    const rows = await supabaseRestSelect<GrantRow>("igseek_creator_grants", {
      select: "user_id,role,capabilities,revoked_at", user_id: `eq.${uid}`,
      revoked_at: "is.null", limit: "2",
    });
    if (!rows || rows.length > 1) throw new CreatorAccessError(503);
    return rows[0] ?? null;
  }
  if (!isPostgresConfigured()) throw new CreatorAccessError(503);
  // A role is checked on every authorized request. No stale entitlement cache.
  const result = await getPostgresPool().query<GrantRow>(
    `SELECT user_id, role, capabilities, revoked_at
       FROM public.igseek_creator_grants
       WHERE user_id = $1 AND revoked_at IS NULL LIMIT 1`,
    [uid],
  );
  return result.rows[0] ?? null;
}
type ConsentRow = { user_id: unknown; version: unknown; accepted_at: unknown };
async function readConsent(uid: string): Promise<boolean> {
  const ownerOverride=await readManagedRole(uid);
  if(ownerOverride)return ownerOverride.enabled&&await readManagedConsent(uid,CREATOR_CONSENT_VERSION);

  let rows: ConsentRow[];
  if (isSupabaseRestConfigured()) {
    const found = await supabaseRestSelect<ConsentRow>("igseek_creator_consents", {
      select: "user_id,version,accepted_at", user_id: `eq.${uid}`,
      version: `eq.${CREATOR_CONSENT_VERSION}`, limit: "2",
    });
    if (!found || found.length > 1) throw new CreatorAccessError(503);
    rows = found;
  } else {
    if (!isPostgresConfigured()) throw new CreatorAccessError(503);
    rows = (await getPostgresPool().query<ConsentRow>(
      "SELECT user_id,version,accepted_at FROM public.igseek_creator_consents WHERE user_id=$1 AND version=$2 LIMIT 1",
      [uid, CREATOR_CONSENT_VERSION],
    )).rows;
  }
  const row = rows[0], accepted = row?.accepted_at;
  return !!row && row.user_id === uid && row.version === CREATOR_CONSENT_VERSION &&
    (accepted instanceof Date || typeof accepted === "string") &&
    Number.isFinite(new Date(accepted).getTime()) && new Date(accepted).getTime() <= Date.now();
}
async function recordConsent(uid: string): Promise<void> {
  const ownerOverride=await readManagedRole(uid);
  if(ownerOverride){
    if(!ownerOverride.enabled)throw new CreatorAccessError(403);
    await recordManagedConsent(uid,CREATOR_CONSENT_VERSION);
    return;
  }

  // Append-only record of the current identified user's explicit consent.
  // Never create a grant or modify role/capability/subscription data.
  if (isSupabaseRestConfigured()) {
    const result = await supabaseRestInsertAtomic("igseek_creator_consents", {
      user_id: uid, version: CREATOR_CONSENT_VERSION, accepted_at: new Date().toISOString(),
    });
    if (!result.ok && !result.conflict) throw new CreatorAccessError(503);
  } else {
    if (!isPostgresConfigured()) throw new CreatorAccessError(503);
    await getPostgresPool().query(
      "INSERT INTO public.igseek_creator_consents (user_id,version) VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [uid, CREATOR_CONSENT_VERSION],
    );
  }
}
const defaultDeps: CreatorAccessDependencies = { verify: getUserFromToken, readGrant, readConsent, recordConsent };

async function grantedAccessForUser(
  user: AuthedUser | null,
  dependencies: CreatorAccessDependencies = defaultDeps,
): Promise<CreatorAccess> {
  if (!authenticated(user)) return member();
  let grant: GrantRow | null;
  try {
    grant = await dependencies.readGrant(user.id);
  } catch {
    // Infrastructure failures must not turn into an authenticated grant.
    throw new CreatorAccessError(503);
  }
  if (!grant || grant.user_id !== user.id || grant.role !== "cofounder" || grant.revoked_at !== null ||
      !Array.isArray(grant.capabilities) || !grant.capabilities.length ||
      grant.capabilities.length > CREATOR_CAPABILITIES.length ||
      grant.capabilities.some(c => typeof c !== "string" || !capabilities.has(c)) ||
      new Set(grant.capabilities).size !== grant.capabilities.length) return member();
  const allowed = new Set(grant.capabilities);
  return { role: "cofounder", capabilities: CREATOR_CAPABILITIES.filter(c => allowed.has(c)) };
}

export async function creatorAccessForUser(
  user: AuthedUser | null,
  dependencies: CreatorAccessDependencies = defaultDeps,
): Promise<CreatorAccess> {
  const grant = await grantedAccessForUser(user, dependencies);
  if (!user || grant.role !== "cofounder") return member();
  try {
    if (await dependencies.readConsent(user.id) === true) return grant;
    return { ...member(), consentRequired: true, consentVersion: CREATOR_CONSENT_VERSION };
  } catch {
    throw new CreatorAccessError(503);
  }
}

async function authenticatedRequest(request: Request, dependencies: CreatorAccessDependencies): Promise<AuthedUser> {
  const header = request.headers.get("authorization") || "";
  if (header.length > 16_384 || !/^Bearer [^\s]+$/i.test(header)) throw new CreatorAccessError(401);
  let user: AuthedUser | null;
  try { user = await dependencies.verify(header.slice(7)); }
  catch { throw new CreatorAccessError(401); }
  if (!authenticated(user)) throw new CreatorAccessError(401);
  return user;
}

export async function requireCreatorCapability(
  request: Request,
  capability: CreatorCapability,
  dependencies: CreatorAccessDependencies = defaultDeps,
): Promise<{ user: AuthedUser; access: CreatorAccess }> {
  const user = await authenticatedRequest(request, dependencies);
  const access = await creatorAccessForUser(user, dependencies);
  if (!capabilities.has(capability) || access.role !== "cofounder" || !access.capabilities.includes(capability)) {
    throw new CreatorAccessError(403);
  }
  return { user, access };
}

const headers = { "cache-control": "private, no-store", vary: "Authorization", "x-content-type-options": "nosniff" };
export async function handleCreatorMe(request: Request, dependencies: CreatorAccessDependencies = defaultDeps): Promise<Response> {
  if (request.method !== "GET") return Response.json({ error: "Method not allowed" }, { status: 405, headers: { ...headers, allow: "GET" } });
  try {
    const user = await authenticatedRequest(request, dependencies);
    return Response.json(await creatorAccessForUser(user, dependencies), { headers });
  } catch (error) {
    const status = error instanceof CreatorAccessError ? error.status : 503;
    const message = status === 401 ? "Authentication required" : "Creator authorization unavailable";
    return Response.json({ error: message }, { status, headers });
  }
}

// Only this dedicated POST can record personal consent; no consent inferred
// from logging in, signing up, using the service, or the owner provisioning a grant.
export async function handleCreatorConsent(request: Request, dependencies: CreatorAccessDependencies = defaultDeps): Promise<Response> {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: { ...headers, allow: "POST" } });
  try {
    const user = await authenticatedRequest(request, dependencies);
    if ((await grantedAccessForUser(user, dependencies)).role !== "cofounder") throw new CreatorAccessError(403);
    if (Number(request.headers.get("content-length")) > 512) return Response.json({ error: "Invalid consent request" }, { status: 400, headers });
    let body: unknown;
    try {
      const raw = await request.text();
      if (raw.length <= 512) body = JSON.parse(raw);
    } catch { /* malformed input */ }
    if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 2 ||
      (body as Record<string, unknown>).accepted !== true ||
      (body as Record<string, unknown>).version !== CREATOR_CONSENT_VERSION) {
      return Response.json({ error: "Explicit current consent required" }, { status: 400, headers });
    }
    await dependencies.recordConsent(user.id);
    // Re-check the actual durable receipt and grant (including revocation).
    const access = await creatorAccessForUser(user, dependencies);
    if (access.role !== "cofounder") throw new CreatorAccessError(access.consentRequired ? 503 : 403);
    return Response.json(access, { headers });
  } catch (error) {
    const status = error instanceof CreatorAccessError ? error.status : 503;
    const message = status === 401 ? "Authentication required" : status === 403 ? "Creator capability required" : "Creator authorization unavailable";
    return Response.json({ error: message }, { status, headers });
  }
}

// For a server-owned profile binding only. This returns no credentials
// and cannot authorize a request or write on the profile owner's behalf.
export async function visibleCreatorMedal(uid: string): Promise<boolean> {
  if (!validCreatorUid(uid)) return false;
  const grant = await readGrant(uid);
  return !!grant && grant.user_id === uid && grant.role === "cofounder" &&
    grant.revoked_at === null && Array.isArray(grant.capabilities) &&
    grant.capabilities.every(c => capabilities.has(c)) &&
    grant.capabilities.includes("creator:dashboard") &&
    grant.capabilities.includes("creator:customization") && await readConsent(uid);
}
