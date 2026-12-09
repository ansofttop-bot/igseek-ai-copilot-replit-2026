import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  HardDriveDownload,
  KeyRound,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

type LocalModelSource = "huggingface" | "ollama-gguf" | "onnx-web";

interface CuratedModelEntry {
  id: string;
  name: string;
  source: LocalModelSource;
  sourceLabel: string;
  repoId: string;
  filename: string;
  downloadUrl: string;
  homepageUrl: string;
  license: string;
  quantization: string;
  format: string;
  sizeBytes: number;
  sha256: string | null;
  minRamGb: number;
  minVramGb: number;
  contextLength: number;
  family: string;
  description: string;
  ollamaCommand?: string;
}

interface DownloadJobState {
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

interface StoredFileState {
  filename: string;
  filePath: string;
  sizeBytes: number;
  isPartial: boolean;
  meta: {
    modelId?: string;
    repoId?: string;
    source?: LocalModelSource;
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

interface HfRepoFile {
  filename: string;
  sizeBytes: number;
  sha256: string | null;
  quantization: string;
  downloadUrl: string;
  minRamGb: number;
  minVramGb: number;
}

interface HfInspectResult {
  repoId: string;
  license: string;
  gated: boolean | string;
  privateRepo: boolean;
  downloads: number;
  likes: number;
  files: HfRepoFile[];
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx >= 2 ? 2 : 0)} ${units[idx]}`;
}

function formatEta(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  if (sec < 60) return `${sec}с`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}м ${s}с`;
}

export function LocalModelsView() {
  const [models, setModels] = useState<CuratedModelEntry[]>([]);
  const [modelsDir, setModelsDir] = useState("");
  const [jobs, setJobs] = useState<DownloadJobState[]>([]);
  const [storedFiles, setStoredFiles] = useState<StoredFileState[]>([]);
  const [sourceFilter, setSourceFilter] = useState<"all" | LocalModelSource>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [hfRepoInput, setHfRepoInput] = useState("Qwen/Qwen2.5-3B-Instruct-GGUF");
  const [hfToken, setHfToken] = useState("");
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectResult, setInspectResult] = useState<HfInspectResult | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [verifyingFilename, setVerifyingFilename] = useState<string | null>(null);

  // Android / Termux Ollama Local Bridge State
  const [ollamaEndpoint, setOllamaEndpoint] = useState<string>(() => localStorage.getItem("igseek_ollama_endpoint") || "http://127.0.0.1:11434");
  const [ollamaConnected, setOllamaConnected] = useState<boolean | null>(null);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [checkingOllama, setCheckingOllama] = useState(false);

  const checkOllamaBridge = async () => {
    setCheckingOllama(true);
    try {
      const res = await fetch(`${ollamaEndpoint.trim().replace(/\/+$/, "")}/api/tags`, {
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const json = await res.json();
        const list = Array.isArray(json?.models) ? json.models.map((m: any) => m.name || m.model) : [];
        setOllamaModels(list);
        setOllamaConnected(true);
        localStorage.setItem("igseek_ollama_endpoint", ollamaEndpoint.trim());
        toast.success(`Подключено к локальному мосту Ollama (${list.length} моделей доступно)`);
      } else {
        setOllamaConnected(false);
        toast.error("Сервер ответил с ошибкой");
      }
    } catch {
      setOllamaConnected(false);
      toast.error("Не удалось подключиться к Ollama (убедитесь, что запущен Termux с ollama serve)");
    } finally {
      setCheckingOllama(false);
    }
  };

  useEffect(() => {
    // Quick probe on load
    void checkOllamaBridge();
  }, []);

  const loadCatalogAndDownloads = async () => {
    try {
      const [catRes, dlRes] = await Promise.all([
        fetch("/api/local-models/catalog"),
        fetch("/api/local-models/downloads"),
      ]);
      const catJson = await catRes.json();
      const dlJson = await dlRes.json();
      if (Array.isArray(catJson?.models)) setModels(catJson.models);
      if (catJson?.modelsDir) setModelsDir(catJson.modelsDir);
      if (dlJson?.modelsDir) setModelsDir(dlJson.modelsDir);
      if (Array.isArray(dlJson?.jobs)) setJobs(dlJson.jobs);
      if (Array.isArray(dlJson?.files)) setStoredFiles(dlJson.files);
    } catch {
    }
  };

  useEffect(() => {
    void loadCatalogAndDownloads();
  }, []);

  // Poll progress every 1000ms while any download is active
  const hasActiveDownloads = jobs.some(
    (d) => d.status === "downloading" || d.status === "queued" || d.status === "verifying",
  );
  useEffect(() => {
    if (!hasActiveDownloads) return;
    const id = setInterval(async () => {
      try {
        const res = await fetch("/api/local-models/progress");
        const data = await res.json();
        if (Array.isArray(data?.jobs)) {
          setJobs(data.jobs);
          const stillActive = data.jobs.some(
            (j: DownloadJobState) =>
              j.status === "downloading" || j.status === "queued" || j.status === "verifying",
          );
          if (!stillActive) {
            void loadCatalogAndDownloads();
          }
        }
      } catch {
      }
    }, 900);
    return () => clearInterval(id);
  }, [hasActiveDownloads]);

  const handleInspectHf = async (e: React.FormEvent) => {
    e.preventDefault();
    const repoId = hfRepoInput.trim();
    if (!repoId) return;
    setInspectLoading(true);
    setInspectError(null);
    setInspectResult(null);
    try {
      const res = await fetch("/api/local-models/inspect-hf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          repoId,
          ...(hfToken.trim() ? { hfToken: hfToken.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      setInspectResult(data);
    } catch (err: any) {
      setInspectError(err?.message || "Не удалось проинспектировать репозиторий Hugging Face");
    } finally {
      setInspectLoading(false);
    }
  };

  const handleStartDownload = async (payload: {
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
  }) => {
    try {
      const res = await fetch("/api/local-models/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...payload,
          ...(hfToken.trim() ? { hfToken: hfToken.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      toast.success(`Загрузка запущена: ${payload.filename}`);
      await loadCatalogAndDownloads();
    } catch (err: any) {
      toast.error(err?.message || "Не удалось начать загрузку");
    }
  };

  const handleResumeJob = async (job: DownloadJobState) => {
    await handleStartDownload({
      modelId: job.modelId,
      repoId: job.repoId,
      filename: job.filename,
      downloadUrl: job.url,
      source: job.source,
      license: job.license,
      quantization: job.quantization,
      minRamGb: job.minRamGb,
      minVramGb: job.minVramGb,
      expectedSha256: job.expectedSha256,
      totalBytes: job.totalBytes || undefined,
    });
  };

  const handleCancelJob = async (jobId: string) => {
    try {
      const res = await fetch("/api/local-models/cancel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId, deletePartial: false }),
      });
      if (!res.ok) throw new Error("Не удалось остановить загрузку");
      toast.info("Загрузка остановлена (.part сохранён для HTTP Range-докачки)");
      await loadCatalogAndDownloads();
    } catch (err: any) {
      toast.error(err?.message || "Ошибка остановки загрузки");
    }
  };

  const handleVerifyFile = async (filename: string, expectedSha256?: string | null) => {
    setVerifyingFilename(filename);
    try {
      const res = await fetch("/api/local-models/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ filename, ...(expectedSha256 ? { expectedSha256 } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Ошибка проверки SHA-256");
      toast.success(
        data.integrityStatus === "verified"
          ? "SHA-256 подтверждён — файл целостный!"
          : data.integrityStatus === "mismatch"
            ? "ВНИМАНИЕ: контрольная сумма не совпала!"
            : `SHA-256 вычислен: ${String(data.actualSha256).slice(0, 16)}...`,
      );
      await loadCatalogAndDownloads();
    } catch (err: any) {
      toast.error(err?.message || "Не удалось проверить файл");
    } finally {
      setVerifyingFilename(null);
    }
  };

  const handleDeleteFile = async (filename: string) => {
    try {
      const res = await fetch(`/api/local-models/file?filename=${encodeURIComponent(filename)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Не удалось удалить файл");
      toast.success("Локальная модель удалена с диска");
      await loadCatalogAndDownloads();
    } catch (err: any) {
      toast.error(err?.message || "Ошибка удаления");
    }
  };

  // Merge jobs + persisted disk files not currently represented by an in-memory job
  const orphanStoredFiles = storedFiles.filter((sf) => {
    const cleanName = sf.filename.replace(/\.part$/i, "");
    return !jobs.some((j) => j.filename === cleanName);
  });

  const filteredModels = models.filter((m) => {
    if (sourceFilter !== "all" && m.source !== sourceFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      m.name.toLowerCase().includes(q) ||
      m.repoId.toLowerCase().includes(q) ||
      m.description.toLowerCase().includes(q) ||
      m.license.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <HardDriveDownload className="h-5 w-5 text-brand" />
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">Local Models</h1>
            <span className="rounded-full border border-border bg-surface-elevated px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              GGUF · HF · Ollama · Whisper
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Скачивание весов локальных нейросетей (Hugging Face Hub, Ollama-совместимые GGUF, Whisper.cpp) с прогрессом, отменой, HTTP Range-докачкой и SHA-256 проверкой целостности.
          </p>
          {modelsDir && (
            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-surface-elevated px-2.5 py-1 text-[11px] font-mono text-muted-foreground">
              <FolderOpen className="h-3.5 w-3.5 text-brand" />
              <span>Папка моделей: {modelsDir}</span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => void loadCatalogAndDownloads()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-foreground hover:bg-surface-elevated cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Обновить</span>
        </button>
      </div>

      {/* Android / Termux Ollama Local Bridge Card */}
      <section className="rounded-2xl border border-border bg-gradient-to-br from-surface to-surface-elevated p-4 sm:p-5 space-y-3.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-foreground">Запуск моделей на телефоне (Android WebView / Termux)</h2>
              <p className="text-xs text-muted-foreground">
                В APK-версии WebView имеет ограниченный доступ к железу. Для полноценного инференса GGUF на смартфоне поднимите Ollama в Termux и подключитесь по локальному API.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {ollamaConnected === true ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-500">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Ollama активна ({ollamaModels.length} мод.)</span>
              </span>
            ) : ollamaConnected === false ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-3 py-1 text-xs font-semibold text-red-500">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>Не подключено</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Проверка...</span>
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          <div className="md:col-span-2 flex items-center gap-2">
            <div className="relative flex-1">
              <Terminal className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ollamaEndpoint}
                onChange={(e) => setOllamaEndpoint(e.target.value)}
                placeholder="http://127.0.0.1:11434"
                className="w-full rounded-xl border border-border bg-background pl-8 pr-3 py-2 text-xs font-mono text-foreground outline-none focus:border-brand/50"
              />
            </div>
            <button
              type="button"
              disabled={checkingOllama}
              onClick={() => void checkOllamaBridge()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-foreground px-4 py-2 text-xs font-semibold text-background hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
            >
              {checkingOllama && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Проверить мост</span>
            </button>
          </div>

          <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2 text-[11px] text-muted-foreground space-y-1">
            <div className="font-semibold text-foreground">Инструкция для Termux:</div>
            <div className="font-mono text-[10px]">pkg install ollama && ollama serve</div>
          </div>
        </div>

        {ollamaModels.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-semibold text-muted-foreground">Доступные модели Ollama:</span>
            {ollamaModels.map((om) => (
              <span key={om} className="rounded-lg border border-border bg-surface px-2 py-0.5 text-[11px] font-mono text-foreground">
                {om}
              </span>
            ))}
          </div>
        )}

        {/* Detailed Step-by-Step Instructions for Mobile APK / Termux */}
        <div className="rounded-xl border border-border/80 bg-background/80 p-3.5 space-y-2 text-xs">
          <div className="font-bold text-foreground flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-brand" />
            <span>Как запустить локальные модели на смартфоне (APK / WebView)</span>
          </div>
          <ol className="list-decimal list-inside space-y-1 text-muted-foreground leading-relaxed">
            <li>
              Установите терминал <strong className="text-foreground">Termux</strong> (из F-Droid или GitHub, не из Google Play ввиду устаревших версий).
            </li>
            <li>
              В Termux установите Ollama и инструменты: <code className="rounded bg-surface-elevated px-1 py-0.5 font-mono text-foreground">pkg update && pkg install ollama</code>
            </li>
            <li>
              Запустите локальный фоновый сервер: <code className="rounded bg-surface-elevated px-1 py-0.5 font-mono text-foreground">ollama serve &</code>
            </li>
            <li>
              Загрузите нужную модель в Termux: <code className="rounded bg-surface-elevated px-1 py-0.5 font-mono text-foreground">ollama pull qwen2.5:3b</code>
            </li>
            <li>
              Откройте это APK-приложение, убедитесь, что адрес <code className="font-mono text-foreground">http://127.0.0.1:11434</code> указан в поле выше, и нажмите <strong className="text-foreground">«Проверить мост»</strong>. Приложение автоматически переключит чат на работу с вашим локальным смартфоном!
            </li>
          </ol>
        </div>
      </section>

      {/* Active Downloads & Stored Disk Files */}
      {(jobs.length > 0 || orphanStoredFiles.length > 0) && (
        <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-brand" />
              <span>Загрузки и локальные файлы ({jobs.length + orphanStoredFiles.length})</span>
            </h2>
          </div>

          <div className="space-y-3">
            {jobs.map((job) => {
              const pct =
                job.totalBytes > 0
                  ? Math.min(100, Math.round((job.bytesDownloaded / job.totalBytes) * 100))
                  : job.status === "completed"
                    ? 100
                    : 0;
              return (
                <div
                  key={job.id}
                  className="rounded-xl border border-border bg-background/60 p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">{job.repoId}</span>
                        <span className="rounded-md bg-surface-elevated px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                          {job.filename}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            job.status === "completed"
                              ? "bg-emerald-500/15 text-emerald-500"
                              : job.status === "downloading" || job.status === "verifying"
                                ? "bg-blue-500/15 text-blue-500"
                                : job.status === "error"
                                  ? "bg-red-500/15 text-red-500"
                                  : "bg-amber-500/15 text-amber-500"
                          }`}
                        >
                          {job.status}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                        <span>Лицензия: {job.license}</span>
                        <span>
                          {formatBytes(job.bytesDownloaded)}
                          {job.totalBytes > 0 ? ` / ${formatBytes(job.totalBytes)} (${pct}%)` : ""}
                        </span>
                        {job.status === "downloading" && job.speedBps > 0 && (
                          <span>
                            {formatBytes(job.speedBps)}/с · ETA {formatEta(job.etaSec)}
                          </span>
                        )}
                        {job.actualSha256 && (
                          <span
                            className={`font-mono flex items-center gap-1 ${
                              job.integrityStatus === "mismatch" ? "text-red-500" : "text-emerald-500"
                            }`}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            SHA-256: {job.actualSha256.slice(0, 12)}...
                            {job.integrityStatus === "verified" && " (OK)"}
                            {job.integrityStatus === "mismatch" && " (MISMATCH!)"}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(job.status === "downloading" || job.status === "queued") && (
                        <button
                          type="button"
                          onClick={() => void handleCancelJob(job.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:bg-surface-elevated cursor-pointer"
                        >
                          <Pause className="h-3.5 w-3.5" />
                          <span>Отменить / Пауза</span>
                        </button>
                      )}
                      {(job.status === "paused" || job.status === "cancelled" || job.status === "error") && (
                        <button
                          type="button"
                          onClick={() => void handleResumeJob(job)}
                          className="inline-flex items-center gap-1 rounded-lg bg-foreground px-2.5 py-1.5 text-xs font-medium text-background hover:opacity-90 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Докачать</span>
                        </button>
                      )}
                      {job.status === "completed" && (
                        <button
                          type="button"
                          disabled={verifyingFilename === job.filename}
                          onClick={() => void handleVerifyFile(job.filename, job.expectedSha256)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:border-brand/50 cursor-pointer"
                        >
                          {verifyingFilename === job.filename ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                          )}
                          <span>Проверить SHA-256</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteFile(job.filename)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1.5 text-xs text-muted-foreground hover:text-red-500 hover:border-red-500/40 cursor-pointer"
                        title="Удалить файл"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface-elevated">
                    <div
                      className={`h-full transition-all duration-300 ${
                        job.status === "completed"
                          ? "bg-emerald-500"
                          : job.status === "error"
                            ? "bg-red-500"
                            : "bg-brand"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  {job.error && (
                    <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{job.error}</span>
                    </div>
                  )}
                </div>
              );
            })}

            {orphanStoredFiles.map((file) => {
              const cleanName = file.filename.replace(/\.part$/i, "");
              const total = file.meta?.totalBytes || 0;
              const pct = total > 0 ? Math.min(100, Math.round((file.sizeBytes / total) * 100)) : file.isPartial ? 0 : 100;
              return (
                <div
                  key={file.filename}
                  className="rounded-xl border border-border bg-background/60 p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-foreground">{file.filename}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            file.isPartial ? "bg-amber-500/15 text-amber-500" : "bg-emerald-500/15 text-emerald-500"
                          }`}
                        >
                          {file.isPartial ? "partial (.part)" : "on disk"}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                        <span>{formatBytes(file.sizeBytes)}{total > 0 ? ` / ${formatBytes(total)} (${pct}%)` : ""}</span>
                        {file.meta?.license && <span>Лицензия: {file.meta.license}</span>}
                        {file.meta?.actualSha256 && (
                          <span className="font-mono text-emerald-500">
                            SHA-256: {file.meta.actualSha256.slice(0, 12)}...
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {file.isPartial && file.meta?.downloadUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleStartDownload({
                              modelId: file.meta?.modelId,
                              repoId: file.meta?.repoId,
                              filename: cleanName,
                              downloadUrl: file.meta!.downloadUrl!,
                              source: file.meta?.source,
                              license: file.meta?.license,
                              quantization: file.meta?.quantization,
                              minRamGb: file.meta?.minRamGb,
                              minVramGb: file.meta?.minVramGb,
                              expectedSha256: file.meta?.expectedSha256,
                              totalBytes: file.meta?.totalBytes,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-foreground px-2.5 py-1.5 text-xs font-medium text-background hover:opacity-90 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Докачать</span>
                        </button>
                      )}
                      {!file.isPartial && (
                        <button
                          type="button"
                          disabled={verifyingFilename === cleanName}
                          onClick={() => void handleVerifyFile(cleanName, file.meta?.expectedSha256)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium hover:border-brand/50 cursor-pointer"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                          <span>Проверить SHA-256</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteFile(cleanName)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1.5 text-xs text-muted-foreground hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Custom Hugging Face Repo Inspector */}
      <section className="rounded-2xl border border-border bg-surface p-4 space-y-3">
        <div>
          <h2 className="text-sm font-bold text-foreground">Инспектор репозиториев Hugging Face Hub</h2>
          <p className="text-xs text-muted-foreground">
            Введите любой публичный или gated-репозиторий с GGUF/GGML/ONNX файлами, чтобы узнать лицензию, размер, требования RAM/VRAM и SHA-256 до скачивания.
          </p>
        </div>

        <form onSubmit={handleInspectHf} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-6 relative">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={hfRepoInput}
              onChange={(e) => setHfRepoInput(e.target.value)}
              placeholder="owner/repo (например Qwen/Qwen2.5-3B-Instruct-GGUF)"
              className="w-full rounded-xl border border-border bg-background pl-8 pr-3 py-2 text-xs text-foreground outline-none focus:border-brand/50"
            />
          </div>
          <div className="sm:col-span-4 relative">
            <KeyRound className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={hfToken}
              onChange={(e) => setHfToken(e.target.value)}
              placeholder="HF Token (опционально, не сохраняется на диск)"
              className="w-full rounded-xl border border-border bg-background pl-8 pr-3 py-2 text-xs text-foreground outline-none focus:border-brand/50"
            />
          </div>
          <button
            type="submit"
            disabled={inspectLoading}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-foreground px-4 py-2 text-xs font-semibold text-background hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {inspectLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            <span>Проверить</span>
          </button>
        </form>

        {inspectError && (
          <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{inspectError}</span>
          </div>
        )}

        {inspectResult && (
          <div className="rounded-xl border border-border bg-background/60 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <a
                  href={`https://huggingface.co/${inspectResult.repoId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold text-foreground hover:underline inline-flex items-center gap-1"
                >
                  {inspectResult.repoId}
                  <ExternalLink className="h-3 w-3" />
                </a>
                <span className="rounded-md bg-surface-elevated px-2 py-0.5 font-mono text-[11px]">
                  License: {inspectResult.license}
                </span>
                {inspectResult.gated && (
                  <span className="rounded-md bg-amber-500/15 text-amber-500 px-2 py-0.5 text-[11px] font-semibold">
                    Gated (нужен HF Token и принятая лицензия)
                  </span>
                )}
              </div>
              <span className="text-[11px] text-muted-foreground">
                ★ {inspectResult.likes} · ↓ {inspectResult.downloads.toLocaleString()}
              </span>
            </div>

            {inspectResult.files.length === 0 ? (
              <div className="text-xs text-muted-foreground">
                В этом репозитории не найдено файлов моделей (.gguf / .bin / .safetensors / .onnx).
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto space-y-1.5">
                {inspectResult.files.map((file) => (
                  <div
                    key={file.filename}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-medium truncate">{file.filename}</div>
                      <div className="text-[11px] text-muted-foreground flex flex-wrap gap-3">
                        <span>{file.sizeBytes ? formatBytes(file.sizeBytes) : "Размер неизвестен"}</span>
                        <span>RAM ≥ {file.minRamGb} ГБ · VRAM {file.minVramGb} ГБ</span>
                        {file.sha256 && <span>SHA-256: {file.sha256.slice(0, 12)}...</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleStartDownload({
                          modelId: `hf-${inspectResult.repoId}-${file.filename}`.replace(/[^\w.-]/g, "_"),
                          repoId: inspectResult.repoId,
                          filename: file.filename,
                          downloadUrl: file.downloadUrl,
                          source: "huggingface",
                          license: inspectResult.license,
                          quantization: file.quantization,
                          minRamGb: file.minRamGb,
                          minVramGb: file.minVramGb,
                          totalBytes: file.sizeBytes || undefined,
                          expectedSha256: file.sha256,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-1.5 text-xs font-semibold text-background hover:opacity-90 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Скачать</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Curated Models Catalog */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "Все источники" },
                { id: "huggingface", label: "Hugging Face GGUF" },
                { id: "ollama-gguf", label: "Ollama / GGUF" },
                { id: "onnx-web", label: "Whisper / Speech" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSourceFilter(f.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  sourceFilter === f.id
                    ? "bg-foreground text-background"
                    : "border border-border bg-surface text-muted-foreground hover:text-foreground"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Фильтр по названию, лицензии..."
              className="w-full rounded-xl border border-border bg-surface pl-8 pr-3 py-1.5 text-xs text-foreground outline-none focus:border-brand/50"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredModels.map((m) => {
            const activeJob = jobs.find((d) => d.modelId === m.id || d.filename === m.filename);
            return (
              <article
                key={m.id}
                className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-4 space-y-3 transition-colors hover:border-brand/40"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-foreground">{m.name}</div>
                      <div className="text-[11px] font-mono text-muted-foreground">{m.repoId}</div>
                    </div>
                    <span className="shrink-0 rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-[10px] font-bold uppercase text-foreground">
                      {m.sourceLabel}
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-muted-foreground">{m.description}</p>

                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-elevated/50 p-2.5 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <HardDrive className="h-3.5 w-3.5 text-brand" />
                      <span>Размер: <strong>{formatBytes(m.sizeBytes)}</strong></span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Cpu className="h-3.5 w-3.5 text-brand" />
                      <span>RAM ≥ {m.minRamGb} ГБ · VRAM {m.minVramGb} ГБ</span>
                    </div>
                    <div className="col-span-2 flex flex-wrap items-center gap-2 text-muted-foreground">
                      <span>Лицензия: <strong className="text-foreground">{m.license}</strong></span>
                      <span>·</span>
                      <span>Квантизация: <strong className="text-foreground">{m.quantization}</strong></span>
                    </div>
                  </div>

                  {m.ollamaCommand && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-border/70 bg-background/70 px-2.5 py-1.5 text-[11px] font-mono text-muted-foreground overflow-x-auto">
                      <Terminal className="h-3 w-3 shrink-0 text-brand" />
                      <span className="truncate">{m.ollamaCommand}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  {activeJob?.status === "completed" ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-500">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Скачано ({activeJob.filename})</span>
                    </span>
                  ) : activeJob?.status === "downloading" ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>
                        {activeJob.totalBytes > 0
                          ? `${Math.round((activeJob.bytesDownloaded / activeJob.totalBytes) * 100)}% · ${formatBytes(activeJob.speedBps)}/с`
                          : "Скачивание..."}
                      </span>
                    </span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground truncate">{m.filename}</span>
                  )}

                  {activeJob?.status === "downloading" ? (
                    <button
                      type="button"
                      onClick={() => void handleCancelJob(activeJob.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-foreground cursor-pointer"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      <span>Пауза</span>
                    </button>
                  ) : activeJob?.status === "paused" || activeJob?.status === "cancelled" || activeJob?.status === "error" ? (
                    <button
                      type="button"
                      onClick={() => void handleResumeJob(activeJob)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-foreground px-3.5 py-2 text-xs font-semibold text-background hover:opacity-90 cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Докачать</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        void handleStartDownload({
                          modelId: m.id,
                          repoId: m.repoId,
                          filename: m.filename,
                          downloadUrl: m.downloadUrl,
                          source: m.source,
                          license: m.license,
                          quantization: m.quantization,
                          minRamGb: m.minRamGb,
                          minVramGb: m.minVramGb,
                          totalBytes: m.sizeBytes,
                          expectedSha256: m.sha256,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-foreground px-3.5 py-2 text-xs font-semibold text-background hover:opacity-90 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{activeJob?.status === "completed" ? "Скачать заново" : "Скачать"}</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
