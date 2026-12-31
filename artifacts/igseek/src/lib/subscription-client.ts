import { validTerm } from "./launch";
import { formatSubscriptionTerm, isLifetimeTerm } from "./subscription-term";
import { doc, db, setDoc } from "./firebase";
import { normalizeLicenseKey } from "./license-key-format";
import { setUserProStatus } from "./prompt-limits";

export type ClientSubscriptionPlan = "free" | "pro" | "ultra";

export interface ClientSubscriptionState {
  plan: ClientSubscriptionPlan;
  isPro: boolean;
  isUltra: boolean;
  status: "active" | "expired" | "free";
  startedAt: string | null;
  expiresAt: string | null;
  daysLeft: number;
  lastKeyId: string | null;
  durationDays: number;
  proof?: string | null;
}

export const DEFAULT_FREE_SUBSCRIPTION: ClientSubscriptionState = {
  plan: "free",
  isPro: false,
  isUltra: false,
  status: "free",
  startedAt: null,
  expiresAt: null,
  daysLeft: 0,
  lastKeyId: null,
  durationDays: 30,
  proof: null,
};

const REG_OFFER_SHOWN_PREFIX = "igseek:pro_reg_offer_shown:";
const SUB_CACHE_PREFIX = "igseek:sub_cache_v1:";
const SYNCED_PROOF_SESSION = new Map<string, string>();
const IN_FLIGHT_PROFILE_SYNC = new Map<string, Promise<boolean>>();

function normalizeClientSub(raw: Partial<ClientSubscriptionState> | null | undefined): ClientSubscriptionState {
  const plan: ClientSubscriptionPlan =
    raw?.plan === "ultra" ? "ultra" : raw?.plan === "pro" || raw?.isPro ? "pro" : "free";
  if (raw && (raw.status === "expired" || (plan !== "free" && !validTerm(raw)))) {
    return { ...DEFAULT_FREE_SUBSCRIPTION, status: "expired", expiresAt: raw.expiresAt ?? null };
  }
  const isPro = plan === "pro" || plan === "ultra";
  const isUltra = plan === "ultra";
  return {
    plan,
    isPro,
    isUltra,
    status: isPro ? "active" : raw?.status === "expired" ? "expired" : "free",
    startedAt: raw?.startedAt ?? null,
    expiresAt: raw?.expiresAt ?? null,
    daysLeft: typeof raw?.daysLeft === "number" ? raw.daysLeft : 0,
    lastKeyId: raw?.lastKeyId ?? null,
    durationDays: typeof raw?.durationDays === "number" && raw.durationDays > 0 ? raw.durationDays : 30,
    proof: raw?.proof ?? null,
  };
}

export function saveCachedSubscription(
  uid: string | null | undefined,
  state: ClientSubscriptionState | null | undefined,
  options?: { needsProfileHeal?: boolean },
): void {
  if (!uid || !state || typeof window === "undefined") return;
  try {
    const normalized = normalizeClientSub(state);
    if(normalized.lastKeyId?.startsWith("owner-managed:")){
      window.localStorage.removeItem(`${SUB_CACHE_PREFIX}${uid}`);
      return;
    }
    if (normalized.isPro) {
      if (validTerm(normalized)) {
        const existingRaw = window.localStorage.getItem(`${SUB_CACHE_PREFIX}${uid}`);
        const existingParsed = existingRaw
          ? (JSON.parse(existingRaw) as { needsProfileHeal?: boolean })
          : null;
        const needsProfileHeal =
          typeof options?.needsProfileHeal === "boolean"
            ? options.needsProfileHeal
            : Boolean(existingParsed?.needsProfileHeal);
        window.localStorage.setItem(
          `${SUB_CACHE_PREFIX}${uid}`,
          JSON.stringify({
            subscription: normalized,
            cachedAt: Date.now(),
            ...(needsProfileHeal ? { needsProfileHeal: true } : {}),
          }),
        );
        return;
      }
    }
    window.localStorage.removeItem(`${SUB_CACHE_PREFIX}${uid}`);
  } catch {
    // ignore storage errors
  }
}

export function readCachedSubscription(
  uid: string | null | undefined,
): (ClientSubscriptionState & { needsProfileHeal?: boolean }) | null {
  if (!uid || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${SUB_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      subscription?: ClientSubscriptionState;
      needsProfileHeal?: boolean;
    };
    const sub = parsed?.subscription;
    if(sub?.lastKeyId?.startsWith("owner-managed:")){
      window.localStorage.removeItem(`${SUB_CACHE_PREFIX}${uid}`);
      return null;
    }
    if (!sub || (!sub.isPro && sub.plan !== "pro" && sub.plan !== "ultra")) return null;
    const expMs = sub.expiresAt ? Date.parse(sub.expiresAt) : 0;
    const isLifetime = isLifetimeTerm(sub);
    if (!validTerm(sub)) {
      window.localStorage.removeItem(`${SUB_CACHE_PREFIX}${uid}`);
      return null;
    }
    const daysLeft = isLifetime
      ? 9999
      : Math.max(1, Math.ceil((expMs - Date.now()) / (24 * 60 * 60 * 1000)));
    const plan: ClientSubscriptionPlan = sub.plan === "ultra" || sub.isUltra ? "ultra" : "pro";
    return {
      ...sub,
      plan,
      isPro: true,
      isUltra: plan === "ultra",
      status: "active",
      daysLeft,
      ...(parsed?.needsProfileHeal ? { needsProfileHeal: true } : {}),
    };
  } catch {
    return null;
  }
}

export function getStoredSubscriptionProof(uid: string | null | undefined): string | null {
  const cached = readCachedSubscription(uid);
  const proof = cached?.proof;
  return typeof proof === "string" && proof.includes(".") ? proof : null;
}

export function hasSeenRegistrationProOffer(uid: string | null | undefined): boolean {
  if (!uid || typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(`${REG_OFFER_SHOWN_PREFIX}${uid}`) === "1";
  } catch {
    return false;
  }
}

export function markRegistrationProOfferSeen(uid: string | null | undefined): void {
  if (!uid || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${REG_OFFER_SHOWN_PREFIX}${uid}`, "1");
  } catch {
    // ignore storage errors
  }
}

export async function syncSubscriptionProofToProfileFallback(
  uid: string,
  sub: ClientSubscriptionState,
  options?: { force?: boolean; retries?: number },
): Promise<boolean> {
  if (!uid || uid.startsWith("local_") || !sub.isPro || !sub.proof) return false;
  if (!options?.force && SYNCED_PROOF_SESSION.get(uid) === sub.proof) {
    return true;
  }
  const existing = IN_FLIGHT_PROFILE_SYNC.get(uid);
  if (existing) return existing;

  const task = (async () => {
    const maxAttempts = Math.max(1, options?.retries ?? 1);
    const isLifetime = isLifetimeTerm(sub);
    const planValue = sub.plan === "ultra" || sub.isUltra ? "ultra" : "pro";
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        await setDoc(
          doc(db, "profiles", uid),
          {
            plan: planValue,
            ...(isLifetime ? { pro_lifetime: true, proLifetime: true } : {}),
            subscription_status: "active",
            ...(sub.startedAt ? { subscription_started_at: sub.startedAt } : {}),
            ...(sub.expiresAt ? { subscription_expires_at: sub.expiresAt } : {}),
            ...(sub.lastKeyId ? { subscription_txn_id: sub.lastKeyId } : {}),
            subscription_pending_txn_id: null,
            subscription_proof: sub.proof,
            updated_at: new Date().toISOString(),
          },
          { merge: true },
        );
        SYNCED_PROOF_SESSION.set(uid, sub.proof!);
        saveCachedSubscription(uid, sub, { needsProfileHeal: false });
        return true;
      } catch {
        if (attempt < maxAttempts - 1) {
          const delayMs = 2000 * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }
    }
    return false;
  })().finally(() => {
    IN_FLIGHT_PROFILE_SYNC.delete(uid);
  });

  IN_FLIGHT_PROFILE_SYNC.set(uid, task);
  return task;
}

export async function fetchSubscriptionStatus(
  token: string,
  uid?: string | null,
  options?: { requireServer?: boolean },
): Promise<ClientSubscriptionState> {
  const cachedSub = readCachedSubscription(uid);
  const cachedProof = cachedSub?.proof && cachedSub.proof.includes(".") ? cachedSub.proof : null;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cachedProof) headers["X-IGseek-Sub-Proof"] = cachedProof;

  const res = await fetch("/api/subscription", {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
    headers,
  });
  if (!res.ok) {
    // Preserve valid non-expired local subscription on transient server error
    if (res.status !== 401 && !options?.requireServer && cachedSub?.isPro && validTerm(cachedSub)) {
      return cachedSub;
    }
    const err: any = new Error(`Subscription status error (${res.status})`);
    err.status = res.status;
    throw err;
  }
  const raw = (await res.json()) as Partial<ClientSubscriptionState>;
  const data = normalizeClientSub(raw);

  // Never let a transient cold-start "free" response wipe a valid, non-expired cached Pro/Ultra proof
  if (!data.isPro && data.status !== "expired" && cachedSub?.isPro && cachedProof) {
    if (validTerm(cachedSub)) {
      if (options?.requireServer) throw new Error("Subscription not confirmed by server");
      if (uid) {
        setUserProStatus(uid, true);
        void syncSubscriptionProofToProfileFallback(uid, cachedSub, { retries: 2 });
      }
      return cachedSub;
    }
  }

  if (uid) {
    setUserProStatus(uid, Boolean(data.isPro));
    saveCachedSubscription(uid, data);
  }
  return data;
}

export function redemptionMessage(
  { subscription, recovered, bonusDays }: { subscription: ClientSubscriptionState; recovered?: boolean; bonusDays?:number },
  isRu: boolean,
): string {
  const tier = subscription.isUltra || subscription.plan === "ultra" ? "IGseek Ultra" : "IGseek Pro";
  const days = subscription.durationDays;
  if (recovered) {
    return isRu ? `Подписка ${tier} по этому ключу восстановлена` : `${tier} subscription restored`;
  }
  if(bonusDays===7||bonusDays===10)return isRu?`Ключ активирован — ${tier} +${bonusDays} дн.`:`Key activated — ${tier} +${bonusDays} days`;
  return isRu
    ? `Ключ активирован — ${tier} на ${formatSubscriptionTerm(days, true)}`
    : `Key activated — ${tier} for ${formatSubscriptionTerm(days, false)}`;
}

export async function redeemLicenseKey(
  token: string,
  key: string,
  uid?: string | null,
): Promise<{
  redeemed: boolean;
  recovered?: boolean;
  profileSynced?: boolean;
  bonusDays?:number;
  subscription: ClientSubscriptionState;
}> {
  const cachedProof = getStoredSubscriptionProof(uid);
  const res = await fetch("/api/subscription", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(cachedProof ? { "X-IGseek-Sub-Proof": cachedProof } : {}),
    },
    body: JSON.stringify({
      action: "redeem",
      key: normalizeLicenseKey(key),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) {
    throw Object.assign(
      new Error(typeof data.error === "string" ? data.error : `Не удалось активировать ключ (${res.status})`),
      { status: res.status },
    );
  }
  const rawSub = data.subscription as Partial<ClientSubscriptionState> | undefined;
  const sub = normalizeClientSub(rawSub);
  if (
    data.redeemed !== true ||
    !sub.isPro ||
    (sub.plan !== "pro" && sub.plan !== "ultra") ||
    !sub.proof ||
    !sub.expiresAt ||
    !(Date.parse(sub.expiresAt) > Date.now())
  ) {
    throw new Error("Сервер не подтвердил активацию подписки. Синхронизируйте аккаунт и повторите попытку с тем же ключом.");
  }
  if (uid) {
    setUserProStatus(uid, Boolean(sub.isPro));
    const serverSynced = data.profileSynced !== false;
    saveCachedSubscription(uid, sub, { needsProfileHeal: !serverSynced && Boolean(sub.isPro) });
    if (serverSynced && sub.isPro && sub.proof) {
      SYNCED_PROOF_SESSION.set(uid, sub.proof);
    } else if (!serverSynced && sub.isPro) {
      void syncSubscriptionProofToProfileFallback(uid, sub, { force: true, retries: 3 });
    }
  }
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new CustomEvent("igseek:subscription-updated", { detail: sub }));
    } catch {}
  }
  return {
    redeemed: Boolean(data.redeemed),
    recovered: Boolean(data.recovered),
    profileSynced: data.profileSynced !== false,
    ...(data.bonusDays===7||data.bonusDays===10?{bonusDays:data.bonusDays}:{}),
    subscription: sub,
  };
}
