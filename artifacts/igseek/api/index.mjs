// Built from the current TS sources by the vercel-build hook before function tracing.
import * as handlers from '../server/_handlers.mjs';
import { waitUntil } from '@vercel/functions';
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
  'isGuidedChatBody',
  'handleMemoryRequest',
  'handleLibraryRequest',
  'handleFlowRequest',
  'handleLegalRequest',
  'handleTranscribePost',
  'handleGitHubAuth',
  'handleSubscriptionRequest',
  'handleSyncRequest',
  'handleAssistantRequest',
  'handleDeviceConnectorRequest',
  'handleSpaceRequest',
  'handleCreatorTelegram', 'handleCreatorMe', 'handleCreatorConsent', 'handleCreatorChatsRequest',
  'handleOwnerRequest', 'guardOwnerRuntimeRequest',
  'handlePollParticipantRequest', 'handleCreatorPollRequest', 'handleCreatorStatsRequest',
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

const CODE_VIDEO_INTENT_RE = /(?:(?:сгенерируй|создай|сделай|собери|отрендери|generate|create|make|render)\s+(?:мне\s+)?(?:короткое\s+|крутое\s+|красивое\s+|кинетическ\w*\s+|программн\w*\s+|рекламн\w*\s+)?(?:видео|видеоролик|ролик|трейлер|клип|video|trailer|reel)\s+(?:через\s+код|кодом|на\s+коде|via\s+code|with\s+code)|(?:программн\w*|кинетическ\w*)\s+(?:видео|ролик|трейлер))/i;
const VIDEO_INTENT_RE = /(?:сгенерируй|создай|сделай|сними|оживи|generate|create|make)\s+(?:мне\s+)?(?:короткое\s+|крутое\s+|красивое\s+|a\s+|short\s+)?(?:видео|видеоролик|ролик|клип|video|clip)(?=$|\s|[.,!?:;])/i;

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
    mode: 'code',
    prompt: cleanPrompt,
    seconds,
    model,
  };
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
  '/api/creator/chats': handlers.handleCreatorChatsRequest,
  '/api/owner': handlers.handleOwnerRequest,
  '/api/playbook-step': handlers.handlePlaybookStepPost,
  '/api/air-revision': handlers.handleAirRevisionPost,
  '/api/assistant-reference': handlers.handleAssistantReferencePost,
  '/api/memory': handlers.handleMemoryRequest,
  '/api/library': handlers.handleLibraryRequest,
  '/api/flow': handlers.handleFlowRequest,
  '/api/legal': handlers.handleLegalRequest,
  '/api/transcribe': handlers.handleTranscribePost,
  '/api/subscription': handlers.handleSubscriptionRequest,
  '/api/sync': handlers.handleSyncRequest,
  '/api/device-connector': handlers.handleDeviceConnectorRequest,
  '/api/space': handlers.handleSpaceRequest,
  '/api/polls': handlers.handlePollParticipantRequest,
  '/api/creator/polls': handlers.handleCreatorPollRequest,
  '/api/creator/stats': handlers.handleCreatorStatsRequest,
  '/api/browser-control': handlers.handleAssistantBrowserControl,
  '/api/creator/telegram': handlers.handleCreatorTelegram,
  '/api/creator/profile': handlers.handleCreatorProfile,
  '/api/creator/public': handlers.handlePublicCreator,
  '/api/creator/me': handlers.handleCreatorMe,
  '/api/creator/consent': handlers.handleCreatorConsent,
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
    // Owner runtime switches only act after explicit server-side provisioning.
    // The guard is body-free and receives the normalized rewritten API path.
    let ownerGuard;
    try { ownerGuard = await handlers.guardOwnerRuntimeRequest(request, path); }
    catch { return Response.json({ok:false,code:'owner_runtime_unavailable'}, {status:503,headers:{'cache-control':'private,no-store'}}); }
    if (ownerGuard) return ownerGuard;
    // Forward only Space's application parameters. Vercel may append
    // infrastructure/access query metadata; none of those fields authorize
    // Space operations. Retain duplicates for the handler to reject.
    const spaceRoute = path === '/api/space';
    // Hosting rewrites can append routing and preview parameters. Only
    // forward the requested lane, retaining duplicates for strict validation.
    const creatorChatRoute = path === '/api/creator/chats' && request.method === 'GET';
    if (creatorChatRoute) {
      for (const key of [...url.searchParams.keys()]) {
        if (key !== 'kind') url.searchParams.delete(key);
      }
    }
    // Vercel injects routing metadata (such as path) into rewritten URLs.
    // Pass only the owner API's declared parameters, preserving duplicates.
    const ownerRoute = path === '/api/owner';
    if (ownerRoute) {
      const allowed = new Set(['section','uid','cursor','authorId']);
      for (const key of [...url.searchParams.keys()]) {
        if (!allowed.has(key)) url.searchParams.delete(key);
      }
    }
    if (spaceRoute) {
      const allowed = new Set(['id','kind','cursor','limit','mine','review','health','library','copy','similarity','cases']);
      for (const key of [...url.searchParams.keys()]) {
        if (!allowed.has(key)) url.searchParams.delete(key);
      }
    }

    if (path === '/api/health' || path === '/healthz') {
      return Response.json({ ok: true });
    }

    if (path === '/api/ai-provider' && request.method === 'GET') return await handlers.handleAiProviderDiagnostics();

    if (path === '/api/skills' && request.method.toUpperCase() === 'GET') return await handlers.handleSkillsRequest(request);

    if (path === '/api/photo-search' && request.method === 'GET') return handlers.handlePhotoSearch(request);

    const buildForwarded = () =>
      rewrittenPath || spaceRoute || creatorChatRoute || ownerRoute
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

    if (path === '/api/background-chat') {
      return await handlers.handleBackgroundChat(buildForwarded(), dispatch, waitUntil);
    }

    if (path === '/api/chat' && request.method.toUpperCase() === 'POST') {
      // Preserve the bounded standalone Cast body. Generic chat video
      // detection and payload normalization must not consume this request.
      if(['cast','guided','canon','freedom-init','phone-apps','origin-lab','origin14-milan','origin9-milan-preview'].includes(url.searchParams.get('purpose')))return await handlers.handleChatPost(buildForwarded());
      const pristine = request.clone();
      let parsedBody = null;
      let chatReq;
      try {
        const raw = await request.text();
        parsedBody = JSON.parse(raw);

        if(handlers.isGuidedChatBody(parsedBody))return handlers.handleChatPost(new Request(url,{
          method:'POST',headers:request.headers,body:raw,signal:request.signal,
        }));
        const isolatedAssistant = parsedBody?.assistantSources !== undefined || parsedBody?.assistantTask !== undefined || parsedBody?.researchStage !== undefined || parsedBody?.assistantConversationAction !== undefined || parsedBody?.castTurn !== undefined;
        const videoReq = isolatedAssistant ? null : parseChatVideoRequest(parsedBody);
        if (videoReq) {
          return handleChatWithVideoOrTextPostLive(pristine);
        }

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
