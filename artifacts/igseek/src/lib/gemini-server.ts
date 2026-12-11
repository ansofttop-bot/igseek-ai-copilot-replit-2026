export const GEMINI_TEXT_MODEL = (process.env.GEMINI_TEXT_MODEL || "gemini-2.5-flash").trim();
export const GEMINI_TRANSCRIBE_MODEL = (process.env.GEMINI_TRANSCRIBE_MODEL || "gemini-2.5-flash").trim();
export const GEMINI_TTS_MODEL = (process.env.GEMINI_TTS_MODEL || "gemini-2.5-flash-preview-tts").trim();

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || "").trim();
}

export function isGeminiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

function toGeminiContents(messages: Array<Record<string, unknown>>): {
  systemInstruction?: { parts: Array<{ text: string }> };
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
    ...(systemParts.length > 0 ? { systemInstruction: { parts: [{ text: systemParts.join("\n\n") }] } } : {}),
    contents,
  };
}

export async function callGeminiChatStream(params: {
  messages: Array<Record<string, unknown>>;
  reasoning?: boolean;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}): Promise<{ response: Response; modelUsed: string }> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");

  const { systemInstruction, contents } = toGeminiContents(params.messages);
  const upstream = await fetch(`${GEMINI_API_BASE}/${GEMINI_TEXT_MODEL}:streamGenerateContent?alt=sse`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
      "user-agent": "aistudio-build",
    },
    body: JSON.stringify({
      ...(systemInstruction ? { systemInstruction } : {}),
      contents,
      generationConfig: {
        thinkingConfig: {
          thinkingLevel: params.reasoning ? "HIGH" : "LOW",
        },
      },
    }),
    signal: params.signal,
  });

  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => "");
    throw new Error(`Gemini stream HTTP ${upstream.status}: ${errText.slice(0, 200)}`);
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstream.body!.getReader();
      let buf = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr || jsonStr === "[DONE]") continue;
            try {
              const parsed = JSON.parse(jsonStr);
              const parts = parsed?.candidates?.[0]?.content?.parts || [];
              const text = parts
                .filter((p: any) => !p?.thought && typeof p?.text === "string")
                .map((p: any) => p.text)
                .join("");
              if (text) {
                const payload = JSON.stringify({ choices: [{ delta: { content: text } }] });
                controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
              }
            } catch {}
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
    modelUsed: GEMINI_TEXT_MODEL,
  };
}

export async function callGeminiTextCompletion(params: {
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  timeoutMs?: number;
}): Promise<string | null> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;

  const { systemInstruction, contents } = toGeminiContents(params.messages);
  const res = await fetch(`${GEMINI_API_BASE}/${GEMINI_TEXT_MODEL}:generateContent`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
      "user-agent": "aistudio-build",
    },
    body: JSON.stringify({
      ...(systemInstruction ? { systemInstruction } : {}),
      contents,
      generationConfig: {
        ...(params.jsonMode ? { responseMimeType: "application/json" } : {}),
        thinkingConfig: { thinkingLevel: "LOW" },
      },
    }),
    signal: AbortSignal.timeout(params.timeoutMs ?? 14_000),
  });

  if (!res.ok) {
    throw new Error(`Gemini generateContent HTTP ${res.status}`);
  }
  const data = (await res.json()) as any;
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts
    .filter((p: any) => !p?.thought && typeof p?.text === "string")
    .map((p: any) => p.text)
    .join("")
    .trim();
  return text || null;
}

export async function transcribeAudioWithGemini(params: {
  audioBytes: Buffer;
  mimeType: string;
  langHint?: string;
}): Promise<string> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");
  const instruction = params.langHint
    ? `Transcribe the speech accurately verbatim (language hint: ${params.langHint}). Output ONLY the transcript text.`
    : "Transcribe the speech accurately verbatim. Output ONLY the transcript text.";

  const res = await fetch(`${GEMINI_API_BASE}/${GEMINI_TRANSCRIBE_MODEL}:generateContent`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
      "user-agent": "aistudio-build",
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { inlineData: { mimeType: params.mimeType, data: params.audioBytes.toString("base64") } },
            { text: instruction },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!res.ok) throw new Error(`Gemini transcribe HTTP ${res.status}`);
  const data = (await res.json()) as any;
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts
    .map((p: any) => (typeof p?.text === "string" ? p.text : ""))
    .join("")
    .trim();
}

export async function synthesizeWaveSpeechWithGemini(params: {
  text: string;
  voiceName?: string;
}): Promise<{ audioBase64: string; mimeType: string; sampleRate: number }> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");
  const cleanText = String(params.text || "").trim().slice(0, 2000);
  if (!cleanText) throw new Error("Empty TTS text.");

  const res = await fetch(`${GEMINI_API_BASE}/${GEMINI_TTS_MODEL}:generateContent`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
      "user-agent": "aistudio-build",
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: cleanText }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: params.voiceName || "Kore",
            },
          },
        },
      },
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!res.ok) throw new Error(`Gemini TTS HTTP ${res.status}`);
  const data = (await res.json()) as any;
  const parts = data?.candidates?.[0]?.content?.parts || [];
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
