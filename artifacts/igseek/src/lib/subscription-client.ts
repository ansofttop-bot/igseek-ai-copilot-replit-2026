import { doc, db, setDoc } from "./firebase";
import { normalizeLicenseKey } from "./license-key-format";
import { setUserProStatus } from "./prompt-limits";

export interface ClientSubscriptionState {
  plan: "free" | "pro";
  isPro: boolean;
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

export function saveCachedSubscription(
  uid: string | null | undefined,
  state: ClientSubscriptionState | null | undefined,
  options?: { needsProfileHeal?: boolean },
): void {
  if (!uid || !state || typeof window === "undefined") return;
  try {
    if (state.isPro) {
      const expMs = state.expiresAt ? Date.parse(state.expiresAt) : 0;
      if (expMs > Date.now() || state.daysLeft > 3650) {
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
            subscription: state,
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
    if (!sub || !sub.isPro) return null;
    const expMs = sub.expiresAt ? Date.parse(sub.expiresAt) : 0;
    const isLifetime = sub.daysLeft > 3650 || sub.lastKeyId === "pro_lifetime";
    if (!isLifetime && (!expMs || expMs <= Date.now())) {
      window.localStorage.removeItem(`${SUB_CACHE_PREFIX}${uid}`);
      return null;
    }
    const daysLeft = isLifetime
      ? 9999
      : Math.max(1, Math.ceil((expMs - Date.now()) / (24 * 60 * 60 * 1000)));
    return {
      ...sub,
      plan: "pro",
      isPro: true,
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
    const isLifetime =
      sub.daysLeft > 3650 ||
      sub.lastKeyId === "pro_lifetime" ||
      (sub.durationDays || 0) >= 36500;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        await setDoc(
          doc(db, "profiles", uid),
          {
            plan: "pro",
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
): Promise<ClientSubscriptionState> {
  const cachedProof = getStoredSubscriptionProof(uid);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cachedProof) headers["X-IGseek-Sub-Proof"] = cachedProof;

  const res = await fetch("/api/subscription", {
    method: "GET",
    headers,
  });
  if (!res.ok) {
    const err: any = new Error(`Subscription status error (${res.status})`);
    err.status = res.status;
    throw err;
  }
  const data = (await res.json()) as ClientSubscriptionState;
  if (uid) {
    setUserProStatus(uid, Boolean(data.isPro));
    saveCachedSubscription(uid, data);
  }
  return data;
}

export async function redeemLicenseKey(
  token: string,
  key: string,
  uid?: string | null,
): Promise<{
  redeemed: boolean;
  recovered?: boolean;
  profileSynced?: boolean;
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
    throw Object.assign(new Error(typeof data.error === "string" ? data.error : `Не удалось активировать ключ (${res.status})`), { status: res.status });
  }
  const sub = data.subscription as ClientSubscriptionState | undefined;
  if (data.redeemed !== true || !sub?.isPro || sub.plan !== "pro" || !sub.proof || !sub.expiresAt || !(Date.parse(sub.expiresAt) > Date.now())) {
    throw new Error("Сервер не подтвердил активацию Pro. Синхронизируйте аккаунт и повторите попытку с тем же ключом.");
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
    subscription: sub,
  };
}
