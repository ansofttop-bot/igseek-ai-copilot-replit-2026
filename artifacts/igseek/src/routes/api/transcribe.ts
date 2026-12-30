import { requireDirectTool } from "../../lib/direct-tool-access";
import { isGeminiConfigured, transcribeAudioWithGemini } from "../../lib/gemini-server";
import { sanitizeErrorForUser } from "../../lib/error-sanitizer";
import { getUserFromToken } from "../../lib/memory-server";

const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

function getGroqApiKey(): string {
  return (process.env.GROQ_API_KEY || "").trim();
}

const MAX_AUDIO_BASE64_LEN = 12 * 1024 * 1024; // ~9 MB raw audio

const ALLOWED_AUDIO_MIME_PREFIXES = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/aac",
  "audio/flac",
];

function normalizeAudioMimeType(raw?: string): { mimeType: string; ext: string } {
  const cleaned = String(raw || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (ALLOWED_AUDIO_MIME_PREFIXES.includes(cleaned)) {
    const mimeType = cleaned === "audio/x-wav" ? "audio/wav" : cleaned;
    const extMap: Record<string, string> = {
      "audio/webm": "webm",
      "audio/ogg": "ogg",
      "audio/mp4": "m4a",
      "audio/mpeg": "mp3",
      "audio/mp3": "mp3",
      "audio/wav": "wav",
      "audio/aac": "m4a",
      "audio/flac": "flac",
    };
    return { mimeType, ext: extMap[mimeType] || "webm" };
  }
  return { mimeType: "audio/webm", ext: "webm" };
}

const DEFAULT_GROQ_TRANSCRIBE_MODELS = ["whisper-large-v3-turbo", "whisper-large-v3"];
const TRANSCRIBE_WINDOW_MS = 5 * 60_000;
const TRANSCRIBE_MAX_REQ_PER_WINDOW = 40;
const transcribeRateBuckets = new Map<string, number[]>();

function isTranscribeRateLimited(actorKey: string): boolean {
  const now = Date.now();
  const recent = (transcribeRateBuckets.get(actorKey) || []).filter((ts) => now - ts < TRANSCRIBE_WINDOW_MS);
  if (recent.length >= TRANSCRIBE_MAX_REQ_PER_WINDOW) {
    transcribeRateBuckets.set(actorKey, recent);
    return true;
  }
  recent.push(now);
  transcribeRateBuckets.set(actorKey, recent);
  return false;
}

export async function handleTranscribePost(req: Request): Promise<Response> {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
    const authed = token ? await getUserFromToken(token).catch(() => null) : null;
    if (!authed || !authed.isJwt) {
      return Response.json({ error: "Authentication required" }, { status: 401 });
    }

    const {denied} = await requireDirectTool(req, "voice", authed);
    if (denied) return denied;

    if (isTranscribeRateLimited(`uid:${authed.id}`)) {
      return Response.json(
        { error: "Слишком много запросов распознавания речи. Повторите через пару минут." },
        { status: 429 },
      );
    }

    const groqKey = getGroqApiKey();
    const geminiReady = isGeminiConfigured();
    if (!groqKey && !geminiReady) {
      return Response.json(
        {
          error:
            "Серверное распознавание речи недоступно: не настроены GROQ_API_KEY или GEMINI_API_KEY. В браузере Chrome/Edge работает встроенный Web Speech API.",
        },
        { status: 503 },
      );
    }

    const contentType = (req.headers.get("content-type") || "").toLowerCase();
    let audioBytes: Buffer;
    let rawMimeType: string | undefined;
    let rawLang: string | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData().catch(() => null);
      const fileEntry = formData?.get("audio") ?? formData?.get("file");
      if (!fileEntry || typeof fileEntry === "string") {
        return Response.json({ error: "Missing audio file in multipart form" }, { status: 400 });
      }
      const arrBuf = await fileEntry.arrayBuffer();
      if (arrBuf.byteLength === 0) {
        return Response.json({ error: "Empty audio file" }, { status: 400 });
      }
      if (arrBuf.byteLength > Math.floor((MAX_AUDIO_BASE64_LEN * 3) / 4)) {
        return Response.json({ error: "Audio recording is too large" }, { status: 413 });
      }
      audioBytes = Buffer.from(arrBuf);
      rawMimeType = fileEntry.type || (typeof formData?.get("mimeType") === "string" ? String(formData.get("mimeType")) : undefined);
      const langField = formData?.get("lang") ?? formData?.get("language");
      rawLang = typeof langField === "string" ? langField : undefined;
    } else {
      const body = (await req.json().catch(() => null)) as {
        audioBase64?: string;
        mimeType?: string;
        lang?: string;
      } | null;

      const rawBase64 = typeof body?.audioBase64 === "string" ? body.audioBase64.trim() : "";
      if (!rawBase64) {
        return Response.json({ error: "Missing audio payload" }, { status: 400 });
      }
      if (rawBase64.length > MAX_AUDIO_BASE64_LEN) {
        return Response.json({ error: "Audio recording is too large" }, { status: 413 });
      }
      const base64Data = rawBase64.includes(",") ? rawBase64.split(",").pop()!.trim() : rawBase64;
      audioBytes = Buffer.from(base64Data, "base64");
      rawMimeType = body?.mimeType;
      rawLang = body?.lang;
    }

    const { mimeType, ext } = normalizeAudioMimeType(rawMimeType);
    const langHint = typeof rawLang === "string" ? rawLang.trim().split("-")[0].slice(0, 8) : "";

    let lastErr: Error | null = null;

    if (groqKey) {
      const configuredModel = (process.env.GROQ_TRANSCRIBE_MODEL || "").trim();
      const candidateModels = configuredModel
        ? [configuredModel, ...DEFAULT_GROQ_TRANSCRIBE_MODELS.filter((m) => m !== configuredModel)]
        : DEFAULT_GROQ_TRANSCRIBE_MODELS;

      for (const model of candidateModels) {
        try {
          const form = new FormData();
          const blob = new Blob([audioBytes], { type: mimeType });
          form.append("file", blob, `voice.${ext}`);
          form.append("model", model);
          form.append("response_format", "json");
          if (langHint && /^[a-z]{2}$/i.test(langHint)) {
            form.append("language", langHint.toLowerCase());
          }

          const res = await fetch(`${GROQ_BASE_URL}/audio/transcriptions`, {
            method: "POST",
            headers: {
              authorization: `Bearer ${groqKey}`,
            },
            body: form,
            signal: AbortSignal.timeout(25_000),
          });

          if (!res.ok) {
            const errText = await res.text().catch(() => "");
            throw new Error(sanitizeErrorForUser(errText, `Groq STT HTTP ${res.status}`));
          }

          const data = (await res.json()) as { text?: string };
          const text = (data?.text ?? "").trim();
          return Response.json({ text, provider: "groq" });
        } catch (err: any) {
          lastErr = err instanceof Error ? err : new Error(String(err));
        }
      }
    }

    if (geminiReady) {
      try {
        const text = await transcribeAudioWithGemini({
          audioBytes,
          mimeType,
          langHint: /^[a-z]{2}$/i.test(langHint) ? langHint.toLowerCase() : undefined,
        });
        return Response.json({ text, provider: "gemini" });
      } catch (err: any) {
        lastErr = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw lastErr || new Error("IGseek voice transcription failed");
  } catch (err: any) {
    console.error("API /api/transcribe error:", err);
    const msg = sanitizeErrorForUser(err?.message, "IGseek voice transcription failed");
    return Response.json({ error: msg }, { status: 500 });
  }
}
