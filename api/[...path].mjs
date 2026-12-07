import crypto from 'node:crypto';
import * as handlers from '../artifacts/api-server/src/imported/_handlers.mjs';

export const config = { maxDuration: 60 };

const MAX_TOTAL_MESSAGES = 50;
const MAX_SYSTEM_MESSAGES = 10;
const MAX_LIBRARY_FILES = 60;
const MAX_LIBRARY_FILE_CONTENT = 500_000;
const MAX_LIBRARY_FILE_DATA_URL = 1_600_000;
const MAX_CLIENT_MEMORIES = 50;
const MAX_MEMORY_CONTENT = 1500;
const MAX_MEMORY_ATTACHMENT_TEXT = 1200;

const SPECIAL_TOKEN_RE = /<\|(?:place_holder_[a-z0-9_]+|im_start|im_end|eot_id|end_of_text|begin_of_text|fim_[a-z]+|pad|endoftext)\|>/i;
const SCRIPT_DETECTORS = [
  ['cjk', /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g],
  ['arabic', /[\u0600-\u06ff]/g],
  ['hebrew', /[\u0590-\u05ff]/g],
  ['thai', /[\u0e00-\u0e7f]/g],
  ['bengali', /[\u0980-\u09ff]/g],
  ['devanagari', /[\u0900-\u097f]/g],
];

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

async function supabaseCheckKey(keyHash) {
  const cfg = getSupabaseConfig();
  if (!cfg) return { configured: false, exists: false, redeemedBy: null, status: 0 };
  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/igseek_redeemed_keys?key_hash=eq.${encodeURIComponent(keyHash)}&select=key_hash,redeemed_by&limit=1`,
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
    if (!res.ok) return { configured: true, exists: false, redeemedBy: null, status: res.status };
    const rows = await res.json();
    if (Array.isArray(rows) && rows.length > 0) {
      return {
        configured: true,
        exists: true,
        redeemedBy: String(rows[0]?.redeemed_by || ''),
        status: 200,
      };
    }
    return { configured: true, exists: false, redeemedBy: null, status: 200 };
  } catch {
    return { configured: true, exists: false, redeemedBy: null, status: 0 };
  }
}

async function supabaseClaimKeyAtomic(keyHash, uid, durationDays) {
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
        key_hash: keyHash,
        redeemed_by: uid,
        redeemed_at: new Date().toISOString(),
        duration_days: durationDays || 30,
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (res.status === 409) return { ok: false, conflict: true, status: 409 };
    return { ok: res.ok, conflict: false, status: res.status };
  } catch {
    return { ok: false, conflict: false, status: 0 };
  }
}

async function firestoreCheckKey(keyHash, token) {
  if (!token || !FIREBASE_PROJECT_ID) return { exists: false, redeemedBy: null, status: 0 };
  try {
    const res = await fetch(
      `${FIRESTORE_REST_BASE}/redeemed_keys/${encodeURIComponent(keyHash)}`,
      {
        method: 'GET',
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(6000),
      },
    );
    if (res.status === 404) return { exists: false, redeemedBy: null, status: 404 };
    if (!res.ok) return { exists: false, redeemedBy: null, status: res.status };
    const doc = await res.json();
    const redeemedBy = String(doc?.fields?.redeemedBy?.stringValue || '');
    return { exists: true, redeemedBy, status: 200 };
  } catch {
    return { exists: false, redeemedBy: null, status: 0 };
  }
}

async function firestoreClaimKeyAtomic(keyHash, uid, durationDays, token) {
  if (!token || !FIREBASE_PROJECT_ID) return { ok: false, conflict: false, status: 0 };
  try {
    const res = await fetch(
      `${FIRESTORE_REST_BASE}/redeemed_keys?documentId=${encodeURIComponent(keyHash)}`,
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
            durationDays: { integerValue: String(durationDays || 30) },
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

async function handleProtectedSubscriptionPost(request) {
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  const uid = decodeJwtUidUnsafe(token);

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
  const keyHash = hashLicenseKey(normalizedKey);

  // 1. Pre-check shared persistent stores BEFORE invoking handler
  const [sbPre, fsPre] = await Promise.all([
    supabaseCheckKey(keyHash),
    firestoreCheckKey(keyHash, token),
  ]);

  if (sbPre.exists || fsPre.exists) {
    return Response.json(
      { error: 'Этот ключ активации уже был использован.' },
      { status: 409 },
    );
  }

  // 2. Forward to core handler (validates JWT, key allow-list/HMAC, duration, signs proof)
  const forwardedReq = new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: rawBody,
    signal: request.signal,
  });
  const handlerRes = await handlers.handleSubscriptionRequest(forwardedReq);
  if (!handlerRes.ok) {
    return handlerRes;
  }

  const resText = await handlerRes.text();
  let resJson = null;
  try {
    resJson = JSON.parse(resText);
  } catch {
    return new Response(resText, { status: handlerRes.status, headers: handlerRes.headers });
  }

  const durationDays = Number(resJson?.durationDays) || 30;
  const effectiveUid = uid || 'unknown';

  // 3. POST-VERIFICATION FAIL-CLOSED GATE:
  // Confirm the single-use lock is ACTUALLY persisted in at least one shared store (Supabase or Firestore)
  // for THIS exact user. Never allow fail-open ephemeral /tmp redemptions!
  let persisted = false;

  const sbPost = await supabaseCheckKey(keyHash);
  if (sbPost.exists) {
    if (sbPost.redeemedBy && uid && sbPost.redeemedBy !== uid) {
      return Response.json(
        { error: 'Этот ключ активации уже был использован.' },
        { status: 409 },
      );
    }
    persisted = true;
  } else if (sbPost.configured) {
    const sbClaim = await supabaseClaimKeyAtomic(keyHash, effectiveUid, durationDays);
    if (sbClaim.conflict) {
      return Response.json(
        { error: 'Этот ключ активации уже был использован.' },
        { status: 409 },
      );
    }
    if (sbClaim.ok) persisted = true;
  }

  const fsPost = await firestoreCheckKey(keyHash, token);
  if (fsPost.exists) {
    if (fsPost.redeemedBy && uid && fsPost.redeemedBy !== uid) {
      return Response.json(
        { error: 'Этот ключ активации уже был использован.' },
        { status: 409 },
      );
    }
    persisted = true;
  } else {
    const fsClaim = await firestoreClaimKeyAtomic(keyHash, effectiveUid, durationDays, token);
    if (fsClaim.conflict) {
      return Response.json(
        { error: 'Этот ключ активации уже был использован.' },
        { status: 409 },
      );
    }
    if (fsClaim.ok) persisted = true;
  }

  if (!persisted) {
    console.error('[SECURITY] Blocked fail-open license redemption — no shared DB confirmed persistence', {
      keyHashPrefix: keyHash.slice(0, 12),
      sbStatus: sbPost.status,
      fsStatus: fsPost.status,
    });
    return Response.json(
      {
        error:
          'Активация временно приостановлена: не удалось зафиксировать одноразовый ключ в общей базе. Попробуйте позже.',
      },
      { status: 503 },
    );
  }

  return new Response(resText, { status: handlerRes.status, headers: handlerRes.headers });
}

function clampString(value, max) {
  if (typeof value !== 'string' || value.length <= max) return value;
  return value.slice(0, max);
}

function getPromptScripts(body) {
  const present = new Set();
  if (!body || !Array.isArray(body.messages)) return present;
  const sample = body.messages
    .filter((m) => m && m.role === 'user' && typeof m.content === 'string')
    .slice(-3)
    .map((m) => m.content)
    .join(' ');
  for (const [name, re] of SCRIPT_DETECTORS) {
    re.lastIndex = 0;
    if (re.test(sample)) present.add(name);
  }
  return present;
}

function detectTokenCollapse(windowText, allowedScripts) {
  if (!windowText) return false;
  if (SPECIAL_TOKEN_RE.test(windowText)) return true;

  let foreignScripts = 0;
  let foreignChars = 0;
  for (const [name, re] of SCRIPT_DETECTORS) {
    if (allowedScripts.has(name)) continue;
    re.lastIndex = 0;
    const matches = windowText.match(re);
    if (matches && matches.length > 0) {
      foreignScripts += 1;
      foreignChars += matches.length;
    }
  }
  if (foreignScripts >= 3) return true;
  if (foreignScripts >= 2 && foreignChars >= 6) return true;
  return false;
}

function normalizeChatPayload(body, { forceExact = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;

  if (Array.isArray(body.messages) && body.messages.length > MAX_TOTAL_MESSAGES) {
    const systems = [];
    const rest = [];
    for (const m of body.messages) {
      if (m && m.role === 'system') {
        if (systems.length < MAX_SYSTEM_MESSAGES) systems.push(m);
      } else {
        rest.push(m);
      }
    }
    const restBudget = Math.max(0, MAX_TOTAL_MESSAGES - systems.length);
    const keptRest = restBudget > 0 ? rest.slice(-restBudget) : [];
    body.messages = [...systems, ...keptRest];
  }

  if (Array.isArray(body.libraryFiles)) {
    if (body.libraryFiles.length > MAX_LIBRARY_FILES) {
      body.libraryFiles = body.libraryFiles.slice(0, MAX_LIBRARY_FILES);
    }
    body.libraryFiles = body.libraryFiles.map((file) => {
      if (!file || typeof file !== 'object') return file;
      let dataUrl = file.dataUrl;
      if (typeof dataUrl === 'string' && dataUrl.length > MAX_LIBRARY_FILE_DATA_URL) {
        dataUrl = undefined;
      }
      return {
        ...file,
        content: clampString(file.content, MAX_LIBRARY_FILE_CONTENT),
        dataUrl,
      };
    });
  }

  if (Array.isArray(body.clientMemories)) {
    if (body.clientMemories.length > MAX_CLIENT_MEMORIES) {
      body.clientMemories = body.clientMemories.slice(0, MAX_CLIENT_MEMORIES);
    }
    body.clientMemories = body.clientMemories.map((memory) => {
      if (!memory || typeof memory !== 'object') return memory;
      return {
        ...memory,
        content: clampString(memory.content, MAX_MEMORY_CONTENT),
        attachmentText: clampString(memory.attachmentText, MAX_MEMORY_ATTACHMENT_TEXT),
      };
    });
  }

  if (
    body.imageQuota &&
    (typeof body.imageQuota.used !== 'number' ||
      typeof body.imageQuota.resetAt !== 'number' ||
      !Number.isFinite(body.imageQuota.used) ||
      !Number.isFinite(body.imageQuota.resetAt))
  ) {
    delete body.imageQuota;
  }

  if (forceExact) {
    body.model = 'f1';
    body.aiCreativity = 'exact';
  } else {
    if (body.aiCreativity === 'chaos' || body.aiCreativity === 'vivid') {
      body.aiCreativity = 'balance';
    }
    if (!body.aiCreativity || body.aiCreativity === 'balance') {
      body.model = 'f1';
    }
  }

  return body;
}

function extractDeltaTextFromSseLine(line) {
  if (!line.startsWith('data:')) return '';
  const data = line.slice(5).trim();
  if (!data || data === '[DONE]') return '';
  try {
    const parsed = JSON.parse(data);
    if (typeof parsed === 'string') return parsed;
    if (typeof parsed?.delta === 'string') return parsed.delta;
    if (typeof parsed?.text === 'string') return parsed.text;
    if (typeof parsed?.content === 'string') return parsed.content;
    const choiceDelta = parsed?.choices?.[0]?.delta?.content;
    if (typeof choiceDelta === 'string') return choiceDelta;
  } catch {
    // ignore non-JSON SSE data
  }
  return '';
}

function wrapChatResponseWithDegenerationGuard(primaryResponse, retryFactory, allowedScripts, signal) {
  const ct = primaryResponse.headers.get('content-type') || '';
  if (!primaryResponse.ok || !primaryResponse.body || !ct.includes('text/event-stream')) {
    return primaryResponse;
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const guardedStream = new ReadableStream({
    async start(controller) {
      const reader = primaryResponse.body.getReader();
      let sseBuffer = '';
      let slidingText = '';
      let collapsed = false;

      try {
        while (!signal?.aborted) {
          const { done, value } = await reader.read();
          if (done) break;

          const chunkStr = decoder.decode(value, { stream: true });
          sseBuffer += chunkStr;
          const lines = sseBuffer.split('\n');
          sseBuffer = lines.pop() || '';

          let safeOut = '';
          for (const rawLine of lines) {
            const deltaText = extractDeltaTextFromSseLine(rawLine.trim());
            if (deltaText) {
              slidingText = (slidingText + deltaText).slice(-280);
              if (detectTokenCollapse(slidingText, allowedScripts)) {
                collapsed = true;
                break;
              }
            }
            safeOut += rawLine + '\n';
          }

          if (safeOut) {
            controller.enqueue(encoder.encode(safeOut));
          }

          if (collapsed) {
            await reader.cancel().catch(() => undefined);
            break;
          }
        }

        if (!collapsed && sseBuffer) {
          controller.enqueue(encoder.encode(sseBuffer));
        }

        if (collapsed && !signal?.aborted) {
          console.warn('[vercel-api] Detected LLM sampling collapse; retrying cleanly at low temperature');
          const notice = '\n\n---\n*Обнаружен сбой генерации модели — перезапускаю ответ в стабильном режиме:*\n\n';
          controller.enqueue(
            encoder.encode(`event: delta\ndata: ${JSON.stringify(notice)}\n\n`),
          );

          const retryRes = await retryFactory();
          if (retryRes.ok && retryRes.body) {
            const retryReader = retryRes.body.getReader();
            try {
              while (!signal?.aborted) {
                const { done, value } = await retryReader.read();
                if (done) break;
                controller.enqueue(value);
              }
            } finally {
              retryReader.releaseLock();
            }
          }
        }
      } catch (err) {
        if (!signal?.aborted) {
          console.error('[vercel-api] Stream guard error:', err);
        }
      } finally {
        reader.releaseLock();
        try {
          controller.close();
        } catch {
          // ignore already closed
        }
      }
    },
  });

  const headers = new Headers(primaryResponse.headers);
  headers.set('cache-control', 'no-cache, no-transform');
  return new Response(guardedStream, {
    status: primaryResponse.status,
    statusText: primaryResponse.statusText,
    headers,
  });
}

const routes = {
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
    const path = url.pathname.replace(/\/+$/, '');

    if (path === '/api/health') {
      return Response.json({ ok: true });
    }

    if (path === '/api/subscription' && request.method.toUpperCase() === 'POST') {
      return await handleProtectedSubscriptionPost(request);
    }

    if (path === '/api/chat') {
      const pristine = request.clone();
      let parsedBody = null;
      let normalizedRequest;
      try {
        const raw = await request.text();
        parsedBody = JSON.parse(raw);
        const stabilized = normalizeChatPayload(structuredClone(parsedBody));
        normalizedRequest = new Request(request.url, {
          method: request.method,
          headers: request.headers,
          body: JSON.stringify(stabilized),
          signal: request.signal,
        });
      } catch {
        normalizedRequest = pristine;
      }

      const primaryRes = await handlers.handleChatPost(normalizedRequest);
      if (!parsedBody) return primaryRes;

      const allowedScripts = getPromptScripts(parsedBody);
      const retryFactory = async () => {
        const exactBody = normalizeChatPayload(structuredClone(parsedBody), { forceExact: true });
        const retryReq = new Request(request.url, {
          method: request.method,
          headers: request.headers,
          body: JSON.stringify(exactBody),
          signal: request.signal,
        });
        return await handlers.handleChatPost(retryReq);
      };

      return wrapChatResponseWithDegenerationGuard(
        primaryRes,
        retryFactory,
        allowedScripts,
        request.signal,
      );
    }

    const handler =
      routes[path] ||
      (path.startsWith('/api/auth/github') ? handlers.handleGitHubAuth : undefined);

    if (typeof handler !== 'function') {
      return Response.json({ error: `Unknown API route: ${path}` }, { status: 404 });
    }

    return await handler(request);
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
