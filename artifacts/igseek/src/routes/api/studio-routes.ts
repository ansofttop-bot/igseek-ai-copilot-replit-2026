import { requireDirectTool } from "../../lib/direct-tool-access";
import { guardOwnerFeature } from "../../lib/owner-operations-runtime";
import { isGuidedChatBody } from "../../lib/guided-choices.js";
import { handleChatPost } from "./chat.js";
import { verifyVideoProof } from "../../lib/video-access.js";
import { z } from "zod";
import { getAiRouterHealthSummary } from "../../lib/ai-router.js";
import { sanitizeErrorForUser } from "../../lib/error-sanitizer.js";
import { isGeminiConfigured, synthesizeWaveSpeechWithGemini } from "../../lib/gemini-server.js";
import {
  CURATED_LOCAL_MODELS,
  getLocalModelManager,
  inspectHuggingFaceRepo,
  searchHuggingFaceModels,
} from "../../lib/local-models.js";
import { getUserFromToken } from "../../lib/memory-server.js";
import {
  generateCodeVideoSpec,
  getVideoCapabilities,
  handleChatVideoStream,
  parseChatVideoRequest,
  pollApimiraVideoJob,
  renderCodeVideoStudioHtml,
  renderVideoWatchHtml,
} from "../../lib/video-service.js";

function extractBearerToken(request: Request): string {
  const h = request.headers.get("authorization") || "";
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : "";
}

export async function handleChatWithVideoOrTextPost(request: Request): Promise<Response> {
  if(["guided","canon","phone-apps","origin-lab","origin14-milan","origin9-milan-preview"].includes(new URL(request.url).searchParams.get("purpose")??"")) return handleChatPost(request);
  const rawBody = await request.text();
  let parsedBody: any = null;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {}

  const isolatedAssistant = isGuidedChatBody(parsedBody) || parsedBody?.assistantSources !== undefined || parsedBody?.assistantTask !== undefined || parsedBody?.researchStage !== undefined || parsedBody?.assistantConversationAction !== undefined;
  const videoReq = isolatedAssistant ? null : parseChatVideoRequest(parsedBody);
  if (videoReq) {
    const ownerBlock=await guardOwnerFeature("video");if(ownerBlock)return ownerBlock;
    const token = extractBearerToken(request);
    const authed = token ? await getUserFromToken(token).catch(() => null) : null;
    const {denied, plan} = await requireDirectTool(request,"video",authed);
    if (denied) return denied;
    videoReq.seconds = Math.min(plan === "ultra" ? 15 : 10, videoReq.seconds);
    const url = new URL(request.url);
    return handleChatVideoStream(videoReq, url.origin, authed?.isJwt ? authed.id : null, request.signal);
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

const waveTtsCooldownByUid = new Map<string, number>();
const videoGenCooldownByUid = new Map<string, number>();

export async function handleWaveTtsPost(request: Request): Promise<Response> {
  const ownerBlock=await guardOwnerFeature("wave-tts");if(ownerBlock)return ownerBlock;
  if (request.method.toUpperCase() !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  const token = extractBearerToken(request);
  const authed = token ? await getUserFromToken(token).catch(() => null) : null;
  if (!authed || !authed.isJwt) {
    return Response.json({ error: "Authentication required for Wave TTS." }, { status: 401 });
  }
  const {denied} = await requireDirectTool(request, "voice", authed);
  if (denied) return denied;
  const lastTts = waveTtsCooldownByUid.get(authed.id) || 0;
  if (Date.now() - lastTts < 1_000) {
    return Response.json({ error: "Too many TTS requests. Please wait a moment." }, { status: 429 });
  }
  waveTtsCooldownByUid.set(authed.id, Date.now());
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
  if(method==="POST"){const ownerBlock=await guardOwnerFeature("video");if(ownerBlock)return ownerBlock;}

  if (pathname.endsWith("/capabilities") && method === "GET") {
    return Response.json(getVideoCapabilities());
  }

  if (pathname.endsWith("/code-studio") && method === "POST") {
    try {
      const token=extractBearerToken(request), user=token?await getUserFromToken(token).catch(()=>null):null;
      const {denied,plan} = await requireDirectTool(request,"video",user);
      if (denied) return denied;
      const maxSeconds = plan === "ultra" ? 15 : 10;
      const body = (await request.json().catch(() => null)) as {
        prompt?: string;
        seconds?: number;
        durationSec?: number;
        spec?: any;
      } | null;
      let spec: any;
      if (body?.spec && typeof body.spec === "object" && Array.isArray(body.spec.scenes) && body.spec.scenes.length > 0) {
        const checked=z.object({title:z.string().max(120),bpm:z.number().min(60).max(180),accent:z.string().max(20),resolution:z.string().max(30),fps:z.number().min(1).max(60),generatedBy:z.string().max(60).optional(),scenes:z.array(z.object({bg:z.string().max(20),fg:z.string().max(20),accent:z.string().max(20),duration:z.number().min(.8).max(10),headline:z.string().max(120),sub:z.string().max(300).optional(),style:z.enum(["slash","counter","strobe","shutter","float","folio"]),metric:z.string().max(40).optional()})).min(1).max(12)}).safeParse(body.spec);
        if(!checked.success)return Response.json({error:"Invalid video scene specification"},{status:400});
        // Existing shared/self-contained playback is free; only creating a new studio export is gated.
        spec = checked.data;
      } else {
        if(!user?.isJwt)return Response.json({error:"Sign in to generate video scripts with AI"},{status:401});
        const last=videoGenCooldownByUid.get(user.id)||0;if(Date.now()-last<10000)return Response.json({error:"Please retry in a few seconds"},{status:429});videoGenCooldownByUid.set(user.id,Date.now());
        const prompt = String(body?.prompt || "").trim().slice(0,4000) || "IGseek Motion Promo";
        const seconds = Math.min(maxSeconds, Number(body?.seconds ?? body?.durationSec ?? 10) || 10);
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
      headers: {
        "content-type": "text/html; charset=utf-8",
        // The studio exposes a user-clicked download of its own recording; it still has an opaque origin.
        "content-security-policy": "sandbox allow-scripts allow-downloads; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https:; media-src blob: https:;",
        "x-content-type-options": "nosniff",
      },
    });
  }

  if (pathname.endsWith("/generate") && method === "POST") {
    return Response.json(
      {
        error: "Cloud video generation is disabled. Use /api/video/code-studio (IGseek Video Studio).",
        studioEndpoint: "/api/video/code-studio",
      },
      { status: 410 },
    );
  }

  if (pathname.endsWith("/status") && method === "GET") {
    const id = (url.searchParams.get("id") || url.searchParams.get("jobId") || "").trim();
    if (!id) {
      return Response.json({ error: "Missing id query parameter" }, { status: 400 });
    }
    const proof=url.searchParams.get("proof")||"";
    if(!verifyVideoProof(proof,id))return Response.json({error:"Video link expired or access denied"},{status:403,headers:{"cache-control":"no-store","access-control-allow-origin":"null"}});
    try {
      const st = await pollApimiraVideoJob(id);
      return Response.json(st,{headers:{"cache-control":"no-store","access-control-allow-origin":"null"}});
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
    const proof=url.searchParams.get("proof")||"";
    if(!verifyVideoProof(proof,id))return new Response("Video link expired or access denied",{status:403});
    return new Response(renderVideoWatchHtml(id,proof), {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src https: blob:; connect-src ${url.origin};`,
        "referrer-policy":"no-referrer",
        "cache-control":"no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }

  return Response.json({ error: "Not found" }, { status: 404 });
}

export async function handleLocalModelsRequest(request: Request): Promise<Response> {
  const lmToken = extractBearerToken(request);
  const lmAuthed = lmToken ? await getUserFromToken(lmToken).catch(() => null) : null;
  if (!lmAuthed || !lmAuthed.isJwt) {
    return Response.json({ error: "Authentication required for local models." }, { status: 401 });
  }
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const pathname = url.pathname.replace(/\/+$/, "");
  const manager = getLocalModelManager(lmAuthed.id);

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
    try {const ok = await manager.deleteStoredFile(filename);return Response.json({ok});} catch {return Response.json({error:"Cancel the active download before deleting it"},{status:409});}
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
    localModelsDir: "account-scoped",
  };
}
