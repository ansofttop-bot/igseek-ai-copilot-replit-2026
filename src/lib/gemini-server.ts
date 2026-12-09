import { GoogleGenAI, ThinkingLevel } from "@google/genai";

export const GEMINI_TEXT_MODEL = "gemini-4-hydrogen";
export const GEMINI_TRANSCRIBE_MODEL = "gemini-3.5-transcribe";
export const GEMINI_TTS_MODEL = "gemini-3.8-flash-lite-tts";

export function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || "").trim();
}

export function isGeminiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

function createGeminiClient(apiVersion?: "v1beta"): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function toGeminiContents(messages: Array<Record<string, unknown>>): {
  systemInstruction?: string;
  contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }>;
} {
  const systemParts: string[] = [];
  const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];

  for (const msg of messages) {
    const role = String(msg.role || "user").toLowerCase();
    if (role === "system") {
      if (typeof msg.content === "string" && msg.content.trim()) {
        systemParts.push(msg.content.trim());
      }
      continue;
    }

    const parts: Array<Record<string, unknown>> = [];
    if (typeof msg.content === "string") {
      if (msg.content) parts.push({ text: msg.content });
    } else if (Array.isArray(msg.content)) {
      for (const item of msg.content as Array<Record<string, unknown>>) {
        if (item?.type === "text" && typeof item.text === "string" && item.text) {
          parts.push({ text: item.text });
        } else if (item?.type === "image_url") {
          const url = String((item.image_url as { url?: string } | undefined)?.url || "");
          const dataMatch = url.match(/^data:(image\/[a-z0-9+.-]+);base64,(.+)$/i);
          if (dataMatch) {
            parts.push({
              inlineData: {
                mimeType: dataMatch[1],
                data: dataMatch[2],
              },
            });
          }
        }
      }
    }

    if (msg.tool_calls && Array.isArray(msg.tool_calls) && parts.length === 0) {
      parts.push({ text: JSON.stringify(msg.tool_calls) });
    }
    if (role === "tool") {
      const toolLabel = typeof msg.name === "string" ? msg.name : "tool";
      parts.unshift({ text: `[Tool Result (${toolLabel})]: ` });
    }

    if (parts.length === 0) continue;

    const mappedRole: "user" | "model" = role === "assistant" ? "model" : "user";
    const last = contents[contents.length - 1];
    if (last && last.role === mappedRole) {
      last.parts.push(...parts);
    } else {
      contents.push({ role: mappedRole, parts });
    }
  }

  if (contents.length === 0) {
    contents.push({ role: "user", parts: [{ text: "Hello" }] });
  }

  return {
    systemInstruction: systemParts.length > 0 ? systemParts.join("\n\n") : undefined,
    contents,
  };
}

/**
 * Generates an OpenAI-compatible SSE Response backed by Gemini so existing
 * stream consumers (Chat, Engine, Wave) work identically without duplicating parsers.
 */
export async function callGeminiChatStream(params: {
  messages: Array<Record<string, unknown>>;
  reasoning?: boolean;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}): Promise<{ response: Response; modelUsed: string }> {
  const ai = createGeminiClient();
  const { systemInstruction, contents } = toGeminiContents(params.messages);

  const models = [GEMINI_TEXT_MODEL, "gemini-3.1-flash-lite", "gemini-2.5-flash"];
  let lastErr: any = null;
  let iterator: any = null;
  let usedModel = GEMINI_TEXT_MODEL;

  for (const m of models) {
    try {
      iterator = await ai.models.generateContentStream({
        model: m,
        contents: contents as any,
        config: {
          ...(systemInstruction ? { systemInstruction } : {}),
          thinkingConfig: {
            thinkingLevel: params.reasoning ? ThinkingLevel.HIGH : ThinkingLevel.LOW,
          },
          abortSignal: params.signal,
        },
      });
      usedModel = m;
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!iterator) {
    throw lastErr || new Error("All Gemini models failed");
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of iterator) {
          if (params.signal?.aborted) break;
          const text = chunk?.text;
          if (text) {
            const payload = JSON.stringify({
              choices: [{ delta: { content: text } }],
            });
            controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      } catch (err) {
        controller.error(err);
        return;
      }
      controller.close();
    },
  });

  return {
    response: new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream; charset=utf-8" },
    }),
    modelUsed: usedModel,
  };
}

export async function callGeminiTextCompletion(params: {
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  timeoutMs?: number;
}): Promise<string | null> {
  if (!isGeminiConfigured()) return null;
  const ai = createGeminiClient();
  const { systemInstruction, contents } = toGeminiContents(params.messages);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 14_000);
  try {
    const response = await ai.models.generateContent({
      model: GEMINI_TEXT_MODEL,
      contents: contents as any,
      config: {
        ...(systemInstruction ? { systemInstruction } : {}),
        ...(params.jsonMode ? { responseMimeType: "application/json" } : {}),
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        abortSignal: controller.signal,
      },
    });
    const text = (response.text || "").trim();
    return text || null;
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeAudioWithGemini(params: {
  audioBytes: Buffer;
  mimeType: string;
  langHint?: string;
}): Promise<string> {
  const ai = createGeminiClient();
  const instruction = params.langHint
    ? `Transcribe the speech accurately verbatim (language hint: ${params.langHint}). Output ONLY the transcript text.`
    : "Transcribe the speech accurately verbatim. Output ONLY the transcript text.";

  const response = await ai.models.generateContent({
    model: GEMINI_TRANSCRIBE_MODEL,
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.audioBytes.toString("base64"),
            },
          },
          { text: instruction },
        ],
      },
    ],
  });
  return (response.text || "").trim();
}

export async function synthesizeWaveSpeechWithGemini(params: {
  text: string;
  voiceName?: string;
  timeoutMs?: number;
}): Promise<{ audioBase64: string; mimeType: string; sampleRate: number }> {
  const ai = createGeminiClient("v1beta");
  const cleanText = String(params.text || "").trim().slice(0, 2000);
  if (!cleanText) {
    throw new Error("Empty TTS text.");
  }

  // Keep this call fast and bounded: Wave's live-call UX depends on quickly
  // falling back to the browser's built-in speechSynthesis when the server TTS
  // model/key is unavailable or slow, instead of hanging the call.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 8_000);
  let response;
  try {
    response = await ai.models.generateContent({
      model: GEMINI_TTS_MODEL,
      contents: cleanText,
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: params.voiceName || "Kore",
            },
          },
        },
        abortSignal: controller.signal,
      },
    });
  } finally {
    clearTimeout(timer);
  }

  const parts = response.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p: any) => p?.inlineData?.data);
  if (!audioPart?.inlineData?.data) {
    throw new Error("TTS response contained no audio payload.");
  }

  return {
    audioBase64: audioPart.inlineData.data,
    mimeType: audioPart.inlineData.mimeType || "audio/pcm;rate=24000",
    sampleRate: 24000,
  };
}
