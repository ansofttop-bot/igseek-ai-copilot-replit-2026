import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { getWritableDataDir } from "./server-data-dir";
import { assertSafePublicUrl, safeFetchPublicUrl } from "./ssrf-guard";

export type LocalModelSource = "huggingface" | "ollama-gguf" | "onnx-web";

export interface LocalModelEntry {
  id: string;
  name: string;
  source: LocalModelSource;
  sourceLabel: string;
  repoId: string;
  filename: string;
  downloadUrl: string;
  homepageUrl: string;
  license: string;
  licenseUrl?: string;
  quantization: string;
  format: "GGUF" | "ONNX" | "Safetensors";
  sizeBytes: number;
  sha256: string | null;
  minRamGb: number;
  minVramGb: number;
  contextLength: number;
  family: string;
  description: string;
  ollamaCommand?: string;
  requiresToken?: boolean;
}

export interface LocalDownloadJob {
  id: string;
  modelId: string;
  repoId: string;
  filename: string;
  source: LocalModelSource;
  license: string;
  minRamGb: number;
  minVramGb: number;
  quantization: string;
  url: string;
  filePath: string;
  partPath: string;
  status: "queued" | "downloading" | "verifying" | "paused" | "completed" | "cancelled" | "error";
  bytesDownloaded: number;
  totalBytes: number;
  resumedFromBytes: number;
  supportsRange: boolean;
  speedBps: number;
  etaSec: number | null;
  expectedSha256: string | null;
  actualSha256: string | null;
  integrityStatus: "unverified" | "verified" | "mismatch" | "computed_no_expected";
  error: string | null;
  errorCode: string | null;
  startedAt: string;
  updatedAt: string;
}

export interface StoredLocalModelFile {
  filename: string;
  filePath: string;
  sizeBytes: number;
  isPartial: boolean;
  meta: {
    modelId?: string;
    repoId?: string;
    source?: string;
    license?: string;
    quantization?: string;
    minRamGb?: number;
    minVramGb?: number;
    expectedSha256?: string | null;
    actualSha256?: string | null;
    integrityStatus?: string;
    downloadUrl?: string;
    totalBytes?: number;
    completedAt?: string;
  } | null;
  updatedAt: string;
}

export const CURATED_LOCAL_MODELS: LocalModelEntry[] = [
  {
    id: "qwen2.5-0.5b-instruct-q4_k_m",
    name: "Qwen 2.5 0.5B Instruct (Q4_K_M)",
    source: "huggingface",
    sourceLabel: "Hugging Face · GGUF",
    repoId: "Qwen/Qwen2.5-0.5B-Instruct-GGUF",
    filename: "qwen2.5-0.5b-instruct-q4_k_m.gguf",
    downloadUrl: "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf",
    homepageUrl: "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF",
    license: "Apache-2.0",
    quantization: "Q4_K_M",
    format: "GGUF",
    sizeBytes: 491_000_000,
    sha256: null,
    minRamGb: 4,
    minVramGb: 1,
    contextLength: 32768,
    family: "Qwen 2.5",
    description: "Ультра-лёгкая модель для быстрого локального запуска на ноутбуках и слабом GPU/CPU.",
    ollamaCommand: "ollama run qwen2.5:0.5b",
  },
  {
    id: "qwen2.5-3b-instruct-q4_k_m",
    name: "Qwen 2.5 3B Instruct (Q4_K_M)",
    source: "huggingface",
    sourceLabel: "Hugging Face · GGUF",
    repoId: "Qwen/Qwen2.5-3B-Instruct-GGUF",
    filename: "qwen2.5-3b-instruct-q4_k_m.gguf",
    downloadUrl: "https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf",
    homepageUrl: "https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF",
    license: "Qwen Research License (check commercial terms)",
    quantization: "Q4_K_M",
    format: "GGUF",
    sizeBytes: 2_100_000_000,
    sha256: null,
    minRamGb: 6,
    minVramGb: 3,
    contextLength: 32768,
    family: "Qwen 2.5",
    description: "Сбалансированная компактная модель для чата, кода и русского/английского языков.",
    ollamaCommand: "ollama run qwen2.5:3b",
  },
  {
    id: "llama-3.2-1b-instruct-q4_k_m",
    name: "Llama 3.2 1B Instruct (Q4_K_M)",
    source: "ollama-gguf",
    sourceLabel: "Hugging Face / Ollama Mirror · GGUF",
    repoId: "bartowski/Llama-3.2-1B-Instruct-GGUF",
    filename: "Llama-3.2-1B-Instruct-Q4_K_M.gguf",
    downloadUrl: "https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf",
    homepageUrl: "https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF",
    license: "Llama 3.2 Community License",
    quantization: "Q4_K_M",
    format: "GGUF",
    sizeBytes: 808_000_000,
    sha256: null,
    minRamGb: 4,
    minVramGb: 2,
    contextLength: 131072,
    family: "Llama 3.2",
    description: "Быстрая компактная модель с длинным контекстом для edge и локальных задач.",
    ollamaCommand: "ollama run llama3.2:1b",
  },
  {
    id: "deepseek-r1-distill-qwen-1.5b-q4_k_m",
    name: "DeepSeek-R1-Distill-Qwen-1.5B (Q4_K_M)",
    source: "huggingface",
    sourceLabel: "Hugging Face · GGUF",
    repoId: "bartowski/DeepSeek-R1-Distill-Qwen-1.5B-GGUF",
    filename: "DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf",
    downloadUrl:
      "https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-1.5B-GGUF/resolve/main/DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf",
    homepageUrl: "https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-1.5B-GGUF",
    license: "MIT",
    quantization: "Q4_K_M",
    format: "GGUF",
    sizeBytes: 1_120_000_000,
    sha256: null,
    minRamGb: 6,
    minVramGb: 2,
    contextLength: 32768,
    family: "DeepSeek-R1",
    description: "Локальная reasoning-модель (MIT) на базе дистилляции DeepSeek-R1 в Qwen 1.5B.",
    ollamaCommand: "ollama run deepseek-r1:1.5b",
  },
  {
    id: "gemma-2-2b-it-q4_k_m",
    name: "Gemma 2 2B Instruct (Q4_K_M)",
    source: "huggingface",
    sourceLabel: "Hugging Face · GGUF",
    repoId: "bartowski/gemma-2-2b-it-GGUF",
    filename: "gemma-2-2b-it-Q4_K_M.gguf",
    downloadUrl: "https://huggingface.co/bartowski/gemma-2-2b-it-GGUF/resolve/main/gemma-2-2b-it-Q4_K_M.gguf",
    homepageUrl: "https://huggingface.co/bartowski/gemma-2-2b-it-GGUF",
    license: "Gemma Terms of Use",
    quantization: "Q4_K_M",
    format: "GGUF",
    sizeBytes: 1_710_000_000,
    sha256: null,
    minRamGb: 6,
    minVramGb: 3,
    contextLength: 8192,
    family: "Gemma 2",
    description: "Лёгкая высокоточная модель Google Gemma 2 2B для локального llama.cpp/LM Studio.",
    ollamaCommand: "ollama run gemma2:2b",
  },
  {
    id: "phi-3.5-mini-instruct-q4_k_m",
    name: "Phi-3.5 Mini Instruct (Q4_K_M)",
    source: "ollama-gguf",
    sourceLabel: "Hugging Face / Ollama · GGUF",
    repoId: "bartowski/Phi-3.5-mini-instruct-GGUF",
    filename: "Phi-3.5-mini-instruct-Q4_K_M.gguf",
    downloadUrl: "https://huggingface.co/bartowski/Phi-3.5-mini-instruct-GGUF/resolve/main/Phi-3.5-mini-instruct-Q4_K_M.gguf",
    homepageUrl: "https://huggingface.co/bartowski/Phi-3.5-mini-instruct-GGUF",
    license: "MIT",
    quantization: "Q4_K_M",
    format: "GGUF",
    sizeBytes: 2_390_000_000,
    sha256: null,
    minRamGb: 8,
    minVramGb: 4,
    contextLength: 131072,
    family: "Phi-3.5",
    description: "Сильная 3.8B-модель Microsoft с лицензией MIT для кода, логики и RAG.",
    ollamaCommand: "ollama run phi3.5",
  },
  {
    id: "whisper-tiny-ggml",
    name: "Whisper Tiny (ggml-tiny.bin STT)",
    source: "onnx-web",
    sourceLabel: "Hugging Face · whisper.cpp / Local STT",
    repoId: "ggerganov/whisper.cpp",
    filename: "ggml-tiny.bin",
    downloadUrl: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin",
    homepageUrl: "https://huggingface.co/ggerganov/whisper.cpp",
    license: "MIT",
    quantization: "FP16",
    format: "GGUF",
    sizeBytes: 77_700_000,
    sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
    minRamGb: 2,
    minVramGb: 1,
    contextLength: 1500,
    family: "Whisper STT",
    description: "Компактная офлайн-модель распознавания речи (~78 МБ) для whisper.cpp и локальных тестов.",
  },
];

export function sanitizeModelFilename(raw: string): string {
  const base = path.basename(String(raw || "model.gguf").trim());
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  return safe || `model_${Date.now()}.gguf`;
}

export function isValidHfRepoId(repoId: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,90}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}$/.test(repoId.trim());
}

export function isHuggingFaceHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "huggingface.co" || host.endsWith(".huggingface.co");
  } catch {
    return false;
  }
}

export function isAllowedDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "huggingface.co" ||
      host.endsWith(".huggingface.co") ||
      host.endsWith(".hf.co") ||
      host === "cdn-lfs.hf.co" ||
      host === "cdn-lfs-us-1.hf.co" ||
      host === "registry.ollama.ai" ||
      host === "github.com" ||
      host === "objects.githubusercontent.com"
    );
  } catch {
    return false;
  }
}

export interface HfRepoInspection {
  repoId: string;
  license: string;
  gated: boolean | string;
  privateRepo: boolean;
  downloads: number;
  likes: number;
  files: Array<{
    filename: string;
    sizeBytes: number;
    sha256: string | null;
    quantization: string;
    downloadUrl: string;
    minRamGb: number;
    minVramGb: number;
  }>;
}

function inferQuantFromFilename(name: string): string {
  const m = name.match(/(Q[1-8]_[A-Z0-9_]+|IQ[1-4]_[A-Z]+|F16|F32|BF16|FP16|INT4|INT8)/i);
  return m ? m[1].toUpperCase() : name.endsWith(".onnx") ? "ONNX" : "Native";
}

function estimateRequirements(sizeBytes: number): { minRamGb: number; minVramGb: number } {
  const gb = sizeBytes / (1024 ** 3);
  return {
    minRamGb: Math.max(2, Math.ceil(gb * 1.6 + 2)),
    minVramGb: Math.max(1, Math.ceil(gb * 1.25)),
  };
}

export interface HfModelSearchResult {
  id: string;
  downloads: number;
  likes: number;
  license: string;
  pipelineTag: string;
}

export async function searchHuggingFaceModels(
  rawQuery: string,
  hfToken?: string,
): Promise<HfModelSearchResult[]> {
  const query = String(rawQuery || "").trim().slice(0, 120);
  if (query.length < 2) {
    throw new Error("Введите минимум 2 символа для поиска модели.");
  }
  const headers: Record<string, string> = { accept: "application/json" };
  const token = (hfToken || process.env.HF_TOKEN || "").trim();
  if (token) headers.authorization = `Bearer ${token}`;

  const params = new URLSearchParams({
    search: query,
    filter: "gguf",
    sort: "downloads",
    direction: "-1",
    limit: "15",
  });
  const res = await fetch(`https://huggingface.co/api/models?${params.toString()}`, {
    headers,
    signal: AbortSignal.timeout(12_000),
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error("Hugging Face отклонил запрос. Проверьте HF read-токен.");
  }
  if (!res.ok) {
    throw new Error(`Ошибка поиска Hugging Face (HTTP ${res.status}).`);
  }
  const data = await res.json() as any;
  if (!Array.isArray(data)) return [];
  return data
    .filter((item: any) => typeof item?.id === "string" && item.id.includes("/"))
    .map((item: any) => ({
      id: String(item.id),
      downloads: Number(item.downloads || 0),
      likes: Number(item.likes || 0),
      license: String(item.cardData?.license || ""),
      pipelineTag: String(item.pipeline_tag || ""),
    }));
}

export async function inspectHuggingFaceRepo(
  rawRepoId: string,
  hfToken?: string,
): Promise<HfRepoInspection> {
  const repoId = String(rawRepoId || "").trim().replace(/^https?:\/\/huggingface\.co\//i, "").replace(/\/+$/, "");
  if (!isValidHfRepoId(repoId)) {
    throw new Error("Неверный формат репозитория Hugging Face (ожидается owner/repo).");
  }

  const headers: Record<string, string> = { accept: "application/json" };
  const token = (hfToken || process.env.HF_TOKEN || "").trim();
  if (token) headers.authorization = `Bearer ${token}`;

  const res = await fetch(`https://huggingface.co/api/models/${repoId}?blobs=true`, {
    headers,
    signal: AbortSignal.timeout(12_000),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error(
      `Репозиторий "${repoId}" закрыт или требует принятия лицензии (HTTP ${res.status}). Передайте HF read-токен (только для запроса, не сохраняется).`,
    );
  }
  if (res.status === 404) {
    throw new Error(`Репозиторий "${repoId}" не найден на Hugging Face (HTTP 404).`);
  }
  if (!res.ok) {
    throw new Error(`Ошибка Hugging Face API (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as any;
  const tags: string[] = Array.isArray(data?.tags) ? data.tags : [];
  const licenseTag = tags.find((t) => typeof t === "string" && t.startsWith("license:"));
  const license =
    (typeof data?.cardData?.license === "string" && data.cardData.license) ||
    (licenseTag ? licenseTag.replace(/^license:/, "") : "") ||
    "Смотрите LICENSE в репозитории";

  const siblings: any[] = Array.isArray(data?.siblings) ? data.siblings : [];
  const weightFiles = siblings
    .filter((s) => typeof s?.rfilename === "string" && /\.(gguf|onnx|safetensors|bin)$/i.test(s.rfilename))
    .map((s) => {
      const filename = String(s.rfilename);
      const sizeBytes = Number(s?.lfs?.size ?? s?.size ?? 0);
      const sha256 = typeof s?.lfs?.sha256 === "string" ? s.lfs.sha256 : typeof s?.lfs?.oid === "string" ? s.lfs.oid : null;
      const req = estimateRequirements(sizeBytes);
      return {
        filename,
        sizeBytes,
        sha256,
        quantization: inferQuantFromFilename(filename),
        downloadUrl: `https://huggingface.co/${repoId}/resolve/main/${filename.split("/").map(encodeURIComponent).join("/")}`,
        ...req,
      };
    })
    .sort((a, b) => a.sizeBytes - b.sizeBytes);

  return {
    repoId,
    license,
    gated: Boolean(data?.gated) ? data.gated : false,
    privateRepo: Boolean(data?.private),
    downloads: Number(data?.downloads || 0),
    likes: Number(data?.likes || 0),
    files: weightFiles,
  };
}

export async function computeFileSha256(filePath: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

export class LocalModelDownloadManager {
  private readonly baseDir: string;
  private readonly jobs = new Map<string, LocalDownloadJob>();
  private readonly aborters = new Map<string, AbortController>();

  constructor(customBaseDir?: string, private readonly transport: typeof safeFetchPublicUrl = safeFetchPublicUrl) {
    this.baseDir = customBaseDir || path.join(getWritableDataDir(), "local-models");
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  getModelsDir(): string {
    return this.baseDir;
  }

  getStorageMode(): "ephemeral" | "configured" | "local" {
    if (process.env.VERCEL === "1" || process.env.AWS_LAMBDA_FUNCTION_NAME) {
      return (process.env.DATA_DIR || "").trim() ? "configured" : "ephemeral";
    }
    return "local";
  }

  private getMetaPath(safeFilename: string): string {
    return path.join(this.baseDir, `${safeFilename}.meta.json`);
  }

  async listStoredFiles(): Promise<StoredLocalModelFile[]> {
    await fsp.mkdir(this.baseDir, { recursive: true });
    const entries = await fsp.readdir(this.baseDir, { withFileTypes: true });
    const result: StoredLocalModelFile[] = [];

    for (const ent of entries) {
      if (!ent.isFile() || ent.name.endsWith(".meta.json")) continue;
      const isPartial = ent.name.endsWith(".part");
      const canonicalName = isPartial ? ent.name.slice(0, -5) : ent.name;
      const fullPath = path.join(this.baseDir, ent.name);
      const stat = await fsp.stat(fullPath).catch(() => null);
      if (!stat) continue;

      let meta: StoredLocalModelFile["meta"] = null;
      try {
        const raw = await fsp.readFile(this.getMetaPath(canonicalName), "utf8");
        meta = JSON.parse(raw);
      } catch {}

      result.push({
        filename: ent.name,
        filePath: fullPath,
        sizeBytes: stat.size,
        isPartial,
        meta,
        updatedAt: stat.mtime.toISOString(),
      });
    }

    result.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return result;
  }

  getJobs(): LocalDownloadJob[] {
    return Array.from(this.jobs.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getJob(jobId: string): LocalDownloadJob | null {
    return this.jobs.get(jobId) || null;
  }

  async startOrResumeDownload(params: {
    modelId?: string;
    repoId?: string;
    filename: string;
    downloadUrl: string;
    source?: LocalModelSource;
    license?: string;
    quantization?: string;
    minRamGb?: number;
    minVramGb?: number;
    expectedSha256?: string | null;
    totalBytes?: number;
    hfToken?: string;
    allowCustomUrl?: boolean;
  }): Promise<LocalDownloadJob> {
    await fsp.mkdir(this.baseDir, { recursive: true });
    const url = String(params.downloadUrl || "").trim();
    if (!url || !isAllowedDownloadUrl(url)) {
      throw new Error(
        "Недопустимый URL источника. Разрешены только HTTPS-источники Hugging Face, Ollama Registry и GitHub Releases.",
      );
    }
    await assertSafePublicUrl(url);

    const safeFilename = sanitizeModelFilename(params.filename);
    const filePath = path.join(this.baseDir, safeFilename);
    const partPath = path.join(this.baseDir, `${safeFilename}.part`);

    // Prevent concurrent downloads of the same filename
    for (const existing of this.jobs.values()) {
      if (
        existing.filename === safeFilename &&
        (existing.status === "downloading" || existing.status === "verifying" || existing.status === "queued")
      ) {
        return existing;
      }
    }

    const existingPartStat = await fsp.stat(partPath).catch(() => null);
    let resumeOffset = existingPartStat && existingPartStat.size > 0 ? existingPartStat.size : 0;
    if(resumeOffset){
      const meta=await fsp.readFile(this.getMetaPath(safeFilename),"utf8").then(JSON.parse).catch(()=>null);
      if(!meta || meta.downloadUrl!==url || (params.expectedSha256 && meta.expectedSha256!==String(params.expectedSha256).toLowerCase())){await fsp.unlink(partPath);resumeOffset=0;}
    }

    const jobId = `dl_${crypto.randomBytes(6).toString("hex")}`;
    const now = new Date().toISOString();
    const expectedSha = params.expectedSha256 ? String(params.expectedSha256).trim().toLowerCase() : null;
    if(expectedSha && !/^[a-f0-9]{64}$/.test(expectedSha)) throw new Error("Invalid SHA-256");

    const job: LocalDownloadJob = {
      id: jobId,
      modelId: params.modelId || safeFilename,
      repoId: params.repoId || "custom",
      filename: safeFilename,
      source: params.source || "huggingface",
      license: params.license || "Смотрите страницу модели",
      minRamGb: Number(params.minRamGb || 4),
      minVramGb: Number(params.minVramGb || 2),
      quantization: params.quantization || inferQuantFromFilename(safeFilename),
      url,
      filePath,
      partPath,
      status: "downloading",
      bytesDownloaded: resumeOffset,
      totalBytes: Number(params.totalBytes || 0),
      resumedFromBytes: resumeOffset,
      supportsRange: true,
      speedBps: 0,
      etaSec: null,
      expectedSha256: expectedSha,
      actualSha256: null,
      integrityStatus: "unverified",
      error: null,
      errorCode: null,
      startedAt: now,
      updatedAt: now,
    };

    // Persist sidecar metadata (never persisting any token!)
    await fsp.writeFile(
      this.getMetaPath(safeFilename),
      JSON.stringify(
        {
          modelId: job.modelId,
          repoId: job.repoId,
          source: job.source,
          license: job.license,
          quantization: job.quantization,
          minRamGb: job.minRamGb,
          minVramGb: job.minVramGb,
          expectedSha256: expectedSha,
          downloadUrl: url,
          totalBytes: job.totalBytes,
        },
        null,
        2,
      ),
    );

    const controller = new AbortController();
    this.jobs.set(jobId, job);
    this.aborters.set(jobId, controller);

    // Run download asynchronously in background
    void this.runDownloadLoop(job, controller, params.hfToken).finally(() => {
      this.aborters.delete(jobId);
    });

    return job;
  }

  private async runDownloadLoop(
    job: LocalDownloadJob,
    controller: AbortController,
    hfToken?: string,
  ): Promise<void> {
    try {
      const headers: Record<string, string> = {
        "user-agent": "IGseek-LocalModelHub/1.0",
      };
      const effectiveToken = (hfToken || process.env.HF_TOKEN || "").trim();
      if (effectiveToken && isHuggingFaceHost(job.url)) {
        headers.authorization = `Bearer ${effectiveToken}`;
      }
      if (job.resumedFromBytes > 0) {
        headers.range = `bytes=${job.resumedFromBytes}-`;
      }

      const res = await this.transport(job.url, {headers,signal:controller.signal}, {maxRedirects:5});

      if (res.status === 401 || res.status === 403) {
        job.status = "error";
        job.errorCode = `HTTP_${res.status}`;
        job.error =
          "Доступ ограничен (HTTP " +
          res.status +
          "). Для gated-моделей примите лицензию на Hugging Face и укажите read-токен (в памяти запроса, без сохранения на диск).";
        job.updatedAt = new Date().toISOString();
        return;
      }

      if (res.status === 404) {
        job.status = "error";
        job.errorCode = "HTTP_404";
        job.error = "Файл модели не найден по указанному URL (HTTP 404). Проверьте имя файла/репозитория.";
        job.updatedAt = new Date().toISOString();
        return;
      }

      if (res.status === 429) {
        job.status = "error";
        job.errorCode = "HTTP_429";
        job.error = "Превышен лимит запросов (HTTP 429). Повторите через несколько секунд — прогресс сохранён для докачки.";
        job.updatedAt = new Date().toISOString();
        return;
      }

      if (res.status === 416 && job.resumedFromBytes > 0) {
        const complete = /^bytes \*\/(\d+)$/.exec(res.headers.get("content-range")||"");
        if(!complete || Number(complete[1])!==job.resumedFromBytes || !job.expectedSha256) throw new Error("Unconfirmed partial download; restart required");
        job.totalBytes=Number(complete[1]);
        await this.finalizeIntegrity(job);
        return;
      }

      if (!res.ok || !res.body) {
        job.status = "error";
        job.errorCode = `HTTP_${res.status}`;
        job.error = `Ошибка сервера загрузки (HTTP ${res.status}).`;
        job.updatedAt = new Date().toISOString();
        return;
      }

      const isPartial = res.status === 206;
      if(isPartial){const range=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers.get("content-range")||"");if(!range || Number(range[1])!==job.resumedFromBytes || Number(range[2])<Number(range[1]) || Number(range[2])>=Number(range[3])) throw new Error("Invalid Content-Range");}
      job.supportsRange = isPartial || res.headers.get("accept-ranges") === "bytes";

      // If server ignored Range header and sent HTTP 200, restart write from byte 0
      const writeFlags = isPartial && job.resumedFromBytes > 0 ? "a" : "w";
      if (writeFlags === "w") {
        job.resumedFromBytes = 0;
        job.bytesDownloaded = 0;
      }

      const contentLengthHeader = Number(res.headers.get("content-length") || 0);
      const contentRange = res.headers.get("content-range") || "";
      const totalMatch = contentRange.match(/\/(\d+)\s*$/);
      if (totalMatch) {
        job.totalBytes = Number(totalMatch[1]);
      } else if (contentLengthHeader > 0) {
        job.totalBytes = job.resumedFromBytes + contentLengthHeader;
      }

      const etagSha = res.headers.get("x-linked-etag") || res.headers.get("etag") || "";
      const shaHeader = res.headers.get("x-checksum-sha256") || "";
      if (!job.expectedSha256) {
        if (/^[a-f0-9]{64}$/i.test(shaHeader.trim())) {
          job.expectedSha256 = shaHeader.trim().toLowerCase();
        } else if (/^"?[a-f0-9]{64}"?$/i.test(etagSha.trim())) {
          job.expectedSha256 = etagSha.replace(/"/g, "").trim().toLowerCase();
        }
      }

      let windowBytes = 0;
      let windowStartMs = Date.now();
      const writeStream = fs.createWriteStream(job.partPath, { flags: writeFlags });
      const meter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          job.bytesDownloaded += chunk.length;
          windowBytes += chunk.length;
          const nowMs = Date.now();
          const dtSec = (nowMs - windowStartMs) / 1000;
          if (dtSec >= 0.35) {
            job.speedBps = Math.round(windowBytes / dtSec);
            job.etaSec =
              job.totalBytes > 0 && job.speedBps > 0
                ? Math.max(0, Math.ceil((job.totalBytes - job.bytesDownloaded) / job.speedBps))
                : null;
            windowBytes = 0;
            windowStartMs = nowMs;
            job.updatedAt = new Date().toISOString();
          }
          cb(null, chunk);
        },
      });

      await pipeline(res.body as any, meter, writeStream, { signal: controller.signal });
      const downloaded=await fsp.stat(job.partPath);
      if(job.totalBytes>0 && downloaded.size!==job.totalBytes)throw new Error("Incomplete model download");
      await this.finalizeIntegrity(job);
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === "AbortError") {
        // Status already updated by cancelJob()
        return;
      }
      job.status = "error";
      job.errorCode = err?.code || "DOWNLOAD_FAILED";
      job.error = `Сбой загрузки: ${err?.message || "сетевая ошибка"} — временный файл .part сохранён для докачки.`;
      job.speedBps = 0;
      job.etaSec = null;
      job.updatedAt = new Date().toISOString();
    }
  }

  private async finalizeIntegrity(job: LocalDownloadJob): Promise<void> {
    job.status = "verifying";
    job.speedBps = 0;
    job.etaSec = 0;
    job.updatedAt = new Date().toISOString();

    const actual = await computeFileSha256(job.partPath);
    const stat = await fsp.stat(job.partPath);
    if(job.totalBytes>0 && stat.size!==job.totalBytes)throw new Error("Incomplete model download");
    job.actualSha256 = actual;
    job.bytesDownloaded = stat.size;
    if (!job.totalBytes || job.totalBytes < stat.size) {
      job.totalBytes = stat.size;
    }

    if (job.expectedSha256) {
      if (actual === job.expectedSha256.toLowerCase()) {
        job.integrityStatus = "verified";
        job.status = "completed";
      } else {
        job.integrityStatus = "mismatch";
        job.status = "error";
        job.errorCode = "CHECKSUM_MISMATCH";
        job.error = `Ошибка целостности SHA-256: ожидалось ${job.expectedSha256.slice(0, 12)}..., получено ${actual.slice(0, 12)}...`;
      }
    } else {
      job.integrityStatus = "computed_no_expected";
      job.status = "completed";
    }

    if(job.integrityStatus === "mismatch") {
      await fsp.rm(job.partPath,{force:true});
      job.updatedAt = new Date().toISOString();
      return;
    }
    await fsp.rename(job.partPath,job.filePath);
    await fsp.writeFile(
      this.getMetaPath(job.filename),
      JSON.stringify(
        {
          modelId: job.modelId,
          repoId: job.repoId,
          source: job.source,
          license: job.license,
          quantization: job.quantization,
          minRamGb: job.minRamGb,
          minVramGb: job.minVramGb,
          expectedSha256: job.expectedSha256,
          actualSha256: job.actualSha256,
          integrityStatus: job.integrityStatus,
          downloadUrl: job.url,
          totalBytes: job.totalBytes,
          completedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
    job.updatedAt = new Date().toISOString();
  }

  async cancelDownload(jobId: string, deletePartial = false): Promise<LocalDownloadJob | null> {
    const job = this.jobs.get(jobId);
    if (!job) return null;
    const ctrl = this.aborters.get(jobId);
    if (ctrl) {
      ctrl.abort();
      this.aborters.delete(jobId);
    }
    job.status = "cancelled";
    job.speedBps = 0;
    job.etaSec = null;
    job.updatedAt = new Date().toISOString();

    if (deletePartial) {
      await fsp.unlink(job.partPath).catch(() => {});
      job.bytesDownloaded = 0;
    }
    return job;
  }

  async verifyStoredFile(filename: string, expectedSha256?: string | null): Promise<{
    filename: string;
    actualSha256: string;
    expectedSha256: string | null;
    integrityStatus: "verified" | "mismatch" | "computed_no_expected";
    sizeBytes: number;
  }> {
    const safeFilename = sanitizeModelFilename(filename);
    const fullPath = path.join(this.baseDir, safeFilename);
    const stat = await fsp.stat(fullPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      throw new Error(`Файл "${safeFilename}" не найден локально.`);
    }

    let meta: any = {};
    try {
      meta = JSON.parse(await fsp.readFile(this.getMetaPath(safeFilename), "utf8"));
    } catch {}

    const expected = expectedSha256
      ? String(expectedSha256).trim().toLowerCase()
      : typeof meta?.expectedSha256 === "string" && meta.expectedSha256
        ? meta.expectedSha256.toLowerCase()
        : null;

    const actualSha256 = await computeFileSha256(fullPath);
    const integrityStatus: "verified" | "mismatch" | "computed_no_expected" = expected
      ? actualSha256 === expected
        ? "verified"
        : "mismatch"
      : "computed_no_expected";

    await fsp.writeFile(
      this.getMetaPath(safeFilename),
      JSON.stringify(
        {
          ...meta,
          expectedSha256: expected,
          actualSha256,
          integrityStatus,
          verifiedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );

    return {
      filename: safeFilename,
      actualSha256,
      expectedSha256: expected,
      integrityStatus,
      sizeBytes: stat.size,
    };
  }

  async deleteStoredFile(rawFilename: string): Promise<boolean> {
    const base = sanitizeModelFilename(rawFilename.replace(/\.part$/i, ""));
    if([...this.jobs.values()].some(j=>j.filename===base && ["queued","downloading","verifying"].includes(j.status)))throw new Error("Cancel the active download before deleting it");
    let removed = false;
    for (const candidate of [
      path.join(this.baseDir, base),
      path.join(this.baseDir, `${base}.part`),
      this.getMetaPath(base),
    ]) {
      try {
        await fsp.unlink(candidate);
        removed = true;
      } catch {}
    }
    return removed;
  }
}

const userManagers = new Map<string, LocalModelDownloadManager>();
export function getLocalModelManager(ownerId: string): LocalModelDownloadManager {
  if(!ownerId || ownerId.length>128) throw new Error("Missing model storage owner");
  const key=crypto.createHash("sha256").update(ownerId).digest("hex");
  let manager=userManagers.get(key);
  if(!manager){manager=new LocalModelDownloadManager(path.join(getWritableDataDir(),"local-models","users",key));userManagers.set(key,manager);}
  return manager;
}
