import crypto from "node:crypto";
import { createVideoProof, ensureVideoSigning } from "./video-access";
import { routeTextCompletion } from "./ai-router";
import { isGeminiConfigured } from "./gemini-server";

export type VideoMethodId = "code-studio" | "apimira-cloud" | "gemini-omni";

export interface VideoMethodCapability {
  id: VideoMethodId;
  name: string;
  provider: string;
  enabled: boolean;
  requiresKey: string | null;
  reason: string;
  models: Array<{ id: string; label: string; maxSeconds: number }>;
}

export interface CodeVideoScene {
  bg: string;
  fg: string;
  accent: string;
  duration: number;
  headline: string;
  sub: string;
  style: "slash" | "counter" | "strobe" | "shutter";
  metric?: string;
}

export interface CodeVideoSpec {
  title: string;
  bpm: number;
  accent: string;
  resolution: string;
  fps: number;
  generatedBy: "ai" | "deterministic-fallback";
  scenes: CodeVideoScene[];
}

export const APIMIRA_VIDEO_MODELS = [
  { id: "alibaba/wan-2.6", label: "Wan 2.6 (Alibaba)", maxSeconds: 10 },
  { id: "google/veo-3.1-fast", label: "Veo 3.1 Fast (Google)", maxSeconds: 8 },
  { id: "bytedance/seedance-2.0-fast", label: "Seedance 2.0 Fast (ByteDance)", maxSeconds: 10 },
] as const;

const CODE_VIDEO_INTENT_RE =
  /(?:(?:через\s+код|кодом|на\s+коде|с\s+помощью\s+кода|via\s+code|with\s+code|by\s+code|code\s*video|видео\s*код[\p{L}\p{N}_]*)|(?:кинетическ[\p{L}\p{N}_]*|программн[\p{L}\p{N}_]*)\s+(?:видео|ролик|клип|трейлер|video)|(?:видео|видеоролик|ролик|клип|video|reel|trailer)\s*(?:через\s+код|кодом|на\s+коде|с\s+помощью\s+кода|via\s+code|with\s+code)|(?:способ\s+)?генераци[\p{L}\p{N}_]*\s+видео\s+код[\p{L}\p{N}_]*|(?:сгенерируй|создай|сделай|собери|отрендери|generate|create|make|render)\s+(?:мне\s+)?(?:коротк[\p{L}\p{N}_]*\s+|крут[\p{L}\p{N}_]*\s+|красив[\p{L}\p{N}_]*\s+)?(?:видео|видеоролик|ролик|клип|video)\s+(?:через\s+код|кодом|на\s+коде|via\s+code|with\s+code))/iu;
const VIDEO_INTENT_RE =
  /(?:сгенерируй|создай|сделай|сними|оживи|генерация|generate|create|make)\s+(?:мне\s+)?(?:коротк[\p{L}\p{N}_]*\s+|крут[\p{L}\p{N}_]*\s+|красив[\p{L}\p{N}_]*\s+|a\s+|short\s+)?(?:видео|видеоролик|ролик|клип|video|clip)(?=$|\s|[.,!?:;])/iu;

const videoCooldownByUid = new Map<string, number>();

export function getApimiraVideoCredentials(): { apiKey: string; baseUrl: string } {
  const apiKey = (process.env.APIMIRA_API_KEY || "").trim();
  const baseUrl = (process.env.APIMIRA_BASE_URL || "https://apimira.com/v1").trim().replace(/\/+$/, "");
  return { apiKey, baseUrl };
}

export function getVideoCapabilities(): {
  methods: VideoMethodCapability[];
  defaultMethod: VideoMethodId;
} {
  const { apiKey: apimiraKey } = getApimiraVideoCredentials();
  const geminiReady = isGeminiConfigured();

  const methods: VideoMethodCapability[] = [
    {
      id: "code-studio",
      name: "Генерация видео кодом (Code Video Studio)",
      provider: "Браузерный код: Canvas + WebAudio + MediaRecorder",
      enabled: true,
      requiresKey: null,
      reason: "Генерация видео через код прямо в браузере (1280×720, 30 fps, WebM/MP4 экспорт). Доступно бесплатно без API-ключей.",
      models: [{ id: "code-video-motion", label: "Kinetic Motion Engine v2 (JS/Canvas)", maxSeconds: 15 }],
    },
    {
      id: "apimira-cloud",
      name: "Cloud AI Video (Wan 2.6 / Veo 3.1 / Seedance 2.0)",
      provider: "ApiMira Video Gateway",
      enabled: Boolean(apimiraKey),
      requiresKey: "APIMIRA_API_KEY",
      reason: apimiraKey
        ? "Серверный ключ APIMIRA_API_KEY активен."
        : "Отключено: на сервере не задан ключ APIMIRA_API_KEY (платный видео-шлюз).",
      models: APIMIRA_VIDEO_MODELS.map((m) => ({ ...m })),
    },
    {
      id: "gemini-omni",
      name: "Gemini Omni Video (gemini-omni-1.2-flash)",
      provider: "Google Gemini Interactions API",
      enabled: false,
      requiresKey: "GEMINI_API_KEY (Paid Interactions Tier)",
      reason: geminiReady
        ? "Отключено: модель gemini-omni-1.2-flash требует платного тарифа Interactions API в AI Studio. Используйте генерацию видео кодом (Code Video Studio)."
        : "Отключено: не задан GEMINI_API_KEY и требуется платный тариф Interactions API.",
      models: [{ id: "gemini-omni-1.2-flash", label: "Gemini Omni 1.2 Flash", maxSeconds: 10 }],
    },
  ];

  return {
    methods,
    defaultMethod: apimiraKey ? "apimira-cloud" : "code-studio",
  };
}

export function extractVideoUrlFromJob(job: any): string | null {
  if (!job || typeof job !== "object") return null;
  const directCandidates = [
    job?.output?.video_url,
    job?.output?.videoUrl,
    job?.output?.url,
    job?.result?.video_url,
    job?.result?.videoUrl,
    job?.result?.url,
    job?.video?.url,
    job?.video_url,
    job?.videoUrl,
    job?.url,
    Array.isArray(job?.data) ? job.data[0]?.url : job?.data?.url,
    Array.isArray(job?.assets) ? job.assets[0]?.url : job?.assets?.video,
    Array.isArray(job?.outputs) ? job.outputs[0]?.url : job?.outputs?.video,
  ];
  for (const cand of directCandidates) {
    if (typeof cand === "string" && /^https?:\/\//i.test(cand.trim())) {
      return cand.trim();
    }
  }
  return null;
}

export async function createApimiraVideoJob(params: {
  prompt: string;
  model?: string;
  seconds?: number;
}): Promise<{
  id: string;
  status: string;
  model: string;
  seconds: number;
  videoUrl: string | null;
}> {
  const { apiKey, baseUrl } = getApimiraVideoCredentials();
  if (!apiKey) {
    throw new Error("Облачная AI-генерация видео отключена: на сервере не настроен APIMIRA_API_KEY.");
  }

  const cleanPrompt = String(params.prompt || "").trim().slice(0, 1200);
  if (!cleanPrompt) {
    throw new Error("Укажите описание сцены для генерации видео.");
  }

  const seconds = Math.min(10, Math.max(4, Math.round(Number(params.seconds) || 5)));
  const defaultIds = APIMIRA_VIDEO_MODELS.map((m) => m.id) as string[];
  const requested = params.model && defaultIds.includes(params.model) ? params.model : defaultIds[0];
  const modelChain = [requested, ...defaultIds.filter((m) => m !== requested)];

  let lastErr = "Не удалось запустить генерацию видео.";
  for (const m of modelChain) {
    try {
      const res = await fetch(`${baseUrl}/videos/generations`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ model: m, prompt: cleanPrompt, seconds }),
        signal: AbortSignal.timeout(15_000),
      });
      const text = await res.text().catch(() => "");
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch {}

      if (res.ok && data) {
        const jobId = String(data.id || data.job_id || data.task_id || "").trim();
        const immediateUrl = extractVideoUrlFromJob(data);
        if (jobId || immediateUrl) {
          return {
            id: jobId || `direct_${crypto.randomBytes(4).toString("hex")}`,
            status: String(data.status || (immediateUrl ? "succeeded" : "processing")),
            model: m,
            seconds,
            videoUrl: immediateUrl,
          };
        }
      }

      const errMsg = data?.error?.message || text.slice(0, 200) || `HTTP ${res.status}`;
      lastErr = `${m}: ${errMsg}`;
      if (res.status === 401 || res.status === 402 || res.status === 403) {
        throw new Error(`ApiMira (${res.status}): ${errMsg}`);
      }
    } catch (err: any) {
      lastErr = err?.message || lastErr;
      if (/401|402|403|balance|credits|insufficient/i.test(lastErr)) {
        throw new Error(lastErr);
      }
    }
  }
  throw new Error(lastErr);
}

export async function pollApimiraVideoJob(jobId: string): Promise<{
  id: string;
  status: string;
  videoUrl: string | null;
  error: string | null;
}> {
  const { apiKey, baseUrl } = getApimiraVideoCredentials();
  if (!apiKey) {
    throw new Error("Облачная AI-генерация видео отключена: APIMIRA_API_KEY не настроен.");
  }

  const encodedId = encodeURIComponent(jobId);
  const endpoints = [
    `${baseUrl}/videos/generations/${encodedId}`,
    `${baseUrl}/jobs/${encodedId}`,
  ];

  let lastStatus = 500;
  let lastErrorText = "";

  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        method: "GET",
        headers: { authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10_000),
      });
      lastStatus = res.status;
      const text = await res.text().catch(() => "");
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch {}

      if (res.ok && data) {
        const status = String(data?.status || "processing").toLowerCase();
        const videoUrl = extractVideoUrlFromJob(data);
        const error =
          data?.error?.message ||
          (typeof data?.error === "string" ? data.error : null) ||
          (status === "failed" || status === "expired" ? "Генерация видео завершилась ошибкой на сервере провайдера." : null);
        return { id: jobId, status, videoUrl, error };
      }

      if (res.status === 404) {
        lastErrorText = data?.error?.message || `HTTP 404 (${endpoint})`;
        continue;
      }

      lastErrorText = data?.error?.message || `HTTP ${res.status}`;
    } catch (err: any) {
      lastErrorText = err?.message || "Network polling error";
    }
  }

  throw new Error(lastErrorText || `Video polling failed (HTTP ${lastStatus})`);
}

export function buildDeterministicCodeVideoSpec(prompt: string, seconds = 12): CodeVideoSpec {
  const cleanPrompt = String(prompt || "IGseek Motion").trim();
  const words = cleanPrompt
    .replace(/[^\p{L}\p{N}\s.-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .slice(0, 12);

  const title = (words.slice(0, 3).join(" ") || "IGSEEK MOTION").toUpperCase().slice(0, 34);
  const subtitleHint = (words.slice(0, 6).join(" ") || cleanPrompt).slice(0, 72);
  const totalTarget = Math.min(15, Math.max(4, Number(seconds) || 12));
  const perScene = Number((totalTarget / 4).toFixed(2));
  const numMatch = cleanPrompt.match(/\b(\d+[%+xх]?)\b/i);
  const highlightMetric = numMatch ? numMatch[1].toUpperCase() : "60 FPS";

  return {
    title,
    bpm: 126,
    accent: "#e6192e",
    resolution: "1280x720",
    fps: 30,
    generatedBy: "deterministic-fallback",
    scenes: [
      {
        bg: "#08080b",
        fg: "#f6f4ef",
        accent: "#e6192e",
        duration: perScene,
        headline: title.split(" ").slice(0, 2).join(" ") || "IGSEEK",
        sub: subtitleHint,
        style: "shutter",
      },
      {
        bg: "#f5f2eb",
        fg: "#101014",
        accent: "#e6192e",
        duration: perScene,
        headline: words.slice(2, 4).join(" ").toUpperCase() || "KINETIC CORE",
        sub: "MOTION SCRIPT · RENDER READY",
        style: "slash",
      },
      {
        bg: "#0a0a0f",
        fg: "#f6f4ef",
        accent: "#e6192e",
        duration: perScene,
        metric: highlightMetric,
        headline: words.slice(4, 6).join(" ").toUpperCase() || "PRECISION SPEED",
        sub: "CANVAS + AUDIO SYNTH",
        style: "counter",
      },
      {
        bg: "#e6192e",
        fg: "#ffffff",
        accent: "#111117",
        duration: perScene,
        headline: "IGSEEK STUDIO",
        sub: title,
        style: "strobe",
      },
    ],
  };
}

export async function generateCodeVideoSpec(prompt: string, seconds = 12): Promise<CodeVideoSpec> {
  const fallback = buildDeterministicCodeVideoSpec(prompt, seconds);
  const targetSec = Math.min(15, Math.max(4, Number(seconds) || 12));

  try {
    const completion = await routeTextCompletion({
      tier: "free",
      messages: [
        {
          role: "system",
          content:
            "You output ONLY compact valid JSON (no markdown, no explanation) describing a kinetic typography motion video spec.",
        },
        {
          role: "user",
          content: `Create a 4-scene kinetic typography video spec JSON for "${prompt}" totaling ~${targetSec}s:
{
  "title": "SHORT TITLE (max 32 chars)",
  "bpm": 124,
  "accent": "#e6192e",
  "scenes": [
    {
      "bg": "#08080b",
      "fg": "#f6f4ef",
      "accent": "#e6192e",
      "duration": ${Number((targetSec / 4).toFixed(2))},
      "headline": "2-4 PUNCHY WORDS",
      "sub": "SHORT SUBTITLE",
      "style": "shutter|slash|counter|strobe",
      "metric": "optional short stat like 10X"
    }
  ]
}`,
        },
      ],
      temperature: 0.4,
      maxTokens: 700,
      jsonMode: true,
      timeoutMs: 9_000,
    });

    const clean = completion.text.replace(/```json\s*|```/gi, "").trim();
    const match = clean.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(match ? match[0] : clean);
    if (!Array.isArray(parsed?.scenes) || parsed.scenes.length < 2) {
      return fallback;
    }

    const scenes: CodeVideoScene[] = parsed.scenes.slice(0, 6).map((s: any, idx: number) => ({
      bg: /^#[0-9a-f]{3,8}$/i.test(String(s?.bg || "")) ? String(s.bg) : idx % 2 === 0 ? "#08080b" : "#f5f2eb",
      fg: /^#[0-9a-f]{3,8}$/i.test(String(s?.fg || "")) ? String(s.fg) : idx % 2 === 0 ? "#f6f4ef" : "#101014",
      accent: /^#[0-9a-f]{3,8}$/i.test(String(s?.accent || "")) ? String(s.accent) : "#e6192e",
      duration: Math.min(5, Math.max(1.2, Number(s?.duration) || targetSec / parsed.scenes.length)),
      headline: String(s?.headline || fallback.scenes[0].headline).slice(0, 38),
      sub: String(s?.sub || "").slice(0, 88),
      style: (["slash", "counter", "strobe", "shutter"].includes(s?.style) ? s.style : "slash") as CodeVideoScene["style"],
      ...(s?.metric ? { metric: String(s.metric).slice(0, 18) } : {}),
    }));

    return {
      title: String(parsed.title || fallback.title).slice(0, 38),
      bpm: Math.min(160, Math.max(90, Number(parsed.bpm) || 126)),
      accent: /^#[0-9a-f]{3,8}$/i.test(String(parsed.accent || "")) ? String(parsed.accent) : "#e6192e",
      resolution: "1280x720",
      fps: 30,
      generatedBy: "ai",
      scenes,
    };
  } catch {
    return fallback;
  }
}

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function renderCodeVideoStudioHtml(specBase64?: string): string {
  let spec: CodeVideoSpec | null = null;
  if (specBase64) {
    try {
      const parsed = JSON.parse(Buffer.from(String(specBase64), "base64url").toString("utf8")) as any;
      if (parsed && Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
        spec = {
          title: String(parsed.title || "IGseek Kinetic Studio").slice(0, 64),
          bpm: Math.min(180, Math.max(60, Number(parsed.bpm) || 126)),
          accent: /^#[0-9a-f]{3,8}$/i.test(String(parsed.accent || "")) ? String(parsed.accent) : "#e6192e",
          resolution: "1280x720",
          fps: 30,
          generatedBy: parsed.generatedBy === "ai" ? "ai" : "deterministic",
          scenes: parsed.scenes.slice(0, 12).map((s: any, idx: number) => ({
            bg: /^#[0-9a-f]{3,8}$/i.test(String(s?.bg || "")) ? String(s.bg) : idx % 2 === 0 ? "#08080b" : "#f5f2eb",
            fg: /^#[0-9a-f]{3,8}$/i.test(String(s?.fg || "")) ? String(s.fg) : idx % 2 === 0 ? "#f6f4ef" : "#101014",
            accent: /^#[0-9a-f]{3,8}$/i.test(String(s?.accent || "")) ? String(s.accent) : "#e6192e",
            duration: Math.min(10, Math.max(0.8, Number(s?.duration) || 2.5)),
            headline: String(s?.headline || "").slice(0, 80),
            sub: String(s?.sub || "").slice(0, 160),
            style: (["slash", "counter", "strobe", "shutter"].includes(s?.style) ? s.style : "slash") as CodeVideoScene["style"],
            ...(s?.metric ? { metric: String(s.metric).slice(0, 32) } : {}),
          })),
        };
      }
    } catch {}
  }
  if (!spec || !Array.isArray(spec.scenes) || spec.scenes.length === 0) {
    spec = buildDeterministicCodeVideoSpec("IGseek Kinetic Studio", 10);
  }

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>IGseek · Kinetic Video Studio</title>
<style>
  body { margin:0; min-height:100vh; background:#08080b; color:#f6f4ef; font-family:system-ui,-apple-system,sans-serif; display:grid; place-items:center; padding:18px; box-sizing:border-box; }
  .wrap { width:100%; max-width:980px; background:#111117; border:1px solid rgba(255,255,255,.12); border-radius:20px; padding:22px; box-shadow:0 24px 64px rgba(0,0,0,.65); box-sizing:border-box; }
  .top { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:14px; flex-wrap:wrap; }
  .brand { font-weight:800; letter-spacing:.16em; font-size:12px; color:#e6192e; }
  .st { font-size:13px; color:#b2b6c4; }
  canvas, video { width:100%; aspect-ratio:16/9; border-radius:14px; background:#000; display:block; }
  video { display:none; }
  .bar { margin-top:14px; display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
  button, a.btn { background:#e6192e; color:#fff; border:none; padding:11px 18px; border-radius:10px; font-weight:700; font-size:14px; cursor:pointer; text-decoration:none; transition:opacity .15s; }
  button.sec { background:#1e1f29; color:#f6f4ef; border:1px solid rgba(255,255,255,.12); }
  button:disabled { opacity:.5; cursor:not-allowed; }
  .err { margin-top:10px; color:#fca5a5; font-size:13px; display:none; }
  .code-box { margin-top:14px; background:#0c0c12; border:1px solid rgba(255,255,255,.12); border-radius:12px; padding:14px; display:none; }
  .code-box textarea { width:100%; box-sizing:border-box; background:#050508; color:#a5f3fc; font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace; font-size:12px; border:1px solid rgba(255,255,255,.14); border-radius:8px; padding:10px; line-height:1.45; outline:none; }
  .code-actions { display:flex; align-items:center; gap:8px; margin-top:8px; flex-wrap:wrap; }
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <span class="brand">IGSEEK · GENERATION VIDEO BY CODE (1280×720 · 30 FPS)</span>
    <span class="st" id="st">Готово к рендеру</span>
  </div>
  <canvas id="cv" width="1280" height="720"></canvas>
  <video id="vid" controls playsinline loop></video>
  <div class="bar">
    <button id="previewBtn" class="sec">▶ Предпросмотр анимации</button>
    <button id="renderBtn">● Собрать и скачать видео</button>
    <button id="codeToggleBtn" class="sec">{ } Код анимации (JSON / JS)</button>
    <a class="btn" id="dl" style="display:none" download="igseek-kinetic-video.webm">⬇ Скачать готовое видео</a>
    <button class="sec" id="replayBtn" style="display:none">↻ Перерендерить</button>
  </div>
  <div class="code-box" id="codePanel">
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
      <span style="font-size:12px; font-weight:700; color:#e6192e; letter-spacing:.08em;">СПЕЦИФИКАЦИЯ СЦЕН ВИДЕО (КОД)</span>
      <span style="font-size:11px; color:#888;">Можно менять текст, стили, цвета и BPM прямо в коде</span>
    </div>
    <textarea id="codeEditor" rows="9" spellcheck="false"></textarea>
    <div class="code-actions">
      <button id="applyCodeBtn" style="padding:8px 14px; font-size:12px;">✓ Применить код к видео</button>
      <button id="copyFullHtmlBtn" class="sec" style="padding:8px 14px; font-size:12px;">Копировать автономный HTML/JS</button>
      <span id="codeStatus" style="font-size:12px; color:#86efac;"></span>
    </div>
  </div>
  <div class="err" id="errBox"></div>
</div>
<script>
let SPEC = ${safeInlineJson(spec)};
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const st = document.getElementById('st');
const vid = document.getElementById('vid');
const dl = document.getElementById('dl');
const previewBtn = document.getElementById('previewBtn');
const renderBtn = document.getElementById('renderBtn');
const replayBtn = document.getElementById('replayBtn');
const codeToggleBtn = document.getElementById('codeToggleBtn');
const codePanel = document.getElementById('codePanel');
const codeEditor = document.getElementById('codeEditor');
const applyCodeBtn = document.getElementById('applyCodeBtn');
const copyFullHtmlBtn = document.getElementById('copyFullHtmlBtn');
const codeStatus = document.getElementById('codeStatus');
const errBox = document.getElementById('errBox');
const W = 1280, H = 720;
let totalDur = Math.max(2, SPEC.scenes.reduce((a, s) => a + (Number(s.duration) || 2.5), 0));

codeEditor.value = JSON.stringify(SPEC, null, 2);

codeToggleBtn.onclick = () => {
  const isHidden = codePanel.style.display === 'none' || !codePanel.style.display;
  codePanel.style.display = isHidden ? 'block' : 'none';
  if (isHidden) codeEditor.focus();
};

applyCodeBtn.onclick = () => {
  try {
    const updated = JSON.parse(codeEditor.value);
    if (!Array.isArray(updated.scenes) || updated.scenes.length === 0) {
      throw new Error('Код должен содержать массив scenes.');
    }
    SPEC = updated;
    totalDur = Math.max(2, SPEC.scenes.reduce((a, s) => a + (Number(s.duration) || 2.5), 0));
    drawFrame(0.35);
    codeStatus.textContent = 'Код применён! Длительность: ' + totalDur.toFixed(1) + 'с';
    st.textContent = 'Обновлено по коду (' + totalDur.toFixed(1) + ' сек)';
    setTimeout(() => { codeStatus.textContent = ''; }, 3000);
  } catch (err) {
    codeStatus.style.color = '#fca5a5';
    codeStatus.textContent = 'Ошибка синтаксиса: ' + (err && err.message ? err.message : 'Invalid JSON');
    setTimeout(() => { codeStatus.style.color = '#86efac'; codeStatus.textContent = ''; }, 4000);
  }
};

copyFullHtmlBtn.onclick = async () => {
  try {
    await navigator.clipboard.writeText(document.documentElement.outerHTML);
    codeStatus.textContent = 'Автономный HTML/JS код скопирован в буфер обмена!';
    setTimeout(() => { codeStatus.textContent = ''; }, 3500);
  } catch {
    codeStatus.textContent = 'Выделите и скопируйте исходный код страницы вручную.';
  }
};

function easeOutExpo(t) { t = Math.max(0, Math.min(1, t)); return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t); }
function drawViewfinder(col) {
  ctx.strokeStyle = col; ctx.lineWidth = 3;
  const m = 34, l = 28;
  [[m,m,1,1],[W-m,m,-1,1],[m,H-m,1,-1],[W-m,H-m,-1,-1]].forEach(([x,y,dx,dy]) => {
    ctx.beginPath(); ctx.moveTo(x, y + dy*l); ctx.lineTo(x, y); ctx.lineTo(x + dx*l, y); ctx.stroke();
  });
}
function drawFrame(t) {
  let acc = 0, sc = SPEC.scenes[SPEC.scenes.length - 1], lt = 0;
  for (const s of SPEC.scenes) {
    const dur = Number(s.duration) || 2.5;
    if (t < acc + dur) { sc = s; lt = t - acc; break; }
    acc += dur;
  }
  const p = easeOutExpo(lt / 0.55);
  ctx.fillStyle = sc.bg || '#08080b'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = sc.accent || '#e6192e'; ctx.fillRect(0, 0, W, 34);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 14px monospace'; ctx.textAlign = 'left';
  const mq = ((SPEC.title || 'IGSEEK') + '  //  IGSEEK CODE VIDEO  //  ').toUpperCase();
  const ox = -((t * 170) % 420);
  for (let x = ox; x < W + 420; x += 420) ctx.fillText(mq, x, 22);
  if (sc.style === 'slash') {
    const sx = W * 1.15 * easeOutExpo(lt / 0.75) - 240;
    ctx.fillStyle = sc.accent || '#e6192e';
    ctx.beginPath(); ctx.moveTo(sx, 34); ctx.lineTo(sx + 220, 34); ctx.lineTo(sx + 40, H); ctx.lineTo(sx - 180, H); ctx.closePath(); ctx.fill();
  }
  if (sc.style === 'strobe' && Math.floor(lt * 8) % 2 === 1) {
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, 34, W, H - 34);
  }
  drawViewfinder(sc.accent || '#e6192e');
  ctx.textAlign = 'center';
  if (sc.metric) {
    ctx.fillStyle = sc.accent || '#e6192e'; ctx.font = '900 116px system-ui,sans-serif';
    ctx.fillText(String(sc.metric), W/2, 290 + (1 - p) * 35);
    ctx.fillStyle = sc.fg || '#f6f4ef'; ctx.font = '800 50px system-ui,sans-serif';
    ctx.fillText(String(sc.headline || ''), W/2, 395 + (1 - p) * 28);
  } else {
    ctx.fillStyle = sc.fg || '#f6f4ef'; ctx.font = '900 84px system-ui,sans-serif';
    ctx.fillText(String(sc.headline || ''), W/2, 355 + (1 - p) * 40);
  }
  if (sc.sub) {
    ctx.fillStyle = sc.style === 'slash' ? '#ffffff' : (sc.accent || '#e6192e');
    ctx.font = '700 22px monospace';
    ctx.fillText(String(sc.sub).toUpperCase(), W/2, 468);
  }
  if (sc.style === 'shutter' && lt < 0.45) {
    const bh = (H / 2) * (1 - easeOutExpo(lt / 0.45));
    ctx.fillStyle = sc.accent || '#e6192e';
    ctx.fillRect(0, 0, W, bh);
    ctx.fillRect(0, H - bh, W, bh);
  }
}
drawFrame(0.35);

previewBtn.onclick = () => {
  vid.style.display = 'none';
  cv.style.display = 'block';
  const startMs = performance.now();
  st.textContent = 'Воспроизведение превью (' + totalDur.toFixed(1) + ' сек)...';
  function tick() {
    const elapsed = (performance.now() - startMs) / 1000;
    if (elapsed >= totalDur) { drawFrame(totalDur - 0.01); st.textContent = 'Превью завершено'; return; }
    drawFrame(elapsed);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
};

function pickMimeType() {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9', 'video/webm', 'video/mp4'];
  for (const c of candidates) {
    try { if (MediaRecorder.isTypeSupported(c)) return c; } catch {}
  }
  return '';
}

async function renderVideo() {
  errBox.style.display = 'none';
  renderBtn.disabled = true;
  previewBtn.disabled = true;
  vid.style.display = 'none';
  cv.style.display = 'block';
  dl.style.display = 'none';

  try {
    if (typeof MediaRecorder === 'undefined' || typeof cv.captureStream !== 'function') {
      throw new Error('Ваш браузер не поддерживает MediaRecorder / canvas.captureStream для записи видео.');
    }
    st.textContent = 'Рендерю видео + синт-бит (' + totalDur.toFixed(1) + ' сек)...';
    let audioCtx = null;
    const canvasTracks = cv.captureStream(30).getVideoTracks();
    const tracks = [...canvasTracks];
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        audioCtx = new AC();
        const dest = audioCtx.createMediaStreamDestination();
        const beatSec = 60 / (SPEC.bpm || 126);
        const now0 = audioCtx.currentTime + 0.05;
        for (let bt = 0; bt < totalDur; bt += beatSec) {
          const osc = audioCtx.createOscillator();
          const g = audioCtx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(145, now0 + bt);
          osc.frequency.exponentialRampToValueAtTime(42, now0 + bt + 0.14);
          g.gain.setValueAtTime(0.32, now0 + bt);
          g.gain.exponentialRampToValueAtTime(0.001, now0 + bt + 0.18);
          osc.connect(g); g.connect(dest);
          osc.start(now0 + bt); osc.stop(now0 + bt + 0.2);
        }
        tracks.push(...dest.stream.getAudioTracks());
      }
    } catch {}

    const mime = pickMimeType();
    let stream;
    let rec;
    try {
      stream = new MediaStream(tracks);
      rec = mime
        ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 })
        : new MediaRecorder(stream);
    } catch {
      stream = new MediaStream(canvasTracks);
      rec = mime
        ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 })
        : new MediaRecorder(stream);
    }

    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const donePromise = new Promise((resolve) => {
      rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || mime || 'video/webm' }));
    });
    rec.start(250);
    const startMs = performance.now();
    await new Promise((resolve) => {
      function step() {
        const elapsed = (performance.now() - startMs) / 1000;
        if (elapsed >= totalDur) { drawFrame(totalDur - 0.01); resolve(); return; }
        drawFrame(elapsed);
        st.textContent = 'Рендер: ' + Math.min(100, Math.round((elapsed / totalDur) * 100)) + '%';
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });
    rec.stop();
    if (audioCtx) audioCtx.close().catch(() => {});
    const blob = await donePromise;
    const url = URL.createObjectURL(blob);
    const ext = (blob.type || '').includes('mp4') ? 'mp4' : 'webm';
    vid.src = url; vid.style.display = 'block'; cv.style.display = 'none';
    dl.href = url; dl.download = 'igseek-video.' + ext; dl.style.display = 'inline-block';
    replayBtn.style.display = 'inline-block';
    renderBtn.style.display = 'none';
    st.textContent = 'Готово (' + Math.round(blob.size / 1024) + ' КБ · .' + ext + ')';
  } catch (e) {
    errBox.textContent = e && e.message ? e.message : 'Ошибка рендера видео';
    errBox.style.display = 'block';
    st.textContent = 'Ошибка рендера';
  } finally {
    renderBtn.disabled = false;
    previewBtn.disabled = false;
  }
}
renderBtn.onclick = renderVideo;
replayBtn.onclick = () => { renderBtn.style.display = 'inline-block'; renderBtn.disabled = false; renderVideo(); };
</script>
</body>
</html>`;
}

export function renderVideoWatchHtml(jobId: string, proof = ""): string {
  const safeId = String(jobId || "").replace(/[^a-zA-Z0-9_.:-]/g, "");
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>IGseek · Video Player</title><style>
  body { margin:0; min-height:100vh; background:#08080b; color:#f6f4ef; font-family:system-ui,-apple-system,sans-serif; display:grid; place-items:center; padding:20px; }
  .card { width:100%; max-width:920px; background:#111117; border:1px solid rgba(255,255,255,.12); border-radius:20px; padding:24px; box-shadow:0 24px 60px rgba(0,0,0,.6); }
  .top { display:flex; align-items:center; justify-content:space-between; margin-bottom:16px; }
  .brand { font-weight:700; letter-spacing:.18em; font-size:13px; color:#e6192e; }
  .status { font-size:13px; color:#a8acb8; }
  video { width:100%; border-radius:14px; background:#000; display:none; max-height:72vh; }
  .loader { height:320px; border-radius:14px; background:#09090d; border:1px dashed rgba(255,255,255,.14); display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12px; color:#c8ccd6; }
  .spin { width:34px; height:34px; border:3px solid rgba(230,25,46,.25); border-top-color:#e6192e; border-radius:50%; animation:sp .9s linear infinite; }
  @keyframes sp { to { transform:rotate(360deg); } }
  .actions { margin-top:16px; display:none; gap:12px; }
  .btn { display:inline-block; background:#e6192e; color:#fff; text-decoration:none; padding:10px 18px; border-radius:10px; font-weight:600; font-size:14px; }
</style></head><body><div class="card">
  <div class="top">
    <span class="brand">IGSEEK · AI VIDEO</span>
    <span class="status" id="st">Проверяю статус генерации...</span>
  </div>
  <div class="loader" id="ld"><div class="spin"></div><div id="ldText">Видео рендерится на сервере ApiMira...</div></div>
  <video id="vid" controls autoplay playsinline loop></video>
  <div class="actions" id="act"><a class="btn" id="dl" href="#" download="igseek-video.mp4">Скачать MP4</a></div>
</div><script>
const jobId = ${safeInlineJson(safeId)};
const proof = ${safeInlineJson(proof)};
const st = document.getElementById('st');
const ld = document.getElementById('ld');
const ldText = document.getElementById('ldText');
const vid = document.getElementById('vid');
const act = document.getElementById('act');
const dl = document.getElementById('dl');
async function check() {
  try {
    const r = await fetch('/api/video/status?id=' + encodeURIComponent(jobId) + '&proof=' + encodeURIComponent(proof), {credentials:'omit',cache:'no-store'});
    if(r.status===401||r.status===403){st.textContent="Link expired or access denied";return;}
    if(!r.ok)throw new Error("Status unavailable");
    const d = await r.json();
    if (d.videoUrl && (/^https?:\/\//i.test(String(d.videoUrl)) || String(d.videoUrl).startsWith('/'))) {
      st.textContent = 'Готово';
      ld.style.display = 'none';
      vid.src = String(d.videoUrl);
      vid.style.display = 'block';
      dl.href = String(d.videoUrl);
      act.style.display = 'flex';
      return;
    }
    if (d.error || d.status === 'failed' || d.status === 'expired') {
      st.textContent = 'Ошибка';
      ldText.textContent = d.error || 'Не удалось сгенерировать видео.';
      return;
    }
    st.textContent = 'Статус: ' + (d.status || 'processing');
    setTimeout(check, 3000);
  } catch (e) {
    st.textContent = 'Повторная проверка...';
    setTimeout(check, 3500);
  }
}
check();
</script></body></html>`;
}

export interface ParsedChatVideoRequest {
  mode: "code" | "apimira";
  prompt: string;
  seconds: number;
  model?: string;
}

export function parseChatVideoRequest(body: any): ParsedChatVideoRequest | null {
  if (!body || body.workspace === "engine" || !Array.isArray(body.messages)) return null;
  const lastUser = [...body.messages]
    .reverse()
    .find((m) => m && m.role === "user" && typeof m.content === "string");
  const text = lastUser ? String(lastUser.content).trim() : "";
  if (!text) return null;

  const isCodeVideo = Boolean(body.codeVideoMode) || CODE_VIDEO_INTENT_RE.test(text);
  const isAiVideo = Boolean(body.videoMode) || VIDEO_INTENT_RE.test(text);
  if (!isCodeVideo && !isAiVideo) return null;

  const secMatch = text.match(/(?:на\s+)?(\d{1,2})\s*(?:сек(?:унд[уы]?)?|s\b|sec\b)/i);
  const seconds = secMatch ? Math.min(15, Math.max(4, Number(secMatch[1]))) : isCodeVideo ? 10 : 5;
  let model: string | undefined;
  if (/\bveo\b/i.test(text)) model = "google/veo-3.1-fast";
  else if (/\bseedance\b/i.test(text)) model = "bytedance/seedance-2.0-fast";
  else if (/\bwan\b/i.test(text)) model = "alibaba/wan-2.6";

  const cleanPrompt =
    text
      .replace(CODE_VIDEO_INTENT_RE, "")
      .replace(VIDEO_INTENT_RE, "")
      .replace(/^[\s:,\-—]+/, "")
      .trim() || text;

  return {
    mode: isCodeVideo ? "code" : "apimira",
    prompt: cleanPrompt,
    seconds,
    model,
  };
}

export function handleChatVideoStream(
  videoReq: ParsedChatVideoRequest,
  origin: string,
  uid: string | null,
  signal?: AbortSignal,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (text: string) => {
        controller.enqueue(encoder.encode(`event: delta\ndata: ${JSON.stringify(text)}\n\n`));
      };
      let closed=false;
      const done = () => {
        if(closed)return;closed=true;
        controller.enqueue(encoder.encode("event: done\ndata: 1\n\n"));
        try {
          controller.close();
        } catch {}
      };

      try {
        controller.enqueue(encoder.encode(": connected\n\n"));
        const { apiKey: apimiraKey } = getApimiraVideoCredentials();

        // Automatically serve Code Video Studio if user asked for code video OR cloud key is unavailable
        if (videoReq.mode === "code" || !apimiraKey) {
          if (videoReq.mode !== "code" && !apimiraKey) {
            emit(
              `Облачные AI-видеогенераторы (**Wan 2.6 / Veo 3.1 / Seedance 2.0**) отключены на сервере (` +
                "`APIMIRA_API_KEY` не задан).\n\nЗапускаю бесплатную **Kinetic Code Video Studio** (1280×720, 30 fps, WebM/MP4 прямо в браузере):\n\n",
            );
          } else {
            emit(
              `Собираю программный кинетический ролик (**${videoReq.seconds} сек**, 1280×720, 30 fps) в **Code Video Studio**...\n\n`,
            );
          }

          const spec = uid ? await generateCodeVideoSpec(videoReq.prompt.slice(0,4000), videoReq.seconds) : buildDeterministicCodeVideoSpec(videoReq.prompt.slice(0,4000), videoReq.seconds);
          const encoded = Buffer.from(JSON.stringify(spec), "utf8").toString("base64url");
          const studioUrl = `${origin}/api/video/studio?spec=${encodeURIComponent(encoded)}`;
          const sceneList = spec.scenes
            .map((s, i) => `${i + 1}. **${s.headline}** (${s.duration}s${s.sub ? ` — ${s.sub}` : ""})`)
            .join("\n");
          emit(
            `**Сценарий готов (${spec.title}, ${spec.bpm} BPM):**\n${sceneList}\n\n[Открыть Kinetic Video Studio и скачать видео](${studioUrl})\n`,
          );
          done();
          return;
        }

        if (!uid) {
          emit(
            "Чтобы запускать облачную AI-генерацию видео через ApiMira, войдите в аккаунт IGseek.\n\nДля бесплатного программного ролика без ключа нажмите **Студия видео (код)** или напишите: *«Сделай видео через код: ...»*\n",
          );
          done();
          return;
        }

        const lastLaunch = videoCooldownByUid.get(uid) || 0;
        if (Date.now() - lastLaunch < 25_000) {
          emit("Подождите 25 секунд перед повторным запуском облачной генерации видео.\n");
          done();
          return;
        }
        videoCooldownByUid.set(uid, Date.now());

        emit(`Облачная генерация видео запущена (**${videoReq.seconds} сек**)...\n\n`);
        ensureVideoSigning();
        const created = await createApimiraVideoJob(videoReq);
        const proof=createVideoProof(created.id,uid);
        const watchUrl = `${origin}/api/video/watch?id=${encodeURIComponent(created.id)}&proof=${encodeURIComponent(proof)}`;
        if (created.videoUrl) {
          emit(
            `Видео готово (${created.model}, ${created.seconds} сек):\n\n[Смотреть в плеере IGseek](${watchUrl}) · [Скачать MP4](${created.videoUrl})\n`,
          );
          done();
          return;
        }

        emit(`Модель: \`${created.model}\` · Задача: \`${created.id}\`\nОжидаю рендер видео...\n`);
        const deadline = Date.now() + 45_000;
        let finalUrl: string | null = null;
        let finalErr: string | null = null;
        while (Date.now() < deadline && !signal?.aborted) {
          await new Promise((r) => setTimeout(r, 2800));
          if (signal?.aborted) break;
          controller.enqueue(encoder.encode(": keepalive\n\n"));
          try {
            const st = await pollApimiraVideoJob(created.id);
            if (st.videoUrl) {
              finalUrl = st.videoUrl;
              break;
            }
            if (st.error || st.status === "failed" || st.status === "expired") {
              finalErr = st.error || "Генерация видео завершилась с ошибкой.";
              break;
            }
          } catch {}
        }

        if (finalUrl) {
          emit(`\n**Видео готово!**\n\n[Открыть в плеере IGseek](${watchUrl}) · [Скачать MP4](${finalUrl})\n`);
        } else if (finalErr) {
          emit(`\nНе удалось сгенерировать облачное видео: ${finalErr}\n`);
        } else {
          emit(
            `\nВидео ещё рендерится на сервере (обычно 40–90 сек).\n\n[Открыть плеер IGseek — видео появится автоматически](${watchUrl})\n`,
          );
        }
      } catch (err: any) {
        emit(`\nОшибка генерации видео: ${err?.message || "неизвестная ошибка"}\n`);
      } finally {
        done();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-igseek-route": videoReq.mode === "code" ? "code-video-studio" : "apimira-video",
    },
  });
}
