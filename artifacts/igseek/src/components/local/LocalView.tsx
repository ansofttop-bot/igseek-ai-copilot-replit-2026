import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, Cpu, Download, Loader2, Play, Square, Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import {
  createLocalTextGenerator,
  downloadLocalModel,
  hasWebGpuF16Support,
  isLocalModelDownloaded,
  verifyLocalModel,
  type LocalModelProgress,
} from "@/lib/local-model-storage";
import { getLocalModelSize, LOCAL_MODELS, type LocalModelDefinition } from "@/lib/local-models";

type LocalGenerator = Awaited<ReturnType<typeof createLocalTextGenerator>>;
type ChatTurn = { role: "user" | "assistant"; content: string };

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part: unknown) => {
    if (typeof part === "string") return part;
    if (part && typeof part === "object" && "text" in part && typeof part.text === "string") return part.text;
    return "";
  }).join("");
}

function formatSize(bytes: number): string {
  const mib = bytes / (1024 * 1024);
  return `${mib >= 100 ? Math.round(mib) : mib.toFixed(1)} MiB`;
}

function messageFrom(error: unknown): string {
  return error instanceof Error ? error.message : "The local model operation failed.";
}

export function LocalView({ nativeLayout = false }: { nativeLayout?: boolean }) {
  const t = useT();
  const [selectedId, setSelectedId] = useState(LOCAL_MODELS[0].id);
  const selectedModel = useMemo(
    () => LOCAL_MODELS.find((model) => model.id === selectedId) ?? LOCAL_MODELS[0],
    [selectedId],
  );
  const [storageAvailable, setStorageAvailable] = useState<boolean | null>(null);
  const [webGpuSupported, setWebGpuSupported] = useState<boolean | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<LocalModelProgress | null>(null);
  const [storageEstimate, setStorageEstimate] = useState<{ quota?: number; usage?: number } | null>(null);
  const [prompt, setPrompt] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const generatorRef = useRef<{ id: string; pipeline: LocalGenerator } | null>(null);

  useEffect(() => {
    let active = true;
    void hasWebGpuF16Support().then(
      (supported) => { if (active) setWebGpuSupported(supported); },
      (reason: unknown) => {
        if (!active) return;
        setWebGpuSupported(false);
        setError(messageFrom(reason));
      },
    );
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setStorageAvailable(null);
    setDownloaded(false);
    void isLocalModelDownloaded(selectedModel).then(
      (installed) => {
        if (active) {
          setStorageAvailable(true);
          setDownloaded(installed);
          setError("");
        }
      },
      (reason: unknown) => {
        if (active) {
          setStorageAvailable(false);
          setError(messageFrom(reason));
        }
      },
    );
    const storage = navigator.storage as Navigator["storage"] & {
      estimate?: () => Promise<{ quota?: number; usage?: number }>;
    };
    void storage.estimate?.().then((estimate) => {
      if (active) setStorageEstimate(estimate);
    }).catch((reason: unknown) => {
      if (active) setNotice(messageFrom(reason));
    });
    return () => { active = false; };
  }, [selectedModel]);

  useEffect(() => {
    setTurns([]);
    setPrompt("");
    setNotice("");
    if (generatorRef.current?.id !== selectedModel.id) {
      void generatorRef.current?.pipeline.dispose();
      generatorRef.current = null;
    }
  }, [selectedModel]);

  const download = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setDownloading(true);
    setProgress({ phase: "downloading", file: "", loaded: 0, total: getLocalModelSize(selectedModel) });
    setError("");
    setNotice("");
    try {
      await downloadLocalModel(selectedModel, controller.signal, setProgress);
      setDownloaded(true);
      setNotice(t("Model downloaded and verified."));
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") {
        setNotice(t("Download cancelled. Completed chunks are saved; resume any time."));
      } else {
        setError(messageFrom(reason));
      }
      try {
        setDownloaded(await isLocalModelDownloaded(selectedModel));
      } catch (refreshError) {
        setError(messageFrom(refreshError));
      }
    } finally {
      abortRef.current = null;
      setDownloading(false);
      setProgress(null);
    }
  };

  const cancelDownload = () => abortRef.current?.abort();

  const unload = async () => {
    if (generatorRef.current) {
      await generatorRef.current.pipeline.dispose();
      generatorRef.current = null;
    }
    setTurns([]);
    setNotice(t("Model unloaded from memory."));
  };

  const runPrompt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const userText = prompt.trim();
    if (!userText || generating) return;
    setGenerating(true);
    setError("");
    setNotice("");
    setProgress({ phase: "verifying", file: "", loaded: 0, total: getLocalModelSize(selectedModel) });
    const messages = [...turns, { role: "user" as const, content: userText }];
    try {
      if (!await hasWebGpuF16Support()) {
        throw new Error("This browser or GPU does not support WebGPU with shader-f16, which this model requires.");
      }
      await verifyLocalModel(selectedModel, (file, loaded, total) => {
        setProgress({ phase: "verifying", file, loaded, total });
      });
      let generator = generatorRef.current?.id === selectedModel.id ? generatorRef.current.pipeline : null;
      if (!generator) {
        setProgress({ phase: "verifying", file: t("Loading model into WebGPU…"), loaded: 0, total: 0 });
        generator = await createLocalTextGenerator(selectedModel);
        generatorRef.current = { id: selectedModel.id, pipeline: generator };
      }
      const output = await generator(messages, {
        max_new_tokens: 256,
        do_sample: true,
        temperature: 0.7,
      });
      const generated = output[0]?.generated_text;
      const answerContent = typeof generated === "string"
        ? generated
        : [...generated].reverse().find((message) => message.role === "assistant")?.content;
      const answer = messageText(answerContent);
      if (!answer?.trim()) throw new Error("The local model returned an empty response.");
      setTurns([...messages, { role: "assistant", content: answer.trim() }]);
      setPrompt("");
    } catch (reason) {
      setError(messageFrom(reason));
    } finally {
      setProgress(null);
      setGenerating(false);
    }
  };

  const modelOptions = (models: LocalModelDefinition[]) => models.map((model) => (
    <option value={model.id} key={model.id}>{model.label}</option>
  ));
  const selectedSize = getLocalModelSize(selectedModel);
  const freeBytes = storageEstimate?.quota !== undefined && storageEstimate.usage !== undefined
    ? Math.max(0, storageEstimate.quota - storageEstimate.usage)
    : null;
  const progressPercent = progress && progress.total > 0
    ? Math.min(100, Math.round((progress.loaded / progress.total) * 100))
    : null;

  return (
    <section className={`mx-auto w-full max-w-5xl space-y-5 ${nativeLayout ? "pb-24" : "pb-12"}`}>
      <header className="space-y-2">
        <p className="font-pixel text-xs font-semibold uppercase tracking-[0.3em] text-foreground">Local</p>
        <h1 className="text-3xl font-semibold text-foreground">{t("Private, on-device model inference")}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          {t("Download a pinned, public model once, then run text generation in your browser. Prompts are processed locally and are not sent to a model API.")}
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
        <div className="space-y-4 rounded-2xl border border-border bg-surface-elevated/50 p-5">
          <div className="space-y-2 text-sm font-medium text-foreground">
            <p>{t("Supported public model source")}</p>
            <p className="rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-normal text-muted-foreground">
              Hugging Face Hub · public curated models only · no access token required
            </p>
          </div>
          <label className="block space-y-2 text-sm font-medium text-foreground">
            {t("Choose a model")}
            <select
              className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm"
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              disabled={downloading || generating}
            >
              {modelOptions(LOCAL_MODELS)}
            </select>
          </label>

          <div className="rounded-xl border border-border bg-background/70 p-4 text-sm">
            <div className="flex items-center gap-2 font-semibold text-foreground">
              <Cpu size={16} aria-hidden="true" />
              {selectedModel.label} · Q4F16
            </div>
            <dl className="mt-3 grid gap-2 text-muted-foreground sm:grid-cols-2">
              <div><dt className="inline font-medium text-foreground">{t("Download size")}: </dt><dd className="inline">{formatSize(selectedSize)}</dd></div>
              <div>
                <dt className="inline font-medium text-foreground">{t("License")}: </dt>
                <dd className="inline">
                  <a className="underline underline-offset-2 hover:text-foreground" href={selectedModel.licenseUrl} target="_blank" rel="noreferrer">
                    {selectedModel.license}
                  </a>
                </dd>
              </div>
              <div><dt className="inline font-medium text-foreground">{t("Format")}: </dt><dd className="inline">ONNX · WebGPU</dd></div>
              <div><dt className="inline font-medium text-foreground">{t("Model")}: </dt><dd className="inline">{selectedModel.baseModel}</dd></div>
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              {t("Requires HTTPS or localhost, OPFS browser storage, and a WebGPU adapter with shader-f16. Reserve up to twice the download size for safe resumable assembly; available GPU memory varies by device.")}
            </p>
            <a
              className="mt-2 inline-flex text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
              href={`${"https://huggingface.co"}/${selectedModel.repo}/tree/${selectedModel.revision}`}
              target="_blank"
              rel="noreferrer"
            >
              {t("Pinned Hugging Face model files")}
            </a>
          </div>

          {storageEstimate && (
            <p className="text-xs text-muted-foreground">
              {t("Browser storage available")}: {freeBytes === null ? t("unknown") : formatSize(freeBytes)}
            </p>
          )}

          {progress && (
            <div className="space-y-2" role="status" aria-live="polite">
              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span className="truncate">
                  {progress.phase === "downloading" ? t("Downloading") : t("Verifying")}
                  {progress.file ? ` · ${progress.file}` : ""}
                </span>
                  <Loader2 className="shrink-0 animate-spin" size={14} aria-hidden="true" />
                {progressPercent !== null && <span>{progressPercent}%</span>}
              </div>
              <progress className="h-2 w-full accent-foreground" max={100} value={progressPercent ?? 0} />
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {downloading ? (
              <button
                type="button"
                onClick={cancelDownload}
                className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-foreground hover:bg-background"
              >
                <Square size={15} aria-hidden="true" /> {t("Cancel download")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void download()}
                disabled={storageAvailable !== true || generating}
                className="inline-flex items-center gap-2 rounded-xl bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:cursor-not-allowed disabled:opacity-50"
              >
                {progress ? <Loader2 className="animate-spin" size={16} /> : <Download size={16} />}
                {downloaded ? t("Verify / repair model") : t("Download model")}
              </button>
            )}
            {downloaded && !downloading && (
              <button
                type="button"
                onClick={() => void unload()}
                disabled={generating}
                className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-foreground hover:bg-background disabled:opacity-50"
              >
                <Trash2 size={15} aria-hidden="true" /> {t("Unload from memory")}
              </button>
            )}
            {webGpuSupported === false && (
              <span className="inline-flex items-center gap-2 rounded-xl border border-amber-500/30 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangle size={15} aria-hidden="true" /> {t("WebGPU f16 is unavailable in this browser or GPU.")}
              </span>
            )}
            {downloaded && webGpuSupported && (
              <span className="inline-flex items-center gap-2 px-2 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={15} aria-hidden="true" /> {t("Model files are present")}
              </span>
            )}
          </div>
          {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
          {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        </div>

        <div className="flex min-h-80 flex-col rounded-2xl border border-border bg-surface-elevated/50 p-5">
          <h2 className="text-lg font-semibold text-foreground">{t("Local chat")}</h2>
          <div className="my-4 flex-1 space-y-3 overflow-y-auto" aria-live="polite">
            {turns.length === 0 && (
              <p className="rounded-xl bg-background/70 p-3 text-sm text-muted-foreground">
                {t("Download a model, then ask a question.")}
              </p>
            )}
            {turns.map((turn, index) => (
              <div
                key={`${index}-${turn.role}`}
                className={`rounded-xl p-3 text-sm leading-relaxed ${turn.role === "user" ? "ml-8 bg-foreground/10 text-foreground" : "mr-4 bg-background/70 text-foreground"}`}
              >
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {turn.role === "user" ? t("You") : selectedModel.label}
                </p>
                <p className="whitespace-pre-wrap">{turn.content}</p>
              </div>
            ))}
          </div>
          <form onSubmit={(event) => void runPrompt(event)} className="space-y-2">
            <textarea
              className="min-h-24 w-full resize-y rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-foreground/50"
              placeholder={t("Ask this model something…")}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              disabled={!downloaded || !webGpuSupported || generating || downloading}
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!downloaded || !webGpuSupported || generating || downloading || !prompt.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generating ? <Loader2 className="animate-spin" size={16} /> : <Play size={16} />}
                {generating ? t("Generating locally…") : t("Run locally")}
              </button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
