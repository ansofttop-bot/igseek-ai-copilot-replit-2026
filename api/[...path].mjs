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
  // 3+ unrelated non-Latin scripts in a short window or 2+ scripts with 6+ foreign glyphs = sampling collapse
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

  // Stabilize sampling for deepseek-v4-flash shards to prevent multilingual gibberish / <|place_holder_*|> collapse:
  // 'f1' uses the exact same deepseek/deepseek-v4-flash model with safe temperature 0.4 & top_p 0.9.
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
