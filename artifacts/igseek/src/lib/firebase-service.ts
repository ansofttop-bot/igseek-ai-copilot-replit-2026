import { cacheChatLayout, type NewChatLayout } from "./chat-layout";
import { bounded, keepLocal, ownedBy } from "./sync-merge";
import {
  auth,
  db,
  googleProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as fbSignOut,
  sendPasswordResetEmail,
  updatePassword,
  updateProfile,
  onAuthStateChanged,
  getAdditionalUserInfo,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  getDocs,
  addDoc,
  OperationType,
  handleFirestoreError,
  type User,
} from './firebase';
import { createSyncOutbox } from './sync-outbox';
import { getDeviceFingerprint } from './device-fingerprint';
import { resolveRegistrationPromptUsage } from './prompt-limits';

let activeAuthSetupPromise: Promise<void> | null = null;

export async function waitForAuthProfileSetup(): Promise<void> {
  if (activeAuthSetupPromise) {
    try {
      await Promise.race([
        activeAuthSetupPromise,
        new Promise<void>((resolve) => setTimeout(resolve, 5000)),
      ]);
    } catch {
    }
  }
}

export function isEmbeddedWebView(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const ref = (typeof document !== 'undefined' ? document.referrer : '') || '';
  const hasNativeBridge = Boolean(
    (window as any).Capacitor?.isNativePlatform?.() ||
      (window as any).Capacitor ||
      (window as any).cordova ||
      (window as any).Android ||
      (window as any).webkit?.messageHandlers,
  );
  const isAndroidAppReferrer = /^android-app:\/\//i.test(ref);
  const uaDataBrands = (navigator as any).userAgentData?.brands;
  const hasWebViewBrand = Array.isArray(uaDataBrands)
    ? uaDataBrands.some((b: any) => /WebView/i.test(String(b?.brand || '')))
    : false;
  const isAndroidWebView =
    /\bwv\b/i.test(ua) ||
    (/Android/i.test(ua) && /Version\/\d+\.\d+/i.test(ua)) ||
    /IGseekAndroidApp|Capacitor|Cordova|Crosswalk|WebView/i.test(ua);
  const isIosWebView = /(iPhone|iPod|iPad).*AppleWebKit(?!.*Safari)/i.test(ua);

  const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }
  const isStandalone = Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches || (navigator as any).standalone,
  );

  return (
    hasNativeBridge ||
    isAndroidAppReferrer ||
    hasWebViewBrand ||
    isAndroidWebView ||
    isIosWebView ||
    (isMobile && (inIframe || isStandalone))
  );
}

async function withTimeout<T>(promise: Promise<T>, ms: number, errorCode = 'auth/network-request-failed'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(makeAuthError(errorCode)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface ProfileRecord {
  id: string;
  display_name?: string;
  displayName?: string;
  email?: string;
  theme?: string;
  lang?: string;
  model?: string;
  agent?: string;
  ai_style?: string;
  aiStyle?: string;
  ai_creativity?: string;
  aiCreativity?: string;
  ai_length?: string;
  aiLength?: string;
  accent?: string;
  new_chat_layout?: NewChatLayout;
  needs_accent_onboarding?: boolean;
  defaults_v2_migrated?: boolean;
  plan?: string;
  pro_lifetime?: boolean;
  proLifetime?: boolean;
  signup_number?: number;
  device_fingerprint?: string;
  prompt_usage?: { engine?: number; chat?: number; flow?: number; image?: number; resetAt?: { engine?: number; chat?: number; flow?: number; image?: number } };
  promptUsage?: { engine?: number; chat?: number; flow?: number; image?: number; resetAt?: { engine?: number; chat?: number; flow?: number; image?: number } };
  created_at?: string;
  updated_at?: string;
}

function readPreferredTheme(): string {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem('igseek:theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
  }
  return 'light';
}

function readPreferredLang(): string {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem('igseek:lang');
    if (saved === 'en' || saved === 'ru' || saved === 'es' || saved === 'fr' || saved === 'ar') return saved;
  } catch {
  }
  return 'en';
}

export interface ChatRecord {
  id: string;
  user_id: string;
  userId?: string;
  title: string;
  chat_type?: 'chat' | 'engine';
  chatType?: 'chat' | 'engine';
  is_saved?: boolean;
  project_id?: string | null;
  projectId?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ChatMessageRecord {
  id: string;
  chat_id: string;
  chatId?: string;
  user_id: string;
  userId?: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string | null;
  artifacts?: any[];
  images?: any[];
  position: number;
  created_at?: string;
}

export interface ProjectRecord {
  id: string;
  user_id: string;
  userId?: string;
  name: string;
  created_at?: string;
  updated_at?: string;
}

export interface PaymentRecord {
  id: string;
  user_id: string;
  userId?: string;
  provider_txn_id: string;
  amount: number;
  currency: string;
  status: string;
  purpose?: string;
  created_at?: string;
  updated_at?: string;
}

export interface MemoryRecord {
  id: string;
  user_id: string;
  userId?: string;
  content: string;
  kind: string;
  created_at?: string;
  updated_at?: string;
}

const sessionImageCache = new Map<string, string>();

export function cacheSessionImagesFromDoc(docId: string, record: Record<string, any> | null | undefined): void {
  if (!record || typeof record !== 'object') return;
  const effectiveId = String(docId || record.id || '');
  if (Array.isArray(record.images)) {
    record.images.forEach((img: any, idx: number) => {
      if (img && typeof img.dataUrl === 'string' && img.dataUrl.startsWith('data:image/') && img.dataUrl.length > 64) {
        if (img.id) sessionImageCache.set(`img:${img.id}`, img.dataUrl);
        if (effectiveId) sessionImageCache.set(`doc:${effectiveId}:${idx}`, img.dataUrl);
      }
    });
  }
  if (Array.isArray(record.variants)) {
    record.variants.forEach((v: any, vIdx: number) => {
      if (v && Array.isArray(v.images)) {
        v.images.forEach((img: any, idx: number) => {
          if (img && typeof img.dataUrl === 'string' && img.dataUrl.startsWith('data:image/') && img.dataUrl.length > 64) {
            if (img.id) sessionImageCache.set(`img:${img.id}`, img.dataUrl);
            if (effectiveId) sessionImageCache.set(`var:${effectiveId}:${vIdx}:${idx}`, img.dataUrl);
          }
        });
      }
    });
  }
}

export function restoreSessionImagesForDoc<T extends Record<string, any>>(docId: string, record: T): T {
  if (!record || typeof record !== 'object') return record;
  const effectiveId = String(docId || record.id || '');
  cacheSessionImagesFromDoc(effectiveId, record);

  if (Array.isArray(record.images)) {
    let changed = false;
    const restoredImages = record.images.map((img: any, idx: number) => {
      if (!img || typeof img !== 'object') return img;
      if (typeof img.dataUrl === 'string' && img.dataUrl.startsWith('data:image/') && img.dataUrl.length > 64) {
        return img;
      }
      const cached =
        (img.id ? sessionImageCache.get(`img:${img.id}`) : undefined) ||
        (effectiveId ? sessionImageCache.get(`doc:${effectiveId}:${idx}`) : undefined);
      if (cached) {
        changed = true;
        return { ...img, dataUrl: cached };
      }
      return img;
    });
    if (changed) {
      (record as any).images = restoredImages;
    }
  }

  if (Array.isArray(record.variants)) {
    let vChanged = false;
    const restoredVariants = record.variants.map((v: any, vIdx: number) => {
      if (!v || !Array.isArray(v.images)) return v;
      let imgChanged = false;
      const imgs = v.images.map((img: any, idx: number) => {
        if (!img || typeof img !== 'object') return img;
        if (typeof img.dataUrl === 'string' && img.dataUrl.startsWith('data:image/') && img.dataUrl.length > 64) {
          return img;
        }
        const cached =
          (img.id ? sessionImageCache.get(`img:${img.id}`) : undefined) ||
          (effectiveId ? sessionImageCache.get(`var:${effectiveId}:${vIdx}:${idx}`) : undefined);
        if (cached) {
          imgChanged = true;
          return { ...img, dataUrl: cached };
        }
        return img;
      });
      if (imgChanged) {
        vChanged = true;
        return { ...v, images: imgs };
      }
      return v;
    });
    if (vChanged) {
      (record as any).variants = restoredVariants;
    }
  }

  return record;
}

function normalizeDocData<T = any>(id: string, rawData: any): T {
  const norm: Record<string, any> = { id, ...(rawData || {}) };
  if (norm.user_id && !norm.userId) norm.userId = norm.user_id;
  if (norm.userId && !norm.user_id) norm.user_id = norm.userId;
  if (norm.chat_id && !norm.chatId) norm.chatId = norm.chat_id;
  if (norm.chatId && !norm.chat_id) norm.chat_id = norm.chatId;
  if (norm.project_id !== undefined && norm.projectId === undefined) norm.projectId = norm.project_id;
  if (norm.projectId !== undefined && norm.project_id === undefined) norm.project_id = norm.projectId;
  if (norm.display_name && !norm.displayName) norm.displayName = norm.display_name;
  if (norm.displayName && !norm.display_name) norm.display_name = norm.displayName;
  if (norm.pro_lifetime !== undefined && norm.proLifetime === undefined) norm.proLifetime = norm.pro_lifetime;
  if (norm.proLifetime !== undefined && norm.pro_lifetime === undefined) norm.pro_lifetime = norm.proLifetime;
  if (norm.device_fingerprint !== undefined && norm.deviceFingerprint === undefined) norm.deviceFingerprint = norm.device_fingerprint;
  if (norm.deviceFingerprint !== undefined && norm.device_fingerprint === undefined) norm.device_fingerprint = norm.deviceFingerprint;
  if (norm.created_at && !norm.createdAt) norm.createdAt = norm.created_at;
  if (norm.createdAt && !norm.created_at) norm.created_at = norm.createdAt;
  if (norm.updated_at && !norm.updatedAt) norm.updatedAt = norm.updated_at;
  if (norm.updatedAt && !norm.updated_at) norm.updated_at = norm.updatedAt;
  restoreSessionImagesForDoc(id, norm);
  return norm as unknown as T;
}

const LOCAL_USER_KEY = 'igseek:local_user';
const LOCAL_ACCOUNTS_KEY = 'igseek:accounts_v1';
const LOCAL_DB_PREFIX = 'igseek:local_db:';

interface StoredLocalAccount {
  uid: string;
  email: string;
  displayName: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
  /** Stable fallback bearer token; rotating it would orphan server-side user data. */
  token?: string;
}

function makeAuthError(code: string, message?: string): Error & { code: string } {
  const err = new Error(message || code) as Error & { code: string };
  err.code = code;
  return err;
}

function safeBase64Id(input: string): string {
  try {
    const bytes = new TextEncoder().encode(input.toLowerCase());
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/[^a-zA-Z0-9_-]/g, '');
  } catch {
    let hash = 0;
    for (let i = 0; i < input.length; i++) {
      hash = ((hash << 5) - hash + input.charCodeAt(i)) | 0;
    }
    return Math.abs(hash).toString(36);
  }
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const raw = `${salt}:${password}:igseek_v1`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}`;
}

const SESSION_COOKIE_NAME = 'igseek_sess_v1';

function getNativeBridge(): { getItem?: (k: string) => string | null; setItem?: (k: string, v: string) => void; removeItem?: (k: string) => void } | null {
  if (typeof window === 'undefined') return null;
  return (window as any).IGseekNativeBridge || null;
}

function nativePersistGet(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(key);
    if (val) return val;
  } catch {
  }
  try {
    const bridge = getNativeBridge();
    if (bridge && typeof bridge.getItem === 'function') {
      const nVal = bridge.getItem(key);
      if (nVal) {
        try {
          window.localStorage.setItem(key, nVal);
        } catch {
        }
        return nVal;
      }
    }
  } catch {
  }
  return null;
}

function nativePersistSet(key: string, value: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
  }
  try {
    const bridge = getNativeBridge();
    if (bridge && typeof bridge.setItem === 'function') {
      bridge.setItem(key, value);
    }
  } catch {
  }
}

function nativePersistRemove(key: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
  }
  try {
    const bridge = getNativeBridge();
    if (bridge && typeof bridge.removeItem === 'function') {
      bridge.removeItem(key);
    }
  } catch {
  }
}

function readSessionCookiePayload(): { v?: number; u?: any; h?: number } | null {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return null;
  try {
    const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`));
    if (!m || !m[1]) return null;
    const parsed = JSON.parse(decodeURIComponent(m[1]));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeSessionCookiePayload(localUserPayload: { uid: string; email: string; displayName: string; token: string } | null, hasLoggedIn: boolean) {
  if (typeof document === 'undefined') return;
  try {
    const secureFlag = typeof window !== 'undefined' && (window as any).location?.protocol === 'https:' ? '; Secure' : '';
    if (!localUserPayload && !hasLoggedIn) {
      document.cookie = `${SESSION_COOKIE_NAME}=; Max-Age=0; Path=/; SameSite=Lax${secureFlag}`;
      return;
    }
    // Never store raw JWT/access tokens in non-HttpOnly document.cookie
    const safeUserMeta = localUserPayload
      ? {
          uid: localUserPayload.uid,
          email: localUserPayload.email,
          displayName: localUserPayload.displayName,
        }
      : null;
    const payload = {
      v: 1,
      h: hasLoggedIn ? 1 : 0,
      ...(safeUserMeta ? { u: safeUserMeta } : {}),
    };
    const encoded = encodeURIComponent(JSON.stringify(payload));
    if (encoded.length <= 3500) {
      document.cookie = `${SESSION_COOKIE_NAME}=${encoded}; Max-Age=2592000; Path=/; SameSite=Lax${secureFlag}`;
    }
  } catch {
  }
}

function readLocalAccounts(): Record<string, StoredLocalAccount> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = nativePersistGet(LOCAL_ACCOUNTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalAccounts(accounts: Record<string, StoredLocalAccount>) {
  if (typeof window === 'undefined') return;
  try {
    nativePersistSet(LOCAL_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
  }
}

function buildLocalUserObject(payload: { uid: string; email: string; displayName: string; token: string }): any {
  return {
    uid: payload.uid,
    email: payload.email,
    displayName: payload.displayName,
    accessToken: payload.token || 'local_token',
    emailVerified: true,
    isAnonymous: false,
    metadata: {},
    providerData: [],
    refreshToken: '',
    tenantId: null,
    delete: async () => {},
    getIdToken: async () => payload.token || 'local_token',
    getIdTokenResult: async () => ({} as any),
    reload: async () => {},
    toJSON: () => ({}),
  };
}

function getLocalFallbackUser(): any {
  if (typeof window === 'undefined') return null;
  try {
    let raw = nativePersistGet(LOCAL_USER_KEY);
    if (!raw) {
      const cookieData = readSessionCookiePayload();
      if (cookieData?.u?.uid && cookieData?.u?.email) {
        raw = JSON.stringify(cookieData.u);
        nativePersistSet(LOCAL_USER_KEY, raw);
        nativePersistSet('igseek:clean_slate_v6', '1');
        nativePersistSet('igseek:has_logged_in', '1');
      }
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.uid || !parsed?.email) return null;
    return buildLocalUserObject({
      uid: parsed.uid,
      email: parsed.email,
      displayName: parsed.displayName || parsed.email.split('@')[0] || 'User',
      token: parsed.token || 'local_token',
    });
  } catch {
    return null;
  }
}

function setLocalFallbackUser(uid: string, email: string, name?: string, stableToken?: string) {
  const cleanEmail = email.trim();
  const payload = {
    uid,
    email: cleanEmail,
    displayName: name || cleanEmail.split('@')[0] || 'User',
    token: stableToken || `local_token_${uid}_${Date.now()}`,
  };
  if (typeof window !== 'undefined') {
    try {
      nativePersistSet('igseek:clean_slate_v6', '1');
      nativePersistSet(LOCAL_USER_KEY, JSON.stringify(payload));
      nativePersistSet('igseek:has_logged_in', '1');
      writeSessionCookiePayload(payload, true);
    } catch {
    }
  }
  return buildLocalUserObject(payload);
}

function clearLocalFallbackSession() {
  if (typeof window === 'undefined') return;
  try {
    nativePersistRemove(LOCAL_USER_KEY);
    writeSessionCookiePayload(null, Boolean(auth.currentUser));
  } catch {
  }
}

// A large conversation can exceed localStorage. Keep the current version in
// memory for this account, so listeners and the next edit see the same rows.
const volatileChats = new Map<string,{ owner: string; data: Record<string,any> }>();
if (typeof window !== "undefined") window.addEventListener("igseek:cloud-cache-cleared", () => volatileChats.clear());

export function readLocalCollection(collectionName: string): Record<string, any> {
  if (typeof window === 'undefined') return {};
  try {
    const cache = volatileChats.get(collectionName);
    if (cache && cache.owner === syncOwner()) return { ...cache.data };
    const key = `${LOCAL_DB_PREFIX}${collectionName}`;
    const raw = collectionName === 'profiles' ? nativePersistGet(key) : window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

const TOMBSTONE_PREFIX = 'igseek_tombstones_';
const TOMBSTONE_TTL_MS = 45 * 24 * 60 * 60_000;
const TOMBSTONE_MAX = 3000;

function readTombstones(collectionName: string): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${TOMBSTONE_PREFIX}${collectionName}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Remembers ids of documents deleted on this device, so that stale copies coming back from
 * the local cache or the `/api/sync` backup never "resurrect" them in the UI.
 */
export function markDocsDeleted(collectionName: string, ids: Array<string | null | undefined>): void {
  if (typeof window === 'undefined') return;
  const clean = ids.map((id) => String(id || '')).filter(Boolean);
  if (clean.length === 0) return;
  try {
    const now = Date.now();
    const current = readTombstones(collectionName);
    for (const id of clean) current[id] = now;
    const entries = Object.entries(current)
      .filter(([, ts]) => typeof ts === 'number' && now - ts < TOMBSTONE_TTL_MS)
      .sort((a, b) => b[1] - a[1])
      .slice(0, TOMBSTONE_MAX);
    window.localStorage.setItem(`${TOMBSTONE_PREFIX}${collectionName}`, JSON.stringify(Object.fromEntries(entries)));
  } catch {
  }
}

export function unmarkDocsDeleted(collectionName: string, ids: Array<string | null | undefined>): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readTombstones(collectionName);
    let changed = false;
    for (const id of ids) {
      const key = String(id || '');
      if (key && key in current) {
        delete current[key];
        changed = true;
      }
    }
    if (changed) window.localStorage.setItem(`${TOMBSTONE_PREFIX}${collectionName}`, JSON.stringify(current));
  } catch {
  }
}

export function getDeletedDocIds(collectionName: string): Set<string> {
  return new Set(Object.keys(readTombstones(collectionName)));
}

export function writeLocalCollection(collectionName: string, data: Record<string, any>) {
  if (typeof window === 'undefined') return;
  const key = `${LOCAL_DB_PREFIX}${collectionName}`;
  if (collectionName === 'chat_messages' && data && typeof data === 'object') {
    for (const [docId, docVal] of Object.entries(data)) {
      cacheSessionImagesFromDoc(docId, docVal);
    }
  }
  try {
    const serialized = JSON.stringify(data);
    if (collectionName === 'profiles') {
      nativePersistSet(key, serialized);
    } else {
      try {
        window.localStorage.setItem(key, serialized);
        volatileChats.delete(collectionName);
      } catch {
        const owner = syncOwner();
        if (owner && (collectionName === 'chats' || collectionName === 'chat_messages')) {
          volatileChats.set(collectionName,{owner,data:{...data}});
        }
        if (collectionName === 'chat_messages' && data && typeof data === 'object') {
          const entries = Object.entries(data);
          const latestIds = new Set(entries.slice(-6).map(([id]) => id));
          const compact: Record<string, any> = {};
          for (const [docId, docVal] of entries) {
            if (!docVal || typeof docVal !== 'object') {
              compact[docId] = docVal;
              continue;
            }
            const keepInlineImage = latestIds.has(docId);
            compact[docId] = {
              ...docVal,
              images: Array.isArray(docVal.images)
                ? docVal.images.map((img: any) =>
                    !keepInlineImage && img && typeof img.dataUrl === 'string' && img.dataUrl.length > 180_000
                      ? { ...img, dataUrl: '' }
                      : img,
                  )
                : docVal.images,
            };
          }
          try { window.localStorage.setItem(key, JSON.stringify(compact)); } catch { /* use the in-memory copy */ }
        }
      }
    }
    window.dispatchEvent(
      new CustomEvent('igseek:local-db-updated', { detail: { collection: collectionName, table: collectionName } }),
    );
  } catch {
  }
}

let clientFirestore429Until = 0;
const CLIENT_FIRESTORE_429_COOLDOWN_MS = 5 * 60_000;

export function isFirestoreQuotaError(err: unknown): boolean {
  if (!err) return false;
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    code.includes('resource-exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota exceeded') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('429')
  );
}

export function isClientFirestoreQuotaExceeded(): boolean {
  return Date.now() < clientFirestore429Until;
}

export function tripClientFirestoreQuota(): void {
  clientFirestore429Until = Date.now() + CLIENT_FIRESTORE_429_COOLDOWN_MS;
}

function syncOwner(): string | undefined {
  return auth.currentUser?.uid || getLocalFallbackUser()?.uid;
}

async function getActiveAuthToken(): Promise<string | null> {
  try {
    // The sync endpoint only accepts signed Firebase IDs. Device-local
    // sessions stay in their own local collection and never hit the server.
    const user = auth.currentUser;
    if (user) return await withTimeout(user.getIdToken(), 3000, 'auth/token-timeout');
  } catch {
    // Keep the write for the next authenticated retry.
  }
  return null;
}

const syncBackup = createSyncOutbox({
  owner: syncOwner,
  token: getActiveAuthToken,
  storage: () => window.localStorage,
  retry: scheduleSyncOutboxFlush,
});

export const confirmPrimary = syncBackup.confirmPrimary;
export const pendingSyncRows = syncBackup.pendingRows;

export function getPendingSyncDocIds(collectionName: string): Set<string> {
  return typeof window === 'undefined' ? new Set() : syncBackup.pending(collectionName);
}

export async function syncDocToServerApi(
  collection: string,
  docId: string,
  data: Record<string, any>,
): Promise<boolean> {
  if (typeof window === 'undefined' || !auth.currentUser) return false;
  return syncBackup.enqueue({ action: 'upsert', collection, docId, data });
}

let outboxFlushTimer: ReturnType<typeof setTimeout> | null = null;

export async function flushSyncOutbox(): Promise<void> {
  if (typeof window === 'undefined' || !auth.currentUser) return;
  await syncBackup.flush();
}

function scheduleSyncOutboxFlush(delayMs: number): void {
  if (typeof window === 'undefined' || outboxFlushTimer) return;
  outboxFlushTimer = setTimeout(() => {
    outboxFlushTimer = null;
    void flushSyncOutbox();
  }, delayMs);
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void flushSyncOutbox());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void flushSyncOutbox();
  });
  scheduleSyncOutboxFlush(4_000);
}

export async function fetchDocsFromServerApi(
  collectionName: string,
  opts?: { chatId?: string; docId?: string },
): Promise<Array<Record<string, any>>> {
  return (await fetchDocsFromServerApiWithStatus(collectionName, opts)).docs;
}

/**
 * `durable` is true only when the server answered from storage that is shared
 * by every server instance (Postgres / Supabase / a persistent disk). Callers
 * must not treat "missing on the server" as "deleted" unless it is true.
 */
export async function fetchDocsFromServerApiWithStatus(
  collectionName: string,
  opts?: { chatId?: string; docId?: string; isCurrent?: () => boolean },
): Promise<{ docs: Array<Record<string, any>>; durable: boolean }> {
  if (typeof window === 'undefined') return { docs: [], durable: false };
  const owner = syncOwner();
  const current = () => !!owner && owner === syncOwner() && opts?.isCurrent?.() !== false;
  // Only a scoped history read has its own cooldown for write-only failures.
  // Retry-After and 429 always apply to both reads and writes.
  const paused = collectionName === "chat_messages" && opts?.chatId ? syncBackup.readRemaining : syncBackup.remaining;
  if (!current() || paused()) return { docs: [], durable: false };
  const token = await getActiveAuthToken();
  if (!token || !current() || paused()) return { docs: [], durable: false };
  try {
    const params = new URLSearchParams({ collection: collectionName });
    if (opts?.chatId) params.set('chatId', opts.chatId);
    if (opts?.docId) params.set('docId', opts.docId);
    const res = await fetch(`/api/sync?${params.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    syncBackup.observe(res, "read");
    if (!res.ok || !current()) return { docs: [], durable: false };
    const json = (await res.json()) as { docs?: Array<Record<string, any>>; durable?: boolean };
    if (!current() || json?.durable !== true || !Array.isArray(json.docs)) return { docs: [], durable: false };
    const store = readLocalCollection(collectionName);
    const deletedIds = getDeletedDocIds(collectionName);
    const pendingIds = getPendingSyncDocIds(collectionName);
    const liveDocs = json.docs.filter((d) => d?.id && !deletedIds.has(String(d.id)) &&
      (collectionName === "profiles" ? d.id === owner : ownedBy(d, owner!)) &&
      (!opts?.docId || d.id === opts.docId) &&
      (!opts?.chatId || ([d.chat_id,d.chatId].some(v=>v===opts.chatId)&&[d.chat_id,d.chatId].every(v=>!v||v===opts.chatId))));
    let changed = false;
    for (const d of liveDocs) {
      const id = String(d.id);
      const local = store[id];
      // Never let an older server copy overwrite a newer local edit that is
      // still waiting in the outbox (or simply newer).
      if (keepLocal(local, d, pendingIds.has(id))) continue;
      store[id] = { ...(local || {}), ...d };
      changed = true;
    }
    if (changed) {
      writeLocalCollection(collectionName, store);
    }
    return { docs: liveDocs, durable: json.durable === true };
  } catch {
    if (current()) syncBackup.observe(undefined, "read");
    return { docs: [], durable: false };
  }
}

export async function deleteDocsFromServerApi(
  collectionName: string,
  opts: { docId?: string; chatId?: string; field?: string; value?: any },
): Promise<boolean> {
  if (typeof window === 'undefined' || !auth.currentUser) return false;
  return syncBackup.enqueue({ action: 'delete', collection: collectionName, ...opts });
}

function isUsingLocalDb(): boolean {
  return (!auth.currentUser && Boolean(getLocalFallbackUser())) || isClientFirestoreQuotaExceeded();
}

const authListeners = new Set<(event: string, session: any) => void>();

function notifyAuthListeners(event: string, user: any) {
  const session = userToSession(user);
  for (const cb of Array.from(authListeners)) {
    try {
      cb(event, session);
    } catch {
    }
  }
}

function userToSession(u: User | null) {
  if (!u) return null;
  return {
    access_token: (u as any).accessToken || u.uid,
    token_type: 'bearer',
    user: {
      id: u.uid,
      email: u.email ?? '',
      user_metadata: {
        full_name: u.displayName ?? '',
        name: u.displayName ?? '',
      },
    },
  };
}

async function userToFreshSession(u: any) {
  if (!u) return null;
  let token = (u as any).accessToken || u.uid;
  if (typeof u.getIdToken === 'function') {
    try {
      token = await withTimeout(u.getIdToken(), 3500, 'auth/token-timeout');
    } catch {
      token = (u as any).accessToken || u.uid;
    }
  }
  return {
    access_token: token,
    token_type: 'bearer',
    user: {
      id: u.uid,
      email: u.email ?? '',
      user_metadata: {
        full_name: u.displayName ?? '',
        name: u.displayName ?? '',
      },
    },
  };
}

function cleanObjectForFirestore(obj: any): any {
  if (obj === undefined) return null;
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj
      .filter((v) => v !== undefined)
      .map(cleanObjectForFirestore);
  }
  const clean: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) {
      const res = cleanObjectForFirestore(val);
      if (res !== undefined) {
        clean[key] = res;
      }
    }
  }
  return clean;
}

class FirestoreQueryBuilder<T = any> {
  private collectionName: string;
  private filters: Array<{ field: string; op: any; value: any }> = [];
  private orderBys: Array<{ field: string; direction: 'asc' | 'desc' }> = [];
  private limitCount?: number;

  constructor(collectionName: string) {
    this.collectionName = collectionName;
  }

  select(_columns = '*') {
    return this;
  }

  eq(field: string, value: any) {
    this.filters.push({ field, op: '==', value });
    return this;
  }

  gt(field: string, value: any) {
    this.filters.push({ field, op: '>', value });
    return this;
  }

  in(field: string, values: any[]) {
    this.filters.push({ field, op: 'in', value: values });
    return this;
  }

  not(field: string, _op: string, value: any) {
    if (value === null) {
      this.filters.push({ field, op: '!=', value: null });
    } else {
      this.filters.push({ field, op: '!=', value });
    }
    return this;
  }

  order(field: string, { ascending = true }: { ascending?: boolean } = {}) {
    this.orderBys.push({ field, direction: ascending ? 'asc' : 'desc' });
    return this;
  }

  limit(count: number) {
    this.limitCount = count;
    return this;
  }

  private applyFiltersAndSort(items: any[]): any[] {
    let out = items;
    const activeUid = auth.currentUser?.uid || getLocalFallbackUser()?.uid;
    for (const f of this.filters) {
      if (f.op === '==') {
        out = out.filter((i: any) => {
          if (f.field === 'user_id' || f.field === 'userId') {
            return i.user_id === f.value || i.userId === f.value || (!i.user_id && !i.userId && activeUid === f.value);
          }
          if (f.field === 'chat_id' || f.field === 'chatId') {
            return i.chat_id === f.value || i.chatId === f.value;
          }
          return i[f.field] === f.value;
        });
      }
      if (f.op === '!=') out = out.filter((i: any) => i[f.field] !== f.value);
      if (f.op === '>') out = out.filter((i: any) => i[f.field] > f.value);
      if (f.op === 'in') out = out.filter((i: any) => Array.isArray(f.value) && f.value.includes(i[f.field]));
    }
    for (const o of this.orderBys) {
      out.sort((a: any, b: any) => {
        if (a[o.field] < b[o.field]) return o.direction === 'asc' ? -1 : 1;
        if (a[o.field] > b[o.field]) return o.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    if (this.limitCount && out.length > this.limitCount) {
      out = out.slice(0, this.limitCount);
    }
    return out;
  }

  private async readFallbackCollectionItems(): Promise<T[]> {
    const chatIdFilter = this.filters.find((f) => (f.field === 'chat_id' || f.field === 'chatId') && f.op === '==');
    const idFilter = this.filters.find((f) => f.field === 'id' && f.op === '==');
    await fetchDocsFromServerApi(this.collectionName, {
      chatId: typeof chatIdFilter?.value === 'string' ? chatIdFilter.value : undefined,
      docId: typeof idFilter?.value === 'string' ? idFilter.value : undefined,
    }).catch(() => []);
    const store = readLocalCollection(this.collectionName);
    const items = Object.entries(store).map(([id, raw]) => normalizeDocData<T>(id, raw));
    return this.applyFiltersAndSort(items);
  }

  private async waitAuthReadyIfNeeded(): Promise<void> {
    if (auth.currentUser || getLocalFallbackUser()) return;
    try {
      if (typeof (auth as any).authStateReady === 'function') {
        await Promise.race([
          (auth as any).authStateReady(),
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
    } catch {
    }
  }

  async maybeSingle(): Promise<{ data: T | null; error: Error | null }> {
    await this.waitAuthReadyIfNeeded();
    const localUser = getLocalFallbackUser();
    if (!auth.currentUser && !localUser) {
      return { data: null, error: null };
    }
    if (isUsingLocalDb()) {
      const filtered = await this.readFallbackCollectionItems();
      return { data: filtered.length > 0 ? filtered[0] : null, error: null };
    }

    try {
      const idFilter = this.filters.find((f) => f.field === 'id' && f.op === '==');
      if (idFilter && typeof idFilter.value === 'string') {
        const snap = await withTimeout(getDoc(doc(db, this.collectionName, idFilter.value)), 4500, 'firestore/timeout');
        if (!snap.exists()) {
          const fallbackItems = await this.readFallbackCollectionItems();
          return { data: fallbackItems.length > 0 ? fallbackItems[0] : null, error: null };
        }
        const store = readLocalCollection(this.collectionName);
        const incoming = snap.data() as Record<string, any>;
        if (!keepLocal(store[snap.id], incoming, getPendingSyncDocIds(this.collectionName).has(snap.id))) {
          store[snap.id] = { ...(store[snap.id] || {}), ...incoming };
          writeLocalCollection(this.collectionName, store);
        }
        const normalized = normalizeDocData<T>(snap.id, store[snap.id]);
        return { data: normalized, error: null };
      }

      const res = await this.execute();
      if (res.error) return { data: null, error: res.error };
      const first = res.data && res.data.length > 0 ? res.data[0] : null;
      return { data: first, error: null };
    } catch (e: any) {
      if (isFirestoreQuotaError(e)) {
        tripClientFirestoreQuota();
      }
      const fallbackItems = await this.readFallbackCollectionItems();
      return { data: fallbackItems.length > 0 ? fallbackItems[0] : null, error: null };
    }
  }

  async single(): Promise<{ data: T | null; error: Error | null }> {
    const res = await this.maybeSingle();
    if (!res.data && !res.error) {
      return { data: null, error: new Error('Document not found') };
    }
    return res;
  }

  async then<TResult1 = { data: T[] | null; error: Error | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: T[] | null; error: Error | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    const result = await this.execute();
    if (onfulfilled) return onfulfilled(result);
    return result as any;
  }

  private fitRecordToFirestoreLimit(toSave: Record<string, any>): Record<string, any> {
    cacheSessionImagesFromDoc(String(toSave?.id || ''), toSave);
    const MAX_BYTES = 960_000;
    const rawStr = (() => {
      try {
        return JSON.stringify(toSave);
      } catch {
        return '';
      }
    })();
    if (rawStr.length < 350_000) return toSave;

    const encoder = new TextEncoder();
    const byteLen = (obj: any) => {
      try {
        return encoder.encode(JSON.stringify(obj)).length;
      } catch {
        return 0;
      }
    };

    if (encoder.encode(rawStr).length <= MAX_BYTES) return toSave;

    const trimmed: Record<string, any> = { ...toSave };

    if (typeof trimmed.content === 'string' && trimmed.content.length > 200_000) {
      trimmed.content = trimmed.content.replace(
        /!\[([^\]]*)\]\((data:[^)]+)\)/g,
        (fullMatch, alt, url) => (url.length > 180_000 ? `[Attachment] **${alt || 'image'}** *(saved locally)*` : fullMatch),
      );
    }

    if (byteLen(trimmed) > MAX_BYTES && Array.isArray(trimmed.variants)) {
      trimmed.variants = trimmed.variants.map((v: any, idx: number, arr: any[]) => {
        if (idx === arr.length - 1 || !v || !Array.isArray(v.images)) return v;
        return {
          ...v,
          images: v.images.map((img: any) =>
            img && typeof img.dataUrl === 'string' && img.dataUrl.length > 220_000
              ? { ...img, dataUrl: '' }
              : img,
          ),
        };
      });
    }

    if (byteLen(trimmed) > MAX_BYTES && Array.isArray(trimmed.images)) {
      trimmed.images = trimmed.images.map((img: any) => {
        if (img && typeof img.dataUrl === 'string' && img.dataUrl.length > 750_000) {
          return { ...img, dataUrl: '' };
        }
        return img;
      });
    }

    if (byteLen(trimmed) > MAX_BYTES && Array.isArray(trimmed.gmail_events)) {
      trimmed.gmail_events = trimmed.gmail_events.map((g: any) => ({
        ...g,
        attachments: Array.isArray(g?.attachments)
          ? g.attachments.map((a: any) => ({ filename: a?.filename, mimeType: a?.mimeType }))
          : undefined,
      }));
    }

    if (byteLen(trimmed) > MAX_BYTES && typeof trimmed.content === 'string' && trimmed.content.length > 300_000) {
      trimmed.content = `${trimmed.content.slice(0, 300_000)}\n\n…[truncated for cloud sync]`;
    }
    if (byteLen(trimmed) > MAX_BYTES && typeof trimmed.reasoning === 'string' && trimmed.reasoning.length > 100_000) {
      trimmed.reasoning = `${trimmed.reasoning.slice(0, 100_000)}…`;
    }

    return trimmed;
  }

  private async execute(): Promise<{ data: T[] | null; error: Error | null }> {
    await this.waitAuthReadyIfNeeded();
    const localUser = getLocalFallbackUser();
    if (!auth.currentUser && !localUser) {
      return { data: [], error: null };
    }
    if (isUsingLocalDb()) {
      const items = await this.readFallbackCollectionItems();
      return { data: items, error: null };
    }

    const ownedCollections = new Set([
      'chats',
      'chat_messages',
      'projects',
      'engine_projects',
      'library_files',
      'memories',
      'payments',
      'flow_tasks',
      'flow_scenarios',
    ]);
    const isOwned = ownedCollections.has(this.collectionName);
    const activeUid = auth.currentUser?.uid;
    const effectiveFilters = [...this.filters];
    if (
      activeUid &&
      isOwned &&
      !effectiveFilters.some((f) => f.field === 'user_id' || f.field === 'userId')
    ) {
      effectiveFilters.unshift({ field: 'user_id', op: '==', value: activeUid });
    }

    const runClientFilteredPrimaryQuery = async () => {
      const primaryFilter =
        effectiveFilters.find((f) => f.field === 'user_id' || f.field === 'userId') ?? effectiveFilters[0];
      if (!primaryFilter) {
        return null;
      }

      let items: any[] = [];
      if (isOwned && (primaryFilter.field === 'user_id' || primaryFilter.field === 'userId') && primaryFilter.op === '==') {
        const chat = this.collectionName === 'chat_messages' &&
          effectiveFilters.find(f => f.field === 'chat_id' && f.op === '==');
        const primarySnap = await withTimeout(
          getDocs(query(collection(db, this.collectionName), where(primaryFilter.field, '==', primaryFilter.value),
            ...(chat ? [where('chat_id', '==', chat.value)] : []))),
          6000,
          'firestore/timeout',
        );
        const seen = new Set<string>();
        const store = readLocalCollection(this.collectionName);
        const pending = getPendingSyncDocIds(this.collectionName);
        const deleted = getDeletedDocIds(this.collectionName);
        for (const d of (primarySnap as any).docs) {
          if (seen.has(d.id) || deleted.has(d.id)) continue;
          seen.add(d.id);
          if (!keepLocal(store[d.id], d.data(), pending.has(d.id))) {
            store[d.id] = { ...(store[d.id] || {}), ...d.data() };
          }
          items.push(normalizeDocData<T>(d.id, store[d.id]));
        }
        if (seen.size > 0) {
          writeLocalCollection(this.collectionName, store);
        }
      } else {
        const baseQuery = query(
          collection(db, this.collectionName),
          where(primaryFilter.field, primaryFilter.op, primaryFilter.value),
        );
        const snap = (await withTimeout(getDocs(baseQuery), 6000, 'firestore/timeout')) as any;
        items = snap.docs.map((d: any) => normalizeDocData<T>(d.id, d.data()));
      }

      // Merge locally cached items (e.g. saved offline or before Firestore sync finished)
      if (['chat_messages', 'chats', 'projects'].includes(this.collectionName)) {
        const deleted = getDeletedDocIds(this.collectionName);
        const localStore = readLocalCollection(this.collectionName);
        const existingIds = new Set(items.map((x: any) => String(x?.id || '')));
        for (const [id, raw] of Object.entries(localStore)) {
          if (!deleted.has(id) && !existingIds.has(id) && ownedBy(raw, activeUid || "")) {
            items.push(normalizeDocData<T>(id, raw));
          }
        }
      }

      const activeUidForMatch = auth.currentUser?.uid || getLocalFallbackUser()?.uid;
      for (const f of effectiveFilters) {
        if (f === primaryFilter && this.collectionName !== 'chat_messages' && this.collectionName !== 'chats') continue;
        if (f.op === '==') {
          items = items.filter((i: any) => {
            if (f.field === 'user_id' || f.field === 'userId') {
              return i.user_id === f.value || i.userId === f.value || (!i.user_id && !i.userId && activeUidForMatch === f.value);
            }
            if (f.field === 'chat_id' || f.field === 'chatId') {
              return i.chat_id === f.value || i.chatId === f.value;
            }
            return i[f.field] === f.value;
          });
        }
        if (f.op === '!=') items = items.filter((i: any) => i[f.field] !== f.value);
        if (f.op === '>') items = items.filter((i: any) => i[f.field] > f.value);
        if (f.op === 'in') items = items.filter((i: any) => Array.isArray(f.value) && f.value.includes(i[f.field]));
      }

      // If Firestore + local store returned empty for a specific chat_messages query, try server API fallback
      if (items.length === 0 && this.collectionName === 'chat_messages') {
        const fallback = await this.readFallbackCollectionItems();
        if (fallback.length > 0) {
          items = fallback as any[];
        }
      }

      for (const o of this.orderBys) {
        items.sort((a: any, b: any) => {
          const av = a[o.field] ?? (o.field === 'position' ? (a.created_at || a.createdAt || 0) : '');
          const bv = b[o.field] ?? (o.field === 'position' ? (b.created_at || b.createdAt || 0) : '');
          if (av < bv) return o.direction === 'asc' ? -1 : 1;
          if (av > bv) return o.direction === 'asc' ? 1 : -1;
          return 0;
        });
      }

      if (this.limitCount && items.length > this.limitCount) {
        items = items.slice(0, this.limitCount);
      }

      return items as T[];
    };

    const needsCompositeIndex =
      effectiveFilters.length > 1 || (effectiveFilters.length >= 1 && this.orderBys.length > 0);
    if (needsCompositeIndex) {
      try {
        const items = await runClientFilteredPrimaryQuery();
        if (items !== null) return { data: items, error: null };
      } catch (err: any) {
        if (isFirestoreQuotaError(err)) {
          tripClientFirestoreQuota();
        }
        const fallbackItems = await this.readFallbackCollectionItems();
        return { data: fallbackItems, error: null };
      }
    }

    try {
      const q = collection(db, this.collectionName) as any;
      const constraints: any[] = [];

      for (const f of effectiveFilters) {
        constraints.push(where(f.field, f.op, f.value));
      }

      for (const o of this.orderBys) {
        constraints.push(orderBy(o.field, o.direction));
      }

      const finalQuery = constraints.length > 0 ? query(q, ...constraints) : q;
      const snap = (await withTimeout(getDocs(finalQuery), 6000, 'firestore/timeout')) as any;
      const store = readLocalCollection(this.collectionName);
      let items = snap.docs.map((d: any) => {
        store[d.id] = { ...(store[d.id] || {}), ...(d.data() as any) };
        return normalizeDocData<T>(d.id, d.data());
      });
      if (snap.docs.length > 0) {
        writeLocalCollection(this.collectionName, store);
      }
      if (this.limitCount && items.length > this.limitCount) {
        items = items.slice(0, this.limitCount);
      }
      return { data: items, error: null };
    } catch (err: any) {
      if (isFirestoreQuotaError(err)) {
        tripClientFirestoreQuota();
        const fallbackItems = await this.readFallbackCollectionItems();
        return { data: fallbackItems, error: null };
      }
      if (err?.message?.includes('permission') || err?.code === 'permission-denied') {
        const fallbackItems = await this.readFallbackCollectionItems();
        return { data: fallbackItems, error: null };
      }
      try {
        const items = await runClientFilteredPrimaryQuery();
        if (items !== null) return { data: items, error: null };
        const fallbackItems = await this.readFallbackCollectionItems();
        return { data: fallbackItems, error: null };
      } catch (innerErr: any) {
        if (isFirestoreQuotaError(innerErr)) {
          tripClientFirestoreQuota();
        }
        const fallbackItems = await this.readFallbackCollectionItems();
        return { data: fallbackItems, error: null };
      }
    }
  }

  insert(record: any) {
    const execInsert = async () => {
      const owner = auth.currentUser?.uid;
      const records = Array.isArray(record) ? record : [record];
      const inserted: any[] = [];
      const store = readLocalCollection(this.collectionName);

      const prepareRecord = (r: any) => {
        let toSave: any = cleanObjectForFirestore({ ...(r as any) });
        const docId = toSave.id || `${this.collectionName}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        delete toSave.id;

        const nowIso = new Date().toISOString();
        if (!toSave.created_at && !toSave.createdAt) {
          toSave.created_at = nowIso;
          toSave.createdAt = nowIso;
        }
        if (!toSave.updated_at && !toSave.updatedAt) {
          toSave.updated_at = nowIso;
          toSave.updatedAt = nowIso;
        }

        if (toSave.user_id && !toSave.userId) toSave.userId = toSave.user_id;
        if (toSave.userId && !toSave.user_id) toSave.user_id = toSave.userId;
        if (toSave.chat_id && !toSave.chatId) toSave.chatId = toSave.chat_id;
        if (toSave.chatId && !toSave.chat_id) toSave.chat_id = toSave.chatId;
        if (toSave.chat_type && !toSave.chatType) toSave.chatType = toSave.chat_type;
        if (toSave.chatType && !toSave.chat_type) toSave.chat_type = toSave.chatType;
        if ('project_id' in toSave && !('projectId' in toSave)) toSave.projectId = toSave.project_id;
        if ('projectId' in toSave && !('project_id' in toSave)) toSave.project_id = toSave.projectId;
        if ('is_saved' in toSave && !('isSaved' in toSave)) toSave.isSaved = toSave.is_saved;
        if ('isSaved' in toSave && !('is_saved' in toSave)) toSave.is_saved = toSave.isSaved;

        toSave = this.fitRecordToFirestoreLimit(toSave);
        unmarkDocsDeleted(this.collectionName, [docId]);
        store[docId] = { ...(store[docId] || {}), ...toSave };
        void syncDocToServerApi(this.collectionName, docId, toSave);
        return { docId, toSave, normalized: normalizeDocData(docId, toSave) };
      };

      const preparedList = records.map(prepareRecord);
      writeLocalCollection(this.collectionName, store);

      if (isUsingLocalDb()) {
        for (const p of preparedList) {
          inserted.push(p.normalized);
        }
        return {
          data: Array.isArray(record) ? inserted : inserted[0],
          error: null,
        };
      }

      try {
        for (const p of preparedList) {
          try {
            if (owner && auth.currentUser?.uid === owner) {
              const ref = doc(db, this.collectionName, p.docId);
              const write = this.collectionName === 'profiles'
                ? setDoc(ref, p.toSave, { merge: true })
                : setDoc(ref, p.toSave);
              await bounded(write.then(() => confirmPrimary(owner, this.collectionName, new Map([[p.docId, p.toSave]]))), 4000);
            }
          } catch (writeErr: any) {
            if (isFirestoreQuotaError(writeErr)) {
              tripClientFirestoreQuota();
            }
          }
          inserted.push(p.normalized);
        }

        return {
          data: Array.isArray(record) ? inserted : inserted[0],
          error: null,
        };
      } catch {
        for (const p of preparedList) {
          if (!inserted.includes(p.normalized)) inserted.push(p.normalized);
        }
        return {
          data: Array.isArray(record) ? inserted : inserted[0],
          error: null,
        };
      }
    };

    const p: any = execInsert();
    p.select = (_cols?: any) => ({
      single: async (_arg?: any) => {
        const res = await p;
        return {
          data: Array.isArray(res.data) ? res.data[0] : res.data,
          error: res.error ?? null,
        };
      },
      maybeSingle: async (_arg?: any) => {
        const res = await p;
        return {
          data: Array.isArray(res.data) ? res.data[0] : res.data,
          error: res.error ?? null,
        };
      },
    });
    return p;
  }

  update(patch: any) {
    const cleanedPatch = this.fitRecordToFirestoreLimit(cleanObjectForFirestore(patch));
    delete cleanedPatch.id;
    if ('project_id' in cleanedPatch && !('projectId' in cleanedPatch)) {
      cleanedPatch.projectId = cleanedPatch.project_id;
    } else if ('projectId' in cleanedPatch && !('project_id' in cleanedPatch)) {
      cleanedPatch.project_id = cleanedPatch.projectId;
    }
    if ('is_saved' in cleanedPatch && !('isSaved' in cleanedPatch)) {
      cleanedPatch.isSaved = cleanedPatch.is_saved;
    } else if ('isSaved' in cleanedPatch && !('is_saved' in cleanedPatch)) {
      cleanedPatch.is_saved = cleanedPatch.isSaved;
    }
    if ('chat_type' in cleanedPatch && !('chatType' in cleanedPatch)) {
      cleanedPatch.chatType = cleanedPatch.chat_type;
    } else if ('chatType' in cleanedPatch && !('chat_type' in cleanedPatch)) {
      cleanedPatch.chat_type = cleanedPatch.chatType;
    }
    if (Object.keys(cleanedPatch).length && !cleanedPatch.updated_at && !cleanedPatch.updatedAt) {
      cleanedPatch.updated_at = new Date().toISOString();
    }
    if ('updated_at' in cleanedPatch && !('updatedAt' in cleanedPatch)) {
      cleanedPatch.updatedAt = cleanedPatch.updated_at;
    } else if ('updatedAt' in cleanedPatch && !('updated_at' in cleanedPatch)) {
      cleanedPatch.updated_at = cleanedPatch.updatedAt;
    }
    return {
      eq: async (field: string, value: any) => {
        if (!cleanedPatch || Object.keys(cleanedPatch).length === 0) {
          return { error: null };
        }
        const store = readLocalCollection(this.collectionName);
        if (field === 'id') {
          store[value] = { ...(store[value] || {}), ...cleanedPatch };
          void syncDocToServerApi(this.collectionName, String(value), store[value]);
        } else {
          const uid = auth.currentUser?.uid || getLocalFallbackUser()?.uid;
          for (const [docId, docData] of Object.entries(store)) {
            const row = docData as any;
            if (row?.[field] === value && (!uid || field === 'user_id' || field === 'userId' || row.user_id === uid || row.userId === uid)) {
              store[docId] = { ...row, ...cleanedPatch };
              void syncDocToServerApi(this.collectionName, docId, store[docId]);
            }
          }
        }
        writeLocalCollection(this.collectionName, store);

        if (isUsingLocalDb()) {
          return { error: null };
        }

        try {
          if (field === 'id') {
            try {
              const owner = auth.currentUser?.uid;
              await bounded(updateDoc(doc(db, this.collectionName, value), cleanedPatch).then(() => {
                if (owner) confirmPrimary(owner, this.collectionName, new Map([[String(value), cleanedPatch]]));
              }), 4000);
            } catch (updErr: any) {
              if (isFirestoreQuotaError(updErr)) {
                tripClientFirestoreQuota();
                return { error: null };
              }
              if (this.collectionName === 'profiles' && (updErr?.code === 'not-found' || String(updErr?.message || '').includes('No document to update'))) {
                await setDoc(doc(db, this.collectionName, value), { id: value, ...cleanedPatch }, { merge: true });
              } else {
                throw updErr;
              }
            }
            return { error: null };
          }
          const uid = auth.currentUser?.uid;
          const constraints: any[] = [where(field, '==', value)];
          if (uid && field !== 'user_id' && field !== 'userId') {
            constraints.unshift(where('user_id', '==', uid));
          }
          const snap = await getDocs(query(collection(db, this.collectionName), ...constraints));
          for (const d of snap.docs) {
            await updateDoc(d.ref, cleanedPatch);
          }
          return { error: null };
        } catch (err: any) {
          if (isFirestoreQuotaError(err)) {
            tripClientFirestoreQuota();
            return { error: null };
          }
          return { error: null };
        }
      },
    };
  }

  delete() {
    const cleanLocal = (field: string, value: any) => {
      const store = readLocalCollection(this.collectionName);
      if (field === 'id') {
        delete store[value];
        markDocsDeleted(this.collectionName, [String(value)]);
        void deleteDocsFromServerApi(this.collectionName, { docId: String(value) });
      } else {
        const removedIds: string[] = [];
        const uid = getLocalFallbackUser()?.uid || auth.currentUser?.uid;
        for (const [docId, docData] of Object.entries(store)) {
          const row = docData as any;
          const matchesField =
            row?.[field] === value || (field === 'chat_id' && row?.chatId === value);
          if (
            matchesField &&
            (!uid || field === 'user_id' || field === 'userId' || row.user_id === uid || row.userId === uid)
          ) {
            delete store[docId];
            removedIds.push(docId);
          }
        }
        markDocsDeleted(this.collectionName, removedIds);
        if (field === 'chat_id' || field === 'chatId') {
          void deleteDocsFromServerApi(this.collectionName, { chatId: String(value) });
        } else {
          void deleteDocsFromServerApi(this.collectionName, { field, value });
        }
      }
      writeLocalCollection(this.collectionName, store);
    };

    const deleteByOwnerFilter = async (uid: string, field: string, value: any) => {
      if (isClientFirestoreQuotaExceeded()) return;
      const seen = new Set<string>();
      const refs: any[] = [];
      try {
        const snap = await getDocs(query(collection(db, this.collectionName), where('user_id', '==', uid)));
        for (const d of snap.docs) {
          if (seen.has(d.id)) continue;
          const data = d.data() as any;
          const matches =
            data?.[field] === value || (field === 'chat_id' && data?.chatId === value);
          if (matches) {
            seen.add(d.id);
            refs.push(d.ref);
          }
        }
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          tripClientFirestoreQuota();
        }
      }
      markDocsDeleted(this.collectionName, Array.from(seen));
      await Promise.all(
        refs.map((r) => deleteDoc(r).catch(() => {})),
      );
    };

    return {
      eq: (field: string, value: any) => {
        const execDelete = async () => {
          cleanLocal(field, value);
          if (isUsingLocalDb() || !auth.currentUser) {
            return { error: null };
          }

          const uid = auth.currentUser.uid;
          try {
            if (field === 'id') {
              try {
                await deleteDoc(doc(db, this.collectionName, value));
                return { error: null };
              } catch (idErr: any) {
                if (isFirestoreQuotaError(idErr)) {
                  tripClientFirestoreQuota();
                }
                return { error: null };
              }
            } else {
              try {
                const constraints: any[] = [where(field, '==', value)];
                if (field !== 'user_id' && field !== 'userId') {
                  constraints.unshift(where('user_id', '==', uid));
                }
                const snap = await getDocs(query(collection(db, this.collectionName), ...constraints));
                markDocsDeleted(this.collectionName, snap.docs.map((d) => d.id));
                await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
              } catch (err) {
                if (isFirestoreQuotaError(err)) {
                  tripClientFirestoreQuota();
                } else {
                  await deleteByOwnerFilter(uid, field, value);
                }
              }
            }
            return { error: null };
          } catch (err: any) {
            if (isFirestoreQuotaError(err)) {
              tripClientFirestoreQuota();
            }
            return { error: null };
          }
        };

        return {
          then<TResult1 = { error: any }, TResult2 = never>(
            onfulfilled?: ((value: { error: any }) => TResult1 | PromiseLike<TResult1>) | null,
            onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
          ): Promise<TResult1 | TResult2> {
            return execDelete().then(onfulfilled, onrejected);
          },
          gt: async (gtField: string, gtValue: any) => {
            const store = readLocalCollection(this.collectionName);
            const gtRemovedIds: string[] = [];
            const uidLocal = getLocalFallbackUser()?.uid || auth.currentUser?.uid;
            for (const [docId, docData] of Object.entries(store)) {
              const row = docData as any;
              if (
                row?.[field] === value &&
                row?.[gtField] > gtValue &&
                (!uidLocal || field === 'user_id' || field === 'userId' || row.user_id === uidLocal || row.userId === uidLocal)
              ) {
                delete store[docId];
                gtRemovedIds.push(docId);
              }
            }
            writeLocalCollection(this.collectionName, store);
            markDocsDeleted(this.collectionName, gtRemovedIds);
            for (const docId of gtRemovedIds) {
              void deleteDocsFromServerApi(this.collectionName, { docId });
            }
            if (isUsingLocalDb() || !auth.currentUser) {
              return { error: null };
            }
            try {
              const uid = auth.currentUser.uid;
              let docsToCheck: any[] = [];
              try {
                const constraints: any[] = [where(field, '==', value)];
                if (field !== 'user_id' && field !== 'userId') {
                  constraints.unshift(where('user_id', '==', uid));
                }
                const snap = await getDocs(query(collection(db, this.collectionName), ...constraints));
                docsToCheck = snap.docs;
              } catch {
                const snap = await getDocs(
                  query(collection(db, this.collectionName), where('user_id', '==', uid)),
                );
                docsToCheck = snap.docs.filter((d) => (d.data() as any)?.[field] === value);
              }
              const remoteToDelete = docsToCheck.filter((d) => (d.data() as any)?.[gtField] > gtValue);
              markDocsDeleted(this.collectionName, remoteToDelete.map((d) => d.id));
              for (const d of remoteToDelete) {
                if (!gtRemovedIds.includes(d.id)) void deleteDocsFromServerApi(this.collectionName, { docId: d.id });
              }
              await Promise.all(remoteToDelete.map((d) => deleteDoc(d.ref).catch(() => {})));
              return { error: null };
            } catch (err: any) {
              return { error: err };
            }
          },
        };
      },
      in: async (field: string, values: any[]) => {
        if (!Array.isArray(values) || values.length === 0) {
          return { error: null };
        }
        {
          // Always purge the local cache and the `/api/sync` backup, otherwise deleted docs
          // come back on the next snapshot/refresh (e.g. edited-away replies piling up again).
          const store = readLocalCollection(this.collectionName);
          const removedIds: string[] = [];
          if (field === 'id') {
            for (const val of values) {
              delete store[val];
              removedIds.push(String(val));
            }
          } else {
            const uid = getLocalFallbackUser()?.uid || auth.currentUser?.uid;
            for (const [docId, docData] of Object.entries(store)) {
              const row = docData as any;
              if (values.includes(row?.[field]) && (!uid || row.user_id === uid || row.userId === uid)) {
                delete store[docId];
                removedIds.push(docId);
              }
            }
          }
          markDocsDeleted(this.collectionName, removedIds);
          writeLocalCollection(this.collectionName, store);
          for (const docId of removedIds) {
            void deleteDocsFromServerApi(this.collectionName, { docId });
          }
          if (field !== 'id') {
            for (const val of values) {
              void deleteDocsFromServerApi(this.collectionName, { field, value: val });
            }
          }
        }
        if (isUsingLocalDb()) {
          return { error: null };
        }

        try {
          if (field === 'id') {
            for (const val of values) {
              try {
                await deleteDoc(doc(db, this.collectionName, val));
              } catch {
              }
            }
          } else {
            const uid = auth.currentUser?.uid;
            const constraints: any[] = [where(field, 'in', values.slice(0, 30))];
            if (uid && field !== 'user_id' && field !== 'userId') {
              constraints.unshift(where('user_id', '==', uid));
            }
            const snap = await getDocs(
              query(collection(db, this.collectionName), ...constraints),
            );
            markDocsDeleted(this.collectionName, snap.docs.map((d) => d.id));
            for (const d of snap.docs) {
              try {
                await deleteDoc(d.ref);
              } catch {
              }
            }
          }
          return { error: null };
        } catch (err: any) {
          return { error: err };
        }
      },
    };
  }
}

export function formatAuthError(err: unknown, lang: string = 'en'): string {
  if (!err) return '';
  const message = err instanceof Error ? err.message : String(err);
  const code = (err as any)?.code || '';
  const l = (['en', 'ru', 'es', 'fr', 'ar'].includes(lang) ? lang : 'en') as 'en' | 'ru' | 'es' | 'fr' | 'ar';

  const authTranslations: Record<string, Record<'en' | 'ru' | 'es' | 'fr' | 'ar', string>> = {
    'webview-google-blocked': {
      en: 'Google sign-in is blocked inside the APK WebView by Google policy. Please sign in or register using your email and password below.',
      ru: 'Вход через Google заблокирован политикой Google внутри WebView APK. Войдите или зарегистрируйтесь по почте и паролю.',
      es: 'El acceso con Google está bloqueado dentro del WebView del APK. Inicia sesión o regístrate con tu correo y contraseña.',
      fr: 'La connexion Google est bloquée dans le WebView APK par la politique Google. Connectez-vous ou inscrivez-vous par e-mail.',
      ar: 'تسجيل الدخول عبر Google محظور داخل WebView للتطبيق. يرجى الدخول أو التسجيل بالبريد الإلكتروني وكلمة المرور.',
    },
    'auth-timeout': {
      en: 'Authentication timed out. Please try again or use email sign-in.',
      ru: 'Время ожидания авторизации истекло. Попробуйте ещё раз или войдите по почте.',
      es: 'Se agotó el tiempo de espera. Inténtalo de nuevo o usa el correo.',
      fr: 'La connexion a expiré. Réessayez ou utilisez la connexion par e-mail.',
      ar: 'انتهت مهلة المصادقة. حاول مرة أخرى أو استخدم البريد الإلكتروني.',
    },
    'password-reset-unavailable': {
      en: 'Password reset by email is currently unavailable. Please contact support or register a new account.',
      ru: 'Сброс пароля по почте сейчас недоступен. Обратитесь в поддержку или создайте новый аккаунт.',
      es: 'El restablecimiento por correo no está disponible ahora. Contacta con soporte o crea una cuenta nueva.',
      fr: 'La réinitialisation par e-mail est indisponible. Contactez le support ou créez un nouveau compte.',
      ar: 'إعادة تعيين كلمة المرور عبر البريد غير متاحة حاليًا. تواصل مع الدعم أو أنشئ حسابًا جديدًا.',
    },
    'operation-not-allowed': {
      en: 'Email/Password sign-in is not enabled in Firebase Console yet (Authentication → Sign-in method → Email/Password). Use "Sign in with Google" for instant cloud sync across all devices.',
      ru: 'Вход и регистрация по почте ещё не включены в Firebase Console (Authentication → Sign-in method → Email/Password). Пока войдите через Google — он сразу синхронизирует все данные между сайтом и Android.',
      es: 'El acceso con correo y contraseña aún no está activado en Firebase Console. Usa «Iniciar sesión con Google» para sincronizar en todos tus dispositivos.',
      fr: 'La connexion par e-mail/mot de passe n’est pas encore activée dans la console Firebase. Utilisez « Se connecter avec Google » pour la synchronisation cloud.',
      ar: 'تسجيل الدخول بالبريد وكلمة المرور غير مفعّل بعد في Firebase Console. استخدم «تسجيل الدخول عبر Google» للمزامنة السحابية.',
    },
    'invalid-credential': {
      en: 'Invalid email address or password. Please check your details.',
      ru: 'Неверный адрес почты или пароль. Пожалуйста, проверьте введённые данные.',
      es: 'Correo o contraseña incorrectos. Verifica tus datos.',
      fr: 'Adresse e-mail ou mot de passe incorrect. Vérifiez vos informations.',
      ar: 'البريد الإلكتروني أو كلمة المرور غير صحيحة. يرجى التحقق من البيانات.',
    },
    'user-not-found': {
      en: 'No account found with this email. Switch to the Register tab.',
      ru: 'Пользователь с таким email не найден. Переключитесь на вкладку «Регистрация».',
      es: 'No se encontró ninguna cuenta con este correo. Cambia a la pestaña «Registro».',
      fr: 'Aucun compte trouvé avec cet e-mail. Passez à l’onglet « Inscription ».',
      ar: 'لا يوجد حساب بهذا البريد الإلكتروني. انتقل إلى تبويب «التسجيل».',
    },
    'email-already-in-use': {
      en: 'An account with this email already exists. Please sign in instead.',
      ru: 'Аккаунт с таким email уже существует. Пожалуйста, войдите в систему.',
      es: 'Ya existe una cuenta con este correo. Por favor, inicia sesión.',
      fr: 'Un compte existe déjà avec cet e-mail. Veuillez vous connecter.',
      ar: 'يوجد حساب بهذا البريد الإلكتروني بالفعل. يرجى تسجيل الدخول.',
    },
    'weak-password': {
      en: 'Password is too short. Please enter at least 6 characters.',
      ru: 'Пароль слишком короткий. Введите не менее 6 символов.',
      es: 'La contraseña es demasiado corta. Introduce al menos 6 caracteres.',
      fr: 'Le mot de passe est trop court. Saisissez au moins 6 caractères.',
      ar: 'كلمة المرور قصيرة جدًا. أدخل 6 أحرف على الأقل.',
    },
    'invalid-email': {
      en: 'Please enter a valid email address.',
      ru: 'Пожалуйста, введите корректный email адрес.',
      es: 'Por favor, introduce un correo electrónico válido.',
      fr: 'Veuillez saisir une adresse e-mail valide.',
      ar: 'يرجى إدخال بريد إلكتروني صحيح.',
    },
    'popup-closed-by-user': {
      en: 'Google sign-in was cancelled.',
      ru: 'Вход через Google был отменён.',
      es: 'Se canceló el inicio de sesión con Google.',
      fr: 'La connexion avec Google a été annulée.',
      ar: 'تم إلغاء تسجيل الدخول عبر Google.',
    },
    'cancelled-popup-request': {
      en: 'Google sign-in window was closed. Please try again.',
      ru: 'Окно входа Google было закрыто. Попробуйте ещё раз.',
      es: 'Se cerró la ventana de Google. Inténtalo de nuevo.',
      fr: 'La fenêtre Google a été fermée. Veuillez réessayer.',
      ar: 'تم إغلاق نافذة Google. حاول مرة أخرى.',
    },
    'popup-blocked': {
      en: 'The browser blocked the Google popup. Allow popups or sign in with email.',
      ru: 'Браузер заблокировал всплывающее окно Google. Разрешите всплывающие окна или войдите по email.',
      es: 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes o entra con email.',
      fr: 'Le navigateur a bloqué la fenêtre Google. Autorisez les popups ou connectez-vous par e-mail.',
      ar: 'حظر المتصفح نافذة Google المنبثقة. اسمح بالنوافذ المنبثقة أو سجّل بالبريد.',
    },
    'too-many-requests': {
      en: 'Too many attempts. Please wait a minute before trying again.',
      ru: 'Слишком много попыток. Пожалуйста, подождите минуту перед повторной попыткой.',
      es: 'Demasiados intentos. Espera un minuto antes de volver a intentarlo.',
      fr: 'Trop de tentatives. Patientez une minute avant de réessayer.',
      ar: 'محاولات كثيرة جدًا. يرجى الانتظار دقيقة قبل المحاولة مرة أخرى.',
    },
    'network-request-failed': {
      en: 'Network error. Please check your internet connection.',
      ru: 'Ошибка сети. Проверьте подключение к интернету.',
      es: 'Error de red. Verifica tu conexión a internet.',
      fr: 'Erreur réseau. Vérifiez votre connexion Internet.',
      ar: 'خطأ في الشبكة. تحقق من اتصالك بالإنترنت.',
    },
    'device_already_registered': {
      en: 'This device is already linked to another account.',
      ru: 'Это устройство уже привязано к другому аккаунту.',
      es: 'Este dispositivo ya está vinculado a otra cuenta.',
      fr: 'Cet appareil est déjà associé à un autre compte.',
      ar: 'هذا الجهاز مرتبط بحساب آخر بالفعل.',
    },
  };

  if (message.includes('disallowed_useragent') || message.includes('missing initial state') || message.includes('sessionStorage')) {
    return authTranslations['webview-google-blocked'][l];
  }

  for (const [key, map] of Object.entries(authTranslations)) {
    if (
      code === `auth/${key}` ||
      (key === 'invalid-credential' && (code === 'auth/wrong-password' || message.includes('wrong-password'))) ||
      message.includes(key)
    ) {
      return map[l];
    }
  }

  return message;
}

let cleanSlateSignOutPromise: Promise<void> | null = null;

async function ensureCleanSlateAuthReset(): Promise<void> {
  if (typeof window === 'undefined' || !(window as any).__igseekCleanSlateAuthReset) {
    return;
  }
  if (!cleanSlateSignOutPromise) {
    cleanSlateSignOutPromise = (async () => {
      try {
        if (typeof (auth as any).authStateReady === 'function') {
          await Promise.race([
            (auth as any).authStateReady(),
            new Promise<void>((resolve) => setTimeout(resolve, 1200)),
          ]);
        }
        if (auth.currentUser) {
          await fbSignOut(auth);
        }
      } catch {
      } finally {
        try {
          nativePersistRemove('igseek:has_logged_in');
          nativePersistRemove('igseek:guest');
          nativePersistRemove('igseek:guest_account');
          nativePersistRemove(LOCAL_USER_KEY);
          nativePersistRemove('igseek:cloud_uid');
          writeSessionCookiePayload(null, false);
        } catch {}
        (window as any).__igseekCleanSlateAuthReset = false;
      }
    })();
  }
  await cleanSlateSignOutPromise;
}

export const firebaseClient = {
  auth: {
    async getSession() {
      await ensureCleanSlateAuthReset();
      const quickLocal = getLocalFallbackUser();
      if (auth.currentUser || quickLocal) {
        const u = auth.currentUser || quickLocal;
        if (auth.currentUser) {
          nativePersistSet('igseek:has_logged_in', '1');
          nativePersistSet('igseek:clean_slate_v6', '1');
          writeSessionCookiePayload(null, true);
        }
        return {
          data: {
            session: await userToFreshSession(u),
          },
        };
      }

      const hasLoggedInHint = nativePersistGet('igseek:has_logged_in') === '1' || Boolean(readSessionCookiePayload()?.h);
      const waitMs = hasLoggedInHint ? 4500 : 1200;

      try {
        if (typeof (auth as any).authStateReady === 'function') {
          await Promise.race([
            (auth as any).authStateReady(),
            new Promise<void>((resolve) => setTimeout(resolve, waitMs)),
          ]);
        } else if (!auth.currentUser) {
          await new Promise<void>((resolve) => {
            const unsub = onAuthStateChanged(auth, () => {
              unsub();
              resolve();
            });
            setTimeout(resolve, waitMs);
          });
        }
      } catch {
      }
      const finalUser = auth.currentUser || getLocalFallbackUser();
      if (auth.currentUser) {
        nativePersistSet('igseek:has_logged_in', '1');
        nativePersistSet('igseek:clean_slate_v6', '1');
        writeSessionCookiePayload(null, true);
      }
      return {
        data: {
          session: await userToFreshSession(finalUser),
        },
      };
    },

    onAuthStateChange(callback: (event: string, session: any) => void) {
      authListeners.add(callback);
      let readyDone = false;
      if (typeof (auth as any).authStateReady === 'function') {
        void (auth as any).authStateReady().then(() => {
          readyDone = true;
        }).catch(() => {
          readyDone = true;
        });
      } else {
        readyDone = true;
      }

      const unsubscribeFirebase = onAuthStateChanged(auth, async (u) => {
        if (u) void flushSyncOutbox();
        if (typeof window !== 'undefined' && (window as any).__igseekCleanSlateAuthReset) {
          await ensureCleanSlateAuthReset();
          if (u && !auth.currentUser) {
            callback('SIGNED_OUT', null);
            return;
          }
        }
        const activeU = auth.currentUser || u || getLocalFallbackUser();
        if (activeU) {
          if (auth.currentUser) {
            nativePersistSet('igseek:has_logged_in', '1');
            nativePersistSet('igseek:clean_slate_v6', '1');
            writeSessionCookiePayload(null, true);
          }
          callback('SIGNED_IN', userToSession(activeU));
          return;
        }
        if (!readyDone && typeof (auth as any).authStateReady === 'function') {
          await Promise.race([
            (auth as any).authStateReady(),
            new Promise<void>((resolve) => setTimeout(resolve, 4000)),
          ]).catch(() => {});
          readyDone = true;
          const postWaitUser = auth.currentUser || getLocalFallbackUser();
          if (postWaitUser) {
            callback('SIGNED_IN', userToSession(postWaitUser));
            return;
          }
        }
        callback('SIGNED_OUT', null);
      });
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              authListeners.delete(callback);
              unsubscribeFirebase();
            },
          },
        },
      };
    },

    async signInWithPassword({ email, password }: { email: string; password: string }) {
      const cleanEmail = email.trim();
      const emailKey = cleanEmail.toLowerCase();

      const tryLocalSignIn = async () => {
        const accounts = readLocalAccounts();
        const acc = accounts[emailKey];
        if (!acc) return { found: false as const };
        const hash = await hashPassword(password, acc.salt);
        if (hash !== acc.passwordHash) {
          return { found: true as const, valid: false as const };
        }
        // Reuse the persisted token so server-side memory/sync keep the same
        // tenant id across sign-ins. Accounts created before this field existed
        // get a stable token persisted on their first successful login.
        let stableToken = acc.token;
        if (!stableToken || !stableToken.startsWith('local_')) {
          stableToken = `local_token_${acc.uid}_${Date.now()}`;
          accounts[emailKey] = { ...acc, token: stableToken };
          writeLocalAccounts(accounts);
        }
        const localUser = setLocalFallbackUser(acc.uid, acc.email, acc.displayName, stableToken);
        notifyAuthListeners('SIGNED_IN', localUser);
        return { found: true as const, valid: true as const, user: localUser };
      };

      try {
        const cred = await withTimeout(
          signInWithEmailAndPassword(auth, cleanEmail, password),
          12_000,
          'auth/network-request-failed',
        );
        clearLocalFallbackSession();
        const uid = cred.user.uid;

        try {
          const profileRef = doc(db, 'profiles', uid);
          const profileSnap = await withTimeout(getDoc(profileRef), 4000).catch(() => null);
          if (profileSnap && !profileSnap.exists()) {
            void setDoc(profileRef, {
              id: uid,
              display_name: cred.user.displayName || cleanEmail.split('@')[0],
              displayName: cred.user.displayName || cleanEmail.split('@')[0],
              email: cred.user.email,
              theme: readPreferredTheme(),
              lang: readPreferredLang(),
              accent: 'default',
              needs_accent_onboarding: false,
              defaults_v2_migrated: true,
              model: 'instinct',
              agent: 'universal',
              plan: 'free',
              pro_lifetime: false,
              prompt_usage: { engine: 0, chat: 0, flow: 0, image: 0, resetAt: { engine: 0, chat: 0, flow: 0, image: 0 } },
              promptUsage: { engine: 0, chat: 0, flow: 0, image: 0, resetAt: { engine: 0, chat: 0, flow: 0, image: 0 } },
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }).catch((e) => console.warn('Profile create on signin warning:', e));
          }
        } catch (e) {
          console.warn('Profile sync on signin warning:', e);
        }

        const session = userToSession(cred.user);
        notifyAuthListeners('SIGNED_IN', cred.user);
        return {
          data: { user: cred.user, session },
          error: null,
        };
      } catch (err: any) {
        const code = err?.code || '';
        const msg = String(err?.message || '');
        if (
          code === 'auth/operation-not-allowed' ||
          code === 'auth/admin-restricted-operation' ||
          msg.includes('PASSWORD_LOGIN_DISABLED')
        ) {
          return {
            data: { user: null, session: null },
            error: makeAuthError('auth/operation-not-allowed'),
          };
        }

        return {
          data: { user: null, session: null },
          error: err,
        };
      }
    },

    async signUp({
      email,
      password,
      options,
    }: {
      email: string;
      password: string;
      options?: { emailRedirectTo?: string; data?: any };
    }) {
      const cleanEmail = email.trim();
      const emailKey = cleanEmail.toLowerCase();
      const name = options?.data?.display_name || options?.data?.full_name || cleanEmail.split('@')[0] || 'User';

      let resolveSetup!: () => void;
      const setupPromise = new Promise<void>((resolve) => {
        resolveSetup = resolve;
      });
      activeAuthSetupPromise = setupPromise;

      try {
        const preFp = await withTimeout(getDeviceFingerprint(), 1500).catch(() => '');
        const cred = await withTimeout(
          createUserWithEmailAndPassword(auth, cleanEmail, password),
          12_000,
          'auth/network-request-failed',
        );
        clearLocalFallbackSession();
        // Seed the same fallback as Settings before the first profile read.
        const layout = options?.data?.new_chat_layout === 'old' ? 'old' : 'new';
        cacheChatLayout(cred.user.uid, layout);
        if (name) {
          await withTimeout(updateProfile(cred.user, { displayName: name }), 3000).catch(() => {});
        }

        const uid = cred.user.uid;
        const promptSyncPromise = (async () => {
          const { usage: baselineUsage, resetAt: baselineResetAt, fp } = await resolveRegistrationPromptUsage(uid, preFp).catch(() => ({
            usage: { engine: 0, chat: 0, flow: 0, image: 0 },
            resetAt: { engine: 0, chat: 0, flow: 0, image: 0 },
            fp: preFp,
          }));
          const baselinePayload = { ...baselineUsage, resetAt: baselineResetAt };
          const finalFp = fp || options?.data?.device_fingerprint || null;

          await setDoc(
            doc(db, 'profiles', uid),
            {
              id: uid,
              display_name: name,
              displayName: name,
              email: cleanEmail,
              theme: options?.data?.theme || readPreferredTheme(),
              lang: options?.data?.lang || readPreferredLang(),
              accent: options?.data?.accent || 'default',
              new_chat_layout: layout,
              needs_accent_onboarding: options?.data?.needs_accent_onboarding ?? false,
              defaults_v2_migrated: true,
              model: 'instinct',
              agent: 'universal',
              plan: 'free',
              pro_lifetime: false,
              prompt_usage: baselinePayload,
              promptUsage: baselinePayload,
              device_fingerprint: finalFp,
              deviceFingerprint: finalFp,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            { merge: true },
          );
        })();

        await withTimeout(promptSyncPromise, 4000).catch((e) => {
          console.warn('Signup profile sync timeout/warning (continuing):', e);
        });

        const session = userToSession(cred.user);
        notifyAuthListeners('SIGNED_IN', cred.user);
        return {
          data: { user: cred.user, session },
          error: null,
        };
      } catch (err: any) {
        const code = err?.code || '';
        const msg = String(err?.message || '');
        if (
          code === 'auth/operation-not-allowed' ||
          code === 'auth/admin-restricted-operation' ||
          msg.includes('PASSWORD_LOGIN_DISABLED')
        ) {
          return {
            data: { user: null, session: null },
            error: makeAuthError('auth/operation-not-allowed'),
          };
        }
        return {
          data: { user: null, session: null },
          error: err,
        };
      } finally {
        resolveSetup();
        if (activeAuthSetupPromise === setupPromise) {
          activeAuthSetupPromise = null;
        }
      }
    },

    async signInWithGoogle() {
      let resolveSetup!: () => void;
      const setupPromise = new Promise<void>((resolve) => {
        resolveSetup = resolve;
      });
      activeAuthSetupPromise = setupPromise;

      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      try {
        const fpPromise = getDeviceFingerprint().catch(() => '');
        const cred = await Promise.race([
          signInWithPopup(auth, googleProvider),
          new Promise<never>((_, reject) => {
            timeoutId = setTimeout(() => reject(makeAuthError('auth/auth-timeout')), 90_000);
          }),
        ]);
        if (timeoutId) clearTimeout(timeoutId);
        clearLocalFallbackSession();

        const uid = cred.user.uid;
        let isNewUser = Boolean(getAdditionalUserInfo(cred)?.isNewUser);
        try {
          const profileRef = doc(db, 'profiles', uid);
          const profileSnap = await withTimeout(getDoc(profileRef), 4000, 'firestore/timeout').catch(() => null);
          if ((profileSnap && !profileSnap.exists()) || isNewUser) {
            isNewUser = (profileSnap != null && !profileSnap.exists()) || isNewUser;
            const preFp = await withTimeout(fpPromise, 1500, 'fp/timeout').catch(() => '');
            const { usage: baselineUsage, resetAt: baselineResetAt, fp } = await withTimeout(
              resolveRegistrationPromptUsage(uid, preFp),
              3000,
              'usage/timeout',
            ).catch(() => ({
              usage: { engine: 0, chat: 0, flow: 0, image: 0 },
              resetAt: { engine: 0, chat: 0, flow: 0, image: 0 },
              fp: preFp,
            }));
            const baselinePayload = { ...baselineUsage, resetAt: baselineResetAt };
            void setDoc(
              profileRef,
              {
                id: uid,
                display_name: cred.user.displayName || cred.user.email?.split('@')[0] || 'User',
                displayName: cred.user.displayName || cred.user.email?.split('@')[0] || 'User',
                email: cred.user.email,
                theme: readPreferredTheme(),
                lang: readPreferredLang(),
                accent: 'default',
                needs_accent_onboarding: true,
                defaults_v2_migrated: true,
                model: 'instinct',
                agent: 'universal',
                plan: 'free',
                pro_lifetime: false,
                prompt_usage: baselinePayload,
                promptUsage: baselinePayload,
                device_fingerprint: fp || null,
                deviceFingerprint: fp || null,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
              { merge: true },
            );
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('igseek:accent-onboarding-required', { detail: { uid } }));
            }
          }
        } catch (e) {
          console.warn('Profile sync on google signin warning:', e);
        }

        notifyAuthListeners('SIGNED_IN', cred.user);
        return {
          data: { user: cred.user, session: userToSession(cred.user), isNewUser },
          error: null,
        };
      } catch (err: any) {
        if (timeoutId) clearTimeout(timeoutId);
        return { data: { user: null, session: null, isNewUser: false }, error: err };
      } finally {
        resolveSetup();
        if (activeAuthSetupPromise === setupPromise) {
          activeAuthSetupPromise = null;
        }
      }
    },

    async signOut() {
      try {
        await fbSignOut(auth);
      } catch {
      }
      clearLocalFallbackSession();
      try {
        nativePersistRemove('igseek:has_logged_in');
        nativePersistRemove('igseek:cloud_uid');
        writeSessionCookiePayload(null, false);
        if (typeof window !== 'undefined' && window.localStorage) {
          const toClear: string[] = [];
          for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i);
            if (
              k &&
              (k.startsWith('igseek:local_db:') ||
                k.startsWith('igseek:engine_proj:') ||
                k === 'igseek:guest-store' ||
                k === 'igseek:cloud_backup_queue_v1' ||
                k === 'igseek:flow_library' ||
                k === 'igseek:flow_tasks' ||
                k === 'igseek:engine_chat_ids' ||
                k === 'igseek:installed_plugins_v1' || k === 'igseek:github_token' ||
                k === 'igseek:github_user')
            ) {
              toClear.push(k);
            }
          }
          for (const k of toClear) {
            window.localStorage.removeItem(k);
          }
        }
      } catch {}
      notifyAuthListeners('SIGNED_OUT', null);
      return { error: null };
    },

    async resetPasswordForEmail(email: string, _options?: any) {
      const cleanEmail = email.trim();
      try {
        await withTimeout(sendPasswordResetEmail(auth, cleanEmail), 10_000, 'auth/network-request-failed');
        return { error: null };
      } catch (err: any) {
        const code = err?.code || '';
        if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
          return { error: makeAuthError('auth/password-reset-unavailable') };
        }
        return { error: err };
      }
    },

    async updateUser({ password }: { password?: string }) {
      try {
        if (password && auth.currentUser) {
          await updatePassword(auth.currentUser, password);
        } else if (password && isUsingLocalDb()) {
          const localUser = getLocalFallbackUser();
          const emailKey = String(localUser?.email || '').toLowerCase();
          const accounts = readLocalAccounts();
          if (emailKey && accounts[emailKey]) {
            const salt = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
            accounts[emailKey].salt = salt;
            accounts[emailKey].passwordHash = await hashPassword(password, salt);
            writeLocalAccounts(accounts);
          }
        }
        return { error: null };
      } catch (err: any) {
        return { error: err };
      }
    },
  },

  from(collectionName: string) {
    return new FirestoreQueryBuilder(collectionName);
  },

  async rpc(funcName: string, args: Record<string, any> = {}) {
    try {
      if (funcName === 'bind_device_fingerprint') {
        const uid = auth.currentUser?.uid;
        if (!uid) return { data: null, error: new Error('not_authenticated') };
        const fp = args._fp;
        if (fp) {
          await setDoc(doc(db, 'profiles', uid), { device_fingerprint: fp, deviceFingerprint: fp }, { merge: true });
        }
        return { data: 'ok', error: null };
      }

      if (funcName === 'get_signup_slots_left') {
        return { data: 23, error: null };
      }

      return { data: null, error: null };
    } catch (err: any) {
      return { data: null, error: err };
    }
  },
};

export const supabase = firebaseClient;
export const supabaseAdmin = firebaseClient;
