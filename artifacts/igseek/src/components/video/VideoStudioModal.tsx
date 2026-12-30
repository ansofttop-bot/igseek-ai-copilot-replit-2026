import { getStoredSubscriptionProof } from "@/lib/subscription-client";
import { useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { auth } from "@/lib/firebase";
import {
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Film,
  Loader2,
  Play,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { readApiJson, apiErrorMessage } from "@/lib/api-response";
import { useT } from "@/lib/i18n";

async function videoHeaders(json = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = json ? { "content-type": "application/json" } : {};
  try {
    const user = auth.currentUser;
    const token = await user?.getIdToken();
    if (token && user && auth.currentUser?.uid===user.uid) {
      headers.authorization = `Bearer ${token}`;
      const proof=getStoredSubscriptionProof(user.uid);
      if (proof) headers["x-igseek-sub-proof"]=proof;
    }
  } catch {}
  return headers;
}

const DEFAULT_SPEC = {
  title: "IGSEEK NEURAL ENGINE",
  bpm: 128,
  accent: "#e6192e",
  resolution: "1280x720",
  fps: 30,
  scenes: [
    {
      bg: "#08080b",
      fg: "#f6f4ef",
      accent: "#e6192e",
      duration: 2.5,
      headline: "IGSEEK COPILOT",
      sub: "GENERATION BY CODE · 30 FPS",
      style: "shutter",
    },
    {
      bg: "#f5f2eb",
      fg: "#101014",
      accent: "#e6192e",
      duration: 2.5,
      headline: "NEURAL ENGINE",
      sub: "AI WRITES VIDEO CODE",
      style: "slash",
    },
    {
      bg: "#0a0a0f",
      fg: "#f6f4ef",
      accent: "#e6192e",
      duration: 2.5,
      headline: "INSTANT EXPORT",
      metric: "10X",
      sub: "WEBAUDIO + CANVAS RECORDER",
      style: "counter",
    },
    {
      bg: "#e6192e",
      fg: "#ffffff",
      accent: "#111117",
      duration: 2.5,
      headline: "PRODUCTION READY",
      sub: "1280X720 WEBM / MP4",
      style: "strobe",
    },
  ],
};

const CODE_VIDEO_PRESETS = [
  {
    name: "Tech promo (10 s, 128 BPM)",
    spec: DEFAULT_SPEC,
  },
  {
    name: "Startup & product (8 s, 124 BPM)",
    spec: {
      title: "STARTUP LAUNCH 2026",
      bpm: 124,
      accent: "#2563eb",
      resolution: "1280x720",
      fps: 30,
      scenes: [
        {
          bg: "#0b0f19",
          fg: "#f8fafc",
          accent: "#2563eb",
          duration: 2,
          headline: "IDEA TO PRODUCT",
          sub: "BUILD FASTER WITH AI",
          style: "shutter",
        },
        {
          bg: "#f8fafc",
          fg: "#0f172a",
          accent: "#2563eb",
          duration: 2,
          headline: "HYPER SPEED",
          metric: "100%",
          sub: "ZERO LATENCY PIPELINE",
          style: "counter",
        },
        {
          bg: "#0f172a",
          fg: "#f8fafc",
          accent: "#38bdf8",
          duration: 2,
          headline: "GLOBAL SCALE",
          sub: "DEPLOY IN SECONDS",
          style: "slash",
        },
        {
          bg: "#2563eb",
          fg: "#ffffff",
          accent: "#0b0f19",
          duration: 2,
          headline: "LAUNCH NOW",
          sub: "STARTUP LAUNCH 2026",
          style: "strobe",
        },
      ],
    },
  },
  {
    name: "Kinetic teaser (6 s, 136 BPM)",
    spec: {
      title: "KINETIC TEASER",
      bpm: 136,
      accent: "#f59e0b",
      resolution: "1280x720",
      fps: 30,
      scenes: [
        {
          bg: "#09090b",
          fg: "#fef3c7",
          accent: "#f59e0b",
          duration: 1.5,
          headline: "SPEED OF LIGHT",
          sub: "REALTIME CANVAS RENDER",
          style: "slash",
        },
        {
          bg: "#f59e0b",
          fg: "#18181b",
          accent: "#ffffff",
          duration: 1.5,
          headline: "SYNTH BEATS",
          metric: "136 BPM",
          sub: "WEBAUDIO SYNCHRONIZED",
          style: "counter",
        },
        {
          bg: "#18181b",
          fg: "#fef3c7",
          accent: "#f59e0b",
          duration: 1.5,
          headline: "RECORD DIRECT",
          sub: "EXPORT TO WEBM / MP4",
          style: "shutter",
        },
        {
          bg: "#09090b",
          fg: "#fef3c7",
          accent: "#f59e0b",
          duration: 1.5,
          headline: "IGSEEK MOTION",
          sub: "KINETIC TEASER",
          style: "strobe",
        },
      ],
    },
  },
];

export function VideoStudioModal({
  isOpen,
  onClose,
  initialPrompt = "",
}: {
  isOpen: boolean;
  onClose: () => void;
  initialPrompt?: string;
}) {
  const t = useT();
  const [codeMode, setCodeMode] = useState<"prompt" | "code">("prompt");
  const [prompt, setPrompt] = useState(initialPrompt);
  const [customSpecCode, setCustomSpecCode] = useState(() => JSON.stringify(DEFAULT_SPEC, null, 2));
  const [seconds, setSeconds] = useState(8);
  const [submitting, setSubmitting] = useState(false);
  const [studioUrl, setStudioUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && initialPrompt && !prompt) {
      setPrompt(initialPrompt);
    }
  }, [isOpen, initialPrompt]);

  if (!isOpen) return null;

  const handleGenerate = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    setStudioUrl(null);

    try {
      if (codeMode === "code") {
        let parsed: any;
        try {
          parsed = JSON.parse(customSpecCode);
          if (!Array.isArray(parsed?.scenes) || parsed.scenes.length === 0) {
            throw new Error("Массив 'scenes' в коде должен содержать минимум 1 сцену.");
          }
        } catch {
          throw new Error("INVALID_SCENE_JSON");
        }
        const res = await fetch("/api/video/code-studio", {
          method: "POST",
          headers: await videoHeaders(true),
          body: JSON.stringify({ spec: parsed }),
        });
        const data = await readApiJson<{ studioUrl: string; spec?: unknown }>(res);
        setStudioUrl(data.studioUrl);
        toast.success(t("Video ready to render"));
      } else {
        const cleanPrompt = prompt.trim();
        if (!cleanPrompt) {
          toast.error(t("Enter a video description or script"));
          setSubmitting(false);
          return;
        }
        const res = await fetch("/api/video/code-studio", {
          method: "POST",
          headers: await videoHeaders(true),
          body: JSON.stringify({ prompt: cleanPrompt, seconds }),
        });
        const data = await readApiJson<{ studioUrl: string; spec?: unknown }>(res);
        setStudioUrl(data.studioUrl);
        if (data.spec) {
          setCustomSpecCode(JSON.stringify(data.spec, null, 2));
        }
        toast.success(t("Video code ready for preview and export"));
      }
    } catch (e) {
      const msg =
        e instanceof Error && e.message === "INVALID_SCENE_JSON"
          ? t("Invalid scene JSON. Include at least one scene.")
          : apiErrorMessage(e, t);
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(customSpecCode);
      toast.success(t("Scene JSON copied"));
    } catch {
      toast.error(t("Could not copy code"));
    }
  };

  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="studio-video-overlay fixed inset-0 z-[99998] bg-black/80 backdrop-blur-md" />
        <DialogPrimitive.Content
          className="ig-studio-panel fixed left-1/2 top-1/2 z-[99999] -translate-x-1/2 -translate-y-1/2 flex max-h-[92dvh] w-[calc(100%_-_1.5rem)] max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#141416] text-zinc-900 dark:text-zinc-100 shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-zinc-200 dark:border-white/10 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-900 dark:bg-[var(--brand)] text-white">
                <Film className="h-4 w-4" />
              </div>
              <div>
                <DialogPrimitive.Title className="text-base font-bold leading-tight">
                  IGseek Video Studio
                </DialogPrimitive.Title>
                <DialogPrimitive.Description className="text-xs text-zinc-500 dark:text-zinc-400">
                  {t("Canvas and WebAudio rendering with WebM export")}
                </DialogPrimitive.Description>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("Close")}
              className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/10 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Mode switch: AI prompt -> code vs direct code editor */}
            <div className="studio-mode-switch flex items-center gap-1.5 rounded-xl bg-zinc-100 dark:bg-white/[0.05] p-1 text-xs">
              <button
                type="button"
                aria-pressed={codeMode === "prompt"}
                onClick={() => setCodeMode("prompt")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition-colors cursor-pointer ${
                  codeMode === "prompt"
                    ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t("Generate from description")}</span>
              </button>
              <button
                type="button"
                aria-pressed={codeMode === "code"}
                onClick={() => setCodeMode("code")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition-colors cursor-pointer ${
                  codeMode === "code"
                    ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs"
                    : "text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white"
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>{t("Scene code editor (JSON)")}</span>
              </button>
            </div>

            {codeMode === "prompt" && (
              <div className="space-y-3">
                <label htmlFor="ig-studio-prompt" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  {t("Describe the video to generate scene code")}
                </label>
                <textarea
                  id="ig-studio-prompt"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={3}
                  placeholder={t("Example: an energetic 8-second tech video with neon lighting")}
                  className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.04] px-3.5 py-2.5 text-sm outline-none focus:border-zinc-400 dark:focus:border-[var(--brand)]"
                />

                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                    <span>{t("Duration")}</span>
                    <select
                      value={seconds}
                      onChange={(e) => setSeconds(Number(e.target.value))}
                      className="rounded-lg border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs"
                    >
                      <option value={5}>{5} {t("seconds")}</option>
                      <option value={8}>{8} {t("seconds")}</option>
                      <option value={10}>{10} {t("seconds")}</option>
                      <option value={12}>{12} {t("seconds")}</option>
                    </select>
                  </label>
                </div>
              </div>
            )}

            {codeMode === "code" && (
              <div className="space-y-2.5">
                <div className="ig-studio-code-tools flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="ig-studio-code" className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    {t("Scene and timing specification (JSON)")}
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={t("Code presets")}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        if (CODE_VIDEO_PRESETS[idx]) {
                          setCustomSpecCode(JSON.stringify(CODE_VIDEO_PRESETS[idx].spec, null, 2));
                        }
                      }}
                      className="rounded-lg border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-2 py-1 text-[11px]"
                    >
                      <option value="">{t("Code presets")}</option>
                      {CODE_VIDEO_PRESETS.map((p, idx) => (
                        <option key={t(p.name)} value={idx}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-white/10 px-2 py-1 text-[11px] hover:bg-zinc-100 dark:hover:bg-white/5 cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      <span>{t("Copy")}</span>
                    </button>
                  </div>
                </div>
                <textarea
                  id="ig-studio-code"
                  value={customSpecCode}
                  onChange={(e) => setCustomSpecCode(e.target.value)}
                  rows={9}
                  spellCheck={false}
                  className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-950 px-3 py-2 text-xs font-mono text-cyan-300 outline-none focus:border-zinc-400 dark:focus:border-[var(--brand)] leading-relaxed"
                />
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {t("Edit scene duration, styles, colors and BPM. The video is rendered from this JSON.")}
                </p>
              </div>
            )}

            {errorMsg && (
              <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            {studioUrl && (
              <div className="space-y-2 rounded-xl border border-zinc-200 dark:border-white/10 overflow-hidden bg-black">
                <div className="flex items-center justify-between px-3.5 py-2 bg-zinc-900 text-xs text-zinc-200">
                  <span className="flex items-center gap-1.5 text-emerald-400 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t("Video ready for preview, editing and available export")}
                  </span>
                  <a
                    href={studioUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-white hover:underline"
                  >
                    {t("Open full screen")} <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <iframe
                  title="IGseek Code Video Studio"
                  src={studioUrl}
                  className="w-full h-[360px] border-0"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-200 dark:border-white/10 px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-zinc-200 dark:border-white/10 px-4 py-2 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-white/5 cursor-pointer"
            >
              {t("Close")}
            </button>
            <button
              type="button"
              aria-busy={submitting}
              disabled={submitting}
              onClick={handleGenerate}
              className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 dark:bg-[var(--brand)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              <span>
                {submitting
                  ? t("Preparing video…")
                  : codeMode === "code"
                    ? t("Build video from code")
                    : t("Generate video")}
              </span>
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
