import { handleChatPost } from "./_handlers.mjs";

/**
 * Payload normalizer for oversized chat requests.
 *
 * The web client posts the FULL conversation history of the active chat with
 * every request, plus its library and memory caches. When any of those grow
 * past the zod caps inside the bundled handler (bundled from
 * src/routes/api/chat.ts), BodySchema.parse throws and users get a bare
 * 400 "Invalid request" — after roughly twenty-five exchanges in one chat
 * (schema: messages .max(50) TOTAL), and even in brand-new chats whenever a
 * single library file exceeds its per-item caps (content 500_000 /
 * dataUrl 1_600_000 chars).
 *
 * This wrapper keeps every field inside the schema limits BEFORE the handler
 * parses the body, so long conversations and large libraries degrade
 * gracefully instead of hard-failing. The model layer already slices history
 * to the last 24/10 messages, so tail messages trimmed here never reached
 * the model anyway — trimming is invisible to output quality. This wrapper
 * never inspects or logs message content — only array lengths and string
 * sizes.
 *
 * Limits are pinned to the schema caps in src/routes/api/chat.ts:
 * messages 50 total, libraryFiles 60 items (content 500_000 / dataUrl
 * 1_600_000 each), clientMemories 50 items (content 1500 / attachmentText
 * 1200 each). The previous revision kept "the last 60" messages — ABOVE the
 * 50-message schema cap — which let the exact bug this wrapper exists to fix
 * slip through at message 51+. If the schema caps are ever raised, raise
 * these constants with them (they must stay at-or-below the schema).
 */
const MAX_TOTAL_MESSAGES = 50;
const MAX_SYSTEM_MESSAGES = 10;
const MAX_LIBRARY_FILES = 60;
const MAX_LIBRARY_FILE_CONTENT = 500_000;
const MAX_LIBRARY_FILE_DATA_URL = 1_600_000;
const MAX_CLIENT_MEMORIES = 50;
const MAX_MEMORY_CONTENT = 1500;
const MAX_MEMORY_ATTACHMENT_TEXT = 1200;

function clampString(value, max) {
  if (typeof value !== "string" || value.length <= max) return value;
  return value.slice(0, max);
}

function normalizeChatPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;

  // messages: schema allows 50 TOTAL (system messages included). Keep up to
  // 10 system blocks, then fill the remaining budget with the most recent
  // non-system messages so the sum can never exceed 50.
  if (Array.isArray(body.messages) && body.messages.length > MAX_TOTAL_MESSAGES) {
    const systems = [];
    const rest = [];
    for (const m of body.messages) {
      if (m && m.role === "system") {
        if (systems.length < MAX_SYSTEM_MESSAGES) systems.push(m);
      } else {
        rest.push(m);
      }
    }
    const restBudget = Math.max(0, MAX_TOTAL_MESSAGES - systems.length);
    // slice(-0) === slice(0) would keep the whole array, so guard the
    // zero-budget case explicitly.
    const keptRest = restBudget > 0 ? rest.slice(-restBudget) : [];
    body.messages = [...systems, ...keptRest];
  }

  if (Array.isArray(body.libraryFiles)) {
    if (body.libraryFiles.length > MAX_LIBRARY_FILES) {
      body.libraryFiles = body.libraryFiles.slice(0, MAX_LIBRARY_FILES);
    }
    // Per-item caps: a single oversized file text or preview used to reject
    // the whole chat even in a fresh conversation. Text is clamped; a
    // truncated dataUrl would be a broken image, so it is dropped and the
    // extracted text content is kept instead.
    body.libraryFiles = body.libraryFiles.map((file) => {
      if (!file || typeof file !== "object") return file;
      let dataUrl = file.dataUrl;
      if (typeof dataUrl === "string" && dataUrl.length > MAX_LIBRARY_FILE_DATA_URL) {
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
      if (!memory || typeof memory !== "object") return memory;
      return {
        ...memory,
        content: clampString(memory.content, MAX_MEMORY_CONTENT),
        attachmentText: clampString(memory.attachmentText, MAX_MEMORY_ATTACHMENT_TEXT),
      };
    });
  }

  // imageQuota fields must be finite numbers per the schema; a NaN snapshot
  // would serialize as null and reject the whole request.
  if (
    body.imageQuota &&
    (typeof body.imageQuota.used !== "number" ||
      typeof body.imageQuota.resetAt !== "number" ||
      !Number.isFinite(body.imageQuota.used) ||
      !Number.isFinite(body.imageQuota.resetAt))
  ) {
    delete body.imageQuota;
  }

  return body;
}

export async function POST(request) {
  // Clone BEFORE consuming the stream so a pristine body can still be
  // forwarded if JSON parsing or normalization fails.
  const pristine = request.clone();
  let normalizedRequest;
  try {
    const raw = await request.text();
    const body = normalizeChatPayload(JSON.parse(raw));
    normalizedRequest = new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(body),
    });
  } catch (normalizeErr) {
    // Body was not readable/JSON — let the handler produce its own 400.
    console.warn("Vercel /api/chat payload normalization skipped:", normalizeErr?.message);
    normalizedRequest = pristine;
  }
  try {
    return await handleChatPost(normalizedRequest);
  } catch (err) {
    console.error("Vercel /api/chat error:", err);
    return Response.json(
      { error: err?.message || "Internal server error" },
      { status: 500 },
    );
  }
}
