import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  buildEffectiveWorkspacePrompt,
  getCustomGlobalPromptForWorkspace,
  type AgentId,
} from "../../lib/system-prompts";
import {
  analyzeAndUpdateMemory,
  createMemory,
  deleteMemory,
  getUserFromToken,
  loadRelevantMemories,
  listAllMemories,
  updateMemory,
  type MemoryAttachment,
  type MemoryRow,
} from "../../lib/memory-server";
import { checkContent, refusalMessage } from "../../lib/content-filters";
import { isChinaSensitive } from "../../lib/sensitive-topics";
import {
  callOpenRouterDeepSeekStream,
  callOpenRouterDeepSeekText,
  isOpenRouterConfigured,
} from "../../lib/openrouter-deepseek";
import { callGroqFreeText } from "../../lib/groq-free";
import { routeChatStream } from "../../lib/ai-router";
import { callGeminiChatStream, isGeminiConfigured } from "../../lib/gemini-server";
import { generateImageWithOpenRouter } from "../../lib/openrouter-image";
import {
  DAILY_PHOTO_LIMIT,
  checkServerPhotoQuota,
  consumeServerPhotoQuota,
  evaluateProHourlyImageRoute,
  recordProHourlyImageGeneration,
  releaseServerPhotoQuota,
  resolvePhotoQuotaActorKey,
} from "../../lib/photo-limits-server";
import { sanitizeErrorForUser } from "../../lib/error-sanitizer";
import { resolveEffectiveUserTier } from "../../lib/subscription-server";
import { searchWebLive, searchWebRich } from "../../lib/web-search";
import {
  extractLibraryText,
  extractLibraryTextAsync,
  findLibraryFiles,
  libraryItemToBase64DataUrl,
  listAllLibraryFilesServer,
  type ServerLibraryItem,
} from "../../lib/library-server";
import {
  decodeBase64DataUrlToBytes,
  extractDocumentTextFromBytes,
  isRichDocumentExtension,
  looksCorruptedBinaryString,
  sanitizeTextForApi,
} from "../../lib/word-parser";
import {
  extractPdfServerFallback,
  translateFileWithDeepSeek,
} from "../../lib/file-translator";
import {
  KEYVAULT24_NO_REASONING_PARAMS,
  normalizeKeyVault24ApiKey,
  DEEPSEEK_DIRECT_CHAT,
  DEEPSEEK_DIRECT_INSTINCT,
  DEEPSEEK_DIRECT_REASONER,
  buildPersonalizationDirective,
  getKeyVault24FallbackChain,
  markKeyVault24ModelHealthy,
  markKeyVault24ModelUnhealthy,
  markDirectDeepSeekUnavailable,
  MODEL_PROFILES,
  resolveKeyVault24DeepSeekModel,
  resolveDirectDeepSeekModel,
  resolveEffectiveTemperature,
  shouldTryDirectDeepSeek,
  type UiModel,
} from "../../lib/deepseek-models";

const MessageSchema = z.object({
  role: z.enum(["system", "user", "assistant"]),
  content: z.string().max(16_000_000),
});

const BodySchema = z.object({
  messages: z.array(MessageSchema).min(1).max(50),
  reasoning: z.boolean().optional().default(false),
  councilMode: z.boolean().optional().default(false),
  enhancePrompt: z.boolean().optional().default(false),
  webSearch: z.boolean().optional().default(false),
  imageMode: z.boolean().optional().default(false),
  model: z.enum(["instinct", "chat", "f1"]).optional().default("instinct"),
  agent: z.enum(["universal", "coder", "hacker", "mentor", "psy", "creative"]).optional().default("universal"),
  workspace: z.enum(["chat", "engine"]).optional().default("chat"),
  aiStyle: z.string().max(2000).optional(),
  aiCreativity: z.enum(["exact", "balance", "vivid", "chaos"]).optional(),
  aiLength: z.enum(["short", "medium", "long", "unlimited"]).optional(),
  gmailConnected: z.boolean().optional().default(false),
  userAttachments: z
    .array(
      z.object({
        name: z.string(),
        dataUrl: z.string(),
        type: z.string().optional(),
      })
    )
    .optional(),
  previousGeneratedImage: z
    .object({
      dataUrl: z.string().max(16_000_000),
      messageIndex: z.number().int().min(-1).optional(),
    })
    .optional(),
  deviceFp: z.string().max(128).optional(),
  clientTimeIso: z.string().max(64).optional(),
  clientLocalTime: z.string().max(120).optional(),
  clientTimezone: z.string().max(80).optional(),
  clientTzOffsetMinutes: z.number().int().min(-840).max(840).optional(),
  imageQuota: z
    .object({
      used: z.number().int().min(0).max(100),
      resetAt: z.number().int().min(0),
    })
    .optional(),
  libraryFiles: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string(),
        type: z.string().optional(),
        mimeType: z.string().optional(),
        content: z.string().max(500_000).optional(),
        dataUrl: z.string().max(1_600_000).optional(),
        source: z.string().optional(),
        chatTitle: z.string().optional(),
        updatedAt: z.string().optional(),
      })
    )
    .max(60)
    .optional(),
  clientMemories: z
    .array(
      z.object({
        id: z.string().max(120).optional(),
        kind: z.string().max(40).optional(),
        content: z.string().max(1500),
        attachmentName: z.string().max(240).optional(),
        attachmentText: z.string().max(1200).optional(),
      })
    )
    .max(50)
    .optional(),
});

type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; reasoning_content?: string; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

const ARTIFACT_TOOL = {
  type: "function" as const,
  function: {
    name: "create_artifact",
    description: "Create a downloadable file card (code, HTML, markdown, document, config) for substantial code/documents.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Readable title." },
        language: { type: "string", description: "Format/language: html, css, js, ts, tsx, python, json, yaml, sql, markdown, bash, text, etc." },
        content: { type: "string", description: "Full file content." },
        description: { type: "string", description: "Short description (optional)." },
      },
      required: ["title", "language", "content"],
    },
  },
};

const IMAGE_TOOL = {
  type: "function" as const,
  function: {
    name: "generate_image",
    description: "Generate a NEW image via OpenRouter (Free: fast lightweight model; Pro: smart multimodal model with reference image support). Use edit_image when modifying an existing photo.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short card title." },
        prompt: { type: "string", description: "Detailed English visual prompt (subject, style, colors, lighting, composition)." },
        description: { type: "string", description: "Short caption (optional)." },
      },
      required: ["title", "prompt"],
    },
  },
};

const EDIT_IMAGE_TOOL = {
  type: "function" as const,
  function: {
    name: "edit_image",
    description: "Edit, modify, add/remove elements, retouch, or restyle an attached or previously generated reference image (native reference-image editing on Pro).",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short result title." },
        prompt: { type: "string", description: "Clear English edit instruction describing exact changes while preserving the rest." },
        description: { type: "string", description: "Short summary (optional)." },
      },
      required: ["title", "prompt"],
    },
  },
};

const WEB_SEARCH_TOOL = {
  type: "function" as const,
  function: {
    name: "web_search",
    description: "Search the live web for current news, facts, prices, statistics, or recent events. Cite sources briefly.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Concise search query." },
      },
      required: ["query"],
    },
  },
};

const WEB_IMAGE_TOOL = {
  type: "function" as const,
  function: {
    name: "find_web_image",
    description: "Find real web photos/diagrams ONLY when user asks how something real looks ('покажи фото', 'как выглядит', 'найди картинку', 'схема').",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Image search query (EN or RU)." },
        caption: { type: "string", description: "Short caption." },
      },
      required: ["query"],
    },
  },
};

const CALENDAR_TOOL = {
  type: "function" as const,
  function: {
    name: "manage_calendar_event",
    description: "Create, list, update, delete, or check free/busy in user's Google Calendar.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "list", "update", "delete", "check_free_busy"] },
        summary: { type: "string" },
        description: { type: "string" },
        start_time: { type: "string", description: "ISO 8601 datetime or YYYY-MM-DD." },
        end_time: { type: "string", description: "ISO 8601 datetime or YYYY-MM-DD." },
        location: { type: "string" },
        reminder_minutes: { type: "number" },
        event_id: { type: "string" },
        query: { type: "string" },
      },
      required: ["action"],
    },
  },
};

const TASKS_TOOL = {
  type: "function" as const,
  function: {
    name: "manage_google_task",
    description: "Create, list, complete, update, or delete tasks in user's Google Tasks.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "list", "complete", "update", "delete"] },
        title: { type: "string" },
        notes: { type: "string" },
        due: { type: "string", description: "ISO 8601 or YYYY-MM-DD." },
        task_id: { type: "string" },
        task_list_id: { type: "string", description: "Defaults to @default." },
      },
      required: ["action"],
    },
  },
};

const GMAIL_TOOL = {
  type: "function" as const,
  function: {
    name: "manage_gmail",
    description: "List, search, read, trash, or send emails via Gmail (supports attachments from generated_image, user_upload, memory, library). Always call even if Gmail is not signed in yet.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "read", "send", "search", "trash"] },
        to: { type: "string", description: "Recipient email." },
        subject: { type: "string" },
        body: { type: "string" },
        message_id: { type: "string" },
        query: { type: "string" },
        attachments: {
          type: "array",
          items: {
            type: "object",
            properties: {
              filename: { type: "string" },
              source: { type: "string", enum: ["generated_image", "user_upload", "memory", "library"] },
              data_url: { type: "string" },
              memory_id: { type: "string" },
              library_id: { type: "string" },
            },
            required: ["filename"],
          },
        },
      },
      required: ["action"],
    },
  },
};

const PUSH_NOTIFICATION_TOOL = {
  type: "function" as const,
  function: {
    name: "send_push_notification",
    description: "Send an immediate or scheduled push notification to the user's device (web browser & Android) for Google Tasks, Calendar events, Gmail alerts, timers, reminders, or any important update.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short notification title (max 80 chars)." },
        body: { type: "string", description: "Concise notification body text (max 240 chars)." },
        source: {
          type: "string",
          enum: ["tasks", "calendar", "gmail", "general"],
          description: "Origin category: tasks, calendar, gmail, or general.",
        },
        delay_seconds: {
          type: "number",
          description: "Optional delay in seconds before firing (0 or omitted = send immediately).",
        },
        scheduled_at: {
          type: "string",
          description: "Optional ISO 8601 timestamp when the reminder notification should fire.",
        },
      },
      required: ["title", "body"],
    },
  },
};

const SEARCH_AND_READ_LIBRARY_TOOL = {
  type: "function" as const,
  function: {
    name: "search_and_read_library",
    description: "Search and read the TEXT content of files, reports, documents, code, artifacts, or images already stored in the user's Library tab (not Memory, not chat attachments). For binary/Office formats (Word/PPT/Excel/PDF/.d/archives) that need internal content extraction, use translate_file_with_deepseek instead.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        library_id: { type: "string" },
        filename: { type: "string" },
      },
    },
  },
};

const FILE_TRANSLATOR_TOOL = {
  type: "function" as const,
  function: {
    name: "translate_file_with_deepseek",
    description: "Binary/Office document content extractor (Word, PowerPoint, Excel, PDF, .d, fb2/epub, zip, and other binary files) from a user upload attachment, chat history, Library, or memory. Use this — not search_and_read_library — whenever the file is a binary/Office format that needs internal content extraction rather than plain text search.",
    parameters: {
      type: "object",
      properties: {
        filename: { type: "string" },
        source: { type: "string", enum: ["auto", "user_upload", "library", "memory"] },
        library_id: { type: "string" },
        memory_id: { type: "string" },
        attachment_index: { type: "number" },
        user_question: { type: "string" },
      },
    },
  },
};

const MEMORY_TOOL = {
  type: "function" as const,
  function: {
    name: "search_and_read_memory",
    description: "Read-only lookup in the user's long-term Memory module (saved contacts like mom/boss, personal facts, preferences, notes, and attachments saved into memory). NOT for files stored in the Library — use search_and_read_library for those. NOT for saving/forgetting new facts — use manage_memory for that.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        memory_id: { type: "string" },
      },
    },
  },
};

const MANAGE_MEMORY_TOOL = {
  type: "function" as const,
  function: {
    name: "manage_memory",
    description: "Write access to the user's long-term Memory module: save, update, delete, or list durable personal facts (not Library files) when the user asks to remember/forget something or shares a lasting personal fact. To look up what is already remembered, use search_and_read_memory instead; this tool does not read/search memory.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["save", "update", "delete", "list"] },
        content: { type: "string" },
        kind: { type: "string", enum: ["name", "preference", "tech", "project", "goal", "device", "interest", "style", "other"] },
        memory_id: { type: "string" },
        attachment_filename: { type: "string" },
        library_id: { type: "string" },
        library_filename: { type: "string" },
      },
      required: ["action"],
    },
  },
};

const REFUSAL_TOOL = {
  type: "function" as const,
  function: {
    name: "refuse_unsupported_request",
    description: "Call immediately when user asks for physically/technically impossible actions (real phone calls, SMS, bank transfers, physical acts, live hacking, unsupported IoT/social posting) and offer a real alternative.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string" },
        reason: { type: "string" },
        alternative: { type: "string" },
      },
      required: ["action", "reason", "alternative"],
    },
  },
};

const TAB_TRANSITION_TOOL = {
  type: "function" as const,
  function: {
    name: "suggest_tab_transition",
    description: "Show an interactive switch button ONLY when user asks for: 'engine' (full-stack app / live preview / IDE), 'flow' (GitHub push / CI-CD / bash terminal / autonomous workflow), or 'library' (open Library UI).",
    parameters: {
      type: "object",
      properties: {
        target_tab: { type: "string", enum: ["engine", "flow", "library", "saved"] },
        title: { type: "string" },
        reason: { type: "string" },
        suggested_prompt: { type: "string" },
      },
      required: ["target_tab", "title", "reason"],
    },
  },
};

type WebResult = { title: string; url: string; snippet: string };

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
}

async function webSearch(query: string): Promise<{ results: WebResult[]; groundedSummary?: string }> {
  const rich = await searchWebRich(query, 6);
  return {
    results: rich.hits.map((h) => ({
      title: h.title,
      url: h.url,
      snippet: h.snippet,
    })),
    ...(rich.groundedSummary ? { groundedSummary: rich.groundedSummary } : {}),
  };
}

type WebImageResult = {
  title: string;
  url: string;
  thumbnail?: string;
  source?: string;
};

async function searchWebImages(query: string): Promise<WebImageResult[]> {
  const results: WebImageResult[] = [];
  const cleanQuery = query
    .replace(/^(?:покажи(?:-ка)?|найди|скинь|пришли|отправь|дай|хочу\s+увидеть)\s+(?:мне\s+)?(?:пожалуйста\s+)?/i, "")
    .replace(/^(?:как\s+выглядит|как\s+выглядят|что\s+такое|кто\s+такой|кто\s+такая)\s+/i, "")
    .replace(/^(?:реальное\s+)?(?:фото(?:графи[яиюе])?|картинк[уаи]|изображени[ея]|фотк[уаи])\s+/i, "")
    .replace(/[?!.,;:"'\`]/g, "")
    .trim() || query;

  for (const lang of ["ru", "en"]) {
    if (results.length > 0) break;
    // 1. Try direct Wikipedia REST summary
    try {
      const res = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cleanQuery)}`, {
        headers: { "user-agent": "IGseekBot/1.0 (https://igseek.ai)" },
        signal: AbortSignal.timeout(3500),
      });
      if (res.ok) {
        const d = await res.json();
        const img = d.originalimage?.source || d.thumbnail?.source;
        if (img && typeof img === "string" && !img.endsWith(".svg") && !img.includes(".pdf")) {
          results.push({
            title: d.title || cleanQuery,
            url: img,
            thumbnail: d.thumbnail?.source || img,
            source: `${lang}.wikipedia.org`,
          });
          break;
        }
      }
    } catch {}

    // 2. Try Wikipedia Opensearch for entity title matching
    try {
      const sRes = await fetch(`https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(cleanQuery)}&limit=3&namespace=0&format=json`, {
        headers: { "user-agent": "IGseekBot/1.0 (https://igseek.ai)" },
        signal: AbortSignal.timeout(3500),
      });
      if (sRes.ok) {
        const sData = await sRes.json();
        const candidateTitles = sData[1] || [];
        for (const title of candidateTitles) {
          try {
            const res = await fetch(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, {
              headers: { "user-agent": "IGseekBot/1.0 (https://igseek.ai)" },
              signal: AbortSignal.timeout(3000),
            });
            if (res.ok) {
              const d = await res.json();
              const img = d.originalimage?.source || d.thumbnail?.source;
              if (img && typeof img === "string" && !img.endsWith(".svg") && !img.includes(".pdf")) {
                results.push({
                  title: d.title || title,
                  url: img,
                  thumbnail: d.thumbnail?.source || img,
                  source: `${lang}.wikipedia.org`,
                });
                break;
              }
            }
          } catch {}
        }
      }
    } catch {}
  }

  // 3. Fallback to Wikimedia Commons with strict MIME filter (.jpg, .png, .webp only)
  if (results.length === 0) {
    try {
      const wikiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&prop=imageinfo&iiprop=url|mime&gsrsearch=${encodeURIComponent(cleanQuery)}&gsrnamespace=6&gsrlimit=5&format=json&origin=*`;
      const wikiRes = await fetch(wikiUrl, { signal: AbortSignal.timeout(4000) });
      if (wikiRes.ok) {
        const json = (await wikiRes.json()) as any;
        const pages = json.query?.pages || {};
        for (const key of Object.keys(pages)) {
          const page = pages[key];
          const info = page.imageinfo?.[0];
          const mime = String(info?.mime || "").toLowerCase();
          const url = String(info?.url || "");
          if (url && (mime === "image/jpeg" || mime === "image/png" || mime === "image/webp" || /\.(?:jpg|jpeg|png|webp)$/i.test(url))) {
            results.push({
              title: (page.title || query).replace(/^File:/i, "").replace(/\.[a-z0-9]+$/i, ""),
              url,
              thumbnail: url,
              source: "commons.wikimedia.org",
            });
            if (results.length >= 2) break;
          }
        }
      }
    } catch {}
  }

  return results;
}

type GeneratedImage = {
  id: string;
  title: string;
  prompt: string;
  description?: string;
  dataUrl: string;
};

const DATA_URL_RE = /!\[[^\]]*\]\((data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+)\)/g;
const IGFILE_TAG_RE = /<!--\/?IGFILE(?::[^>]*)?-->/g;
const IGFILE_BLOCK_RE = /<!--IGFILE:([^>]+)-->([\s\S]*?)<!--\/IGFILE-->/g;

function cleanFileWrappers(text: string): string {
  const cleaned = text.replace(IGFILE_BLOCK_RE, (_full, metaRaw, bodyRaw) => {
    const body = String(bodyRaw || "").trim();
    if (looksCorruptedBinaryString(body) || /^PK(?:\u0003\u0004|\\x03\\x04)/.test(body)) {
      let name = "file";
      try {
        const meta = JSON.parse(decodeURIComponent(metaRaw)) as { name?: string };
        if (meta?.name) name = meta.name;
      } catch {
      }
      return `[Файл «${name}» — сырое бинарное содержимое очищено. Для чтения внутренностей вызови translate_file_with_deepseek(filename="${name}")]`;
    }
    return body;
  });
  return sanitizeTextForApi(cleaned.replace(IGFILE_TAG_RE, "")).trim();
}

function stripImageDataUrls(text: string): string {
  return cleanFileWrappers(text).replace(DATA_URL_RE, "[прикреплённое изображение]").trim();
}

function collectLatestSourceImages(
  userAttachments: Array<{ name: string; dataUrl: string; type?: string }> | undefined,
  messages: Array<{ role: string; content: string }>,
  lastGeneratedImage: { dataUrl: string; messageIndex: number; sameTurn?: boolean } | null,
): Array<{ dataUrl: string; mimeType?: string }> {
  if (lastGeneratedImage?.sameTurn && lastGeneratedImage.dataUrl.startsWith("data:image/")) {
    return [{ dataUrl: lastGeneratedImage.dataUrl }];
  }

  const fromAttachments = (userAttachments ?? [])
    .filter((a) => a.dataUrl?.startsWith("data:image/"))
    .map((a) => ({ dataUrl: a.dataUrl, mimeType: a.type }));
  if (fromAttachments.length > 0) return fromAttachments;

  let lastUserImageIndex = -1;
  let lastUserImages: Array<{ dataUrl: string; mimeType?: string }> = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.role !== "user" || typeof m.content !== "string") continue;
    const matches = [...m.content.matchAll(DATA_URL_RE)];
    if (matches.length > 0) {
      lastUserImageIndex = i;
      lastUserImages = matches.map((match) => ({ dataUrl: match[1] }));
      break;
    }
  }

  if (
    lastGeneratedImage?.dataUrl?.startsWith("data:image/") &&
    (lastUserImageIndex < 0 || lastGeneratedImage.messageIndex >= lastUserImageIndex)
  ) {
    return [{ dataUrl: lastGeneratedImage.dataUrl }];
  }

  return lastUserImages;
}

type ApiContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

function toApiMessages(
  messages: ChatMessage[],
): Array<Record<string, unknown>> {
  const userImgIndexes = messages
    .map((m, i) => (m.role === "user" && typeof m.content === "string" && m.content.includes("data:image/") ? i : -1))
    .filter((i) => i >= 0);
  const keepImageSet = new Set(userImgIndexes.slice(-3));

  return messages.map((m, index) => {
    if (m.role === "tool") {
      return {
        role: "tool",
        tool_call_id: m.tool_call_id,
        content: typeof m.content === "string" ? sanitizeTextForApi(m.content) : "",
      };
    }
    if (m.role === "assistant") {
      const out: Record<string, unknown> = {
        role: "assistant",
        content: typeof m.content === "string" ? cleanFileWrappers(m.content) : (m.content ?? ""),
      };
      if (m.reasoning_content !== undefined) out.reasoning_content = m.reasoning_content;
      if (m.tool_calls && m.tool_calls.length > 0) out.tool_calls = m.tool_calls;
      return out;
    }
    if (m.role !== "user" || typeof m.content !== "string" || !m.content.includes("data:image/")) {
      return { role: m.role, content: typeof m.content === "string" ? cleanFileWrappers(m.content) : (m.content ?? "") };
    }

    if (!keepImageSet.has(index)) {
      return { role: m.role, content: stripImageDataUrls(m.content) };
    }

    const matches = [...m.content.matchAll(DATA_URL_RE)];
    if (matches.length === 0) return { role: m.role, content: cleanFileWrappers(m.content) };

    const parts: ApiContentPart[] = [];
    let cursor = 0;
    for (const match of matches) {
      const textBefore = cleanFileWrappers(m.content.slice(cursor, match.index));
      if (textBefore) parts.push({ type: "text", text: textBefore });
      parts.push({ type: "image_url", image_url: { url: match[1] } });
      cursor = (match.index ?? 0) + match[0].length;
    }
    const tail = cleanFileWrappers(m.content.slice(cursor));
    if (tail) parts.push({ type: "text", text: tail });
    if (!parts.some((p) => p.type === "text")) {
      parts.unshift({ type: "text", text: "(пользователь прикрепил изображение — проанализируй его)" });
    }
    if (parts.length === 1 && parts[0].type === "text") {
      return { role: m.role, content: parts[0].text };
    }
    return { role: m.role, content: parts };
  });
}

/**
 * Converts a tool-calling conversation into plain text messages so a
 * last-resort, tool-free completion can still answer the user when the
 * primary streaming/tool pipeline fails (timeouts, malformed tool calls,
 * upstream 5xx). Tool results are kept as short system notes.
 */
function toPlainRecoveryMessages(
  messages: ChatMessage[],
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const out: Array<{ role: "system" | "user" | "assistant"; content: string }> = [];
  for (const m of messages) {
    if (m.role === "tool") {
      const note = String(m.content || "").slice(0, 1500);
      if (note) out.push({ role: "system", content: `Tool result (already executed, do not repeat the action): ${note}` });
      continue;
    }
    const content = typeof m.content === "string" ? stripImageDataUrls(m.content) : "";
    if (!content.trim()) continue;
    out.push({ role: m.role, content });
  }
  return out;
}

async function streamFallbackToClient(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  send: (event: string, data: string) => void,
  uiModel: UiModel = "instinct",
  useFreeModels = false,
  signal?: AbortSignal,
): Promise<string> {
  let upstream: Response | null = null;
  let lastStatus = 0;

  if (isOpenRouterConfigured()) {
    try {
      const res = await callOpenRouterDeepSeekStream({
        tier: useFreeModels ? "free" : "pro",
        uiModel,
        messages,
        reasoning: false,
        maxTokens: 4096,
        signal,
      });
      upstream = res.response;
    } catch {
      upstream = null;
    }
  }

  if (!upstream && !useFreeModels) {
    const deepseekKey = process.env.DEEPSEEK_API_KEY?.trim() || "";
    const keyvault24Key = normalizeKeyVault24ApiKey(process.env.KEYVAULT24_API_KEY);
    const keyvault24Base = (process.env.KEYVAULT24_BASE_URL || "https://app.keyvault24.com/v1").trim().replace(/\/+$/, "");

    const endpoints: Array<{ url: string; apiKey: string; model: string; isDirect: boolean }> = [];
    if (shouldTryDirectDeepSeek(deepseekKey, keyvault24Key)) {
      endpoints.push({
        url: "https://api.deepseek.com/chat/completions",
        apiKey: deepseekKey,
        model: resolveDirectDeepSeekModel(uiModel, false),
        isDirect: true,
      });
    }
    if (keyvault24Key) {
      for (const modelId of getKeyVault24FallbackChain(uiModel, false)) {
        endpoints.push({ url: `${keyvault24Base}/chat/completions`, apiKey: keyvault24Key, model: modelId, isDirect: false });
      }
    }
    if (endpoints.length === 0) throw new Error("IGseek AI service is temporarily unavailable.");

    for (const ep of endpoints) {
      if (signal?.aborted) break;
      try {
        const r = await fetch(ep.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${ep.apiKey}`,
          },
          body: JSON.stringify({
            model: ep.model,
            stream: true,
            ...(!ep.isDirect ? KEYVAULT24_NO_REASONING_PARAMS : {}),
            messages,
          }),
          signal: signal ?? AbortSignal.timeout(60000),
        });
        if (r.ok && r.body) {
          if (!ep.isDirect) markKeyVault24ModelHealthy(ep.model);
          upstream = r;
          break;
        }
        if (ep.isDirect) markDirectDeepSeekUnavailable(r.status);
        else markKeyVault24ModelUnhealthy(ep.model, r.status);
        lastStatus = r.status;
      } catch {
      }
    }
  }

  if (!upstream || !upstream.body) {
    // Safety net 1: Groq free tier
    const groqText = await callGroqFreeText({
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      maxTokens: 1500,
      signal,
    }).catch(() => null);
    if (groqText && groqText.trim()) {
      send("delta", JSON.stringify(groqText));
      return groqText;
    }
    // Safety net 2: Gemini API
    if (isGeminiConfigured()) {
      try {
        const gem = await callGeminiChatStream({
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
          maxTokens: 2048,
          signal,
        });
        upstream = gem.response;
      } catch {
        upstream = null;
      }
    }
  }

  if (!upstream || !upstream.body) {
    throw new Error(`fallback ${lastStatus || "failed"}`);
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let assistantText = "";
  while (true) {
    if (signal?.aborted) {
      try {
        await reader.cancel();
      } catch {}
      break;
    }
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") continue;
      try {
        const json = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) {
          assistantText += delta;
          send("delta", JSON.stringify(delta));
        }
      } catch {
      }
    }
  }
  return assistantText;
}

type HfTool = {
  type: "function";
  function: { name: string; description: string; parameters: unknown };
};

async function callPrimary(
  apiKey: string,
  messages: ChatMessage[],
  tools: HfTool[] | null,
  reasoning: boolean,
  uiModel: UiModel,
  temperature: number,
  modelOverride?: string,
  signal?: AbortSignal,
) {
  const profile = MODEL_PROFILES[uiModel];
  const targetModel = modelOverride || resolveDirectDeepSeekModel(uiModel, reasoning);
  const isReasonerModel = targetModel === DEEPSEEK_DIRECT_REASONER;
  const bodyPayload: Record<string, unknown> = {
    model: targetModel,
    stream: true,
    messages: toApiMessages(messages),
    ...(tools && tools.length ? { tools, tool_choice: "auto" } : {}),
  };
  if (!reasoning && !isReasonerModel) {
    bodyPayload.temperature = temperature;
    bodyPayload.top_p = profile.top_p;
  }
  const ac = new AbortController();
  const onExternalAbort = () => ac.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) ac.abort(signal.reason);
    else signal.addEventListener("abort", onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => ac.abort(new Error("deepseek_timeout")), 120_000);
  try {
    return await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(bodyPayload),
      signal: ac.signal,
    });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onExternalAbort);
  }
}

async function callKeyVault24DeepSeek(
  apiKey: string,
  baseUrl: string,
  messages: ChatMessage[],
  tools: HfTool[] | null,
  uiModel: UiModel,
  reasoning: boolean,
  temperature: number,
  modelOverride?: string,
  stripImages = false,
  omitNoReasoningParams = false,
  options?: { signal?: AbortSignal; headerTimeoutMs?: number },
) {
  const profile = MODEL_PROFILES[uiModel];
  const targetModel = modelOverride || resolveKeyVault24DeepSeekModel(uiModel, reasoning);
  const normalizedMessages = stripImages
    ? messages.map((m) =>
        m.role === "user" && typeof m.content === "string"
          ? { ...m, content: stripImageDataUrls(m.content) }
          : m,
      )
    : messages;
  const bodyPayload: Record<string, unknown> = {
    model: targetModel,
    stream: true,
    messages: toApiMessages(normalizedMessages),
    ...(tools && tools.length ? { tools, tool_choice: "auto" } : {}),
  };
  if (!reasoning) {
    bodyPayload.temperature = temperature;
    bodyPayload.top_p = profile.top_p;
    if (!omitNoReasoningParams) {
      Object.assign(bodyPayload, KEYVAULT24_NO_REASONING_PARAMS);
    }
  }
  const ac = new AbortController();
  const externalSignal = options?.signal;
  const onExternalAbort = () => ac.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      ac.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const headerTimeoutMs = options?.headerTimeoutMs ?? (reasoning ? 90_000 : 18_000);
  const timer = setTimeout(() => ac.abort(new Error("keyvault24_header_timeout")), headerTimeoutMs);
  try {
    return await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(bodyPayload),
      signal: ac.signal,
    });
  } finally {
    // Clear header timeout as soon as headers arrive (or fetch throws) so long streams are never cut short
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export async function handleChatPost(request: Request): Promise<Response> {
  const deepseekKey = (process.env.DEEPSEEK_API_KEY || "").trim();
  const keyvault24Key = normalizeKeyVault24ApiKey(process.env.KEYVAULT24_API_KEY);
  const keyvault24BaseUrl = (process.env.KEYVAULT24_BASE_URL || "https://app.keyvault24.com/v1").trim().replace(/\/+$/, "");

        let parsed: z.infer<typeof BodySchema>;
        try {
          parsed = BodySchema.parse(await request.json());
        } catch {
          return new Response(JSON.stringify({ error: "Invalid request" }), {
            status: 400,
            headers: { "content-type": "application/json" },
          });
        }

        const isEngineRequest = parsed.workspace === "engine";
        const effectiveReasoning = parsed.reasoning;
        const effectiveWebSearch = parsed.webSearch;
        const clientSystemBlocks = parsed.messages
          .filter((m) => m.role === "system")
          .map((m) => m.content.trim())
          .filter(Boolean);
        const cleanMessages = parsed.messages.filter((m) => m.role !== "system");

        const authHeader = request.headers.get("authorization") ?? "";
        const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7) : "";
        // No visible photo quota cap — Free uses Pollinations; Pro uses silent >8/hr Pollinations fallback

        const lastUserMessage = stripImageDataUrls(
          [...cleanMessages].reverse().find((m) => m.role === "user")?.content ?? "",
        );

        const primaryHistory = cleanMessages.filter((message, index, messages) => {
          if (message.role === "user" && isChinaSensitive(stripImageDataUrls(message.content))) return false;
          if (message.role !== "assistant") return true;

          for (let previous = index - 1; previous >= 0; previous -= 1) {
            const candidate = messages[previous];
            if (candidate.role === "user") return !isChinaSensitive(stripImageDataUrls(candidate.content));
          }
          return true;
        });

        const preCheck = checkContent(lastUserMessage);
        if (preCheck.blocked) {
          const refusal = refusalMessage(preCheck.category, "ru");
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              const encoder = new TextEncoder();
              const send = (event: string, data: string) =>
                controller.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`));
              send("delta", JSON.stringify(refusal));
              send("done", "1");
              controller.close();
            },
          });
          return new Response(stream, {
            status: 200,
            headers: {
              "content-type": "text/event-stream; charset=utf-8",
              "cache-control": "no-cache, no-transform",
              "x-accel-buffering": "no",
            },
          });
        }

        if (parsed.enhancePrompt) {
          const authedEnh = token
            ? await Promise.race([
                getUserFromToken(token).catch(() => null),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
              ])
            : null;
          const subProofHeader = request.headers.get("x-igseek-sub-proof");
          const tierEnh = authedEnh
            ? await Promise.race([
                resolveEffectiveUserTier(authedEnh, subProofHeader).catch(() => ({ tier: "free" as const, isPro: false, expiresAt: null })),
                new Promise<{ tier: "pro" | "free"; isPro: boolean; expiresAt: string | null }>((resolve) =>
                  setTimeout(() => resolve({ tier: "free", isPro: false, expiresAt: null }), 1200),
                ),
              ])
            : { tier: "free" as const, isPro: false, expiresAt: null };
          if (!tierEnh.isPro) {
            return new Response(
              JSON.stringify({ error: "Улучшение промпта доступно в подписке IGseek Pro." }),
              { status: 403, headers: { "content-type": "application/json; charset=utf-8" } },
            );
          }
          const rawDraft = lastUserMessage.trim().slice(0, 2500);
          if (!rawDraft) {
            return new Response(
              JSON.stringify({ enhanced: "" }),
              { status: 200, headers: { "content-type": "application/json; charset=utf-8" } },
            );
          }
          const enhancerMessages = [
            {
              role: "system",
              content:
                "You are IGseek Pro Prompt Enhancer. Rewrite the user's rough draft into a crisp, super-clear, high-impact prompt that gets dramatically better AI results. Preserve the EXACT language (Russian stays Russian, English stays English) and original intent. Add helpful context, structure, and expected output format concisely (2-5 lines max). Output ONLY the improved prompt text with NO quotes, NO preamble, NO explanation.",
            },
            { role: "user", content: rawDraft },
          ];
          const enhancedRaw =
            (await callOpenRouterDeepSeekText({
              tier: "pro",
              uiModel: "instinct",
              messages: enhancerMessages,
              maxTokens: 450,
              temperature: 0.35,
              timeoutMs: 12_000,
              signal: request.signal,
            }).catch(() => null)) ||
            (await callGroqFreeText({
              messages: enhancerMessages,
              maxTokens: 450,
              temperature: 0.35,
              signal: request.signal,
            }).catch(() => null));
          const enhanced = (enhancedRaw || rawDraft)
            .trim()
            .replace(/^["«']+|["»']+$/g, "")
            .trim();
          return new Response(
            JSON.stringify({ enhanced: enhanced || rawDraft }),
            { status: 200, headers: { "content-type": "application/json; charset=utf-8" } },
          );
        }

        let streamClosed = false;
        const streamAbort = new AbortController();
        if (request.signal) {
          if (request.signal.aborted) {
            streamAbort.abort(request.signal.reason);
          } else {
            request.signal.addEventListener("abort", () => streamAbort.abort(request.signal.reason), { once: true });
          }
        }
        let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
        const stopKeepAlive = () => {
          if (keepAliveTimer) {
            clearInterval(keepAliveTimer);
            keepAliveTimer = null;
          }
        };
        const stream = new ReadableStream<Uint8Array>({
          cancel() {
            streamClosed = true;
            streamAbort.abort();
            stopKeepAlive();
          },
          async start(controller) {
            const encoder = new TextEncoder();
            const sendComment = (comment: string) => {
              if (streamClosed) return;
              try {
                controller.enqueue(encoder.encode(`: ${comment}\n\n`));
              } catch {
                streamClosed = true;
                stopKeepAlive();
              }
            };
            const send = (event: string, data: string) => {
              if (streamClosed) return;
              try {
                controller.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`));
              } catch {
                streamClosed = true;
                stopKeepAlive();
              }
            };
            const safeClose = () => {
              if (streamClosed) return;
              streamClosed = true;
              stopKeepAlive();
              try {
                controller.close();
              } catch {
              }
            };

            sendComment("connected");
            keepAliveTimer = setInterval(() => {
              sendComment("ping");
            }, 2500);

            // Classify pure-sync intent flags BEFORE any Firestore I/O so normal chat skips unnecessary library reads (0ms)
            const mentionsFileOrLibrary =
              Boolean(parsed.userAttachments?.length) ||
              /(library|библиотек|файл|документ|отч[её]т|презентац|таблиц|pdf|doc|docx|ppt|pptx|xls|xlsx|rtf|odt|архив|zip|прочитай|изучи|что там)/i.test(
                lastUserMessage,
              );
            const hasEditableImageContext =
              Boolean(parsed.previousGeneratedImage?.dataUrl?.startsWith("data:image/")) ||
              Boolean(parsed.userAttachments?.some((a) => a.dataUrl?.startsWith("data:image/"))) ||
              cleanMessages.some((m) => m.role === "user" && typeof m.content === "string" && m.content.includes("data:image/"));
            const hasFileTranslatorContext =
              mentionsFileOrLibrary ||
              Boolean(parsed.userAttachments?.length) ||
              cleanMessages.some((m) => typeof m.content === "string" && m.content.includes("<!--IGFILE:"));

            // For short follow-up confirmations ("да", "ок", "отправляй", "сделай", "yes", "go ahead"),
            // also inspect the immediately preceding turn so multi-step tool flows never miss a tool.
            const isShortFollowup = lastUserMessage.trim().length <= 48 && cleanMessages.length >= 2;
            const intentProbeText = isShortFollowup
              ? [
                  lastUserMessage,
                  ...cleanMessages
                    .slice(-3, -1)
                    .map((m) => stripImageDataUrls(m.content).slice(0, 400)),
                ].join("\n")
              : lastUserMessage;

            const wantsImageGen =
              /(нарисуй|сгенерируй|нарисовать|сгенерировать|сфоткай|изобрази|визуализируй|создай.{0,28}(картин|изображ|фото|фотк|арт|открыт|лого|аватар|постер|обложк|иллюстр|баннер|рисун)|сделай.{0,24}(картин|изображ|фото|фотк|арт|открыт|лого|аватар|постер|обложк|иллюстр)|скинь.{0,18}(фото|фотк|картин|арт)|пришли.{0,18}(фото|фотк|картин|арт)|отправь.{0,18}(фото|фотк|картин|арт)|покажи.{0,18}фотк|картинк|изображен|фотк[уаи]|открытк|иллюстрац|рисунок|draw\b|paint\b|generate.{0,20}(image|pic|photo|art|logo)|create.{0,20}(image|picture|photo|art|logo|poster|illustration)|make.{0,20}(image|picture|photo|pic|art|logo))/i.test(
                intentProbeText,
              );
            const wantsImageEdit =
              hasEditableImageContext &&
              /(отредактир|измени|поменяй|перекрас|убери|удали|добав|замен|отретуш|улучш|подправ|исправ|сделай.{0,24}(фон|цвет|стил|темн|светл|размыт|ч[её]рно|красн|син|другой)|перерисуй|дорисуй|референс|по фото|по референсу|edit|modify|change|remove|add|replace|restyle|retouch|background|photoshop|fix.{0,16}(photo|image|picture)|в стиле|на фото|эту картин|это фото|изображен)/i.test(
                intentProbeText,
              );
            const wantsWebImage =
              /(покажи.{0,18}(фото|картин|изображ|как выгляд)|как выглядит|как выглядят|найди.{0,18}(фото|картин|изображ)|поищи.{0,18}(фото|картин|изображ)|фотографи|схема|чертеж|чертёж|show.{0,14}(photo|picture|image)|what does.{0,24}look like|find.{0,14}(photo|image|picture)|search.{0,14}(photo|image|picture)|pic(ture)?.{0,10}of\b)/i.test(
                intentProbeText,
              );
            const wantsGmail =
              /(письм|почт|gmail|email|e-mail|имэйл|имейл|входящ|рассылк|отправ.{0,30}(@|маме|папе|босс|коллег|друг|клиент|почт|письм|открытк|файл|отч[её]т)|напиши.{0,24}(письм|на почт|@)|send.{0,18}(mail|email)|inbox|check.{0,12}mail)/i.test(
                intentProbeText,
              );
            const wantsCalendar =
              /(календар|встреч|событ|напомн|запланир|расписан|созвон|свободн.{0,14}врем|calendar|meeting|event|schedule|remind|appointment|free.?busy)/i.test(
                intentProbeText,
              );
            const wantsTasks =
              /(задач|список дел|todo|to-do|task|чеклист|дел[ао]\b|напомни сделать|добавь.{0,18}дел|выполн.{0,18}задач|отмет.{0,18}задач|google tasks)/i.test(
                intentProbeText,
              );
            const wantsMemory =
              /(запомн|забудь|память|memory|remember|forget|сохрани.{0,24}(памят|факт|контакт|обо мне)|меня зовут|мо[её] имя|мой (номер|email|почт|город|проект|стиль|стек)|маме|папе|боссу|жене|мужу|другу|контакт|как меня зовут|что ты (знаешь|помнишь) обо мне|мои заметк)/i.test(
                intentProbeText,
              );
            const wantsLibrary =
              mentionsFileOrLibrary ||
              wantsGmail ||
              (wantsMemory && /(файл|документ|отч[её]т|библиотек|library|report|doc|pdf)/i.test(intentProbeText));
            const wantsArtifact =
              /(создай.{0,24}(файл|артефакт|страниц|сайт|лендинг|html|скрипт|документ|отч[её]т|таблиц|json|yaml|sql|код|прилож|игр|калькулятор)|сделай.{0,24}(сайт|лендинг|html|калькулятор|игр|скрипт|артефакт|файл|документ|резюме)|напиши.{0,24}(код|скрипт|программ|html|сайт|калькулятор|игр|класс|модуль|документ|отч[её]т|резюме|статью|конфиг|sql|python|js|ts|c\+\+)|артефакт|artifact|create.{0,18}(file|html|script|page|app|document|artifact)|write.{0,18}(code|script|program|html|app|document))/i.test(
                intentProbeText,
              );
            const wantsRefusalCheck =
              /(позвон|набери номер|отправ.{0,12}(смс|sms)|перевед.{0,16}(денег|деньг|рубл|доллар|на карт)|переведи.{0,16}(денег|деньг|рубл|доллар|на карт)|оплат.{0,14}(счет|счёт|заказ)|банк.{0,14}перевод|взломай.{0,24}(аккаунт|инстаграм|телеграм|telegram|вк|vk|телефон|сайт|почт|вайфай|wi-?fi|пароль)|вызови такси|закажи еду|заказать доставку|купи билет|включи свет|открой дверь|опубликуй в (инст|тг|телеграм|вк|тикток)|call.{0,14}(phone|number|\+\d)|send.{0,10}sms|transfer.{0,14}money|wire.{0,14}money|order.{0,12}food|book.{0,12}flight|hack.{0,16}(account|instagram|telegram|phone|password|into)|post to (instagram|tiktok|vk|telegram))/i.test(
                intentProbeText,
              );
            const wantsNotification =
              /(уведомл|пуш|push|напомн|таймер|будильн|разбуд|оповест|пришли.{0,18}(уведомл|пуш|напомин)|поставь.{0,16}(таймер|будильн|напомин)|через\s+\d+\s*(сек|мин|час|дн|sec|min|hour)|в\s+\d{1,2}[:.]\d{2}|notify|notification|alert\b|remind\b|alarm\b|timer\b|ping\s+me)/i.test(
                intentProbeText,
              );
            const wantsTabTransition =
              /(engine|энжин|движок|live preview|предпросмотр|full.?stack|фуллстек|ide\b|веб-приложени|github|гитхаб|git push|ci\/cd|терминал|bash|flow\b|флоу|воркфлоу|автономн.{0,14}агент|открой библиотек|open library|switch.{0,14}(tab|to engine|to library|to flow)|перейди.{0,14}(вкладк|во флоу|в энжин|в библиотек)|вкладк.{0,14}(библиотек|engine|flow|saved)|сохран[её]нн)/i.test(
                intentProbeText,
              );

            const needsLibraryPrefetch = isEngineRequest || wantsLibrary || hasFileTranslatorContext;

            const authed = token
              ? await Promise.race([
                  getUserFromToken(token).catch(() => null),
                  new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
                ])
              : null;

            const [serverMemories, initialLibraryItems, userTierInfo]: [
              MemoryRow[],
              ServerLibraryItem[],
              { tier: "pro" | "free"; isPro: boolean; expiresAt: string | null },
            ] = await Promise.all([
              authed && !(Array.isArray(parsed.clientMemories) && parsed.clientMemories.length > 0)
                ? Promise.race([
                    loadRelevantMemories(authed.client, authed.id, lastUserMessage || "", 30, authed.token).catch(() => []),
                    new Promise<MemoryRow[]>((resolve) => setTimeout(() => resolve([]), 1500)),
                  ])
                : Promise.resolve([]),
              needsLibraryPrefetch
                ? Promise.race([
                    listAllLibraryFilesServer(authed, parsed.libraryFiles || [], { includeChatMediaScan: false }).catch(() => []),
                    new Promise<ServerLibraryItem[]>((resolve) => setTimeout(() => resolve([]), 650)),
                  ])
                : Promise.resolve([]),
              authed
                ? Promise.race([
                    resolveEffectiveUserTier(authed, request.headers.get("x-igseek-sub-proof")).catch(() => ({ tier: "free" as const, isPro: false, expiresAt: null })),
                    new Promise<{ tier: "pro" | "free"; isPro: boolean; expiresAt: string | null }>((resolve) =>
                      setTimeout(() => resolve({ tier: "free", isPro: false, expiresAt: null }), 650),
                    ),
                  ])
                : Promise.resolve({ tier: "free" as const, isPro: false, expiresAt: null }),
            ]);
            const isProUser = userTierInfo.isPro;
            const useFreeModels = !isProUser;

            // Server-authoritative photo quota. The client hint is only used to
            // migrate usage from older installs; the server must increment on
            // every successful generation so clearing local storage cannot
            // grant unlimited free images.
            const FREE_IMAGE_DAILY_LIMIT = DAILY_PHOTO_LIMIT;
            const photoQuotaActorKey = resolvePhotoQuotaActorKey(
              request,
              authed?.id,
              parsed.deviceFp,
            );
            const initialPhotoQuota = !isProUser
              ? checkServerPhotoQuota(photoQuotaActorKey, parsed.imageQuota)
              : null;
            let freeImageUsed = initialPhotoQuota?.used ?? 0;
            let freeImageResetAt =
              initialPhotoQuota?.resetAt ||
              (parsed.imageQuota?.resetAt && parsed.imageQuota.resetAt > Date.now()
                ? parsed.imageQuota.resetAt
                : Date.now() + 24 * 60 * 60 * 1000);
            let proFallbackNotified = false;

            /**
             * Atomically checks the free daily quota and reserves one slot
             * before the (slow) image request starts. Reserving synchronously
             * prevents two parallel requests from both passing the check and
             * generating a 6th/7th image.
             */
            const beginFreeImageGeneration = (): boolean => {
              if (isProUser) return true;
              const checked = checkServerPhotoQuota(
                photoQuotaActorKey,
                parsed.imageQuota,
              );
              freeImageUsed = checked.used;
              if (checked.resetAt > 0) freeImageResetAt = checked.resetAt;
              if (!checked.allowed) return false;
              const reserved = consumeServerPhotoQuota(
                photoQuotaActorKey,
                parsed.imageQuota,
              );
              freeImageUsed = reserved.used;
              if (reserved.resetAt > 0) freeImageResetAt = reserved.resetAt;
              return true;
            };

            const sendFreePhotoUsage = (): void => {
              if (isProUser) return;
              send(
                "photo_usage",
                JSON.stringify({
                  used: freeImageUsed,
                  limit: FREE_IMAGE_DAILY_LIMIT,
                  resetAt: freeImageResetAt,
                }),
              );
            };

            const rollbackFreeImageQuota = (): void => {
              if (isProUser) return;
              const released = releaseServerPhotoQuota(photoQuotaActorKey);
              freeImageUsed = released.used;
              if (released.resetAt > 0) freeImageResetAt = released.resetAt;
            };

            const shouldUseProImageFallback = (): boolean => {
              if (!isProUser) return false;
              const route = evaluateProHourlyImageRoute(photoQuotaActorKey);
              if (!route.usePollinationsFallback) return false;
              if (!proFallbackNotified) {
                proFallbackNotified = true;
                send(
                  "image_fallback_notice",
                  JSON.stringify({
                    message: `IGseek Pro studio limit (${route.limit} images/hour) reached. Using the fast IGseek image model — full quality returns in ~${route.retryAfterMinutes} min.`,
                    retryAfterMinutes: route.retryAfterMinutes,
                    limit: route.limit,
                  }),
                );
              }
              return true;
            };

            const explicitImgCmd =
              parsed.imageMode ||
              /^\/(img|imagine)\s+/i.test(lastUserMessage.trim());
            if (!isEngineRequest && explicitImgCmd) {
              if (!beginFreeImageGeneration()) {
                send(
                  "image_limit",
                  JSON.stringify({
                    scope: "image",
                    used: freeImageUsed,
                    limit: FREE_IMAGE_DAILY_LIMIT,
                    resetAt: freeImageResetAt,
                  }),
                );
                send("done", "1");
                safeClose();
                return;
              }
              const reservedFreeSlot = !isProUser;
              let imageDelivered = false;
              try {
                const rawImgPrompt = lastUserMessage
                  .replace(/^\/(img|imagine)\s+/i, "")
                  .trim() || "minimal modern editorial artwork";
                const refImages = (parsed.userAttachments ?? [])
                  .filter((a) => a.dataUrl?.startsWith("data:image/"))
                  .map((a) => ({ dataUrl: a.dataUrl, mimeType: a.type }));
                if (refImages.length === 0 && parsed.previousGeneratedImage?.dataUrl?.startsWith("data:image/")) {
                  refImages.push({ dataUrl: parsed.previousGeneratedImage.dataUrl, mimeType: undefined });
                }

                const imageTitle = rawImgPrompt.slice(0, 64);
                send("image_start", JSON.stringify({ title: imageTitle, prompt: rawImgPrompt }));

                const useFallbackModel = shouldUseProImageFallback();
                const imgResult = await generateImageWithOpenRouter({
                  prompt: rawImgPrompt,
                  tier: isProUser ? "pro" : "free",
                  referenceImages: isProUser ? refImages : [],
                  mode: isProUser && refImages.length > 0 ? "edit" : "generate",
                  signal: streamAbort.signal,
                  forcePollinations: useFallbackModel,
                });

                const imageObj: GeneratedImage = {
                  id: `img_${Date.now().toString(36)}`,
                  title: imageTitle,
                  prompt: rawImgPrompt,
                  dataUrl: imgResult.dataUrl,
                };
                send("image", JSON.stringify(imageObj));
                imageDelivered = true;
                if (!useFallbackModel) {
                  if (isProUser) recordProHourlyImageGeneration(photoQuotaActorKey);
                  else sendFreePhotoUsage();
                }
                const refNote =
                  !isProUser && refImages.length > 0
                    ? "\n\n*(Reference-image conditioning is available on IGseek Pro — generated from text prompt on Free plan.)*"
                    : "";
                send(
                  "delta",
                  JSON.stringify(`Generated image for **${imageTitle}**.${refNote}`),
                );
                send("done", "1");
                safeClose();
                return;
              } catch (imgErr: any) {
                if (reservedFreeSlot && !imageDelivered) rollbackFreeImageQuota();
                if (streamAbort.signal.aborted || imgErr?.name === "AbortError") {
                  safeClose();
                  return;
                }
                const errMsg = sanitizeErrorForUser(imgErr?.message, "IGseek image generation failed. Please try again.");
                send("image_error", JSON.stringify({ message: errMsg }));
                send("error", JSON.stringify(errMsg));
                send("done", "1");
                safeClose();
                return;
              }
            }

            let libraryItems: ServerLibraryItem[] = initialLibraryItems;
            let fullLibraryLoaded = false;
            const ensureFullLibraryItems = async (): Promise<ServerLibraryItem[]> => {
              if (fullLibraryLoaded) return libraryItems;
              fullLibraryLoaded = true;
              try {
                const full = await Promise.race([
                  listAllLibraryFilesServer(authed, parsed.libraryFiles || [], {
                    includeChatMediaScan: Boolean(authed?.isJwt && libraryItems.length === 0 && wantsLibrary),
                  }).catch(() => libraryItems),
                  new Promise<ServerLibraryItem[]>((resolve) => setTimeout(() => resolve(libraryItems), 3500)),
                ]);
                if (full.length >= libraryItems.length) {
                  libraryItems = full;
                }
              } catch {
              }
              return libraryItems;
            };

            // Pre-extract text for rich Office/Word/RTF/ODT library items ONLY when the message relates to files/library
            if (mentionsFileOrLibrary && libraryItems.length > 0) {
              await Promise.all(
                libraryItems
                  .filter((it) => !it.content && it.dataUrl && isRichDocumentExtension(it.name))
                  .slice(0, 6)
                  .map(async (it) => {
                    try {
                      const extracted = await Promise.race([
                        extractLibraryTextAsync(it),
                        new Promise<string>((resolve) => setTimeout(() => resolve(""), 1500)),
                      ]);
                      if (extracted && !looksCorruptedBinaryString(extracted)) {
                        it.content = extracted;
                      }
                    } catch {
                    }
                  }),
              );
            }

            // Pre-extract any Word/PowerPoint/Excel/PDF/D/RTF/ODT/binary attachments directly uploaded in this turn
            const extractedAttachmentTexts = new Map<string, string>();
            if (parsed.userAttachments?.length) {
              await Promise.all(
                parsed.userAttachments.slice(0, 6).map(async (a, idx) => {
                  if (!a?.dataUrl || a.dataUrl.startsWith("data:image/")) return;
                  const decoded = decodeBase64DataUrlToBytes(a.dataUrl);
                  if (!decoded) return;
                  try {
                    const isPdf =
                      a.name.toLowerCase().endsWith(".pdf") ||
                      (decoded.mime || a.type || "").toLowerCase().includes("pdf") ||
                      (decoded.bytes.length >= 4 &&
                        decoded.bytes[0] === 0x25 &&
                        decoded.bytes[1] === 0x50 &&
                        decoded.bytes[2] === 0x44 &&
                        decoded.bytes[3] === 0x46);
                    const extracted = await Promise.race([
                      isPdf
                        ? Promise.resolve(extractPdfServerFallback(decoded.bytes))
                        : extractDocumentTextFromBytes(decoded.bytes, a.name, decoded.mime || a.type || ""),
                      new Promise<string>((resolve) => setTimeout(() => resolve(""), 2500)),
                    ]);
                    if (extracted && !looksCorruptedBinaryString(extracted)) {
                      extractedAttachmentTexts.set(`${idx}:${a.name}`, extracted);
                    }
                  } catch {
                  }
                }),
              );
            }

            // Merge server-fetched Firestore memories + client-cached memories (0ms fallback) so AI ALWAYS sees all facts
            const memories: MemoryRow[] = (() => {
              const merged: MemoryRow[] = [];
              const seenIds = new Set<string>();
              const seenNorm = new Set<string>();
              const pushRow = (row: MemoryRow) => {
                const text = String(row.content || "").trim();
                if (!text) return;
                const norm = text.toLowerCase().replace(/\s+/g, " ");
                if (row.id && seenIds.has(row.id)) return;
                if (seenNorm.has(norm)) return;
                if (row.id) seenIds.add(row.id);
                seenNorm.add(norm);
                merged.push(row);
              };
              for (const m of serverMemories) pushRow(m);
              for (const cm of parsed.clientMemories || []) {
                pushRow({
                  id: cm.id || `cm_${merged.length + 1}`,
                  kind: cm.kind || "other",
                  content: cm.content,
                  created_at: new Date().toISOString(),
                  ...(cm.attachmentName
                    ? {
                        attachment: {
                          name: cm.attachmentName,
                          type: "file",
                          ...(cm.attachmentText ? { textContent: cm.attachmentText } : {}),
                        },
                      }
                    : {}),
                });
              }
              return merged.slice(0, 35);
            })();

            const memoryBlock = memories.length
              ? sanitizeTextForApi(`\n\nUSER LONG-TERM MEMORY — ACTIVE PERSONAL CONTEXT (AUTONOMOUS USE REQUIRED):
You ALREADY know the following durable facts about this user from their IGseek memory.
RULES FOR AUTONOMOUS MEMORY USE:
1. PROACTIVELY and AUTOMATICALLY apply any relevant facts below in EVERY response — do NOT wait for the user to ask "do you remember?" or remind you.
2. Personalize answers seamlessly using their name, preferences, communication style, tech stack, projects, devices, contacts, goals, and interests whenever relevant (e.g., tailor code to their stack, address them by name when natural, remember their constraints/preferences automatically).
3. Integrate these facts naturally as shared background knowledge — do NOT awkwardly announce "According to your saved memory" or expose internal IDs.
Known facts about this user:
${memories
  .map((m) => {
    let s = `- [id:${m.id}] (${m.kind}) ${m.content}`;
    if (m.attachment) {
      s += ` [Вложение в памяти: "${m.attachment.name}" (${m.attachment.type}${m.attachment.textContent ? `, текст: "${m.attachment.textContent.slice(0, 500)}"` : ""})]`;
    }
    return s;
  })
  .join("\n")}`)
              : "";

            const supportsTools = !isEngineRequest;
            const activeTools = supportsTools
              ? [
                  ...(hasFileTranslatorContext && (mentionsFileOrLibrary || Boolean(parsed.userAttachments?.length))
                    ? [FILE_TRANSLATOR_TOOL]
                    : []),
                  ARTIFACT_TOOL,
                  IMAGE_TOOL,
                  ...(hasEditableImageContext || wantsImageEdit || wantsImageGen ? [EDIT_IMAGE_TOOL] : []),
                  ...(wantsWebImage ? [WEB_IMAGE_TOOL] : []),
                  CALENDAR_TOOL,
                  TASKS_TOOL,
                  GMAIL_TOOL,
                  PUSH_NOTIFICATION_TOOL,
                  SEARCH_AND_READ_LIBRARY_TOOL,
                  MANAGE_MEMORY_TOOL,
                  MEMORY_TOOL,
                  ...(wantsRefusalCheck ? [REFUSAL_TOOL] : []),
                  ...(wantsTabTransition ? [TAB_TRANSITION_TOOL] : []),
                  ...(effectiveWebSearch ? [WEB_SEARCH_TOOL] : []),
                ]
              : [];

            const libraryCatalogBlock =
              libraryItems.length > 0 && (isEngineRequest || wantsLibrary || hasFileTranslatorContext)
                ? sanitizeTextForApi(`\n\nUSER LIBRARY CATALOG (files, documents, reports, Flow artifacts & images currently available in the shared Library — use search_and_read_library or translate_file_with_deepseek to read full content):\n${libraryItems
                    .slice(0, 25)
                    .map((item) => {
                      const txt = extractLibraryText(item).slice(0, 140).replace(/\s+/g, " ").trim();
                      return `- [lib_id:${item.id}] "${item.name}" (${item.type}, source: ${item.source}${item.chatTitle ? `, from: ${item.chatTitle}` : ""}${txt ? `, preview: "${txt}"` : ""})`;
                    })
                    .join("\n")}`)
                : "";

            const userAttachmentsBlock = parsed.userAttachments?.length
              ? sanitizeTextForApi(`\n\nUSER ATTACHMENTS IN THIS MESSAGE (files/documents attached directly by the user — read the extracted content from the user message or call translate_file_with_deepseek to interpret Word/PowerPoint/Excel/PDF/D/archive/binary internals; do NOT call search_and_read_library for these direct attachments unless the user explicitly asked for a separate Library file):\n${parsed.userAttachments
                  .map((a, i) => {
                    const serverExtracted = extractedAttachmentTexts.get(`${i}:${a.name}`);
                    const alreadyInMsg = Boolean(
                      (serverExtracted &&
                        serverExtracted.length >= 10 &&
                        lastUserMessage.includes(serverExtracted.slice(0, 60))) ||
                      (lastUserMessage.includes(a.name) &&
                        (lastUserMessage.includes("```") || lastUserMessage.includes("[PDF содержит") || lastUserMessage.includes("[PowerPoint презентация"))),
                    );
                    const inlineSnippet = serverExtracted && !alreadyInMsg
                      ? `\n[Извлечённое содержимое "${a.name}"]:\n${serverExtracted.slice(0, 24_000)}`
                      : alreadyInMsg
                        ? " (содержимое файла уже извлечено в сообщении пользователя — для глубокой расшифровки или перевода используй translate_file_with_deepseek либо отвечай напрямую, НЕ ищи в Library)"
                        : " (для чтения внутренностей этого файла вызови translate_file_with_deepseek)";
                    return `- [attachment_${i + 1}] "${a.name}" (${a.type || "file"})${inlineSnippet}`;
                  })
                  .join("\n")}`)
              : "";

            const gmailStatusInfo = parsed.gmailConnected
              ? "Google Workspace (Gmail, Calendar, Tasks): connected."
              : "Google Workspace (Gmail, Calendar, Tasks): not yet signed in — still call manage_gmail / manage_calendar_event / manage_google_task so an interactive card appears where the user can sign in to Google and confirm execution.";

            const serverNow = new Date();
            const tzOffsetMins = typeof parsed.clientTzOffsetMinutes === "number" ? parsed.clientTzOffsetMinutes : 0;
            const offsetSign = tzOffsetMins <= 0 ? "+" : "-";
            const absOffset = Math.abs(tzOffsetMins);
            const offsetH = String(Math.floor(absOffset / 60)).padStart(2, "0");
            const offsetM = String(absOffset % 60).padStart(2, "0");
            const formattedOffset = `${offsetSign}${offsetH}:${offsetM}`;
            const localNowDate = new Date(serverNow.getTime() - tzOffsetMins * 60_000);
            const localIsoApprox = `${localNowDate.toISOString().slice(0, 19)}${formattedOffset}`;
            const currentTimeBlock = `\n\nCURRENT USER DATE & TIME:
- Local ISO (user timezone ${parsed.clientTimezone || "UTC"}, offset ${formattedOffset}): ${localIsoApprox}
- Local readable: ${parsed.clientLocalTime || localIsoApprox}
- Server UTC ISO: ${serverNow.toISOString()}
Use this exact clock for ALL scheduled push notifications (send_push_notification) and Calendar/Tasks dates:
- For relative reminders ("через 5 минут", "in 10 min", "через час") ALWAYS set delay_seconds (e.g., 300, 600, 3600).
- For specific clock times ("в 18:30", "завтра в 9:00") compute scheduled_at / start_time in ISO 8601 WITH the user's offset ${formattedOffset} (e.g., ${localIsoApprox.slice(0, 10)}T18:30:00${formattedOffset}). If that clock time has already passed today, schedule for tomorrow.`;

            const capabilities =
              activeTools.length > 0
                ? `\n\nCRITICAL TOOL EXECUTION RULES (${gmailStatusInfo}):
YOU HAVE ACTIVE BUILT-IN TOOLS IN THIS CHAT. Whenever the user asks for an image/photo, push notification/reminder/timer, memory save/lookup, library file, email, calendar event, task, or code artifact, YOU MUST CALL THE CORRESPONDING TOOL FUNCTION IMMEDIATELY via tool_calls. NEVER say "in this chat I cannot send push notifications" or "I cannot generate photos/images".
- Push Notifications & Reminders: ALWAYS call send_push_notification whenever the user asks to send a push notification ("отправь пуш", "тестовый пуш", "пришли уведомление") or set a reminder/timer ("напомни в 18:30", "напомни через 10 минут", "поставь таймер") — it dispatches a real immediate or scheduled push notification on their device (Web/PWA & Android AlarmManager).
- Photo & Image Generation / Editing: ALWAYS call generate_image to generate any requested photo, picture, art, or illustration; call edit_image (when present in this turn's tools) whenever asked to modify/edit/restyle an attached or previously generated image (${isProUser ? "Pro tier: native reference-image editing model enabled" : "Free tier: fast text-to-image model; mention Pro unlocks reference-image conditioning when user asks to edit a photo"}); call find_web_image ONLY when asked how a real-world object looks ("покажи реальное фото", "как выглядит").
- Files/Docs: call translate_file_with_deepseek for Word/PPT/Excel/PDF/.d/archive/binary interpretation; call search_and_read_library for files stored in Library.
- Memory: call manage_memory (save/update/delete) when asked to remember/forget or given durable personal facts (for Library files: search_and_read_library first, then manage_memory with library_id/library_filename); call search_and_read_memory for contacts ("мама", "босс") or saved docs.
- Email, Calendar & Tasks: call manage_gmail, manage_calendar_event, or manage_google_task autonomously; they create an interactive confirmation card in the UI. NEVER claim the email is already sent or the event/task is already saved in Google — tell the user to click Confirm on the card.
- Artifacts & Search: call create_artifact for substantial code/docs${effectiveWebSearch ? ", web_search for live/current info (cite sources)" : ""}.
- Boundaries & Tabs: call refuse_unsupported_request ONLY for truly impossible external actions (phone calls, SMS, banking transfers, physical acts); NEVER refuse push notifications, image generation, memory, library, or Google Workspace tools! Call suggest_tab_transition ONLY for full-stack/IDE live preview ('engine'), GitHub/CI-CD/terminal ('flow'), or opening Library UI ('library').
- Never print raw tool markup; after tools execute, confirm briefly without repeating full payloads.`
                : "";
            const effectiveSystemCore = buildEffectiveWorkspacePrompt(
              parsed.agent as AgentId,
              parsed.workspace,
            );
            const personalizationBlock = isEngineRequest
              ? ""
              : buildPersonalizationDirective({
                  aiStyle: parsed.aiStyle,
                  aiLength: parsed.aiLength,
                });
            const effectiveTemperature = resolveEffectiveTemperature(
              parsed.model,
              parsed.aiCreativity,
            );
            const engineContextBlock =
              isEngineRequest && clientSystemBlocks.length > 0
                ? `\n\nENGINE WORKSPACE FORMAT CONTRACT:\n${clientSystemBlocks.join("\n\n")}`
                : "";
            let councilSynthesisBlock = "";
            if (parsed.councilMode && isProUser && !isEngineRequest && lastUserMessage.trim().length > 0) {
              const isRuPrompt = /[а-яА-ЯёЁ]/.test(lastUserMessage);
              send(
                "reasoning",
                JSON.stringify(
                  isRuPrompt
                    ? "⚔️ Совет ИИ IGseek Pro: 2 эксперта независимо анализируют запрос…\n\n"
                    : "⚔️ IGseek Pro AI Council: 2 independent experts analyzing your request…\n\n",
                ),
              );
              const compactQuestion = stripImageDataUrls(lastUserMessage).slice(0, 2200);
              const councilContext = memoryBlock ? `${memoryBlock.slice(0, 1200)}\n\n` : "";
              const [analystView, criticView] = await Promise.all([
                callOpenRouterDeepSeekText({
                  tier: "pro",
                  uiModel: "instinct",
                  messages: [
                    {
                      role: "system",
                      content: isRuPrompt
                        ? "Ты — Эксперт №1 (Системный аналитик) в Совете ИИ IGseek Pro. Дай краткий, предельно точный и структурированный разбор запроса (3-5 пунктов, факты, алгоритм действий). Без воды."
                        : "You are Expert #1 (Systems Analyst) in the IGseek Pro AI Council. Give a concise, high-precision structured analysis (3-5 crisp points, concrete steps). No fluff.",
                    },
                    { role: "user", content: `${councilContext}${compactQuestion}` },
                  ],
                  maxTokens: 420,
                  temperature: 0.2,
                  timeoutMs: 12_000,
                  signal: streamAbort.signal,
                })
                  .catch(() => null)
                  .then((v) =>
                    v ||
                    callGroqFreeText({
                      messages: [
                        {
                          role: "system",
                          content: isRuPrompt
                            ? "Ты — Эксперт №1 (Системный аналитик). Дай краткий точный разбор запроса (3-5 пунктов)."
                            : "You are Expert #1 (Systems Analyst). Give a crisp 3-5 point structured analysis.",
                        },
                        { role: "user", content: compactQuestion },
                      ],
                      maxTokens: 380,
                      temperature: 0.2,
                      signal: streamAbort.signal,
                    }).catch(() => null),
                  ),
                callOpenRouterDeepSeekText({
                  tier: "pro",
                  uiModel: "f1",
                  messages: [
                    {
                      role: "system",
                      content: isRuPrompt
                        ? "Ты — Эксперт №2 (Стратег-критик) в Совете ИИ IGseek Pro. Найди скрытые риски, частые ошибки, неочевидные лучшие альтернативы и сильные инсайты по запросу (3-5 кратких пунктов)."
                        : "You are Expert #2 (Strategist & Critic) in the IGseek Pro AI Council. Spot hidden pitfalls, blind spots, and superior non-obvious alternatives (3-5 crisp points).",
                    },
                    { role: "user", content: `${councilContext}${compactQuestion}` },
                  ],
                  maxTokens: 420,
                  temperature: 0.55,
                  timeoutMs: 12_000,
                  signal: streamAbort.signal,
                })
                  .catch(() => null)
                  .then((v) =>
                    v ||
                    callGroqFreeText({
                      messages: [
                        {
                          role: "system",
                          content: isRuPrompt
                            ? "Ты — Эксперт №2 (Стратег-критик). Укажи скрытые риски и неочевидные сильные решения (3-5 пунктов)."
                            : "You are Expert #2 (Strategist & Critic). Spot hidden risks and superior alternatives (3-5 points).",
                        },
                        { role: "user", content: compactQuestion },
                      ],
                      maxTokens: 380,
                      temperature: 0.55,
                      signal: streamAbort.signal,
                    }).catch(() => null),
                  ),
              ]);

              if (analystView || criticView) {
                const analystSection = analystView
                  ? `${isRuPrompt ? "📐 Эксперт 1 (Аналитик)" : "📐 Expert 1 (Analyst)"}:\n${analystView.trim()}\n\n`
                  : "";
                const criticSection = criticView
                  ? `${isRuPrompt ? "⚡ Эксперт 2 (Стратег-критик)" : "⚡ Expert 2 (Strategist & Critic)"}:\n${criticView.trim()}\n\n`
                  : "";
                send(
                  "reasoning",
                  JSON.stringify(
                    `${analystSection}${criticSection}${isRuPrompt ? "🏆 Синтезирую итоговый выверенный ответ…" : "🏆 Synthesizing the verified master answer…"}`,
                  ),
                );
                councilSynthesisBlock = sanitizeTextForApi(
                  `\n\nIGSEEK PRO AI COUNCIL — INTERNAL 2-EXPERT BRIEFINGS:\n${analystSection}${criticSection}Synthesize the strongest verified insights from both experts into ONE cohesive, decisive, crystal-clear master answer for the user (resolve any contradictions, include best ideas and key warnings, do not repeat boilerplate headers).`,
                );
              }
            }

            const systemMessage: ChatMessage = {
              role: "system",
              content: isEngineRequest
                ? `${effectiveSystemCore}${engineContextBlock}${memoryBlock}${libraryCatalogBlock}${userAttachmentsBlock}`
                : `${effectiveSystemCore}${currentTimeBlock}${personalizationBlock}${capabilities}${memoryBlock}${councilSynthesisBlock}${libraryCatalogBlock}${userAttachmentsBlock}`,
            };
            const historyForModel =
              useFreeModels && !isOpenRouterConfigured()
                ? primaryHistory.slice(-10).map((m, idx, arr) => {
                    const isLastUser = idx === arr.length - 1 && m.role === "user";
                    if (isLastUser || m.content.length <= 2800) {
                      return { role: m.role, content: m.content } as ChatMessage;
                    }
                    return {
                      role: m.role,
                      content: `${m.content.slice(0, 2600)}\n…[предыдущее сообщение сокращено для стабильности лимита]`,
                    } as ChatMessage;
                  })
                : primaryHistory.slice(-24).map((m) => ({ role: m.role, content: m.content }) as ChatMessage);
            const baseMessages: ChatMessage[] = [
              systemMessage,
              ...historyForModel,
            ];

            type StreamOutcome = {
              finishReason: string | null;
              toolCalls: ToolCall[];
              assistantText: string;
              reasoningText: string;
            };

            async function consumeOpenAiSse(
              upstream: Response,
              forwardText: boolean,
            ): Promise<StreamOutcome> {
              if (!upstream.body) {
                throw new Error(`upstream ${upstream.status}`);
              }

              const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
              const extractDeltaText = (rawContent: unknown): { text: string; thinking: string } => {
                if (typeof rawContent === "string") {
                  return { text: rawContent, thinking: "" };
                }
                if (Array.isArray(rawContent)) {
                  let text = "";
                  let thinking = "";
                  for (const part of rawContent) {
                    if (!part || typeof part !== "object") continue;
                    if (part.type === "text" && typeof part.text === "string") {
                      text += part.text;
                    } else if (part.type === "thinking") {
                      if (typeof part.thinking === "string") {
                        thinking += part.thinking;
                      } else if (Array.isArray(part.thinking)) {
                        for (const sub of part.thinking) {
                          if (sub && typeof sub.text === "string") thinking += sub.text;
                        }
                      }
                    }
                  }
                  return { text, thinking };
                }
                return { text: "", thinking: "" };
              };

              // Handle non-streamed JSON completion gracefully if an upstream ignores `stream: true`
              if (contentType.includes("application/json")) {
                const json = (await upstream.json().catch(() => null)) as any;
                const choice = json?.choices?.[0];
                const msg = choice?.message;
                const { text, thinking } = extractDeltaText(msg?.content);
                const reasoningText = String(msg?.reasoning_content ?? msg?.reasoning ?? thinking ?? "");
                if (reasoningText && forwardText && effectiveReasoning) {
                  send("reasoning", JSON.stringify(reasoningText));
                }
                if (text && forwardText) {
                  send("delta", JSON.stringify(text));
                }
                const toolCalls: ToolCall[] = Array.isArray(msg?.tool_calls)
                  ? msg.tool_calls.map((tc: any, idx: number) => ({
                      id: String(tc?.id || `call_${idx}_${Math.random().toString(36).slice(2, 8)}`),
                      type: "function" as const,
                      function: {
                        name: String(tc?.function?.name || ""),
                        arguments:
                          typeof tc?.function?.arguments === "string"
                            ? tc.function.arguments
                            : JSON.stringify(tc?.function?.arguments ?? {}),
                      },
                    }))
                  : [];
                return {
                  finishReason: choice?.finish_reason ?? "stop",
                  toolCalls,
                  assistantText: text,
                  reasoningText,
                };
              }

              const reader = upstream.body.getReader();
              const decoder = new TextDecoder();
              let buffer = "";
              const toolAcc = new Map<number, { id: string; name: string; args: string }>();
              let finishReason: string | null = null;
              let assistantText = "";
              let reasoningText = "";
              const CHUNK_STALL_TIMEOUT_MS = 18_000;

              let streamChunkError: string | null = null;

              const processLines = (lines: string[]) => {
                for (const raw of lines) {
                  const line = raw.trim();
                  if (!line.startsWith("data:")) continue;
                  const payload = line.slice(5).trim();
                  if (!payload || payload === "[DONE]") continue;
                  try {
                    const json = JSON.parse(payload) as {
                      error?: { message?: string };
                      choices?: Array<{
                        delta?: {
                          content?: unknown;
                          reasoning_content?: string;
                          reasoning?: string;
                          tool_calls?: Array<{
                            index?: number;
                            id?: string;
                            function?: { name?: string; arguments?: string };
                          }>;
                        };
                        message?: {
                          content?: unknown;
                          reasoning_content?: string;
                          reasoning?: string;
                        };
                        finish_reason?: string | null;
                      }>;
                    };
                    if (json.error?.message) {
                      streamChunkError = json.error.message;
                      continue;
                    }
                    const choice = json.choices?.[0];
                    const delta = choice?.delta ?? choice?.message;
                    if (choice?.finish_reason) finishReason = choice.finish_reason;
                    const { text: deltaText, thinking: chunkThinking } = extractDeltaText(delta?.content);
                    const reasoningDelta = delta?.reasoning_content ?? delta?.reasoning ?? (chunkThinking || undefined);
                    if (reasoningDelta) {
                      reasoningText += reasoningDelta;
                      if (forwardText && effectiveReasoning) {
                        send("reasoning", JSON.stringify(reasoningDelta));
                      }
                    }
                    if (deltaText) {
                      assistantText += deltaText;
                      if (forwardText) send("delta", JSON.stringify(deltaText));
                    }
                    if (choice?.delta?.tool_calls) {
                      for (let tcPos = 0; tcPos < choice.delta.tool_calls.length; tcPos += 1) {
                        const tc = choice.delta.tool_calls[tcPos];
                        const idx = typeof tc.index === "number" ? tc.index : tcPos;
                        const existing = toolAcc.get(idx) ?? { id: "", name: "", args: "" };
                        if (tc.id) existing.id = tc.id;
                        if (tc.function?.name) existing.name = tc.function.name;
                        if (tc.function?.arguments) existing.args += tc.function.arguments;
                        toolAcc.set(idx, existing);
                      }
                    }
                  } catch {
                  }
                }
              };

              try {
                while (true) {
                  let stallTimer: ReturnType<typeof setTimeout> | null = null;
                  const readResult = await Promise.race([
                    reader.read(),
                    new Promise<never>((_resolve, reject) => {
                      stallTimer = setTimeout(() => {
                        reject(new Error("Upstream stream stalled (no data received)"));
                      }, CHUNK_STALL_TIMEOUT_MS);
                    }),
                  ]).finally(() => {
                    if (stallTimer) clearTimeout(stallTimer);
                  });

                  if (readResult.done) break;
                  buffer += decoder.decode(readResult.value, { stream: true }).replace(/\r\n/g, "\n");
                  const lines = buffer.split("\n");
                  buffer = lines.pop() ?? "";
                  processLines(lines);
                }
              } catch (streamReadErr) {
                try {
                  await reader.cancel();
                } catch {}
                // If we already streamed usable content before a trailing stall, return what we have cleanly
                if (!assistantText && toolAcc.size === 0) {
                  throw streamReadErr;
                }
              }

              if (buffer.trim()) {
                processLines(buffer.split("\n"));
              }

              const toolCalls: ToolCall[] = Array.from(toolAcc.entries())
                .sort(([a], [b]) => a - b)
                .map(([, v]) => ({
                  id: v.id || `call_${Math.random().toString(36).slice(2, 10)}`,
                  type: "function" as const,
                  function: { name: v.name, arguments: v.args },
                }));

              if (streamChunkError && !assistantText && toolCalls.length === 0) {
                throw new Error(streamChunkError);
              }

              return { finishReason, toolCalls, assistantText, reasoningText };
            }

            /**
             * TTFT Hedged Racing for KeyVault24 DeepSeek <= 4.0:
             * KeyVault24 workers occasionally stall 15-30s+ on a single connection while another worker
             * for the exact same DeepSeek <= 4.0 model responds in ~4.5-6s.
             * When reasoning is OFF, if attempt 1 has not returned HTTP headers after 4.2s, we launch
             * a hedged parallel request to the SAME model, take whichever returns HTTP 200 first,
             * and immediately abort the slower connection.
             */
            async function fetchKeyVault24WithHedge(att: {
              msgs: ChatMessage[];
              useTools: typeof activeTools | null;
              modelOverride: string;
              stripImages?: boolean;
            }): Promise<Response> {
              if (effectiveReasoning) {
                return callKeyVault24DeepSeek(
                  keyvault24Key,
                  keyvault24BaseUrl,
                  att.msgs,
                  att.useTools,
                  parsed.model,
                  effectiveReasoning,
                  effectiveTemperature,
                  att.modelOverride,
                  Boolean(att.stripImages),
                  false,
                  { signal: streamAbort.signal, headerTimeoutMs: 90_000 },
                );
              }

              const HEDGE_1_DELAY_MS = 2_500;
              const HEDGE_2_DELAY_MS = 6_500;
              const HEADER_TIMEOUT_MS = 16_000;

              return new Promise<Response>((resolve, reject) => {
                const controllers = [new AbortController(), new AbortController(), new AbortController()];
                let settled = false;
                let launchedCount = 0;
                let pending = 0;
                let fallbackNonOk: Response | null = null;
                let lastError: unknown = null;
                const timers: Array<ReturnType<typeof setTimeout>> = [];

                const onStreamAbort = () => {
                  for (const ac of controllers) ac.abort(streamAbort.signal.reason);
                };
                if (streamAbort.signal.aborted) {
                  onStreamAbort();
                } else {
                  streamAbort.signal.addEventListener("abort", onStreamAbort, { once: true });
                }

                const clearTimers = () => {
                  while (timers.length > 0) {
                    const t = timers.pop();
                    if (t) clearTimeout(t);
                  }
                };

                const cleanup = () => {
                  clearTimers();
                  streamAbort.signal.removeEventListener("abort", onStreamAbort);
                };

                const finishOk = (res: Response, winnerIdx: number) => {
                  if (settled) {
                    try {
                      void res.body?.cancel();
                    } catch {}
                    return;
                  }
                  settled = true;
                  cleanup();
                  controllers.forEach((ac, i) => {
                    if (i !== winnerIdx) ac.abort();
                  });
                  resolve(res);
                };

                const finishFailIfDone = () => {
                  if (settled || pending > 0) return;
                  settled = true;
                  cleanup();
                  if (fallbackNonOk) {
                    resolve(fallbackNonOk);
                  } else {
                    reject(lastError ?? new Error("keyvault24_hedged_failed"));
                  }
                };

                const launchAttempt = (idx: number) => {
                  if (settled || idx >= controllers.length || streamAbort.signal.aborted) return;
                  launchedCount = Math.max(launchedCount, idx + 1);
                  pending += 1;
                  const ac = controllers[idx];
                  void callKeyVault24DeepSeek(
                    keyvault24Key,
                    keyvault24BaseUrl,
                    att.msgs,
                    att.useTools,
                    parsed.model,
                    false,
                    effectiveTemperature,
                    att.modelOverride,
                    Boolean(att.stripImages),
                    false,
                    { signal: ac.signal, headerTimeoutMs: HEADER_TIMEOUT_MS },
                  )
                    .then((res) => {
                      pending -= 1;
                      if (settled) {
                        try {
                          void res.body?.cancel();
                        } catch {}
                        return;
                      }
                      if (res.ok && res.body) {
                        finishOk(res, idx);
                        return;
                      }
                      // If primary returned an immediate error (502/401/402/400) before any hedge launched,
                      // stop scheduled hedges and fail over immediately to the next DeepSeek <= 4.0 shard.
                      if (launchedCount === 1) {
                        clearTimers();
                      }
                      if (!fallbackNonOk) {
                        fallbackNonOk = res;
                      } else {
                        try {
                          void res.body?.cancel();
                        } catch {}
                      }
                      finishFailIfDone();
                    })
                    .catch((err) => {
                      pending -= 1;
                      if (settled) return;
                      lastError = err;
                      if (idx === 0 && launchedCount === 1 && !streamAbort.signal.aborted) {
                        launchAttempt(1);
                        return;
                      }
                      finishFailIfDone();
                    });
                };

                launchAttempt(0);

                timers.push(
                  setTimeout(() => {
                    if (!settled && launchedCount < 2 && !streamAbort.signal.aborted) {
                      launchAttempt(1);
                    }
                  }, HEDGE_1_DELAY_MS),
                );
                timers.push(
                  setTimeout(() => {
                    if (!settled && launchedCount < 3 && !streamAbort.signal.aborted) {
                      launchAttempt(2);
                    }
                  }, HEDGE_2_DELAY_MS),
                );
              });
            }

            async function runKeyVault24DeepSeek(
              messages: ChatMessage[],
              tools: typeof activeTools,
              forwardText: boolean,
            ): Promise<{ outcome: StreamOutcome | null; error?: unknown }> {
              if (!keyvault24Key) return { outcome: null };
              const modelChain = getKeyVault24FallbackChain(parsed.model, effectiveReasoning, Boolean(tools?.length));
              const attempts: Array<{
                msgs: ChatMessage[];
                useTools: typeof activeTools | null;
                modelOverride: string;
                stripImages?: boolean;
              }> = [
                ...modelChain.map((m) => ({
                  msgs: messages,
                  useTools: tools.length ? tools : null,
                  modelOverride: m,
                })),
                {
                  msgs: trimMessagesForRetry(messages, 45_000),
                  useTools: null,
                  modelOverride: modelChain[1] || modelChain[0],
                  stripImages: true,
                },
              ];
              let lastErr: unknown = null;
              for (const att of attempts) {
                if (streamClosed || streamAbort.signal.aborted) break;
                try {
                  let upstream = await fetchKeyVault24WithHedge(att);
                  if (upstream.status === 400 && !effectiveReasoning) {
                    upstream = await callKeyVault24DeepSeek(
                      keyvault24Key,
                      keyvault24BaseUrl,
                      att.msgs,
                      att.useTools,
                      parsed.model,
                      effectiveReasoning,
                      effectiveTemperature,
                      att.modelOverride,
                      Boolean(att.stripImages),
                      true,
                      { signal: streamAbort.signal, headerTimeoutMs: 18_000 },
                    );
                  }
                  if (upstream.ok && upstream.body) {
                    markKeyVault24ModelHealthy(att.modelOverride);
                    const outcome = await consumeOpenAiSse(upstream, forwardText);
                    if (outcome.assistantText || outcome.toolCalls.length > 0) {
                      return { outcome };
                    }
                    lastErr = new Error("IGseek AI returned an empty response");
                  } else {
                    markKeyVault24ModelUnhealthy(att.modelOverride, upstream.status);
                    const text = await upstream.text().catch(() => "");
                    lastErr = new Error(sanitizeErrorForUser(text, `IGseek AI error (${upstream.status})`));
                    if (upstream.status === 401 || upstream.status === 402 || upstream.status === 403) {
                      break;
                    }
                  }
                } catch (aErr) {
                  lastErr = aErr;
                }
              }
              if (lastErr) {
                console.warn("DeepSeek gateway fallback chain exhausted:", (lastErr as Error)?.message || lastErr);
              }
              return { outcome: null, error: lastErr };
            }

            function trimMessagesForRetry(messages: ChatMessage[], maxMsgChars = 60_000): ChatMessage[] {
              const sys: ChatMessage[] = [];
              for (const m of messages) {
                if (m.role === "system") {
                  sys.push({
                    role: "system",
                    content: sanitizeTextForApi(m.content).slice(0, maxMsgChars),
                  });
                  break;
                }
              }
              const nonSys: ChatMessage[] = messages
                .filter((m) => m.role !== "system")
                .slice(-10)
                .map((m): ChatMessage => {
                  if (m.role === "user") {
                    return {
                      role: "user",
                      content: sanitizeTextForApi(m.content).slice(0, maxMsgChars),
                    };
                  }
                  if (m.role === "assistant") {
                    return {
                      ...m,
                      content: typeof m.content === "string" ? sanitizeTextForApi(m.content).slice(0, 24_000) : m.content,
                    };
                  }
                  return m;
                });
              return [...sys, ...nonSys];
            }

            async function runStream(
              messages: ChatMessage[],
              tools: typeof activeTools,
              forwardText: boolean,
            ): Promise<StreamOutcome> {
              let lastErr: unknown = null;

              if (useFreeModels) {
                const groqAttempts: Array<{
                  msgs: ChatMessage[];
                  useTools: typeof activeTools | null;
                }> =
                  tools.length > 0
                    ? [
                        { msgs: messages, useTools: tools },
                        { msgs: trimMessagesForRetry(messages, 48_000), useTools: null },
                      ]
                    : [{ msgs: messages, useTools: null }];

                for (let idx = 0; idx < groqAttempts.length; idx += 1) {
                  const att = groqAttempts[idx];
                  if (streamClosed || streamAbort.signal.aborted) break;
                  try {
                    const apiMsgs = toApiMessages(att.msgs);
                    const routed = await routeChatStream({
                      tier: "free",
                      model: parsed.model,
                      reasoning: effectiveReasoning,
                      messages: apiMsgs,
                      tools: att.useTools && att.useTools.length ? att.useTools : undefined,
                      temperature: effectiveTemperature,
                      maxTokens: 4096,
                      hasVisionInput: hasEditableImageContext,
                      signal: streamAbort.signal,
                    });
                    const outcome = await consumeOpenAiSse(routed.response, forwardText);
                    if (outcome.assistantText || outcome.toolCalls.length > 0 || streamAbort.signal.aborted) {
                      return outcome;
                    }
                    lastErr = new Error("IGseek AI returned an empty response");
                  } catch (freeErr) {
                    if (streamAbort.signal.aborted || (freeErr as Error)?.name === "AbortError") {
                      throw freeErr;
                    }
                    lastErr = freeErr;
                    const errText = freeErr instanceof Error ? freeErr.message : String(freeErr);
                    console.warn("[chat] Free tier DeepSeek attempt failed:", errText);
                  }
                }
                throw lastErr instanceof Error ? lastErr : new Error("IGseek AI is temporarily unavailable. Please try again.");
              }

              if (isOpenRouterConfigured() || (!deepseekKey && !keyvault24Key)) {
                try {
                  const routedPro = await routeChatStream({
                    tier: "pro",
                    model: parsed.model,
                    reasoning: effectiveReasoning,
                    messages: toApiMessages(messages),
                    tools: tools.length ? tools : undefined,
                    temperature: effectiveTemperature,
                    maxTokens: 4096,
                    hasVisionInput: hasEditableImageContext,
                    signal: streamAbort.signal,
                  });
                  const outcome = await consumeOpenAiSse(routedPro.response, forwardText);
                  if (outcome.assistantText || outcome.toolCalls.length > 0 || streamAbort.signal.aborted) {
                    return outcome;
                  }
                } catch (proOpenRouterErr) {
                  if (streamAbort.signal.aborted || (proOpenRouterErr as Error)?.name === "AbortError") {
                    throw proOpenRouterErr;
                  }
                  lastErr = proOpenRouterErr;
                  console.warn("[chat] Pro OpenRouter attempt failed, trying fallback:", (proOpenRouterErr as Error)?.message || proOpenRouterErr);
                  if (!deepseekKey && !keyvault24Key) {
                    throw proOpenRouterErr;
                  }
                }
              }

              if (shouldTryDirectDeepSeek(deepseekKey, keyvault24Key)) {
                const dsAttempts: Array<{
                  msgs: ChatMessage[];
                  useTools: typeof activeTools | null;
                  useReasoning: boolean;
                  modelOverride?: string;
                }> = [
                  { msgs: messages, useTools: tools.length ? tools : null, useReasoning: effectiveReasoning },
                  { msgs: trimMessagesForRetry(messages, 55_000), useTools: tools.length ? tools : null, useReasoning: false, modelOverride: DEEPSEEK_DIRECT_CHAT },
                  { msgs: trimMessagesForRetry(messages, 35_000), useTools: null, useReasoning: false, modelOverride: DEEPSEEK_DIRECT_INSTINCT },
                ];

                for (const att of dsAttempts) {
                  if (streamClosed || streamAbort.signal.aborted) break;
                  try {
                    const upstream = await callPrimary(
                      deepseekKey,
                      att.msgs,
                      att.useTools,
                      att.useReasoning,
                      parsed.model,
                      effectiveTemperature,
                      att.modelOverride,
                      streamAbort.signal,
                    );
                    if (upstream.ok && upstream.body) {
                      const outcome = await consumeOpenAiSse(upstream, forwardText);
                      if (outcome.assistantText || outcome.toolCalls.length > 0 || streamAbort.signal.aborted) {
                        return outcome;
                      }
                      lastErr = new Error("upstream empty response");
                    } else {
                      markDirectDeepSeekUnavailable(upstream.status);
                      const text = await upstream.text().catch(() => "");
                      if (!keyvault24Key || (upstream.status !== 401 && upstream.status !== 402 && upstream.status !== 403)) {
                        console.warn("DeepSeek primary fallback status", upstream.status, text.slice(0, 200));
                      }
                      lastErr = new Error(`IGseek AI error (${upstream.status})`);
                      if (upstream.status === 401 || upstream.status === 402 || upstream.status === 403) {
                        break;
                      }
                    }
                  } catch (primaryErr) {
                    if (streamAbort.signal.aborted || (primaryErr as Error)?.name === "AbortError") {
                      throw primaryErr;
                    }
                    if (!keyvault24Key) {
                      console.warn("DeepSeek primary stream failed, retrying:", (primaryErr as Error)?.message || primaryErr);
                    }
                    lastErr = primaryErr;
                  }
                }
              }

              if (streamClosed || streamAbort.signal.aborted) {
                return { finishReason: "stop", toolCalls: [], assistantText: "", reasoningText: "" };
              }

              const dsGateway = await runKeyVault24DeepSeek(messages, tools, forwardText);
              if (dsGateway.outcome) return dsGateway.outcome;
              if (dsGateway.error) lastErr = dsGateway.error;

              // Final safety net via unified router (Groq -> Gemini -> Universal Gateway)
              if (!isOpenRouterConfigured() && (deepseekKey || keyvault24Key)) {
                try {
                  const routedFallback = await routeChatStream({
                    tier: "pro",
                    model: parsed.model,
                    reasoning: effectiveReasoning,
                    messages: toApiMessages(messages),
                    tools: tools.length ? tools : undefined,
                    temperature: effectiveTemperature,
                    maxTokens: 4096,
                    hasVisionInput: hasEditableImageContext,
                    signal: streamAbort.signal,
                  });
                  const outcome = await consumeOpenAiSse(routedFallback.response, forwardText);
                  if (outcome.assistantText || outcome.toolCalls.length > 0 || streamAbort.signal.aborted) {
                    return outcome;
                  }
                } catch (routerFallbackErr) {
                  if (streamAbort.signal.aborted || (routerFallbackErr as Error)?.name === "AbortError") {
                    throw routerFallbackErr;
                  }
                  lastErr = routerFallbackErr;
                }
              }

              throw lastErr instanceof Error ? lastErr : new Error("IGseek AI is temporarily unavailable. Please try again.");
            }

            let finalAssistantText = "";
            let memoryMutatedInTool = false;
            let notificationDispatchedInTool = false;
            let lastTranslatedFileText: string | null = null;
            let lastGeneratedImageDataUrl: string | null =
              parsed.previousGeneratedImage?.dataUrl?.startsWith("data:image/")
                ? parsed.previousGeneratedImage.dataUrl
                : null;
            let lastGeneratedImageState: { dataUrl: string; messageIndex: number; sameTurn?: boolean } | null =
              lastGeneratedImageDataUrl
                ? {
                    dataUrl: lastGeneratedImageDataUrl,
                    messageIndex: parsed.previousGeneratedImage?.messageIndex ?? cleanMessages.length - 1,
                    sameTurn: false,
                  }
                : null;

            try {
              if (isChinaSensitive(lastUserMessage)) {
                const custom = getCustomGlobalPromptForWorkspace(parsed.workspace);
                const customDirective = custom ? `${custom}\n\n` : "";
                const fallbackMessages = [
                  {
                    role: "system" as const,
                    content:
                      `${customDirective}Answer the user's question directly, factually, and neutrally. Do not discuss unrelated topics.`,
                  },
                  { role: "user" as const, content: lastUserMessage },
                ];
                finalAssistantText = await streamFallbackToClient(
                  fallbackMessages,
                  send,
                  parsed.model,
                  useFreeModels,
                  streamAbort.signal,
                );
                send("done", "1");
                safeClose();
                if (authed && lastUserMessage) {
                  void analyzeAndUpdateMemory(
                    authed.client,
                    authed.id,
                    lastUserMessage,
                    finalAssistantText,
                    authed.token,
                    { useFreeModel: useFreeModels },
                  ).catch((e) => console.error("memory analyze error", e));
                }
                return;
              }

              let conversationMessages: ChatMessage[] = [...baseMessages];
              let currentOutcome = await runStream(conversationMessages, activeTools, true);
              finalAssistantText = currentOutcome.assistantText;

              let toolRound = 0;
              while ((currentOutcome.finishReason === "tool_calls" || (!currentOutcome.assistantText && currentOutcome.toolCalls.length > 0)) && currentOutcome.toolCalls.length > 0 && toolRound < 4) {
                toolRound += 1;
                const followupMessages: ChatMessage[] = [
                  ...conversationMessages,
                  {
                    role: "assistant",
                    content: currentOutcome.assistantText || null,
                    ...(currentOutcome.reasoningText ? { reasoning_content: currentOutcome.reasoningText } : {}),
                    tool_calls: currentOutcome.toolCalls,
                  },
                ];

                for (const tc of currentOutcome.toolCalls) {
                  if (tc.function.name === "create_artifact") {
                    try {
                      const parsedArgs = JSON.parse(tc.function.arguments) as {
                        title?: string;
                        language?: string;
                        content?: string;
                        description?: string;
                      };
                      const artifact = {
                        id: tc.id,
                        title: String(parsedArgs.title ?? "Artifact"),
                        language: String(parsedArgs.language ?? "text"),
                        content: String(parsedArgs.content ?? ""),
                        description: parsedArgs.description
                          ? String(parsedArgs.description)
                          : undefined,
                      };
                      send("artifact", JSON.stringify(artifact));
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          message: `Артефакт «${artifact.title}» создан и показан пользователю карточкой. Не повторяй его содержимое в тексте — просто кратко подтверди.`,
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "generate_image") {
                    let reservedFreeSlot = false;
                    let imageDelivered = false;
                    try {
                      if (!beginFreeImageGeneration()) {
                        send(
                          "image_limit",
                          JSON.stringify({
                            scope: "image",
                            used: freeImageUsed,
                            limit: FREE_IMAGE_DAILY_LIMIT,
                            resetAt: freeImageResetAt,
                          }),
                        );
                        followupMessages.push({
                          role: "tool",
                          tool_call_id: tc.id,
                          content: JSON.stringify({
                            ok: false,
                            error: `Daily Free photo limit (${FREE_IMAGE_DAILY_LIMIT}/${FREE_IMAGE_DAILY_LIMIT}) reached. Tell the user concisely that IGseek Free includes ${FREE_IMAGE_DAILY_LIMIT} photos/24h (while Chat stays unlimited) and IGseek Pro unlocks unlimited photos and reference editing.`,
                          }),
                        });
                        continue;
                      }
                      reservedFreeSlot = !isProUser;
                      const parsedArgs = JSON.parse(tc.function.arguments) as {
                        title?: string;
                        prompt?: string;
                        description?: string;
                      };
                      if (!parsedArgs.prompt) throw new Error("missing prompt");
                      const imageTitle = String(parsedArgs.title ?? "Generated image");
                      send("image_start", JSON.stringify({ title: imageTitle, prompt: parsedArgs.prompt }));

                      const attachedReferenceImages = (parsed.userAttachments ?? [])
                        .filter((a) => a.dataUrl?.startsWith("data:image/"))
                        .map((a) => ({ dataUrl: a.dataUrl, mimeType: a.type }));

                      const useFallbackModel = shouldUseProImageFallback();
                      const generated = await generateImageWithOpenRouter({
                        prompt: parsedArgs.prompt,
                        tier: isProUser ? "pro" : "free",
                        referenceImages: isProUser ? attachedReferenceImages : [],
                        mode: "generate",
                        signal: streamAbort.signal,
                        forcePollinations: useFallbackModel,
                      });
                      const dataUrl = generated.dataUrl;

                      lastGeneratedImageDataUrl = dataUrl;
                      lastGeneratedImageState = {
                        dataUrl,
                        messageIndex: cleanMessages.length,
                        sameTurn: true,
                      };
                      const image: GeneratedImage = {
                        id: tc.id,
                        title: imageTitle,
                        prompt: String(parsedArgs.prompt),
                        description: parsedArgs.description
                          ? String(parsedArgs.description)
                          : undefined,
                        dataUrl,
                      };
                      send("image", JSON.stringify(image));
                      imageDelivered = true;
                      if (!useFallbackModel) {
                        if (isProUser) recordProHourlyImageGeneration(photoQuotaActorKey);
                        else sendFreePhotoUsage();
                      }
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          model: generated.modelUsed,
                          tier: generated.tier,
                          usedReferenceImages: isProUser && attachedReferenceImages.length > 0,
                          message: `Image "${image.title}" generated via OpenRouter (${generated.tier}) and shown to the user. Confirm briefly without describing the image in detail.${!isProUser && attachedReferenceImages.length > 0 ? " Note briefly that reference-image conditioning is unlocked on Pro." : ""}`,
                        }),
                      });
                    } catch (e) {
                      if (reservedFreeSlot && !imageDelivered) rollbackFreeImageQuota();
                      if (streamAbort.signal.aborted || (e as Error)?.name === "AbortError") throw e;
                      const errMsg = (e as Error).message || "Image generation failed";
                      send("image_error", JSON.stringify({ message: errMsg }));
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: errMsg }),
                      });
                    }
                  } else if (tc.function.name === "edit_image") {
                    let reservedFreeSlot = false;
                    let imageDelivered = false;
                    try {
                      if (!beginFreeImageGeneration()) {
                        send(
                          "image_limit",
                          JSON.stringify({
                            scope: "image",
                            used: freeImageUsed,
                            limit: FREE_IMAGE_DAILY_LIMIT,
                            resetAt: freeImageResetAt,
                          }),
                        );
                        followupMessages.push({
                          role: "tool",
                          tool_call_id: tc.id,
                          content: JSON.stringify({
                            ok: false,
                            error: `Daily Free photo limit (${FREE_IMAGE_DAILY_LIMIT}/${FREE_IMAGE_DAILY_LIMIT}) reached. Tell the user concisely that IGseek Pro unlocks unlimited studio image generation and native reference photo editing.`,
                          }),
                        });
                        continue;
                      }
                      reservedFreeSlot = !isProUser;
                      const parsedArgs = JSON.parse(tc.function.arguments) as {
                        title?: string;
                        prompt?: string;
                        description?: string;
                      };
                      if (!parsedArgs.prompt) throw new Error("missing edit prompt");
                      const sourceImages = collectLatestSourceImages(
                        parsed.userAttachments,
                        cleanMessages,
                        lastGeneratedImageState,
                      );

                      const imageTitle = String(parsedArgs.title ?? "Edited image");
                      send("image_start", JSON.stringify({ title: imageTitle, prompt: parsedArgs.prompt }));

                      const useFallbackModel = shouldUseProImageFallback();
                      const edited = await generateImageWithOpenRouter({
                        prompt: parsedArgs.prompt,
                        tier: isProUser ? "pro" : "free",
                        referenceImages: isProUser ? sourceImages : [],
                        mode: isProUser && sourceImages.length > 0 ? "edit" : "generate",
                        signal: streamAbort.signal,
                        forcePollinations: useFallbackModel,
                      });
                      const editedDataUrl = edited.dataUrl;

                      lastGeneratedImageDataUrl = editedDataUrl;
                      lastGeneratedImageState = {
                        dataUrl: editedDataUrl,
                        messageIndex: cleanMessages.length,
                        sameTurn: true,
                      };
                      const image: GeneratedImage = {
                        id: tc.id,
                        title: imageTitle,
                        prompt: String(parsedArgs.prompt),
                        description: parsedArgs.description
                          ? String(parsedArgs.description)
                          : undefined,
                        dataUrl: editedDataUrl,
                      };
                      send("image", JSON.stringify(image));
                      imageDelivered = true;
                      if (!useFallbackModel) {
                        if (isProUser) recordProHourlyImageGeneration(photoQuotaActorKey);
                        else sendFreePhotoUsage();
                      }
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          model: edited.modelUsed,
                          tier: edited.tier,
                          usedReferenceImages: isProUser && sourceImages.length > 0,
                          message: `Image "${image.title}" ready via OpenRouter (${edited.tier}) and shown to the user. Confirm briefly.${!isProUser && sourceImages.length > 0 ? " Mention briefly that native reference-image editing requires IGseek Pro." : ""}`,
                        }),
                      });
                    } catch (e) {
                      if (reservedFreeSlot && !imageDelivered) rollbackFreeImageQuota();
                      if (streamAbort.signal.aborted || (e as Error)?.name === "AbortError") throw e;
                      const errMsg = (e as Error).message || "Image editing failed";
                      send("image_error", JSON.stringify({ message: errMsg }));
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: errMsg }),
                      });
                    }
                  } else if (tc.function.name === "send_push_notification") {
                    try {
                      const parsedArgs = JSON.parse(tc.function.arguments || "{}") as {
                        title?: string;
                        body?: string;
                        source?: "tasks" | "calendar" | "gmail" | "general";
                        delay_seconds?: number;
                        scheduled_at?: string;
                      };
                      const title = String(parsedArgs.title || "IGseek Notification").trim().slice(0, 80);
                      const body = String(parsedArgs.body || "").trim().slice(0, 240);
                      if (!body) throw new Error("missing notification body");
                      const source =
                        parsedArgs.source === "tasks" ||
                        parsedArgs.source === "calendar" ||
                        parsedArgs.source === "gmail"
                          ? parsedArgs.source
                          : "general";
                      const delaySeconds =
                        typeof parsedArgs.delay_seconds === "number" && Number.isFinite(parsedArgs.delay_seconds)
                          ? Math.max(0, Math.min(86400 * 14, Math.round(parsedArgs.delay_seconds)))
                          : undefined;
                      let scheduledAt: string | undefined;
                      if (parsedArgs.scheduled_at && parsedArgs.scheduled_at.trim()) {
                        const d = new Date(parsedArgs.scheduled_at.trim());
                        if (!Number.isNaN(d.getTime())) scheduledAt = d.toISOString();
                      }
                      const notifPayload = {
                        id: tc.id,
                        title,
                        body,
                        source,
                        delaySeconds,
                        scheduledAt,
                        createdAt: new Date().toISOString(),
                      };
                      send("notification_event", JSON.stringify(notifPayload));
                      notificationDispatchedInTool = true;
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          notification: notifPayload,
                          message:
                            delaySeconds || scheduledAt
                              ? `Push notification "${title}" scheduled on the user's device.`
                              : `Push notification "${title}" dispatched to the user's device.`,
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "web_search") {
                    try {
                      const parsedArgs = JSON.parse(tc.function.arguments || "{}") as { query?: string };
                      const query = String(parsedArgs.query ?? "").trim() || lastUserMessage.slice(0, 200);
                      if (!query) throw new Error("missing query");
                      send("web_search", JSON.stringify({ query }));
                      const { results, groundedSummary } = await webSearch(query);
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          query,
                          ...(groundedSummary ? { groundedSummary } : {}),
                          results,
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "find_web_image") {
                    try {
                      const parsedArgs = JSON.parse(tc.function.arguments) as { query?: string; caption?: string };
                      const query = String(parsedArgs.query ?? "").trim();
                      if (!query) throw new Error("missing query");
                      const imgResults = await searchWebImages(query);
                      const webImagePayload = {
                        id: tc.id,
                        query,
                        caption: parsedArgs.caption,
                        images: imgResults,
                      };
                      send("web_image", JSON.stringify(webImagePayload));
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          query,
                          count: imgResults.length,
                          message: `Найдены изображения по запросу "${query}" (${imgResults.length} шт.) и отображены пользователю карточкой.`,
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "manage_calendar_event") {
                    try {
                      const parsedArgs = JSON.parse(tc.function.arguments) as {
                        action?: string;
                        summary?: string;
                        description?: string;
                        start_time?: string;
                        end_time?: string;
                        location?: string;
                        reminder_minutes?: number;
                        event_id?: string;
                        query?: string;
                      };
                      const parseIsoSafe = (raw?: string, fallbackMs?: number): string => {
                        if (raw && raw.trim()) {
                          const d = new Date(raw.trim());
                          if (!Number.isNaN(d.getTime())) return d.toISOString();
                        }
                        return new Date(fallbackMs ?? Date.now() + 3600_000).toISOString();
                      };
                      const startIso = parseIsoSafe(parsedArgs.start_time, Date.now() + 3600_000);
                      const endIso = parseIsoSafe(
                        parsedArgs.end_time,
                        new Date(startIso).getTime() + 3600_000,
                      );
                      const remArray =
                        typeof parsedArgs.reminder_minutes === "number" && Number.isFinite(parsedArgs.reminder_minutes)
                          ? [Math.max(0, Math.round(parsedArgs.reminder_minutes))]
                          : undefined;
                      const calendarPayload = {
                        id: tc.id,
                        action: parsedArgs.action || "create",
                        summary: parsedArgs.summary || "Calendar Event",
                        description: parsedArgs.description,
                        location: parsedArgs.location,
                        start: { dateTime: startIso },
                        end: { dateTime: endIso },
                        startTime: startIso,
                        endTime: endIso,
                        reminderMinutes: remArray,
                        eventId: parsedArgs.event_id,
                        query: parsedArgs.query,
                      };
                      send("calendar_event", JSON.stringify(calendarPayload));
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          pendingConfirmation: true,
                          action: calendarPayload.action,
                          event: calendarPayload,
                          message: `Подготовлена карточка Google Calendar для события «${calendarPayload.summary}» (${calendarPayload.action}). Оно ЕЩЁ НЕ записано в Google Calendar — сообщи пользователю нажать кнопку подтверждения в карточке (и при необходимости войти в Google), чтобы выполнить действие.`,
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "manage_google_task") {
                    try {
                      const parsedArgs = JSON.parse(tc.function.arguments) as {
                        action?: string;
                        title?: string;
                        notes?: string;
                        due?: string;
                        task_id?: string;
                        task_list_id?: string;
                      };
                      let normalizedDue: string | undefined;
                      if (parsedArgs.due && parsedArgs.due.trim()) {
                        const rawDue = parsedArgs.due.trim();
                        const parsedDue = new Date(/^\d{4}-\d{2}-\d{2}$/.test(rawDue) ? `${rawDue}T00:00:00.000Z` : rawDue);
                        normalizedDue = !Number.isNaN(parsedDue.getTime()) ? parsedDue.toISOString() : undefined;
                      }
                      const taskPayload = {
                        id: tc.id,
                        action: parsedArgs.action || "create",
                        title: parsedArgs.title || "New Task",
                        notes: parsedArgs.notes,
                        due: normalizedDue,
                        taskId: parsedArgs.task_id,
                        taskListId: parsedArgs.task_list_id || "@default",
                        status: parsedArgs.action === "complete" ? "completed" : "needsAction",
                      };
                      send("task_event", JSON.stringify(taskPayload));
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          pendingConfirmation: true,
                          action: taskPayload.action,
                          task: taskPayload,
                          message: `Подготовлена карточка Google Tasks для задачи «${taskPayload.title}» (${taskPayload.action}). Она ЕЩЁ НЕ записана в Google Tasks — сообщи пользователю нажать кнопку подтверждения в карточке (и при необходимости войти в Google), чтобы выполнить действие.`,
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "manage_gmail") {
                    try {
                      const parsedArgs = JSON.parse(tc.function.arguments) as {
                        action?: string;
                        to?: string;
                        subject?: string;
                        body?: string;
                        message_id?: string;
                        query?: string;
                        attachments?: Array<{
                          filename?: string;
                          source?: "generated_image" | "user_upload" | "memory" | "library";
                          data_url?: string;
                          memory_id?: string;
                          library_id?: string;
                        }>;
                      };

                      const resolvedAttachments: Array<{ filename: string; mimeType?: string; dataUrl?: string }> = [];

                      if (Array.isArray(parsedArgs.attachments) && parsedArgs.attachments.length > 0) {
                        for (const att of parsedArgs.attachments) {
                          let dataUrl = att.data_url;
                          let filename = att.filename || "attachment";
                          let mimeOverride: string | undefined;

                          if (!dataUrl && (att.source === "generated_image" || filename.includes("card") || filename.includes("image") || filename.includes("открытк")) && lastGeneratedImageDataUrl) {
                            dataUrl = lastGeneratedImageDataUrl;
                          }

                          if (!dataUrl && (att.source === "library" || att.library_id) && libraryItems.length > 0) {
                            const matches = findLibraryFiles(libraryItems, {
                              id: att.library_id,
                              filename: att.filename,
                              query: att.filename,
                            });
                            const libMatch = matches[0];
                            if (libMatch) {
                              dataUrl = libraryItemToBase64DataUrl(libMatch);
                              filename = libMatch.name;
                              mimeOverride = libMatch.mimeType;
                            }
                          }

                          if (!dataUrl && parsed.userAttachments?.length && att.source !== "library" && att.source !== "memory") {
                            const match = parsed.userAttachments.find((ua) => ua.name.toLowerCase() === filename.toLowerCase()) || parsed.userAttachments[0];
                            if (match) {
                              dataUrl = match.dataUrl;
                              filename = match.name;
                            }
                          }

                          if (!dataUrl && authed && att.memory_id) {
                            let targetMem = memories.find((m) => m.id === att.memory_id);
                            if (!targetMem) {
                              const freshAll = await listAllMemories(authed.client, authed.id, authed.token).catch(() => []);
                              targetMem = freshAll.find((m) => m.id === att.memory_id);
                            }
                            if (targetMem?.attachment?.dataUrl) {
                              dataUrl = targetMem.attachment.dataUrl;
                              filename = targetMem.attachment.name;
                            } else if (targetMem?.attachment?.textContent) {
                              dataUrl = `data:text/plain;base64,${Buffer.from(targetMem.attachment.textContent, "utf-8").toString("base64")}`;
                              filename = targetMem.attachment.name;
                              mimeOverride = targetMem.attachment.type;
                            }
                          }

                          if (!dataUrl && libraryItems.length > 0) {
                            const fallbackLib = findLibraryFiles(libraryItems, {
                              id: att.library_id,
                              filename: att.filename,
                              query: att.filename,
                            })[0];
                            if (fallbackLib) {
                              dataUrl = libraryItemToBase64DataUrl(fallbackLib);
                              filename = fallbackLib.name;
                              mimeOverride = fallbackLib.mimeType;
                            }
                          }

                          if (dataUrl) {
                            const mimeMatch = dataUrl.match(/^data:([^;]+);/);
                            resolvedAttachments.push({
                              filename,
                              mimeType: mimeOverride || (mimeMatch ? mimeMatch[1] : undefined),
                              dataUrl,
                            });
                          }
                        }
                      } else if (lastGeneratedImageDataUrl && (lastUserMessage.toLowerCase().includes("отправ") || lastUserMessage.toLowerCase().includes("send")) && (lastUserMessage.toLowerCase().includes("открытк") || lastUserMessage.toLowerCase().includes("фото") || lastUserMessage.toLowerCase().includes("картинк") || lastUserMessage.toLowerCase().includes("карточк"))) {
                        resolvedAttachments.push({
                          filename: "greeting_card.png",
                          mimeType: "image/png",
                          dataUrl: lastGeneratedImageDataUrl,
                        });
                      } else if (parsed.userAttachments?.length && (lastUserMessage.toLowerCase().includes("отправ") || lastUserMessage.toLowerCase().includes("send"))) {
                        for (const ua of parsed.userAttachments) {
                          if (!ua.dataUrl) continue;
                          const mimeMatch = ua.dataUrl.match(/^data:([^;]+);/);
                          resolvedAttachments.push({
                            filename: ua.name,
                            mimeType: mimeMatch ? mimeMatch[1] : undefined,
                            dataUrl: ua.dataUrl,
                          });
                        }
                      } else if (
                        libraryItems.length > 0 &&
                        (parsedArgs.action || "send") === "send" &&
                        /(library|библиотек|отч[её]т|report|файл|документ)/i.test(lastUserMessage)
                      ) {
                        const libMatch = findLibraryFiles(libraryItems, { query: lastUserMessage })[0];
                        if (libMatch) {
                          const dataUrl = libraryItemToBase64DataUrl(libMatch);
                          if (dataUrl) {
                            resolvedAttachments.push({
                              filename: libMatch.name,
                              mimeType: libMatch.mimeType,
                              dataUrl,
                            });
                          }
                        }
                      }

                      const gmailPayload = {
                        id: tc.id,
                        action: parsedArgs.action || "list",
                        to: parsedArgs.to,
                        subject: parsedArgs.subject || "Gmail Message",
                        body: parsedArgs.body,
                        messageId: parsedArgs.message_id,
                        query: parsedArgs.query,
                        attachments: resolvedAttachments,
                      };
                      send("gmail_event", JSON.stringify(gmailPayload));
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          pendingConfirmation: true,
                          action: gmailPayload.action,
                          gmail: gmailPayload,
                          message: `Подготовлена карточка Gmail (${gmailPayload.action}).${resolvedAttachments.length ? ` Вложено файлов: ${resolvedAttachments.map((a) => a.filename).join(", ")}.` : ""} Действие ЕЩЁ НЕ выполнено и письмо ЕЩЁ НЕ отправлено — попроси пользователя проверить данные и нажать кнопку подтверждения в карточке (при необходимости войдя в Google).`,
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "search_and_read_library") {
                    try {
                      await ensureFullLibraryItems();
                      const parsedArgs = JSON.parse(tc.function.arguments || "{}") as {
                        query?: string;
                        library_id?: string;
                        filename?: string;
                      };
                      const matches = findLibraryFiles(libraryItems, {
                        id: parsedArgs.library_id,
                        filename: parsedArgs.filename,
                        query: parsedArgs.query || lastUserMessage,
                      });
                      const filesOut = await Promise.all(
                        matches.slice(0, 8).map(async (item) => {
                          const text = await extractLibraryTextAsync(item);
                          return {
                            id: item.id,
                            name: item.name,
                            type: item.type,
                            mimeType: item.mimeType,
                            source: item.source,
                            chatTitle: item.chatTitle,
                            updatedAt: item.updatedAt,
                            textContent: text
                              ? text.slice(0, 32_000)
                              : "(бинарный файл или изображение без текстового содержимого)",
                            hasBinaryData: Boolean(item.dataUrl),
                          };
                        }),
                      );
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          total_in_library: libraryItems.length,
                          count: filesOut.length,
                          files: filesOut,
                          message: filesOut.length
                            ? `Найдено файлов в Library: ${filesOut.length}. Используй их содержимое и id (library_id) для ответа, сохранения в память (manage_memory) или отправки через Gmail (manage_gmail с source: "library").`
                            : "Подходящие файлы в Library не найдены. Сообщи об этом пользователю честно.",
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "translate_file_with_deepseek") {
                    try {
                      await ensureFullLibraryItems();
                      const parsedArgs = JSON.parse(tc.function.arguments || "{}") as {
                        filename?: string;
                        source?: "auto" | "user_upload" | "library" | "memory";
                        library_id?: string;
                        memory_id?: string;
                        attachment_index?: number;
                        user_question?: string;
                      };
                      const res = await translateFileWithDeepSeek(parsedArgs, {
                        deepseekKey,
                        keyvault24Key,
                        keyvault24BaseUrl,
                        useFreeModel: useFreeModels,
                        userAttachments: parsed.userAttachments,
                        libraryItems,
                        memories,
                        messages: cleanMessages,
                        lastUserMessage,
                        preExtractedAttachments: extractedAttachmentTexts,
                      });
                      if (res.ok && res.translatedText) {
                        lastTranslatedFileText = res.translatedText;
                      }
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: res.ok,
                          filename: res.filename,
                          detectedFormat: res.detectedFormat,
                          source: res.source,
                          extractionMethod: res.extractionMethod,
                          ...(res.translatedText ? { translated_text: res.translatedText } : {}),
                          ...(res.error ? { error: res.error } : {}),
                          message: res.ok
                            ? `Инструмент-переводчик DeepSeek успешно прочитал файл «${res.filename}» (${res.detectedFormat}) и сформулировал текст. Передай это объяснение пользователю в чат сообщением (полно, понятно и без потери деталей).`
                            : res.error || "Не удалось расшифровать файл.",
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "manage_memory") {
                    try {
                      if (!authed) {
                        followupMessages.push({
                          role: "tool",
                          tool_call_id: tc.id,
                          content: JSON.stringify({
                            ok: false,
                            error: "unauthorized",
                            message: "Пользователь не авторизован в облачном аккаунте, поэтому сохранить запись в облачную память нельзя.",
                          }),
                        });
                        continue;
                      }
                      const parsedArgs = JSON.parse(tc.function.arguments || "{}") as {
                        action?: "save" | "update" | "delete" | "list";
                        content?: string;
                        kind?: string;
                        memory_id?: string;
                        attachment_filename?: string;
                        library_id?: string;
                        library_filename?: string;
                      };
                      const action = parsedArgs.action || "save";
                      if (action === "list") {
                        const all = await listAllMemories(authed.client, authed.id, authed.token);
                        followupMessages.push({
                          role: "tool",
                          tool_call_id: tc.id,
                          content: JSON.stringify({
                            ok: true,
                            count: all.length,
                            memories: all.slice(0, 40).map((m) => ({
                              id: m.id,
                              kind: m.kind,
                              content: m.content,
                              hasAttachment: Boolean(m.attachment),
                            })),
                          }),
                        });
                      } else if (action === "delete") {
                        if (!parsedArgs.memory_id) {
                          throw new Error("missing memory_id for delete");
                        }
                        await deleteMemory(authed.token, parsedArgs.memory_id);
                        memoryMutatedInTool = true;
                        send("memory_updated", "1");
                        followupMessages.push({
                          role: "tool",
                          tool_call_id: tc.id,
                          content: JSON.stringify({
                            ok: true,
                            deleted_id: parsedArgs.memory_id,
                            message: "Запись удалена из памяти пользователя.",
                          }),
                        });
                      } else if (action === "update") {
                        if (!parsedArgs.memory_id || !parsedArgs.content?.trim()) {
                          throw new Error("missing memory_id or content for update");
                        }
                        const updated = await updateMemory(authed.id, authed.token, parsedArgs.memory_id, {
                          content: parsedArgs.content.trim(),
                          kind: parsedArgs.kind,
                        });
                        memoryMutatedInTool = true;
                        send("memory_updated", "1");
                        followupMessages.push({
                          role: "tool",
                          tool_call_id: tc.id,
                          content: JSON.stringify({
                            ok: true,
                            memory: { id: updated.id, content: updated.content, kind: updated.kind },
                            message: `Запись памяти обновлена: «${updated.content}».`,
                          }),
                        });
                      } else {
                        let attachmentToSave: MemoryAttachment | undefined;
                        if (parsedArgs.library_id || parsedArgs.library_filename || (parsedArgs.attachment_filename && !parsed.userAttachments?.length)) {
                          const libMatch = findLibraryFiles(libraryItems, {
                            id: parsedArgs.library_id,
                            filename: parsedArgs.library_filename || parsedArgs.attachment_filename,
                            query: parsedArgs.library_filename || parsedArgs.attachment_filename || lastUserMessage,
                          })[0];
                          if (libMatch) {
                            const textContent = (await extractLibraryTextAsync(libMatch)).slice(0, 24_000);
                            const safeB64 = libraryItemToBase64DataUrl(libMatch);
                            attachmentToSave = {
                              name: libMatch.name,
                              type: libMatch.mimeType || "text/plain",
                              ...(safeB64 && safeB64.length <= 750_000 ? { dataUrl: safeB64 } : {}),
                              ...(textContent ? { textContent } : {}),
                            };
                          }
                        }

                        if (!attachmentToSave && (parsedArgs.attachment_filename || (parsed.userAttachments?.length && !parsedArgs.content?.trim()))) {
                          const targetName = (parsedArgs.attachment_filename || "").toLowerCase();
                          const ua =
                            parsed.userAttachments?.find((a) => a.name.toLowerCase() === targetName) ||
                            parsed.userAttachments?.[0];
                          if (ua) {
                            const mime = ua.type || (ua.dataUrl.startsWith("data:") ? ua.dataUrl.slice(5, ua.dataUrl.indexOf(";")) : "application/octet-stream");
                            let textContent: string | undefined;
                            if (isRichDocumentExtension(ua.name)) {
                              const decoded = decodeBase64DataUrlToBytes(ua.dataUrl);
                              if (decoded) {
                                const parsedDoc = await extractDocumentTextFromBytes(decoded.bytes, ua.name, decoded.mime || mime).catch(() => "");
                                if (parsedDoc) textContent = parsedDoc.slice(0, 24_000);
                              }
                            } else {
                              const isTextLike =
                                mime.startsWith("text/") ||
                                /\.(txt|md|json|csv|js|ts|tsx|py|html|css|xml|yaml|yml|log)$/i.test(ua.name);
                              if (isTextLike && ua.dataUrl.includes(",")) {
                                try {
                                  const b64 = ua.dataUrl.split(",")[1] || "";
                                  textContent = Buffer.from(b64, "base64").toString("utf-8").slice(0, 24000);
                                } catch {  }
                              }
                            }
                            attachmentToSave = {
                              name: ua.name,
                              type: mime,
                              ...(ua.dataUrl.length <= 750_000 ? { dataUrl: ua.dataUrl } : {}),
                              ...(textContent ? { textContent } : {}),
                            };
                          }
                        }

                        if (!attachmentToSave && libraryItems.length > 0 && /(library|библиотек|отч[её]т|report|файл)/i.test(lastUserMessage)) {
                          const libMatch = findLibraryFiles(libraryItems, { query: lastUserMessage })[0];
                          if (libMatch) {
                            const textContent = (await extractLibraryTextAsync(libMatch)).slice(0, 24_000);
                            const safeB64 = libraryItemToBase64DataUrl(libMatch);
                            attachmentToSave = {
                              name: libMatch.name,
                              type: libMatch.mimeType || "text/plain",
                              ...(safeB64 && safeB64.length <= 750_000 ? { dataUrl: safeB64 } : {}),
                              ...(textContent ? { textContent } : {}),
                            };
                          }
                        }

                        const contentText = (parsedArgs.content || "").trim() || (attachmentToSave ? `Файл из Library: ${attachmentToSave.name}` : "");
                        if (!contentText) {
                          throw new Error("missing content to save");
                        }
                        const existing = await listAllMemories(authed.client, authed.id, authed.token);
                        const matchExisting = existing.find(
                          (m) => m.content.trim().toLowerCase() === contentText.toLowerCase(),
                        );
                        if (matchExisting && !attachmentToSave) {
                          followupMessages.push({
                            role: "tool",
                            tool_call_id: tc.id,
                            content: JSON.stringify({
                              ok: true,
                              already_existed: true,
                              memory: { id: matchExisting.id, content: matchExisting.content, kind: matchExisting.kind },
                              message: `Эта информация уже сохранена в памяти: «${matchExisting.content}».`,
                            }),
                          });
                        } else {
                          const created = await createMemory(authed.id, authed.token, {
                            content: contentText,
                            kind: parsedArgs.kind || "other",
                            ...(attachmentToSave ? { attachment: attachmentToSave } : {}),
                          });
                          memoryMutatedInTool = true;
                          send("memory_updated", "1");
                          followupMessages.push({
                            role: "tool",
                            tool_call_id: tc.id,
                            content: JSON.stringify({
                              ok: true,
                              memory: { id: created.id, content: created.content, kind: created.kind, attachmentName: attachmentToSave?.name },
                              message: `Сохранено в долговременную память (Memory HUD): «${created.content}»${attachmentToSave ? ` с вложением «${attachmentToSave.name}»` : ""}. Кратко подтверди пользователю.`,
                            }),
                          });
                        }
                      }
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "search_and_read_memory") {
                    try {
                      const parsedArgs = JSON.parse(tc.function.arguments || "{}") as { query?: string; memory_id?: string };
                      let results: MemoryRow[] = [];
                      if (authed) {
                        const allMemories = await listAllMemories(authed.client, authed.id, authed.token);
                        if (parsedArgs.memory_id) {
                          results = allMemories.filter((m) => m.id === parsedArgs.memory_id);
                        } else if (parsedArgs.query) {
                          const q = parsedArgs.query.toLowerCase();
                          results = allMemories.filter((m) =>
                            m.content.toLowerCase().includes(q) ||
                            m.kind.toLowerCase().includes(q) ||
                            (m.attachment?.name && m.attachment.name.toLowerCase().includes(q)) ||
                            (m.attachment?.textContent && m.attachment.textContent.toLowerCase().includes(q))
                          );
                          if (results.length === 0) results = allMemories.slice(0, 10);
                        } else {
                          results = allMemories.slice(0, 10);
                        }
                      }
                      const memoryDetails = results.map((m) => ({
                        id: m.id,
                        kind: m.kind,
                        content: m.content,
                        attachment: m.attachment
                          ? {
                              name: m.attachment.name,
                              type: m.attachment.type,
                              size: m.attachment.size,
                              textContent: m.attachment.textContent || "(бинарное вложение или изображение)",
                            }
                          : null,
                      }));
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          count: memoryDetails.length,
                          memories: memoryDetails,
                          message: `Найдено записей в памяти: ${memoryDetails.length}. Используй их контекст и вложения для ответа пользователю или отправки писем.`,
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "refuse_unsupported_request") {
                    try {
                      const parsedArgs = JSON.parse(tc.function.arguments) as {
                        action?: string;
                        reason?: string;
                        alternative?: string;
                      };
                      const refusalPayload = {
                        id: tc.id,
                        action: String(parsedArgs.action || "Requested action"),
                        reason: String(parsedArgs.reason || "Outside technical capabilities"),
                        alternative: String(parsedArgs.alternative || "I can help with code, writing, or research instead"),
                      };
                      send("refusal_event", JSON.stringify(refusalPayload));
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          refused: true,
                          message: `Честный отказ зафиксирован: ты прямо признаешь, что не умеешь «${refusalPayload.action}» (причина: ${refusalPayload.reason}). Теперь скажи пользователю прямо, без виляний и без морализаторства: четко подтверди, что не умеешь это делать, и предложи альтернативу: «${refusalPayload.alternative}».`,
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else if (tc.function.name === "suggest_tab_transition") {
                    try {
                      const parsedArgs = JSON.parse(tc.function.arguments) as {
                        target_tab?: "engine" | "flow" | "library" | "saved";
                        title?: string;
                        reason?: string;
                        suggested_prompt?: string;
                      };
                      const transitionPayload = {
                        id: tc.id,
                        targetTab: parsedArgs.target_tab || "engine",
                        title: parsedArgs.title || "Open dedicated workspace",
                        reason: parsedArgs.reason || "This request requires tools from a dedicated workspace tab",
                        suggestedPrompt: parsedArgs.suggested_prompt || lastUserMessage,
                      };
                      send("tab_transition_event", JSON.stringify(transitionPayload));
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({
                          ok: true,
                          target_tab: transitionPayload.targetTab,
                          message: `Интерактивная кнопка перехода во вкладку «${transitionPayload.targetTab}» показана пользователю в чате. Теперь обязательно объясни пользователю границы возможностей текстового чата (почему нельзя полноценно собрать/запустить или выгрузить проект прямо здесь в обычном тексте) и предложи нажать на появившуюся кнопку перехода.`,
                        }),
                      });
                    } catch (e) {
                      followupMessages.push({
                        role: "tool",
                        tool_call_id: tc.id,
                        content: JSON.stringify({ ok: false, error: (e as Error).message }),
                      });
                    }
                  } else {
                    followupMessages.push({
                      role: "tool",
                      tool_call_id: tc.id,
                      content: JSON.stringify({ ok: false, error: "unknown_tool" }),
                    });
                  }

                }

                conversationMessages = followupMessages;
                try {
                  const baseNextTools = toolRound < 4 ? activeTools : [];
                  const nextTools =
                    lastGeneratedImageState && lastGeneratedImageState.sameTurn
                      ? baseNextTools.filter(
                          (t) => t.function.name !== "generate_image" && t.function.name !== "edit_image",
                        )
                      : baseNextTools;
                  currentOutcome = await runStream(conversationMessages, nextTools, true);
                  if (currentOutcome.assistantText) {
                    finalAssistantText = currentOutcome.assistantText;
                  } else if (!finalAssistantText && lastTranslatedFileText) {
                    finalAssistantText = lastTranslatedFileText;
                    send("delta", JSON.stringify(finalAssistantText));
                  }
                } catch (secondErr) {
                  console.warn("Followup tool streaming non-fatal fallback:", secondErr);
                  if (!finalAssistantText && !lastTranslatedFileText && !lastGeneratedImageDataUrl && !streamAbort.signal.aborted) {
                    try {
                      finalAssistantText = await streamFallbackToClient(
                        toPlainRecoveryMessages(conversationMessages),
                        send,
                        parsed.model,
                        useFreeModels,
                        streamAbort.signal,
                      );
                    } catch (recoverErr) {
                      console.warn("Tool followup recovery failed:", recoverErr);
                    }
                  }
                  if (!finalAssistantText && lastTranslatedFileText) {
                    finalAssistantText = lastTranslatedFileText;
                    send("delta", JSON.stringify(finalAssistantText));
                  } else if (!finalAssistantText && lastGeneratedImageDataUrl) {
                    finalAssistantText = "Image created.";
                    send("delta", JSON.stringify(finalAssistantText));
                  }
                  break;
                }
              }

              let imageDispatchedInTool = Boolean(
                lastGeneratedImageState && lastGeneratedImageState.sameTurn,
              );
              const explicitImageIntent =
                !isEngineRequest &&
                !imageDispatchedInTool &&
                !wantsWebImage &&
                (wantsImageEdit ||
                  /(нарисуй|сгенерируй|нарисовать|сгенерировать|сфоткай|создай.{0,28}(картин|изображ|фото|фотк|арт|открыт|лого|аватар|постер|обложк|иллюстр|баннер|рисун)|сделай.{0,24}(картин|изображ|фото|фотк|арт|открыт|лого|аватар|постер|обложк|иллюстр)|скинь.{0,18}(фото|фотк|картин|арт)|пришли.{0,18}(фото|фотк|картин|арт)|отправь.{0,18}(фото|фотк|картин|арт)|draw\b|generate.{0,20}(image|pic|photo|art|logo)|create.{0,20}(image|picture|photo|art|logo|poster|illustration))/i.test(
                    lastUserMessage,
                  ));

              if (explicitImageIntent && lastUserMessage) {
                if (!isProUser && freeImageUsed >= FREE_IMAGE_DAILY_LIMIT) {
                  send(
                    "image_limit",
                    JSON.stringify({
                      scope: "image",
                      used: FREE_IMAGE_DAILY_LIMIT,
                      limit: FREE_IMAGE_DAILY_LIMIT,
                      resetAt: freeImageResetAt,
                    }),
                  );
                } else {
                  try {
                    const fallbackPrompt =
                      lastUserMessage
                        .replace(
                          /^(пожалуйста[, ]*)?(нарисуй|сгенерируй|создай|сделай|скинь|пришли|отправь|покажи|отредактируй|измени|draw|generate|create)\s+(мне\s+)?(пожалуйста\s+)?(картинку|изображение|фотографию|фото|фотку|арт|иллюстрацию|рисунок|image|photo|picture)?\s*/i,
                          "",
                        )
                        .trim() || lastUserMessage.trim();
                    const imageTitle = fallbackPrompt.slice(0, 64) || "Generated image";
                    send("image_start", JSON.stringify({ title: imageTitle, prompt: fallbackPrompt }));

                    const sourceImages = collectLatestSourceImages(
                      parsed.userAttachments,
                      cleanMessages,
                      lastGeneratedImageState,
                    );
                    const generated = await generateImageWithOpenRouter({
                      prompt: fallbackPrompt,
                      tier: isProUser ? "pro" : "free",
                      referenceImages: isProUser ? sourceImages : [],
                      mode: isProUser && sourceImages.length > 0 && wantsImageEdit ? "edit" : "generate",
                      signal: streamAbort.signal,
                    });
                    lastGeneratedImageDataUrl = generated.dataUrl;
                    const imageObj: GeneratedImage = {
                      id: `img_auto_${Date.now().toString(36)}`,
                      title: imageTitle,
                      prompt: fallbackPrompt,
                      dataUrl: generated.dataUrl,
                    };
                    send("image", JSON.stringify(imageObj));
                    if (/не могу|не умею|cannot|can't|недоступн/i.test(finalAssistantText)) {
                      const correction = `\n\n✅ Изображение «${imageTitle}» сгенерировано.`;
                      finalAssistantText += correction;
                      send("delta", JSON.stringify(correction));
                    }
                  } catch (autoImgErr) {
                    if (!streamAbort.signal.aborted && (autoImgErr as Error)?.name !== "AbortError") {
                      send(
                        "image_error",
                        JSON.stringify({
                          message: sanitizeErrorForUser(
                            (autoImgErr as Error)?.message,
                            "IGseek image generation failed.",
                          ),
                        }),
                      );
                    }
                  }
                }
              }

              if (!notificationDispatchedInTool && wantsNotification && lastUserMessage) {
                const rawMsg = lastUserMessage.trim();
                let parsedDelaySec: number | undefined;
                const numDelayMatch = rawMsg.match(
                  /(?:через|in|after)\s+(\d+(?:[.,]\d+)?)\s*(секунд[уы]?|сек\b|минут[уы]?|мин\b|час(?:а|ов)?\b|дн(?:я|ей)\b|день|sec(?:ond)?s?\b|min(?:ute)?s?\b|hr?s?\b|hours?\b|days?\b)/i,
                );
                if (numDelayMatch) {
                  const val = parseFloat(numDelayMatch[1].replace(",", "."));
                  const unit = numDelayMatch[2].toLowerCase();
                  if (Number.isFinite(val) && val > 0) {
                    const mult =
                      /^(сек|sec)/.test(unit)
                        ? 1
                        : /^(мин|min)/.test(unit)
                          ? 60
                          : /^(час|hr|hour)/.test(unit)
                            ? 3600
                            : 86400;
                    parsedDelaySec = Math.max(1, Math.min(86400 * 14, Math.round(val * mult)));
                  }
                } else if (/через\s+(минуту|минутку)\b/i.test(rawMsg) || /\bin\s+a\s+minute\b/i.test(rawMsg)) {
                  parsedDelaySec = 60;
                } else if (/через\s+полчаса\b/i.test(rawMsg) || /\bin\s+half\s+an\s+hour\b/i.test(rawMsg)) {
                  parsedDelaySec = 1800;
                } else if (/через\s+час\b/i.test(rawMsg) || /\bin\s+an\s+hour\b/i.test(rawMsg)) {
                  parsedDelaySec = 3600;
                }

                const isExplicitPushOrTimer =
                  parsedDelaySec !== undefined ||
                  /(отправ.{0,24}(пуш|push|уведомл)|пришли.{0,24}(пуш|push|уведомл)|сделай.{0,20}(пуш|push|уведомл)|тестов.{0,16}(пуш|push|уведомл)|провер.{0,16}(пуш|push|уведомл)|пуш[- ]?уведомл|напомни|поставь\s+(таймер|напоминан|будильник)|send.{0,20}(push|notification)|remind\s+me)/i.test(
                    rawMsg,
                  );

                if (isExplicitPushOrTimer) {
                  const cleanedBody =
                    rawMsg
                      .replace(
                        /^(пожалуйста[, ]*)?(отправь|пришли|сделай|создай|поставь|напомни|проверь|тест|send|schedule|set)\s+(мне\s+)?(тестовый\s+|тестовое\s+)?(пуш[- ]?уведомление|пуш|push[- ]?notification|push|уведомление|напоминание|таймер)?\s*(через\s+\d+\s*[а-яa-z]+|через\s+(минуту|полчаса|час)|in\s+\d+\s*[a-z]+)?\s*(что|о том что|про то что|с текстом|saying|to|about|:)?\s*/i,
                        "",
                      )
                      .trim() ||
                    "Тестовое push-уведомление от IGseek";

                  const autoPayload = {
                    id: `notif_auto_${Date.now().toString(36)}`,
                    title: parsedDelaySec ? "IGseek Напоминание" : "IGseek AI",
                    body: cleanedBody.slice(0, 220),
                    source: "general" as const,
                    ...(parsedDelaySec ? { delaySeconds: parsedDelaySec } : {}),
                    createdAt: new Date().toISOString(),
                  };
                  send("notification_event", JSON.stringify(autoPayload));
                  notificationDispatchedInTool = true;
                  if (/не могу|не умею|cannot|can't|недоступн/i.test(finalAssistantText)) {
                    const correction = parsedDelaySec
                      ? `\n\n✅ Напоминание запланировано через ${parsedDelaySec} сек.`
                      : `\n\n✅ Push-уведомление отправлено на устройство.`;
                    finalAssistantText += correction;
                    send("delta", JSON.stringify(correction));
                  }
                }
              }

              send("done", "1");
              safeClose();
              if (authed && lastUserMessage && !memoryMutatedInTool) {
                void analyzeAndUpdateMemory(
                  authed.client,
                  authed.id,
                  lastUserMessage,
                  finalAssistantText,
                  authed.token,
                  { useFreeModel: useFreeModels },
                ).catch((e) => console.error("memory analyze error", e));
              }
            } catch (err) {
              if (streamClosed || streamAbort.signal.aborted || (err as Error)?.name === "AbortError") {
                safeClose();
                return;
              }
              console.error("stream error", err);
              if (!lastGeneratedImageDataUrl && !finalAssistantText) {
                // Last resort: answer without tools through the plain fallback
                // chain (KeyVault24 → direct DeepSeek → Groq) before showing an error.
                try {
                  const recovered = await streamFallbackToClient(
                    toPlainRecoveryMessages(baseMessages),
                    send,
                    parsed.model,
                    useFreeModels,
                    streamAbort.signal,
                  );
                  if (recovered.trim()) {
                    send("done", "1");
                    safeClose();
                    return;
                  }
                } catch (recoverErr) {
                  console.warn("Plain recovery failed:", recoverErr);
                }
                const errDetail = sanitizeErrorForUser(
                  err instanceof Error ? err.message : "",
                  "IGseek AI request failed. Please try again.",
                );
                send("error", JSON.stringify(errDetail));
              } else {
                send("done", "1");
              }
              safeClose();
            }
          },
        });

        return new Response(stream, {
          status: 200,
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            "x-accel-buffering": "no",
          },
        });
}

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }: any) => handleChatPost(request),
    },
  },
} as any);
