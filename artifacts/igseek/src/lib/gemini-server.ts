export const GEMINI_TRANSCRIBE_MODEL = (process.env.GEMINI_TRANSCRIBE_MODEL || "gemini-2.5-flash").trim();
export const GEMINI_TTS_MODEL = (process.env.GEMINI_TTS_MODEL || "gemini-2.5-flash-preview-tts").trim();

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || "").trim();
}

export function isGeminiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

export async function transcribeAudioWithGemini(params: {
  audioBytes: Buffer;
  mimeType: string;
  langHint?: string;
}): Promise<string> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");
  const instruction = params.langHint
    ? `Transcribe verbatim in the original language and script (language hint: ${params.langHint}). Do not translate or transliterate. Use Cyrillic for Russian. Output only the transcript.`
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
