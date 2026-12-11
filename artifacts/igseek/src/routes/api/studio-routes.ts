import { handleChatPost } from "./chat";
import { getAiRouterHealthSummary } from "../../lib/ai-router";
import { sanitizeErrorForUser } from "../../lib/error-sanitizer";
import { isGeminiConfigured, synthesizeWaveSpeechWithGemini } from "../../lib/gemini-server";
import {
  CURATED_LOCAL_MODELS,
  getLocalModelManager,
  inspectHuggingFaceRepo,
  searchHuggingFaceModels,
} from "../../lib/local-models";
import { getUserFromToken } from "../../lib/memory-server";
import {
  createApimiraVideoJob,
  generateCodeVideoSpec,
  getVideoCapabilities,
  handleChatVideoStream,
  parseChatVideoRequest,
  pollApimiraVideoJob,
  renderCodeVideoStudioHtml,
  renderVideoWatchHtml,
} from "../../lib/video-service";

function extractBearerToken(request: Request): string {
  const h = request.headers.get("authorization") || "";
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : "";
}

export async function handleChatWithVideoOrTextPost(request: Request): Promise<Response> {
  const rawBody = await request.text();
  let parsedBody: any = null;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {}

  const videoReq = parseChatVideoRequest(parsedBody);
  if (videoReq) {
    const token = extractBearerToken(request);
    const authed = token ? await getUserFromToken(token).catch(() => null) : null;
    const url = new URL(request.url);
    return handleChatVideoStream(videoReq, url.origin, authed?.id || null, request.signal);
  }

  return handleChatPost(
    new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body: rawBody,
      signal: request.signal,
    }),
  );
}

export async function handleWaveTtsPost(request: Request): Promise<Response> {
  if (request.method.toUpperCase() !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  const body = (await request.json().catch(() => null)) as { text?: string; voiceName?: string } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  const voiceName = typeof body?.voiceName === "string" ? body.voiceName : "Kore";
  if (!text) {
    return Response.json({ error: "Missing text" }, { status: 400 });
  }
  if (!isGeminiConfigured()) {
    return Response.json(
      {
        error: "Server Gemini TTS unavailable (GEMINI_API_KEY not set); use browser speechSynthesis fallback.",
        fallback: "browser-speech-synthesis",
      },
      { status: 503 },
    );
  }
  try {
    const result = await synthesizeWaveSpeechWithGemini({ text, voiceName });
    // Gemini returns raw 16-bit PCM, not a browser-playable audio file.
    // Wrap it in a WAV container before returning it to HTMLAudioElement.
    const pcm = Buffer.from(result.audioBase64, "base64");
    const sampleRate = Number(result.sampleRate) > 0 ? Number(result.sampleRate) : 24_000;
    const channels = 1;
    const bitsPerSample = 16;
    const blockAlign = channels * bitsPerSample / 8;
    const byteRate = sampleRate * blockAlign;
    const wavHeader = Buffer.alloc(44);
    wavHeader.write("RIFF", 0);
    wavHeader.writeUInt32LE(36 + pcm.length, 4);
    wavHeader.write("WAVE", 8);
    wavHeader.write("fmt ", 12);
    wavHeader.writeUInt32LE(16, 16);
    wavHeader.writeUInt16LE(1, 20);
    wavHeader.writeUInt16LE(channels, 22);
    wavHeader.writeUInt32LE(sampleRate, 24);
    wavHeader.writeUInt32LE(byteRate, 28);
    wavHeader.writeUInt16LE(blockAlign, 32);
    wavHeader.writeUInt16LE(bitsPerSample, 34);
    wavHeader.write("data", 36);
    wavHeader.writeUInt32LE(pcm.length, 40);
    return new Response(Buffer.concat([wavHeader, pcm]), {
      status: 200,
      headers: {
        "content-type": "audio/wav",
        "content-length": String(44 + pcm.length),
        "cache-control": "no-store",
      },
    });
  } catch (err: any) {
    return Response.json(
      { error: sanitizeErrorForUser(err?.message, "Wave TTS synthesis failed.") },
      { status: 500 },
    );
  }
}

export async function handleVideoRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const pathname = url.pathname.replace(/\/+$/, "");

  if (pathname.endsWith("/capabilities") && method === "GET") {
    return Response.json(getVideoCapabilities());
  }

  if (pathname.endsWith("/code-studio") && method === "POST") {
    try {
      const body = (await request.json().catch(() => null)) as {
        prompt?: string;
        seconds?: number;
        durationSec?: number;
        spec?: any;
      } | null;
      let spec: any;
      if (body?.spec && typeof body.spec === "object" && Array.isArray(body.spec.scenes) && body.spec.scenes.length > 0) {
        spec = body.spec;
      } else {
        const prompt = String(body?.prompt || "").trim() || "IGseek Motion Promo";
        const seconds = Number(body?.seconds ?? body?.durationSec ?? 10);
        spec = await generateCodeVideoSpec(prompt, seconds);
      }
      const encoded = Buffer.from(JSON.stringify(spec), "utf8").toString("base64url");
      return Response.json({
        spec,
        studioUrl: `/api/video/studio?spec=${encodeURIComponent(encoded)}`,
      });
    } catch (err: any) {
      return Response.json(
        { error: sanitizeErrorForUser(err?.message, "Failed to build code video spec.") },
        { status: 500 },
      );
    }
  }

  if (pathname.endsWith("/studio") && method === "GET") {
    const spec = url.searchParams.get("spec") || undefined;
    return new Response(renderCodeVideoStudioHtml(spec), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (pathname.endsWith("/generate") && method === "POST") {
    try {
      const body = (await request.json().catch(() => null)) as {
        prompt?: string;
        model?: string;
        seconds?: number;
        duration?: number;
      } | null;
      const prompt = String(body?.prompt || "").trim();
      const model = typeof body?.model === "string" ? body.model : undefined;
      const seconds = Number(body?.seconds ?? body?.duration ?? 5);
      const created = await createApimiraVideoJob({ prompt, model, seconds });
      return Response.json({
        ...created,
        jobId: created.id,
        watchUrl: `/api/video/watch?id=${encodeURIComponent(created.id)}`,
      });
    } catch (err: any) {
      const msg = String(err?.message || "Failed to generate video.");
      const status = msg.includes("не настроен") ? 503 : 400;
      return Response.json({ error: msg }, { status });
    }
  }

  if (pathname.endsWith("/status") && method === "GET") {
    const id = (url.searchParams.get("id") || url.searchParams.get("jobId") || "").trim();
    if (!id) {
      return Response.json({ error: "Missing id query parameter" }, { status: 400 });
    }
    try {
      const st = await pollApimiraVideoJob(id);
      return Response.json(st);
    } catch (err: any) {
      const msg = String(err?.message || "Failed to poll video status.");
      return Response.json({ error: msg }, { status: msg.includes("не настроен") ? 503 : 500 });
    }
  }

  if (pathname.endsWith("/watch") && method === "GET") {
    const id = (url.searchParams.get("id") || "").trim();
    if (!id) {
      return new Response("Missing video id", { status: 400 });
    }
    return new Response(renderVideoWatchHtml(id), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  return Response.json({ error: "Not found" }, { status: 404 });
}

export async function handleLocalModelsRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const pathname = url.pathname.replace(/\/+$/, "");
  const manager = getLocalModelManager();

  if (pathname.endsWith("/catalog") && method === "GET") {
    return Response.json({
      models: CURATED_LOCAL_MODELS,
      modelsDir: manager.getModelsDir(),
      storageMode: manager.getStorageMode(),
    });
  }

  if (pathname.endsWith("/search-hf") && method === "GET") {
    try {
      const query = String(url.searchParams.get("q") || "").trim();
      const hfToken = (request.headers.get("x-hf-token") || "").trim() || undefined;
      const results = await searchHuggingFaceModels(query, hfToken);
      return Response.json({ results });
    } catch (err: any) {
      return Response.json(
        { error: err?.message || "Не удалось найти модели Hugging Face." },
        { status: 400 },
      );
    }
  }

  if (pathname.endsWith("/inspect-hf")) {
    try {
      const body = method === "POST" ? ((await request.json().catch(() => null)) as any) : null;
      const repoId = String(body?.repoId || url.searchParams.get("repo") || "").trim();
      const hfToken =
        typeof body?.hfToken === "string"
          ? body.hfToken.trim()
          : (request.headers.get("x-hf-token") || "").trim() || undefined;
      const result = await inspectHuggingFaceRepo(repoId, hfToken);
      return Response.json(result);
    } catch (err: any) {
      return Response.json(
        { error: err?.message || "Не удалось получить список файлов Hugging Face." },
        { status: 400 },
      );
    }
  }

  if (pathname.endsWith("/downloads") && method === "GET") {
    const files = await manager.listStoredFiles();
    return Response.json({
      modelsDir: manager.getModelsDir(),
      storageMode: manager.getStorageMode(),
      jobs: manager.getJobs(),
      files,
    });
  }

  if (pathname.endsWith("/start") && method === "POST") {
    try {
      const body = (await request.json().catch(() => null)) as any;
      const job = await manager.startOrResumeDownload({
        modelId: body?.modelId,
        repoId: body?.repoId,
        filename: String(body?.filename || ""),
        downloadUrl: String(body?.downloadUrl || ""),
        source: body?.source,
        license: body?.license,
        quantization: body?.quantization,
        minRamGb: body?.minRamGb,
        minVramGb: body?.minVramGb,
        expectedSha256: body?.expectedSha256,
        totalBytes: body?.totalBytes,
        hfToken: typeof body?.hfToken === "string" ? body.hfToken.trim() : undefined,
      });
      return Response.json({ job });
    } catch (err: any) {
      return Response.json(
        { error: err?.message || "Не удалось запустить загрузку модели." },
        { status: 400 },
      );
    }
  }

  if (pathname.endsWith("/progress") && method === "GET") {
    const id = (url.searchParams.get("id") || "").trim();
    if (id) {
      const job = manager.getJob(id);
      if (!job) return Response.json({ error: "Download job not found" }, { status: 404 });
      return Response.json({ job });
    }
    return Response.json({ jobs: manager.getJobs() });
  }

  if (pathname.endsWith("/cancel") && method === "POST") {
    const body = (await request.json().catch(() => null)) as any;
    const jobId = String(body?.jobId || "").trim();
    const deletePartial = Boolean(body?.deletePartial);
    const job = await manager.cancelDownload(jobId, deletePartial);
    if (!job) return Response.json({ error: "Задача загрузки не найдена." }, { status: 404 });
    return Response.json({ job });
  }

  if (pathname.endsWith("/verify") && method === "POST") {
    try {
      const body = (await request.json().catch(() => null)) as any;
      const filename = String(body?.filename || "").trim();
      const expectedSha256 = typeof body?.expectedSha256 === "string" ? body.expectedSha256 : null;
      const verification = await manager.verifyStoredFile(filename, expectedSha256);
      return Response.json(verification);
    } catch (err: any) {
      return Response.json({ error: err?.message || "Ошибка проверки SHA-256." }, { status: 400 });
    }
  }

  if (pathname.endsWith("/file") && method === "DELETE") {
    const body = (await request.json().catch(() => null)) as any;
    const filename = String(body?.filename || url.searchParams.get("filename") || "").trim();
    if (!filename) return Response.json({ error: "Missing filename" }, { status: 400 });
    const ok = await manager.deleteStoredFile(filename);
    return Response.json({ ok });
  }

  return Response.json({ error: "Not found" }, { status: 404 });
}

export function handleExtendedHealthSummary() {
  return {
    ok: true,
    timestamp: new Date().toISOString(),
    ai: getAiRouterHealthSummary(),
    video: getVideoCapabilities(),
    wave: {
      browserSttSupported: true,
      serverSttConfigured: Boolean(process.env.GROQ_API_KEY?.trim() || isGeminiConfigured()),
      geminiTtsConfigured: isGeminiConfigured(),
    },
    localModelsDir: getLocalModelManager().getModelsDir(),
  };
}
