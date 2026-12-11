import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { createServer as createViteServer } from "vite";

import { handleChatPost } from "./src/routes/api/chat";
import { handleFlowRequest } from "./src/routes/api/flow";
import { handleMemoryRequest } from "./src/routes/api/memory";
import { handleLibraryRequest } from "./src/routes/api/library";
import { handleSubscriptionRequest } from "./src/routes/api/subscription";
import { handleSyncRequest } from "./src/routes/api/sync";
import { handleLegalRequest } from "./src/routes/api/legal";
import { handleTranscribePost } from "./src/routes/api/transcribe";
import { handleGitHubAuth } from "./src/routes/api/auth-github";
import { handleAssistantRequest } from "./src/lib/assistant-server";
import { startAssistantScheduler } from "./src/lib/assistant-server/background";
import { handleCreateDonation } from "./src/routes/api/create-donation";
import { getAiRouterHealthSummary } from "./src/lib/ai-router";
import { isGeminiConfigured, synthesizeWaveSpeechWithGemini } from "./src/lib/gemini-server";
import {
  createApimiraVideoJob,
  getVideoCapabilities,
  handleChatVideoStream,
  parseChatVideoRequest,
  pollApimiraVideoJob,
  renderCodeVideoStudioHtml,
  renderVideoWatchHtml,
} from "./src/lib/video-service";
import {
  CURATED_LOCAL_MODELS,
  getLocalModelManager,
  inspectHuggingFaceRepo,
} from "./src/lib/local-models";
import { getSkillById, listSkillsSummary } from "./src/lib/skills-service";
import { getUserFromToken } from "./src/lib/memory-server";
import { sanitizeErrorForUser } from "./src/lib/error-sanitizer";

const PORT = Number(process.env.PORT || 3000);

function expressToWebRequest(req: express.Request, signal?: AbortSignal): Request {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "http").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || `127.0.0.1:${PORT}`).split(",")[0].trim();
  const url = `${proto}://${host}${req.originalUrl}`;

  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, item);
    } else {
      headers.set(k, v);
    }
  }

  const method = req.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const body = hasBody
    ? Buffer.isBuffer(req.body)
      ? new Uint8Array(req.body)
      : typeof req.body === "string"
        ? req.body
        : req.body && typeof req.body === "object"
          ? JSON.stringify(req.body)
          : undefined
    : undefined;

  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
    ...(signal ? { signal } : {}),
  });
}

async function sendWebResponse(res: express.Response, webRes: Response): Promise<void> {
  res.status(webRes.status);
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === "transfer-encoding") return;
    res.setHeader(key, value);
  });

  if (!webRes.body) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(webRes.body as any);
  nodeStream.on("error", () => {
    if (!res.writableEnded) res.end();
  });
  nodeStream.pipe(res);
}

// Wraps raw 16-bit PCM audio bytes in a minimal WAV (RIFF) container so the
// browser's <audio>/Audio() element can decode and play it directly. Gemini's
// TTS response is raw PCM with no container, which is not independently
// playable by the HTML audio pipeline used in WaveLiveCall.tsx.
function pcmToWav(
  pcmData: Buffer,
  opts: { sampleRate: number; numChannels: number; bitDepth: number },
): Buffer {
  const { sampleRate, numChannels, bitDepth } = opts;
  const byteRate = (sampleRate * numChannels * bitDepth) / 8;
  const blockAlign = (numChannels * bitDepth) / 8;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16); // fmt chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcmData.length, 40);

  return Buffer.concat([header, pcmData]);
}

function adaptHandler(handler: (request: Request) => Promise<Response>): express.RequestHandler {
  return async (req, res, next) => {
    const ac = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) ac.abort();
    });
    try {
      const webReq = expressToWebRequest(req, ac.signal);
      const webRes = await handler(webReq);
      await sendWebResponse(res, webRes);
    } catch (err) {
      next(err);
    }
  };
}

async function requireExpressJwt(req: express.Request, res: express.Response): Promise<{ id: string } | null> {
  const authHeader = String(req.headers.authorization || "");
  const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  const authed = token ? await getUserFromToken(token).catch(() => null) : null;
  if (!authed || !authed.isJwt) {
    res.status(401).json({ error: "Authentication required" });
    return null;
  }
  return { id: authed.id };
}

export async function createAppServer() {
  const app = express();
  app.disable("x-powered-by");

  app.use(
    express.json({
      limit: "20mb",
    }),
  );

  // Start assistant background scheduler
  try {
    startAssistantScheduler((err) => console.error("[IGseek] Assistant scheduler error:", err));
  } catch (err) {
    console.warn("[IGseek] Failed to start assistant scheduler:", err);
  }

  // Health & diagnostics
  app.get(["/api/health", "/healthz", "/api/healthz"], (_req, res) => {
    res.json({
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
    });
  });

  // Core chat + automatic video request routing
  app.post("/api/chat", async (req, res, next) => {
    try {
      const body = req.body;
      const videoReq = parseChatVideoRequest(body);
      if (videoReq) {
        const authHeader = String(req.headers.authorization || "");
        const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
        const authed = token ? await getUserFromToken(token).catch(() => null) : null;
        if (videoReq.mode === "apimira" && (!authed || !authed.isJwt)) {
          res.status(401).json({ error: "Authentication required for AI video generation." });
          return;
        }
        const origin = `${req.protocol}://${req.headers.host || `127.0.0.1:${PORT}`}`;
        const ac = new AbortController();
        res.on("close", () => {
          if (!res.writableEnded) ac.abort();
        });
        const webRes = handleChatVideoStream(videoReq, origin, authed?.id || null, ac.signal);
        await sendWebResponse(res, webRes);
        return;
      }
      const ac = new AbortController();
      res.on("close", () => {
        if (!res.writableEnded) ac.abort();
      });
      const webReq = expressToWebRequest(req, ac.signal);
      const webRes = await handleChatPost(webReq);
      await sendWebResponse(res, webRes);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/flow", adaptHandler(handleFlowRequest));
  app.all("/api/memory", adaptHandler(handleMemoryRequest));
  app.all("/api/library", adaptHandler(handleLibraryRequest));
  app.all("/api/subscription", adaptHandler(handleSubscriptionRequest));
  app.all("/api/sync", adaptHandler(handleSyncRequest));
  app.get("/api/legal", adaptHandler(handleLegalRequest));
  app.post("/api/transcribe", adaptHandler(handleTranscribePost));
  app.all("/api/auth/github*", adaptHandler(handleGitHubAuth));
  app.all("/api/assistant*", adaptHandler(handleAssistantRequest));
  app.post("/api/create-donation", adaptHandler(handleCreateDonation));

  // Wave TTS endpoint (Gemini 3.8 Flash Lite TTS v1beta when GEMINI_API_KEY exists; graceful 503 otherwise so client uses Web SpeechSynthesis)
  app.post("/api/wave/tts", async (req, res) => {
    const authed = await requireExpressJwt(req, res);
    if (!authed) return;
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    const voiceName = typeof req.body?.voiceName === "string" ? req.body.voiceName : "Kore";
    if (!text) {
      res.status(400).json({ error: "Missing text" });
      return;
    }
    if (!isGeminiConfigured()) {
      res.status(503).json({
        error: "Server Gemini TTS unavailable (GEMINI_API_KEY not set); use browser speechSynthesis fallback.",
        fallback: "browser-speech-synthesis",
      });
      return;
    }
    try {
      const result = await synthesizeWaveSpeechWithGemini({ text, voiceName });
      // The client expects to play the response directly via `new Audio(url)` from
      // a Blob (res.blob()), so this MUST be a raw binary audio body, not JSON.
      // Gemini TTS returns raw PCM (e.g. "audio/pcm;rate=24000"), which <audio>
      // elements cannot play without a container, so wrap it in a minimal WAV header.
      const pcmBuffer = Buffer.from(result.audioBase64, "base64");
      const rateMatch = /rate=(\d+)/i.exec(result.mimeType || "");
      const sampleRate = rateMatch ? Number(rateMatch[1]) : result.sampleRate || 24000;
      const wavBuffer = pcmToWav(pcmBuffer, { sampleRate, numChannels: 1, bitDepth: 16 });
      res.setHeader("content-type", "audio/wav");
      res.setHeader("cache-control", "no-store");
      res.end(wavBuffer);
    } catch (err: any) {
      res.status(500).json({ error: sanitizeErrorForUser(err?.message, "Wave TTS synthesis failed.") });
    }
  });

  // Video Generation APIs (all 3 methods)
  app.get("/api/video/capabilities", (_req, res) => {
    res.json(getVideoCapabilities());
  });

  app.post("/api/video/code-studio", async (req, res) => {
    try {
      const rawSpec = req.body?.spec;
      let spec: any;
      if (rawSpec && typeof rawSpec === "object" && Array.isArray(rawSpec.scenes) && rawSpec.scenes.length > 0) {
        spec = rawSpec;
      } else {
        const prompt = String(req.body?.prompt || "").trim() || "IGseek Motion Promo";
        const seconds = Number(req.body?.seconds ?? req.body?.durationSec ?? 10);
        const { generateCodeVideoSpec } = await import("./src/lib/video-service");
        spec = await generateCodeVideoSpec(prompt, seconds);
      }
      const encoded = Buffer.from(JSON.stringify(spec), "utf8").toString("base64url");
      res.json({
        spec,
        studioUrl: `/api/video/studio?spec=${encodeURIComponent(encoded)}`,
      });
    } catch (err: any) {
      res.status(500).json({ error: sanitizeErrorForUser(err?.message, "Failed to build code video spec.") });
    }
  });

  app.get("/api/video/studio", (req, res) => {
    const spec = typeof req.query.spec === "string" ? req.query.spec : undefined;
    res
      .status(200)
      .setHeader("content-type", "text/html; charset=utf-8")
      .setHeader("content-security-policy", "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src blob: data:; img-src blob: data:")
      .setHeader("x-content-type-options", "nosniff")
      .send(renderCodeVideoStudioHtml(spec));
  });

  app.post("/api/video/generate", async (req, res) => {
    const authed = await requireExpressJwt(req, res);
    if (!authed) return;
    try {
      const prompt = String(req.body?.prompt || "").trim();
      const model = typeof req.body?.model === "string" ? req.body.model : undefined;
      const seconds = Number(req.body?.seconds ?? req.body?.duration ?? 5);
      const created = await createApimiraVideoJob({ prompt, model, seconds });
      res.json({
        ...created,
        jobId: created.id,
        watchUrl: `/api/video/watch?id=${encodeURIComponent(created.id)}`,
      });
    } catch (err: any) {
      const msg = String(err?.message || "Failed to generate video.");
      const status = msg.includes("не настроен") ? 503 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.get("/api/video/status", async (req, res) => {
    const id = typeof req.query.id === "string"
      ? req.query.id.trim()
      : typeof req.query.jobId === "string"
        ? req.query.jobId.trim()
        : "";
    if (!id) {
      res.status(400).json({ error: "Missing id query parameter" });
      return;
    }
    try {
      const st = await pollApimiraVideoJob(id);
      res.json(st);
    } catch (err: any) {
      const msg = String(err?.message || "Failed to poll video status.");
      res.status(msg.includes("не настроен") ? 503 : 500).json({ error: msg });
    }
  });

  app.get("/api/video/watch", (req, res) => {
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) {
      res.status(400).send("Missing video id");
      return;
    }
    res
      .status(200)
      .setHeader("content-type", "text/html; charset=utf-8")
      .setHeader("content-security-policy", "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; media-src https: http: blob:")
      .setHeader("x-content-type-options", "nosniff")
      .send(renderVideoWatchHtml(id));
  });

  // Skills catalog
  app.get("/api/skills", (req, res) => {
    const id = typeof req.query.id === "string" ? req.query.id : "";
    if (id) {
      const skill = getSkillById(id);
      if (!skill) {
        res.status(404).json({ error: "Skill not found" });
        return;
      }
      res.json({ skill });
      return;
    }
    res.json({ skills: listSkillsSummary() });
  });

  // Local Models Hub & Download Manager
  app.get("/api/local-models/catalog", (_req, res) => {
    const manager = getLocalModelManager();
    res.json({
      models: CURATED_LOCAL_MODELS,
      modelsDir: manager.getModelsDir(),
    });
  });

  app.post("/api/local-models/inspect-hf", async (req, res) => {
    const authed = await requireExpressJwt(req, res);
    if (!authed) return;
    try {
      const repoId = String(req.body?.repoId || "").trim();
      const hfToken = typeof req.body?.hfToken === "string" ? req.body.hfToken.trim() : undefined;
      const result = await inspectHuggingFaceRepo(repoId, hfToken);
      res.json(result);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || "Не удалось получить список файлов Hugging Face." });
    }
  });

  app.get("/api/local-models/downloads", async (req, res) => {
    const authed = await requireExpressJwt(req, res);
    if (!authed) return;
    const manager = getLocalModelManager();
    const files = await manager.listStoredFiles();
    res.json({
      modelsDir: manager.getModelsDir(),
      jobs: manager.getJobs(),
      files,
    });
  });

  app.post("/api/local-models/start", async (req, res) => {
    const authed = await requireExpressJwt(req, res);
    if (!authed) return;
    try {
      const manager = getLocalModelManager();
      const job = await manager.startOrResumeDownload({
        modelId: req.body?.modelId,
        repoId: req.body?.repoId,
        filename: String(req.body?.filename || ""),
        downloadUrl: String(req.body?.downloadUrl || ""),
        source: req.body?.source,
        license: req.body?.license,
        quantization: req.body?.quantization,
        minRamGb: req.body?.minRamGb,
        minVramGb: req.body?.minVramGb,
        expectedSha256: req.body?.expectedSha256,
        totalBytes: req.body?.totalBytes,
        hfToken: typeof req.body?.hfToken === "string" ? req.body.hfToken.trim() : undefined,
      });
      res.json({ job });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || "Не удалось запустить загрузку модели." });
    }
  });

  app.get("/api/local-models/progress", async (req, res) => {
    const authed = await requireExpressJwt(req, res);
    if (!authed) return;
    const manager = getLocalModelManager();
    const id = typeof req.query.id === "string" ? req.query.id : "";
    if (id) {
      const job = manager.getJob(id);
      if (!job) {
        res.status(404).json({ error: "Download job not found" });
        return;
      }
      res.json({ job });
      return;
    }
    res.json({ jobs: manager.getJobs() });
  });

  app.post("/api/local-models/cancel", async (req, res) => {
    const authed = await requireExpressJwt(req, res);
    if (!authed) return;
    const manager = getLocalModelManager();
    const jobId = String(req.body?.jobId || "").trim();
    const deletePartial = Boolean(req.body?.deletePartial);
    const job = await manager.cancelDownload(jobId, deletePartial);
    if (!job) {
      res.status(404).json({ error: "Задача загрузки не найдена." });
      return;
    }
    res.json({ job });
  });

  app.post("/api/local-models/verify", async (req, res) => {
    const authed = await requireExpressJwt(req, res);
    if (!authed) return;
    try {
      const manager = getLocalModelManager();
      const filename = String(req.body?.filename || "").trim();
      const expectedSha256 = typeof req.body?.expectedSha256 === "string" ? req.body.expectedSha256 : null;
      const verification = await manager.verifyStoredFile(filename, expectedSha256);
      res.json(verification);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || "Ошибка проверки SHA-256." });
    }
  });

  app.delete("/api/local-models/file", async (req, res) => {
    const authed = await requireExpressJwt(req, res);
    if (!authed) return;
    const manager = getLocalModelManager();
    const filename = String(req.body?.filename || req.query?.filename || "").trim();
    if (!filename) {
      res.status(400).json({ error: "Missing filename" });
      return;
    }
    const ok = await manager.deleteStoredFile(filename);
    res.json({ ok });
  });



  // Dev Vite middleware vs Prod dist/ SPA fallback
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexHtml = path.join(distDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build missing: run npm run build");
      }
    });
  }

  return app;
}

const isEntrypoint =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isEntrypoint) {
  createAppServer().then((app) => {
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`[IGseek] Server running at http://0.0.0.0:${PORT}`);
    });
  });
}
