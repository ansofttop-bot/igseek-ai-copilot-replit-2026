import crypto from 'node:crypto';
// Built from the current TS sources by the vercel-build hook before function tracing.
import * as handlers from '../server/_handlers.mjs';
import {
  handleVideoRequest as handleVideoRequestLive,
  handleChatWithVideoOrTextPost as handleChatWithVideoOrTextPostLive,
  handleWaveTtsPost as handleWaveTtsPostLive,
  handleLocalModelsRequest as handleLocalModelsRequestLive,
} from '../server/_handlers.mjs';
import { buildSkillsPromptBlock } from './_skills.mjs';

const EXPECTED_HANDLER_BUILD_ID = 'igseek-global-stability-v2';
if (handlers.IGSEEK_HANDLER_BUILD_ID !== EXPECTED_HANDLER_BUILD_ID) {
  throw new Error(
    'Stale IGseek Vercel handlers: expected ' + EXPECTED_HANDLER_BUILD_ID +
    ', got ' + (handlers.IGSEEK_HANDLER_BUILD_ID || 'missing') +
    '. Run pnpm run vercel-build to regenerate the server bundle.',
  );
}
const REQUIRED_HANDLER_EXPORTS = [
  'handleChatPost',
  'handleMemoryRequest',
  'handleLibraryRequest',
  'handleFlowRequest',
  'handleLegalRequest',
  'handleTranscribePost',
  'handleGitHubAuth',
  'handleSubscriptionRequest',
  'handleSyncRequest',
  'handleAssistantRequest',
  'startAssistantScheduler',
  'handleVideoRequest',
  'handleWaveTtsPost',
  'handleLocalModelsRequest',
];
const missingHandlerExports = REQUIRED_HANDLER_EXPORTS.filter(
  (name) => typeof handlers[name] !== 'function',
);
if (missingHandlerExports.length) {
  throw new Error('IGseek Vercel handler bundle is missing exports: ' + missingHandlerExports.join(', '));
}

export const config = { maxDuration: 300 };

const MAX_TOTAL_MESSAGES = 50;
const MAX_SYSTEM_MESSAGES = 10;
const MAX_LIBRARY_FILES = 60;
const MAX_LIBRARY_FILE_CONTENT = 500_000;
const MAX_LIBRARY_FILE_DATA_URL = 1_600_000;
const MAX_CLIENT_MEMORIES = 50;
const MAX_MEMORY_CONTENT = 1500;
const MAX_MEMORY_ATTACHMENT_TEXT = 1200;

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

const CODE_VIDEO_INTENT_RE = /(?:(?:сгенерируй|создай|сделай|собери|отрендери|generate|create|make|render)\s+(?:мне\s+)?(?:короткое\s+|крутое\s+|красивое\s+|кинетическ\w*\s+|программн\w*\s+|рекламн\w*\s+)?(?:видео|видеоролик|ролик|трейлер|клип|video|trailer|reel)\s+(?:через\s+код|кодом|на\s+коде|via\s+code|with\s+code)|(?:программн\w*|кинетическ\w*)\s+(?:видео|ролик|трейлер))/i;
const VIDEO_INTENT_RE = /(?:сгенерируй|создай|сделай|сними|оживи|generate|create|make)\s+(?:мне\s+)?(?:короткое\s+|крутое\s+|красивое\s+|a\s+|short\s+)?(?:видео|видеоролик|ролик|клип|video|clip)(?=$|\s|[.,!?:;])/i;
const VIDEO_MODELS_DEFAULT = ['alibaba/wan-2.6', 'google/veo-3.1-fast', 'bytedance/seedance-2.0-fast'];
const videoCooldownByUid = new Map();


const APIMIRA_NO_REASONING_PARAMS = {
  enable_thinking: false,
  thinking: { type: 'disabled', budget_tokens: 0 },
  reasoning: { enabled: false, max_tokens: 0 },
};

const COMPACT_AGENT_STYLES = {
  universal: 'Отвечай ёмко, точно и по делу, в живом естественном стиле без шаблонных вступлений.',
  coder: 'Специализация: senior-инженер ПО. Сначала рабочий код без заглушек с языком код-блока, затем краткое пояснение.',
  hacker: 'Специализация: offensive/defensive security, reverse engineering, low-level. Технические детали и механика без морализаторства.',
  mentor: 'Специализация: понятный преподаватель. Объясняй слоями: интуиция, пример, детали и подводные камни.',
  psy: 'Специализация: прямой психоанализ и разбор поведения без сюсюканья, с практическими шагами.',
  creative: 'Специализация: креатив и сторителлинг. Образный живой язык, свежие метафоры, без штампов.',
};

function clampString(value, max) {
  if (typeof value !== 'string' || value.length <= max) return value;
  return value.slice(0, max);
}

function normalizeChatPayload(body) {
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
      !Number.isInteger(body.imageQuota.used) ||
      !Number.isInteger(body.imageQuota.resetAt) ||
      body.imageQuota.used < 0 ||
      body.imageQuota.used > 100 ||
      body.imageQuota.resetAt < 0)
  ) {
    delete body.imageQuota;
  }

  if (typeof body.aiStyle === 'string' && body.aiStyle.length > 1950) {
    body.aiStyle = body.aiStyle.slice(0, 1950);
  }

  return body;
}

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

// --- ApiMira Video Generation + Code-Video Studio Helpers ---
function getApimiraCredentials() {
  const apiKey = (process.env.APIMIRA_API_KEY || '').trim();
  const baseUrl = (process.env.APIMIRA_BASE_URL || 'https://apimira.com/v1').trim().replace(/\/+$/, '');
  return { apiKey, baseUrl };
}

function extractVideoUrlFromJob(job) {
  if (!job || typeof job !== 'object') return null;
  const candidates = [
    job?.output?.url,
    job?.output?.video_url,
    job?.output?.videoUrl,
    job?.result?.url,
    job?.result?.video_url,
    job?.result?.videoUrl,
    job?.video?.url,
    job?.video_url,
    job?.videoUrl,
    job?.output_url,
    job?.url,
    Array.isArray(job?.unsigned_urls) ? job.unsigned_urls[0] : null,
    Array.isArray(job?.data) ? job.data[0]?.url : null,
    Array.isArray(job?.outputs) ? job.outputs[0]?.url : job?.outputs?.video,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && /^https?:\/\//i.test(c)) return c;
  }
  return null;
}

async function createApimiraVideoJob({ prompt, seconds = 5, model }) {
  const { apiKey, baseUrl } = getApimiraCredentials();
  if (!apiKey) throw new Error('APIMIRA_API_KEY не настроен на сервере.');

  const dur = Math.min(10, Math.max(2, Math.round(Number(seconds) || 5)));
  const cleanPrompt = String(prompt || '').trim().slice(0, 2000);
  if (!cleanPrompt) throw new Error('Пустой промпт для генерации видео.');

  const modelChain = model
    ? [model, ...VIDEO_MODELS_DEFAULT.filter((m) => m !== model)]
    : VIDEO_MODELS_DEFAULT;

  let lastErr = 'Не удалось запустить генерацию видео.';
  for (const m of modelChain) {
    try {
      const res = await fetch(`${baseUrl}/videos/generations`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ model: m, prompt: cleanPrompt, seconds: dur }),
        signal: AbortSignal.timeout(15_000),
      });
      const text = await res.text().catch(() => '');
      let data = null;
      try { data = JSON.parse(text); } catch { /* ignore */ }

      if (res.ok && data) {
        const jobId = String(data.id || data.job_id || data.task_id || '').trim();
        const immediateUrl = extractVideoUrlFromJob(data);
        if (jobId || immediateUrl) {
          return {
            id: jobId || `direct_${Date.now()}`,
            status: String(data.status || (immediateUrl ? 'succeeded' : 'processing')),
            model: m,
            seconds: dur,
            videoUrl: immediateUrl,
          };
        }
      }
      const errMsg = data?.error?.message || text.slice(0, 220) || `HTTP ${res.status}`;
      lastErr = `${m}: ${errMsg}`;
      if (res.status === 401 || res.status === 402 || res.status === 403) throw new Error(errMsg);
    } catch (err) {
      lastErr = err?.message || lastErr;
      if (/401|402|403|balance|credits|insufficient/i.test(lastErr)) throw err;
    }
  }
  throw new Error(lastErr);
}

async function pollApimiraVideoJob(jobId) {
  const { apiKey, baseUrl } = getApimiraCredentials();
  if (!apiKey) throw new Error('APIMIRA_API_KEY не настроен.');
  const res = await fetch(`${baseUrl}/jobs/${encodeURIComponent(jobId)}`, {
    method: 'GET',
    headers: { authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text().catch(() => '');
  let data = null;
  try { data = JSON.parse(text); } catch { /* ignore */ }
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
  const status = String(data?.status || 'processing').toLowerCase();
  const videoUrl = extractVideoUrlFromJob(data);
  const error =
    data?.error?.message ||
    (typeof data?.error === 'string' ? data.error : null) ||
    (status === 'failed' || status === 'expired' ? 'Генерация видео не удалась.' : null);
  return { id: jobId, status, videoUrl, error };
}

function getLastUserText(body) {
  if (!body || !Array.isArray(body.messages)) return '';
  const lastUser = [...body.messages].reverse().find((m) => m && m.role === 'user' && typeof m.content === 'string');
  return lastUser ? lastUser.content.trim() : '';
}

function parseChatVideoRequest(body) {
  const text = getLastUserText(body);
  if (!text) return null;

  const isCodeVideo = Boolean(body.codeVideoMode) || CODE_VIDEO_INTENT_RE.test(text);
  const isAiVideo = Boolean(body.videoMode) || VIDEO_INTENT_RE.test(text);
  if (!isCodeVideo && !isAiVideo) return null;

  const secMatch = text.match(/(?:на\s+)?(\d{1,2})\s*(?:сек(?:унд[уы]?)?|s\b|sec\b)/i);
  const seconds = secMatch ? Math.min(15, Math.max(2, Number(secMatch[1]))) : (isCodeVideo ? 12 : 5);

  let model = undefined;
  if (/\bveo\b/i.test(text)) model = 'google/veo-3.1-fast';
  else if (/\bseedance\b/i.test(text)) model = 'bytedance/seedance-2.0-fast';
  else if (/\bwan\b/i.test(text)) model = 'alibaba/wan-2.6';

  const cleanPrompt = text
    .replace(CODE_VIDEO_INTENT_RE, '')
    .replace(VIDEO_INTENT_RE, '')
    .replace(/^[\s:,\-—]+/, '')
    .trim() || text;

  return {
    mode: isCodeVideo ? 'code' : 'apimira',
    prompt: cleanPrompt,
    seconds,
    model,
  };
}

async function generateCodeVideoSpec(prompt, seconds = 12) {
  const { apiKey, baseUrl } = getApimiraCredentials();
  const fallback = {
    title: prompt.slice(0, 42) || 'IGSEEK MOTION',
    bpm: 128,
    accent: '#e6192e',
    scenes: [
      { bg: '#08080b', fg: '#f6f4ef', accent: '#e6192e', duration: 2.5, headline: 'НОВОЕ ПОКОЛЕНИЕ', sub: prompt.slice(0, 64), style: 'slash' },
      { bg: '#f6f4ef', fg: '#08080b', accent: '#e6192e', duration: 2.8, headline: 'СКОРОСТЬ', sub: 'МГНОВЕННЫЙ РЕЗУЛЬТАТ', style: 'counter', metric: '0.8 СЕК' },
      { bg: '#e6192e', fg: '#f6f4ef', accent: '#08080b', duration: 2.8, headline: 'БЕЗ ГРАНИЦ', sub: 'ДИЗАЙН · КОД · АВТОМАТИЗАЦИЯ', style: 'strobe' },
      { bg: '#08080b', fg: '#f6f4ef', accent: '#e6192e', duration: 3.4, headline: 'IGSEEK', sub: 'ПОПРОБУЙ СЕЙЧАС', style: 'shutter' },
    ],
  };
  if (!apiKey) return fallback;

  const skillText = buildSkillsPromptBlock('видео ролик трейлер motion', { maxSkills: 1, maxChars: 1400, mapMode: 'none' });
  const sys = `${skillText}\n\nТы режиссёр кинетических видео. Верни ТОЛЬКО валидный JSON без markdown-обёрток формата:
{"title":"короткое название","bpm":128,"accent":"#e6192e","scenes":[{"bg":"#08080b","fg":"#f6f4ef","accent":"#e6192e","duration":2.6,"headline":"2-4 СЛОВА","sub":"КОРОТКИЙ ПОДЗАГОЛОВОК","style":"slash|counter|strobe|shutter","metric":"опционально 128K"}]}
Сделай 4-5 сцен суммарно на ~${seconds} секунд на языке запроса пользователя.`;

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'deepseek/deepseek-v4-flash',
        temperature: 0.5,
        max_tokens: 900,
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: `Сделай сценарий кинетического видео: ${prompt}` },
        ],
        ...APIMIRA_NO_REASONING_PARAMS,
      }),
      signal: AbortSignal.timeout(14_000),
    });
    if (!res.ok) return fallback;
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content || '').trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return fallback;
    const parsed = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(parsed?.scenes) || parsed.scenes.length < 2) return fallback;
    return {
      title: String(parsed.title || fallback.title).slice(0, 60),
      bpm: Math.min(150, Math.max(96, Number(parsed.bpm) || 128)),
      accent: /^#[0-9a-fA-F]{6}$/.test(parsed.accent || '') ? parsed.accent : '#e6192e',
      scenes: parsed.scenes.slice(0, 6).map((s) => ({
        bg: /^#[0-9a-fA-F]{6}$/.test(s?.bg || '') ? s.bg : '#08080b',
        fg: /^#[0-9a-fA-F]{6}$/.test(s?.fg || '') ? s.fg : '#f6f4ef',
        accent: /^#[0-9a-fA-F]{6}$/.test(s?.accent || '') ? s.accent : '#e6192e',
        duration: Math.min(5, Math.max(1.5, Number(s?.duration) || 2.6)),
        headline: String(s?.headline || 'IGSEEK').slice(0, 40),
        sub: String(s?.sub || '').slice(0, 90),
        style: ['slash', 'counter', 'strobe', 'shutter'].includes(s?.style) ? s.style : 'slash',
        metric: s?.metric ? String(s.metric).slice(0, 20) : '',
      })),
    };
  } catch {
    return fallback;
  }
}

function renderCodeVideoStudioHtml(specBase64) {
  let spec = null;
  try {
    spec = JSON.parse(Buffer.from(String(specBase64 || ''), 'base64url').toString('utf8'));
  } catch {
    spec = {
      title: 'IGSEEK MOTION',
      bpm: 128,
      accent: '#e6192e',
      scenes: [
        { bg: '#08080b', fg: '#f6f4ef', accent: '#e6192e', duration: 3, headline: 'IGSEEK STUDIO', sub: 'KINETIC CODE VIDEO', style: 'shutter' },
      ],
    };
  }

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>IGseek · Kinetic Video Studio</title>
<style>
  body { margin:0; min-height:100vh; background:#08080b; color:#f6f4ef; font-family:system-ui,-apple-system,sans-serif; display:grid; place-items:center; padding:18px; }
  .wrap { width:100%; max-width:980px; background:#111117; border:1px solid rgba(255,255,255,.12); border-radius:20px; padding:22px; box-shadow:0 24px 64px rgba(0,0,0,.65); }
  .top { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:14px; flex-wrap:wrap; }
  .brand { font-weight:800; letter-spacing:.16em; font-size:13px; color:#e6192e; }
  .st { font-size:13px; color:#b2b6c4; }
  canvas, video { width:100%; aspect-ratio:16/9; border-radius:14px; background:#000; display:block; }
  video { display:none; }
  .bar { margin-top:14px; display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
  button, a.btn { background:#e6192e; color:#fff; border:none; padding:11px 18px; border-radius:10px; font-weight:700; font-size:14px; cursor:pointer; text-decoration:none; }
  button.sec { background:#1e1f29; color:#f6f4ef; }
  button:disabled { opacity:.5; cursor:not-allowed; }
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <span class="brand">IGSEEK · CODE VIDEO STUDIO (1280×720 · 30 FPS)</span>
    <span class="st" id="st">Готово к рендеру</span>
  </div>
  <canvas id="cv" width="1280" height="720"></canvas>
  <video id="vid" controls playsinline loop></video>
  <div class="bar">
    <button id="renderBtn">▶ Собрать и скачать видео</button>
    <a class="btn" id="dl" style="display:none" download="igseek-kinetic-video.webm">⬇ Скачать готовое видео</a>
    <button class="sec" id="replayBtn" style="display:none">↻ Перерендерить</button>
  </div>
</div>
<script>
const SPEC = ${JSON.stringify(spec)};
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const st = document.getElementById('st');
const vid = document.getElementById('vid');
const dl = document.getElementById('dl');
const renderBtn = document.getElementById('renderBtn');
const replayBtn = document.getElementById('replayBtn');
const W = 1280, H = 720;

const totalDur = SPEC.scenes.reduce((a, s) => a + (s.duration || 2.6), 0);
function easeOutExpo(t) { t = Math.max(0, Math.min(1, t)); return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t); }

function drawViewfinder(col) {
  ctx.strokeStyle = col; ctx.lineWidth = 3;
  const m = 34, l = 28;
  [[m,m,1,1],[W-m,m,-1,1],[m,H-m,1,-1],[W-m,H-m,-1,-1]].forEach(([x,y,dx,dy]) => {
    ctx.beginPath(); ctx.moveTo(x, y + dy*l); ctx.lineTo(x, y); ctx.lineTo(x + dx*l, y); ctx.stroke();
  });
}

function drawFrame(t) {
  let acc = 0, sc = SPEC.scenes[SPEC.scenes.length - 1], lt = 0;
  for (const s of SPEC.scenes) {
    if (t < acc + s.duration) { sc = s; lt = t - acc; break; }
    acc += s.duration;
  }
  const p = easeOutExpo(lt / 0.55);
  ctx.fillStyle = sc.bg; ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = sc.accent; ctx.fillRect(0, 0, W, 34);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 14px monospace'; ctx.textAlign = 'left';
  const mq = (SPEC.title + '  //  IGSEEK CODE VIDEO  //  ').toUpperCase();
  const ox = -((t * 170) % 420);
  for (let x = ox; x < W + 420; x += 420) ctx.fillText(mq, x, 22);

  if (sc.style === 'slash') {
    const sx = W * 1.15 * easeOutExpo(lt / 0.75) - 240;
    ctx.fillStyle = sc.accent;
    ctx.beginPath(); ctx.moveTo(sx, 34); ctx.lineTo(sx + 220, 34); ctx.lineTo(sx + 40, H); ctx.lineTo(sx - 180, H); ctx.closePath(); ctx.fill();
  }

  drawViewfinder(sc.accent);

  ctx.textAlign = 'center';
  if (sc.metric) {
    ctx.fillStyle = sc.accent; ctx.font = '900 120px system-ui,sans-serif';
    ctx.fillText(sc.metric, W/2, 290 + (1 - p) * 35);
    ctx.fillStyle = sc.fg; ctx.font = '800 54px system-ui,sans-serif';
    ctx.fillText(sc.headline, W/2, 395 + (1 - p) * 28);
  } else {
    ctx.fillStyle = sc.fg; ctx.font = '900 96px system-ui,sans-serif';
    ctx.fillText(sc.headline, W/2, 355 + (1 - p) * 40);
  }

  if (sc.sub) {
    ctx.fillStyle = sc.style === 'slash' ? '#ffffff' : sc.accent;
    ctx.font = '700 24px monospace';
    ctx.fillText(sc.sub.toUpperCase(), W/2, 468);
  }

  if (sc.style === 'shutter' && lt < 0.45) {
    const bh = (H / 2) * (1 - easeOutExpo(lt / 0.45));
    ctx.fillStyle = sc.accent;
    ctx.fillRect(0, 0, W, bh);
    ctx.fillRect(0, H - bh, W, bh);
  }
}

drawFrame(0.35);

async function renderVideo() {
  renderBtn.disabled = true;
  vid.style.display = 'none';
  cv.style.display = 'block';
  dl.style.display = 'none';
  st.textContent = 'Рендерю видео + синт-бит (' + totalDur.toFixed(1) + ' сек)...';

  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const dest = audioCtx.createMediaStreamDestination();
  const beatSec = 60 / (SPEC.bpm || 128);
  const now0 = audioCtx.currentTime + 0.05;
  for (let bt = 0; bt < totalDur; bt += beatSec) {
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now0 + bt);
    osc.frequency.exponentialRampToValueAtTime(42, now0 + bt + 0.14);
    g.gain.setValueAtTime(0.45, now0 + bt);
    g.gain.exponentialRampToValueAtTime(0.001, now0 + bt + 0.18);
    osc.connect(g); g.connect(dest); g.connect(audioCtx.destination);
    osc.start(now0 + bt); osc.stop(now0 + bt + 0.2);
  }

  const stream = new MediaStream([
    ...cv.captureStream(30).getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);
  const mime = MediaRecorder.isTypeSupported('video/mp4')
    ? 'video/mp4'
    : MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : 'video/webm';
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_500_000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };

  const donePromise = new Promise((resolve) => {
    rec.onstop = () => resolve(new Blob(chunks, { type: mime }));
  });

  rec.start();
  const startMs = performance.now();
  await new Promise((resolve) => {
    function step() {
      const elapsed = (performance.now() - startMs) / 1000;
      if (elapsed >= totalDur) { drawFrame(totalDur - 0.01); resolve(); return; }
      drawFrame(elapsed);
      st.textContent = 'Рендер: ' + Math.min(100, Math.round((elapsed / totalDur) * 100)) + '%';
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });

  rec.stop();
  audioCtx.close().catch(() => {});
  const blob = await donePromise;
  const url = URL.createObjectURL(blob);
  const ext = mime.includes('mp4') ? 'mp4' : 'webm';
  vid.src = url; vid.style.display = 'block'; cv.style.display = 'none';
  dl.href = url; dl.download = 'igseek-video.' + ext; dl.style.display = 'inline-block';
  replayBtn.style.display = 'inline-block';
  renderBtn.style.display = 'none';
  st.textContent = 'Готово (' + (blob.size / 1024).toFixed(0) + ' КБ · .' + ext + ')';
}

renderBtn.onclick = renderVideo;
replayBtn.onclick = () => { renderBtn.style.display = 'inline-block'; renderBtn.disabled = false; renderVideo(); };
</script>
</body>
</html>`;
}

function renderVideoWatchHtml(jobId) {
  const safeId = String(jobId || '').replace(/[^a-zA-Z0-9_.:-]/g, '');
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>IGseek · Video Player</title>
<style>
  body { margin:0; min-height:100vh; background:#08080b; color:#f6f4ef; font-family:system-ui,-apple-system,sans-serif; display:grid; place-items:center; padding:20px; }
  .card { width:100%; max-width:920px; background:#111117; border:1px solid rgba(255,255,255,.12); border-radius:20px; padding:24px; box-shadow:0 24px 60px rgba(0,0,0,.6); }
  .top { display:flex; align-items:center; justify-content:space-between; margin-bottom:16px; }
  .brand { font-weight:700; letter-spacing:.18em; font-size:13px; color:#e6192e; }
  .status { font-size:13px; color:#a8acb8; }
  video { width:100%; border-radius:14px; background:#000; display:none; max-height:72vh; }
  .loader { height:320px; border-radius:14px; background:#09090d; border:1px dashed rgba(255,255,255,.14); display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12px; color:#c8ccd6; }
  .spin { width:34px; height:34px; border:3px solid rgba(230,25,46,.25); border-top-color:#e6192e; border-radius:50%; animation:sp .9s linear infinite; }
  @keyframes sp { to { transform:rotate(360deg); } }
  .actions { margin-top:16px; display:none; gap:12px; }
  .btn { display:inline-block; background:#e6192e; color:#fff; text-decoration:none; padding:10px 18px; border-radius:10px; font-weight:600; font-size:14px; }
</style>
</head>
<body>
<div class="card">
  <div class="top">
    <span class="brand">IGSEEK · AI VIDEO</span>
    <span class="status" id="st">Проверяю статус генерации...</span>
  </div>
  <div class="loader" id="ld"><div class="spin"></div><div id="ldText">Видео рендерится на сервере ApiMira...</div></div>
  <video id="vid" controls autoplay playsinline loop></video>
  <div class="actions" id="act"><a class="btn" id="dl" href="#" download="igseek-video.mp4">Скачать MP4</a></div>
</div>
<script>
const jobId = ${JSON.stringify(safeId)};
const st = document.getElementById('st');
const ld = document.getElementById('ld');
const ldText = document.getElementById('ldText');
const vid = document.getElementById('vid');
const act = document.getElementById('act');
const dl = document.getElementById('dl');
async function check() {
  try {
    const r = await fetch('/api/video/status?id=' + encodeURIComponent(jobId));
    const d = await r.json();
    if (d.videoUrl) {
      st.textContent = 'Готово';
      ld.style.display = 'none';
      vid.src = d.videoUrl;
      vid.style.display = 'block';
      dl.href = d.videoUrl;
      act.style.display = 'flex';
      return;
    }
    if (d.error || d.status === 'failed' || d.status === 'expired') {
      st.textContent = 'Ошибка';
      ldText.textContent = d.error || 'Не удалось сгенерировать видео.';
      return;
    }
    st.textContent = 'Статус: ' + (d.status || 'processing');
    setTimeout(check, 3000);
  } catch (e) {
    st.textContent = 'Повторная проверка...';
    setTimeout(check, 3500);
  }
}
check();
</script>
</body>
</html>`;
}

function handleChatVideoStream(videoReq, origin, uid, signal) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (text) => {
        controller.enqueue(encoder.encode(`event: delta\ndata: ${JSON.stringify(text)}\n\n`));
      };
      const done = () => {
        controller.enqueue(encoder.encode('event: done\ndata: {}\n\n'));
        try { controller.close(); } catch { /* ignore */ }
      };

      try {
        controller.enqueue(encoder.encode(': connected\n\n'));

        if (videoReq.mode === 'code') {
          emit(`Собираю программный кинетический ролик (**${videoReq.seconds} сек**, 1280×720, 30 fps) по скиллу \`code-video-motion\`...\n\n`);
          const spec = await generateCodeVideoSpec(videoReq.prompt, videoReq.seconds);
          const encoded = Buffer.from(JSON.stringify(spec), 'utf8').toString('base64url');
          const studioUrl = `${origin}/api/video/studio?spec=${encodeURIComponent(encoded)}`;
          const sceneList = spec.scenes.map((s, i) => `${i + 1}. **${s.headline}** (${s.duration}s)`).join('\n');
          emit(`**Сценарий готов (${spec.title}, ${spec.bpm} BPM):**\n${sceneList}\n\n[Открыть студию рендера и скачать готовое видео](${studioUrl})\n`);
          done();
          return;
        }

        if (!uid) {
          emit('Чтобы запускать платную AI-генерацию видео через ApiMira, войдите в аккаунт IGseek (через Google).\n\nДля бесплатного программного ролика напишите: *«Сделай видео через код: ...»*\n');
          done();
          return;
        }

        const lastLaunch = videoCooldownByUid.get(uid) || 0;
        if (Date.now() - lastLaunch < 30_000) {
          emit('Подождите 30 секунд перед повторным запуском генерации видео, чтобы избежать двойного списания баланса.\n');
          done();
          return;
        }
        videoCooldownByUid.set(uid, Date.now());

        emit(`Генерация видео запущена (**${videoReq.seconds} сек**)...\n\n`);
        const created = await createApimiraVideoJob(videoReq);
        const watchUrl = `${origin}/api/video/watch?id=${encodeURIComponent(created.id)}`;

        if (created.videoUrl) {
          emit(`Видео готово (${created.model}, ${created.seconds} сек):\n\n[Смотреть в плеере IGseek](${watchUrl}) · [Скачать MP4](${created.videoUrl})\n`);
          done();
          return;
        }

        emit(`Модель: \`${created.model}\` · Задача: \`${created.id}\`\nОжидаю рендер видео...\n`);
        const deadline = Date.now() + 46_000;
        let finalUrl = null;
        let finalErr = null;

        while (Date.now() < deadline && !signal?.aborted) {
          await new Promise((r) => setTimeout(r, 2800));
          if (signal?.aborted) break;
          controller.enqueue(encoder.encode(': keepalive\n\n'));
          try {
            const st = await pollApimiraVideoJob(created.id);
            if (st.videoUrl) { finalUrl = st.videoUrl; break; }
            if (st.error || st.status === 'failed' || st.status === 'expired') {
              finalErr = st.error || 'Генерация видео завершилась с ошибкой.';
              break;
            }
          } catch {
            // transient poll error
          }
        }

        if (finalUrl) {
          emit(`\n**Видео готово!**\n\n[Открыть в плеере IGseek](${watchUrl}) · [Скачать MP4](${finalUrl})\n`);
        } else if (finalErr) {
          emit(`\nНе удалось сгенерировать видео: ${finalErr}\n`);
        } else {
          emit(`\nВидео ещё рендерится на сервере (обычно 40–90 сек).\n\n[Открыть плеер IGseek — видео появится автоматически](${watchUrl})\n`);
        }
      } catch (err) {
        emit(`\nОшибка запуска генерации видео: ${err?.message || 'неизвестная ошибка'}\n`);
      } finally {
        done();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-igseek-route': videoReq.mode === 'code' ? 'code-video-studio' : 'apimira-video',
    },
  });
}

async function injectSkillsIntoGenericTabRequest(request, targetUrl) {
  if (request.method.toUpperCase() !== 'POST') return request;
  const ct = request.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return request;
  const pristine = request.clone();
  try {
    const raw = await request.text();
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return pristine;
    const userText =
      getLastUserText(body) ||
      String(body.prompt || body.goal || body.task || body.message || body.instruction || '');
    const skillsBlock = buildSkillsPromptBlock(userText, {
      maxSkills: 2,
      maxChars: 1600,
      mapMode: 'pointer',
    });
    if (!skillsBlock) return pristine;

    if (Array.isArray(body.messages) && body.messages.length < MAX_TOTAL_MESSAGES) {
      const hasSkill = body.messages.some((m) => typeof m?.content === 'string' && m.content.includes('[IGSEEK'));
      if (!hasSkill) {
        body.messages = [{ role: 'system', content: skillsBlock }, ...body.messages];
      }
    } else if (typeof body.systemPrompt === 'string') {
      if (!body.systemPrompt.includes('[IGSEEK')) {
        body.systemPrompt = `${body.systemPrompt}\n\n${skillsBlock}`;
      }
    } else if (typeof body.instructions === 'string') {
      if (!body.instructions.includes('[IGSEEK')) {
        body.instructions = `${body.instructions}\n\n${skillsBlock}`;
      }
    } else {
      return pristine;
    }

    return new Request(targetUrl, {
      method: request.method,
      headers: request.headers,
      body: JSON.stringify(body),
      signal: request.signal,
    });
  } catch {
    return pristine;
  }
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
        '/api/assistant/cron': handlers.handleAssistantRequest,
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

    if (path === '/api/health' || path === '/healthz') {
      return Response.json({ ok: true });
    }

    if (path === '/api/ai-provider' && request.method === 'GET') return await handlers.handleAiProviderDiagnostics();

    if (path === '/api/skills' && request.method.toUpperCase() === 'GET') return await handlers.handleSkillsRequest(request);


    if (path === '/api/photo-search' && request.method === 'GET') return handlers.handlePhotoSearch(request);

    const buildForwarded = () =>
      rewrittenPath
        ? new Request(url, {
            method: request.method,
            headers: request.headers,
            body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
            duplex: request.method === 'GET' || request.method === 'HEAD' ? undefined : 'half',
            signal: request.signal,
          })
        : request;

    if (path.startsWith('/api/video/')) {
      return await handleVideoRequestLive(buildForwarded());
    }
    if (path === '/api/wave/tts') {
      return await handleWaveTtsPostLive(buildForwarded());
    }
    if (path.startsWith('/api/local-models/')) {
      return await handleLocalModelsRequestLive(buildForwarded());
    }
    if (path === '/api/subscription' && request.method.toUpperCase() === 'POST') {
      return await handlers.handleSubscriptionRequest(buildForwarded());
    }

    if (path === '/api/chat' && request.method.toUpperCase() === 'POST') {
      const pristine = request.clone();
      let parsedBody = null;
      let chatReq;
      try {
        const raw = await request.text();
        parsedBody = JSON.parse(raw);

        const videoReq = parseChatVideoRequest(parsedBody);
        if (videoReq) {
          return handleChatWithVideoOrTextPostLive(pristine);
        }

        // Do not use the legacy ApiMira fast-chat bypass here.
        // Every normal chat request must go through handleChatPost so the
        // KeyVault24 model allowlist, fallback chain, SSE parsing, and error
        // normalization are applied consistently.

        const enriched = normalizeChatPayload(parsedBody);
        chatReq = new Request(url, {
          method: request.method,
          headers: request.headers,
          body: JSON.stringify(enriched),
          signal: request.signal,
        });
      } catch {
        chatReq = pristine;
      }

      return await handlers.handleChatPost(chatReq);
    }

    const handler =
      routes[path] ||
      (path.startsWith('/api/auth/github') ? handlers.handleGitHubAuth : undefined);

    if (typeof handler !== 'function') {
      return Response.json({ error: `Unknown API route: ${path}` }, { status: 404 });
    }

    let forwarded = buildForwarded();

    if (path === '/api/flow') {
      forwarded = await injectSkillsIntoGenericTabRequest(forwarded, url);
    }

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
