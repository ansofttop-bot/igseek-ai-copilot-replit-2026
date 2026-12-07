import crypto from 'node:crypto';
import * as handlers from '../../api-server/src/imported/_handlers.mjs';

export const config = { maxDuration: 60 };

const LICENSE_KEY_REGEX = /^IGSK-[A-HJ-NP-Z1-9]{4}-[A-HJ-NP-Z1-9]{4}-[A-HJ-NP-Z1-9]{4}$/;
const CYRILLIC_LOOKALIKES = {
  А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M',
  О: 'O', Р: 'P', Т: 'T', Х: 'X', У: 'Y',
};

const FIREBASE_PROJECT_ID = (
  process.env.FIREBASE_PROJECT_ID ||
  process.env.VITE_FIREBASE_PROJECT_ID ||
  'gen-lang-client-0621025243'
).trim();

const FIREBASE_DATABASE_ID = (
  process.env.FIREBASE_DATABASE_ID ||
  process.env.VITE_FIREBASE_DATABASE_ID ||
  'ai-studio-newigseek-4fd03e11-fc9e-4fa2-be0f-2768555bf9ec'
).trim() || '(default)';

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${encodeURIComponent(FIREBASE_DATABASE_ID)}/documents`;

function normalizeLicenseKey(raw) {
  const cleaned = String(raw || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .trim()
    .replace(/^["'`«»“”„]+|["'`«»“”„]+$/g, '')
    .replace(/[\u2010-\u2015\u2212_\s]+/g, '-')
    .toUpperCase()
    .replace(/[АВСЕНКМОРТХУ]/g, (ch) => CYRILLIC_LOOKALIKES[ch] || ch);

  const stripped = cleaned.replace(/-/g, '');
  if (stripped.length === 16 && stripped.startsWith('IGSK')) {
    return `IGSK-${stripped.slice(4, 8)}-${stripped.slice(8, 12)}-${stripped.slice(12, 16)}`;
  }
  return cleaned;
}

function hashLicenseKey(normalized) {
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

function decodeJwtUidUnsafe(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return String(payload?.user_id || payload?.sub || '').trim() || null;
  } catch {
    return null;
  }
}

function getSupabaseConfig() {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  ).trim().replace(/\/+$/, '');
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  return url && key ? { url, key } : null;
}

async function supabaseCheckKey(keyId) {
  const cfg = getSupabaseConfig();
  if (!cfg) return { configured: false, exists: false, status: 0 };
  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/igseek_redeemed_keys?key_hash=eq.${encodeURIComponent(keyId)}&select=key_hash&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: cfg.key,
          authorization: `Bearer ${cfg.key}`,
          'content-type': 'application/json',
        },
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!res.ok) return { configured: true, exists: false, status: res.status };
    const rows = await res.json();
    return { configured: true, exists: Array.isArray(rows) && rows.length > 0, status: 200 };
  } catch {
    return { configured: true, exists: false, status: 0 };
  }
}

async function supabaseClaimLockAtomic(lockId, uid) {
  const cfg = getSupabaseConfig();
  if (!cfg) return { ok: false, conflict: false, status: 0 };
  try {
    const res = await fetch(`${cfg.url}/rest/v1/igseek_redeemed_keys`, {
      method: 'POST',
      headers: {
        apikey: cfg.key,
        authorization: `Bearer ${cfg.key}`,
        'content-type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        key_hash: lockId,
        redeemed_by: uid,
        redeemed_at: new Date().toISOString(),
        duration_days: 0,
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (res.status === 409) return { ok: false, conflict: true, status: 409 };
    return { ok: res.ok, conflict: false, status: res.status };
  } catch {
    return { ok: false, conflict: false, status: 0 };
  }
}

async function supabaseReleaseLock(lockId) {
  const cfg = getSupabaseConfig();
  if (!cfg) return;
  try {
    await fetch(
      `${cfg.url}/rest/v1/igseek_redeemed_keys?key_hash=eq.${encodeURIComponent(lockId)}`,
      {
        method: 'DELETE',
        headers: {
          apikey: cfg.key,
          authorization: `Bearer ${cfg.key}`,
          Prefer: 'return=minimal',
        },
        signal: AbortSignal.timeout(5000),
      },
    );
  } catch {
    // ignore
  }
}

async function firestoreCheckKey(docId, token) {
  if (!token || !FIREBASE_PROJECT_ID) return { exists: false, status: 0 };
  try {
    const res = await fetch(
      `${FIRESTORE_REST_BASE}/redeemed_keys/${encodeURIComponent(docId)}`,
      {
        method: 'GET',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(6000),
      },
    );
    if (res.status === 404) return { exists: false, status: 404 };
    if (!res.ok) return { exists: false, status: res.status };
    return { exists: true, status: 200 };
  } catch {
    return { exists: false, status: 0 };
  }
}

async function firestoreClaimLockAtomic(lockId, uid, token) {
  if (!token || !FIREBASE_PROJECT_ID) return { ok: false, conflict: false, status: 0 };
  try {
    const res = await fetch(
      `${FIRESTORE_REST_BASE}/redeemed_keys?documentId=${encodeURIComponent(lockId)}`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fields: {
            redeemedBy: { stringValue: uid },
            redeemedAt: { stringValue: new Date().toISOString() },
            durationDays: { integerValue: '0' },
          },
        }),
        signal: AbortSignal.timeout(6000),
      },
    );
    if (res.status === 409) return { ok: false, conflict: true, status: 409 };
    return { ok: res.ok, conflict: false, status: res.status };
  } catch {
    return { ok: false, conflict: false, status: 0 };
  }
}

async function firestoreReleaseLock(lockId, token) {
  if (!token || !FIREBASE_PROJECT_ID) return;
  try {
    await fetch(
      `${FIRESTORE_REST_BASE}/redeemed_keys/${encodeURIComponent(lockId)}`,
      {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
      },
    );
  } catch {
    // ignore
  }
}

async function handleProtectedSubscriptionPost(request, targetUrl) {
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  const uid = decodeJwtUidUnsafe(token);

  if (!token || !uid) {
    return Response.json(
      { error: 'Войдите в аккаунт IGseek (через Google), чтобы активировать ключ Pro.' },
      { status: 401 },
    );
  }

  const rawBody = await request.text();
  let parsedBody = null;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: 'Некорректный JSON-запрос.' }, { status: 400 });
  }

  const rawKey = String(parsedBody?.key || parsedBody?.licenseKey || parsedBody?.code || '').trim();
  if (!rawKey) {
    return Response.json(
      { error: 'Введите ключ активации формата IGSK-XXXX-XXXX-XXXX.' },
      { status: 400 },
    );
  }

  const normalizedKey = normalizeLicenseKey(rawKey);
  if (!LICENSE_KEY_REGEX.test(normalizedKey)) {
    return Response.json(
      { error: 'Неверный формат ключа. Ожидается IGSK-XXXX-XXXX-XXXX.' },
      { status: 400 },
    );
  }

  const keyHash = hashLicenseKey(normalizedKey);
  const lockId = `lock_${keyHash}`;

  const [sbKeyPre, sbLockPre, fsKeyPre, fsLockPre] = await Promise.all([
    supabaseCheckKey(keyHash),
    supabaseCheckKey(lockId),
    firestoreCheckKey(keyHash, token),
    firestoreCheckKey(lockId, token),
  ]);

  if (sbKeyPre.exists || sbLockPre.exists || fsKeyPre.exists || fsLockPre.exists) {
    return Response.json(
      { error: 'Этот ключ активации уже был использован.' },
      { status: 409 },
    );
  }

  const [sbClaim, fsClaim] = await Promise.all([
    sbKeyPre.configured ? supabaseClaimLockAtomic(lockId, uid) : Promise.resolve({ ok: false, conflict: false, status: 0 }),
    firestoreClaimLockAtomic(lockId, uid, token),
  ]);

  if (sbClaim.conflict || fsClaim.conflict) {
    if (sbClaim.ok) await supabaseReleaseLock(lockId);
    if (fsClaim.ok) await firestoreReleaseLock(lockId, token);
    return Response.json(
      { error: 'Этот ключ активации уже был использован.' },
      { status: 409 },
    );
  }

  if (!sbClaim.ok && !fsClaim.ok) {
    console.error('[SECURITY] Blocked license activation BEFORE handler — no shared DB accepted atomic lock', {
      keyHashPrefix: keyHash.slice(0, 12),
      sbStatus: sbClaim.status,
      fsStatus: fsClaim.status,
    });
    return Response.json(
      {
        error:
          'Активация временно приостановлена: не удалось зафиксировать одноразовый ключ в общей базе. Попробуйте позже.',
      },
      { status: 503 },
    );
  }

  const forwardedReq = new Request(targetUrl, {
    method: request.method,
    headers: request.headers,
    body: rawBody,
    signal: request.signal,
  });

  let handlerRes;
  try {
    handlerRes = await handlers.handleSubscriptionRequest(forwardedReq);
  } catch (err) {
    if (sbClaim.ok) await supabaseReleaseLock(lockId);
    if (fsClaim.ok) await firestoreReleaseLock(lockId, token);
    throw err;
  }

  if (!handlerRes.ok && handlerRes.status !== 409) {
    if (sbClaim.ok) await supabaseReleaseLock(lockId);
    if (fsClaim.ok) await firestoreReleaseLock(lockId, token);
  }

  return handlerRes;
}

const routes = {
  '/api/chat': handlers.handleChatPost,
  '/api/memory': handlers.handleMemoryRequest,
  '/api/library': handlers.handleLibraryRequest,
  '/api/flow': handlers.handleFlowRequest,
  '/api/legal': handlers.handleLegalRequest,
  '/api/transcribe': handlers.handleTranscribePost,
  '/api/subscription': handlers.handleSubscriptionRequest,
  '/api/sync': handlers.handleSyncRequest,
  ...(typeof handlers.handleAssistantRequest === 'function'
    ? {
        '/api/assistant': handlers.handleAssistantRequest,
        '/api/assistant/oauth/callback': handlers.handleAssistantRequest,
      }
    : {}),
};

async function dispatch(request) {
  try {
    const url = new URL(request.url);
    const rewrittenPath = url.searchParams.get('__path');
    if (rewrittenPath) {
      url.searchParams.delete('__path');
      url.pathname = `/api/${rewrittenPath.replace(/^\/+/, '')}`;
    }
    const path = url.pathname.replace(/\/+$/, '');

    if (path === '/api/health') {
      return Response.json({ ok: true });
    }

    if (path === '/api/subscription' && request.method.toUpperCase() === 'POST') {
      return await handleProtectedSubscriptionPost(request, url);
    }

    const handler =
      routes[path] ||
      (path.startsWith('/api/auth/github') ? handlers.handleGitHubAuth : undefined);

    if (typeof handler !== 'function') {
      return Response.json({ error: `Unknown API route: ${path}` }, { status: 404 });
    }

    const forwarded = rewrittenPath
      ? new Request(url, {
          method: request.method,
          headers: request.headers,
          body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
          duplex: request.method === 'GET' || request.method === 'HEAD' ? undefined : 'half',
          signal: request.signal,
        })
      : request;

    return await handler(forwarded);
  } catch (err) {
    console.error('[vercel-api] Error:', err);
    return Response.json(
      { error: err?.message || 'Internal server error' },
      { status: 500 },
    );
  }
}

export const GET = dispatch;
export const POST = dispatch;
export const PUT = dispatch;
export const PATCH = dispatch;
export const DELETE = dispatch;
export const OPTIONS = dispatch;
