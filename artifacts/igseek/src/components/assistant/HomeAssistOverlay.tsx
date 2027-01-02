import { chatWithGitHub } from "@/lib/github-agent";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  Copy,
  Crop,
  ExternalLink,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Scan,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { handleNotificationFrame } from "@/lib/notifications";
import { replyLocale, speechPreference } from "@/lib/speech-locale";
import { auth } from "@/lib/firebase";
import { getStoredSubscriptionProof } from "@/lib/subscription-client";
import { SseDecoder } from "@/lib/sse-decoder";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { localeFor, useLang, useT } from "@/lib/i18n";
import logo from "@/assets/igseek-logo.png";

export interface HomeAssistTransferPayload {
  userText: string;
  assistantText: string;
  imageDataUrl?: string;
}

interface HomeAssistOverlayProps {
  open: boolean;
  onClose: () => void;
  model: "instinct" | "chat" | "f1";
  ultraModel?: string;
  isUltra?: boolean;
  onOpenInChat?: (payload: HomeAssistTransferPayload) => void;
}

interface SelectionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Try native WebView host screenshot bridge if provided by Android/iOS wrapper. */
async function tryNativeScreenshot(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const w = window as any;
  try {
    if (typeof w.IGseekNative?.captureScreen === "function") {
      const res = await Promise.resolve(w.IGseekNative.captureScreen());
      if (typeof res === "string" && res.startsWith("data:image/")) return res;
    }
    if (typeof w.Android?.captureScreen === "function") {
      const res = await Promise.resolve(w.Android.captureScreen());
      if (typeof res === "string" && res.startsWith("data:image/")) return res;
    }
  } catch {
    // fall back to DOM/canvas capture
  }
  return null;
}

/** Collect visible text nodes inside a viewport rectangle (excluding the assist overlay itself). */
function extractVisibleTextInRect(rect: SelectionRect): string {
  if (typeof document === "undefined") return "";
  const seen = new Set<string>();
  const lines: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node && lines.length < 80) {
    const parent = node.parentElement;
    if (parent && !parent.closest("[data-igseek-home-assist]")) {
      const raw = (node.textContent || "").replace(/\s+/g, " ").trim();
      if (raw.length >= 2) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        const intersects =
          box.width > 0 &&
          box.height > 0 &&
          box.right >= rect.x &&
          box.left <= rect.x + rect.w &&
          box.bottom >= rect.y &&
          box.top <= rect.y + rect.h;
        if (intersects && !seen.has(raw)) {
          seen.add(raw);
          lines.push(raw);
        }
      }
    }
    node = walker.nextNode();
  }
  return lines.join("\n").slice(0, 3500);
}

/** Render a crisp PNG snapshot of the selected viewport region (combining real images/canvases + visible text). */
async function captureViewportRegionToPng(
  rect: SelectionRect,
  backdropImage?: HTMLImageElement | null,
): Promise<{ dataUrl: string; extractedText: string }> {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(80, Math.round(rect.w));
  const h = Math.max(80, Math.round(rect.h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { dataUrl: "", extractedText: extractVisibleTextInRect(rect) };
  }
  ctx.scale(dpr, dpr);

  // If we have a real screenshot image (native bridge or uploaded screenshot), crop it directly!
  if (backdropImage && backdropImage.naturalWidth > 0 && backdropImage.naturalHeight > 0) {
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    // Image is rendered with object-contain centered in viewport
    const scale = Math.min(vw / backdropImage.naturalWidth, vh / backdropImage.naturalHeight);
    const drawW = backdropImage.naturalWidth * scale;
    const drawH = backdropImage.naturalHeight * scale;
    const offsetX = (vw - drawW) / 2;
    const offsetY = (vh - drawH) / 2;

    const sx = Math.max(0, (rect.x - offsetX) / scale);
    const sy = Math.max(0, (rect.y - offsetY) / scale);
    const sw = Math.min(backdropImage.naturalWidth - sx, rect.w / scale);
    const sh = Math.min(backdropImage.naturalHeight - sy, rect.h / scale);

    ctx.fillStyle = "#0b0b0d";
    ctx.fillRect(0, 0, w, h);
    if (sw > 4 && sh > 4) {
      ctx.drawImage(backdropImage, sx, sy, sw, sh, 0, 0, w, h);
    } else {
      ctx.drawImage(backdropImage, 0, 0, w, h);
    }
    return {
      dataUrl: canvas.toDataURL("image/png"),
      extractedText: "",
    };
  }

  // Otherwise capture current app viewport: background + intersecting images/canvases + text
  const bg = getComputedStyle(document.body).backgroundColor || "#111114";
  const fg = getComputedStyle(document.body).color || "#f5f5f7";
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Draw any visible <img> or <canvas> elements intersecting the selected rect
  const mediaEls = Array.from(document.querySelectorAll("img, canvas")) as Array<
    HTMLImageElement | HTMLCanvasElement
  >;
  for (const el of mediaEls) {
    if (el.closest("[data-igseek-home-assist]")) continue;
    const box = el.getBoundingClientRect();
    if (
      box.width < 12 ||
      box.height < 12 ||
      box.right < rect.x ||
      box.left > rect.x + rect.w ||
      box.bottom < rect.y ||
      box.top > rect.y + rect.h
    ) {
      continue;
    }
    try {
      ctx.drawImage(el, box.left - rect.x, box.top - rect.y, box.width, box.height);
    } catch {
      // cross-origin tainted image — skip safely
    }
  }

  // Render visible text nodes in their actual screen positions so the vision model reads them clearly
  const extractedText = extractVisibleTextInRect(rect);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  let drawnNodes = 0;
  while (node && drawnNodes < 120) {
    const parent = node.parentElement;
    if (parent && !parent.closest("[data-igseek-home-assist]")) {
      const txt = (node.textContent || "").replace(/\s+/g, " ").trim();
      if (txt) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        if (
          box.width > 0 &&
          box.height > 0 &&
          box.right >= rect.x &&
          box.left <= rect.x + rect.w &&
          box.bottom >= rect.y &&
          box.top <= rect.y + rect.h
        ) {
          const cs = getComputedStyle(parent);
          const fontSize = Math.max(11, Math.min(28, parseFloat(cs.fontSize) || 14));
          const fontWeight = cs.fontWeight || "400";
          ctx.fillStyle = cs.color || fg;
          ctx.font = `${fontWeight} ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
          ctx.textBaseline = "top";
          ctx.fillText(txt.slice(0, 120), box.left - rect.x, box.top - rect.y, Math.max(40, box.width + 12));
          drawnNodes += 1;
        }
      }
    }
    node = walker.nextNode();
  }

  return {
    dataUrl: canvas.toDataURL("image/png"),
    extractedText,
  };
}

function readTextDelta(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === "string") return parsed;
    if (typeof parsed?.text === "string") return parsed.text;
    if (typeof parsed?.delta === "string") return parsed.delta;
  } catch {
    return raw;
  }
  return "";
}

export function HomeAssistOverlay({
  open,
  onClose,
  model,
  ultraModel = "",
  isUltra = false,
  onOpenInChat,
}: HomeAssistOverlayProps) {
  const t = useT();
  const lang = useLang();
  const ru = lang === "ru";

  const [input, setInput] = useState("");
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [capturedText, setCapturedText] = useState("");
  const [userPromptUsed, setUserPromptUsed] = useState("");
  const [answer, setAnswer] = useState("");
  const [status, setStatus] = useState<"idle" | "listening" | "reading" | "thinking" | "done" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  // Screen region selection state
  const [selectingScreen, setSelectingScreen] = useState(false);
  const [backdropDataUrl, setBackdropDataUrl] = useState<string | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [selectionRect, setSelectionRect] = useState<SelectionRect | null>(null);

  const backdropImgRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const autoSendVoiceTimerRef = useRef<number | null>(null);
  const prevRecordingRef = useRef(false);

  const stopGeneration = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }, []);

  const voice = useVoiceInput({
    value: input,
    onChange: (next) => {
      setInput(next);
    },
    t,
    locale: localeFor(lang),
  });

  useEffect(() => {
    if (!open) {
      stopGeneration();
      voice.stop();
      setSelectingScreen(false);
      setBackdropDataUrl(null);
      setDragStart(null);
      setSelectionRect(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectingScreen) {
          setSelectingScreen(false);
          setSelectionRect(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, selectingScreen, stopGeneration, voice]);

  const sendToAssistant = useCallback(
    async (opts?: { promptOverride?: string; imageOverride?: string | null; extractedOverride?: string }) => {
      const promptText = (opts?.promptOverride ?? input).trim();
      const img = opts?.imageOverride !== undefined ? opts.imageOverride : capturedImage;
      const extracted = opts?.extractedOverride !== undefined ? opts.extractedOverride : capturedText;
      if (!promptText && !img) return;

      stopGeneration();
      voice.stop();
      setErrorMsg(null);
      setAnswer("");
      setStatus(img ? "reading" : "thinking");

      const effectivePrompt =
        promptText ||
        (ru
          ? "Прочитай это изображение с экрана, объясни что на нём и дай чёткий полезный ответ текстом."
          : "Read this screen image, explain what is shown, and give a clear helpful text answer.");
      setUserPromptUsed(effectivePrompt);

      const contentParts: string[] = [effectivePrompt];
      if (extracted.trim()) {
        contentParts.push(
          ru
            ? `\n[Текст из выделенной области экрана]:\n${extracted.trim()}`
            : `\n[Text from selected screen area]:\n${extracted.trim()}`,
        );
      }
      if (img) {
        contentParts.push(`\n\n![screen-selection](${img})`);
      }

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const token = await auth.currentUser?.getIdToken().catch(() => null);
        const subProof = getStoredSubscriptionProof(auth.currentUser?.uid);
        const res = await chatWithGitHub({
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(subProof ? { "x-igseek-sub-proof": subProof } : {}),
          },
          body: JSON.stringify({
            messages: [{ role: "user", content: contentParts.join("\n") }],
            model,
            workspace: "chat",
            chatSurface: "home",
            reasoning: false,
            reasoningEffort: "low",
            ...(isUltra && ultraModel ? { ultraModel } : {}),
            ...(img
              ? {
                  userAttachments: [
                    {
                      name: "screen-selection.png",
                      dataUrl: img,
                      type: "image/png",
                    },
                  ],
                }
              : {}),
          }),
          signal: controller.signal,
        }, {workspace:"assistant"});

        if (!res.ok || !res.body) {
          throw new Error(ru ? "Не удалось получить ответ от IGseek." : "Failed to get a response from IGseek.");
        }

        const reader = res.body.getReader();
        const decoder = new SseDecoder();
        let full = "";
        let done = false;
        while (!done) {
          const chunk = await reader.read();
          done = chunk.done;
          for (const frame of decoder.push(chunk.value, done)) {
            if (frame.event === "delta") {
              const delta = readTextDelta(frame.data);
              if (delta) {
                full += delta;
                setAnswer(full);
                setStatus("thinking");
              }
            } else if (frame.event === "notification_event" || frame.event === "notification") {
              handleNotificationFrame(frame.event, frame.data);
            } else if (frame.event === "error") {
              const errText = readTextDelta(frame.data);
              throw new Error(errText || (ru ? "Ошибка ответа." : "Response error."));
            }
          }
        }
        setStatus(full.trim() ? "done" : "error");
        if (!full.trim()) {
          setErrorMsg(ru ? "Пустой ответ. Попробуйте ещё раз." : "Empty response. Please try again.");
        }
      } catch (err: any) {
        if (err?.name === "AbortError") return;
        setStatus("error");
        setErrorMsg(err?.message || (ru ? "Произошла ошибка. Попробуйте снова." : "Something went wrong. Please try again."));
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [capturedImage, capturedText, input, isUltra, model, ru, stopGeneration, ultraModel, voice],
  );

  // Auto-submit spoken phrase right after voice recording finishes
  useEffect(() => {
    const wasRecording = prevRecordingRef.current;
    prevRecordingRef.current = voice.isRecording;
    if (voice.isRecording) {
      setStatus("listening");
    } else if (wasRecording && !voice.isTranscribing && input.trim() && open && !selectingScreen) {
      if (autoSendVoiceTimerRef.current) window.clearTimeout(autoSendVoiceTimerRef.current);
      autoSendVoiceTimerRef.current = window.setTimeout(() => {
        void sendToAssistant({ promptOverride: input.trim() });
      }, 350);
    }
    return () => {
      if (autoSendVoiceTimerRef.current) window.clearTimeout(autoSendVoiceTimerRef.current);
    };
  }, [voice.isRecording, voice.isTranscribing, input, open, selectingScreen, sendToAssistant]);

  const startScreenSelection = async () => {
    voice.stop();
    const nativeShot = await tryNativeScreenshot();
    setBackdropDataUrl(nativeShot);
    setSelectionRect(null);
    setDragStart(null);
    setSelectingScreen(true);
  };

  const commitScreenRect = async (rect: SelectionRect) => {
    setSelectingScreen(false);
    const { dataUrl, extractedText } = await captureViewportRegionToPng(rect, backdropImgRef.current);
    setBackdropDataUrl(null);
    setSelectionRect(null);
    setDragStart(null);
    if (dataUrl) {
      setCapturedImage(dataUrl);
      setCapturedText(extractedText);
      // Automatically read the selected photo and return text answer!
      await sendToAssistant({
        promptOverride: input.trim(),
        imageOverride: dataUrl,
        extractedOverride: extractedText,
      });
    }
  };

  const handleCaptureFullScreen = async () => {
    await commitScreenRect({
      x: 0,
      y: 0,
      w: window.innerWidth,
      h: window.innerHeight,
    });
  };

  const handleUploadPhoto = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (!dataUrl) return;
      if (selectingScreen) {
        setBackdropDataUrl(dataUrl);
        setSelectionRect(null);
      } else {
        setCapturedImage(dataUrl);
        setCapturedText("");
        void sendToAssistant({ promptOverride: input.trim(), imageOverride: dataUrl, extractedOverride: "" });
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleSpeakAnswer = () => {
    if (typeof window === "undefined" || !window.speechSynthesis || !answer.trim()) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(answer.replace(/[*#`>_]/g, " "));
    utter.lang = replyLocale(answer, speechPreference() || lang);
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  if (!open) return null;

  // Fullscreen interactive crop/select mode
  if (selectingScreen) {
    return (
      <div
        data-igseek-home-assist="1"
        className="fixed inset-0 z-[160] select-none touch-none"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          const pt = { x: e.clientX, y: e.clientY };
          setDragStart(pt);
          setSelectionRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
        }}
        onPointerMove={(e) => {
          if (!dragStart) return;
          const x = Math.min(dragStart.x, e.clientX);
          const y = Math.min(dragStart.y, e.clientY);
          const w = Math.abs(e.clientX - dragStart.x);
          const h = Math.abs(e.clientY - dragStart.y);
          setSelectionRect({ x, y, w, h });
        }}
        onPointerUp={() => {
          if (!dragStart) return;
          setDragStart(null);
          if (selectionRect && selectionRect.w > 24 && selectionRect.h > 24) {
            void commitScreenRect(selectionRect);
          }
        }}
      >
        {backdropDataUrl ? (
          <img
            ref={backdropImgRef}
            src={backdropDataUrl}
            alt=""
            className="pointer-events-none fixed inset-0 h-full w-full bg-black object-contain"
          />
        ) : (
          <div className="pointer-events-none fixed inset-0 bg-black/35 backdrop-blur-[1px]" />
        )}

        {/* Glowing selection box */}
        {selectionRect && selectionRect.w > 4 && selectionRect.h > 4 && (
          <div
            className="pointer-events-none fixed rounded-2xl border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.45),0_0_28px_rgba(255,255,255,0.45)]"
            style={{
              left: selectionRect.x,
              top: selectionRect.y,
              width: selectionRect.w,
              height: selectionRect.h,
            }}
          />
        )}

        {/* Top instruction bar */}
        <div className="fixed inset-x-0 top-[max(14px,env(safe-area-inset-top))] flex justify-center px-3">
          <div className="flex items-center gap-2 rounded-full border border-white/20 bg-black/80 px-4 py-2 text-xs font-medium text-white shadow-xl backdrop-blur-md">
            <Crop className="h-3.5 w-3.5" />
            <span>
              {ru
                ? "Обведите пальцем область на экране"
                : "Drag to select an area on screen"}
            </span>
          </div>
        </div>

        {/* Bottom quick actions during crop */}
        <div className="fixed inset-x-0 bottom-[max(18px,env(safe-area-inset-bottom))] flex items-center justify-center gap-2 px-3">
          <button
            type="button"
            onClick={() => void handleCaptureFullScreen()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-xs font-semibold text-black shadow-lg active:scale-95"
          >
            <Scan className="h-3.5 w-3.5" />
            {ru ? "Весь экран" : "Full screen"}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/75 px-4 py-2.5 text-xs font-medium text-white backdrop-blur-md active:scale-95"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            {ru ? "Скриншот" : "Screenshot"}
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectingScreen(false);
              setBackdropDataUrl(null);
              setSelectionRect(null);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-black/75 px-3.5 py-2.5 text-xs font-medium text-white backdrop-blur-md active:scale-95"
          >
            <X className="h-3.5 w-3.5" />
            {ru ? "Отмена" : "Cancel"}
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleUploadPhoto(file);
            e.target.value = "";
          }}
        />
      </div>
    );
  }

  const busy = status === "reading" || status === "thinking";

  return (
    <div
      data-igseek-home-assist="1"
      className="fixed inset-0 z-[150] flex flex-col justify-end bg-black/45 backdrop-blur-[6px] animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mx-auto w-full max-w-[540px] rounded-t-[28px] border-t border-border/80 bg-background/95 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 text-foreground shadow-[0_-20px_60px_-12px_rgba(0,0,0,0.55)] backdrop-blur-2xl sm:mb-4 sm:rounded-[28px] sm:border">
        {/* Top pill handle */}
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-foreground/20" />

        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground/10 p-1.5">
              <img src={logo} alt="IGseek" className="h-full w-full object-contain" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold tracking-tight">IGseek Assistant</span>
                <span className="rounded-full bg-foreground/10 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {status === "listening"
                    ? ru ? "Слушаю…" : "Listening…"
                    : status === "reading"
                      ? ru ? "Читаю фото…" : "Reading image…"
                      : status === "thinking"
                        ? ru ? "Отвечаю…" : "Answering…"
                        : ru ? "Готов" : "Ready"}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {ru
                  ? "Голос, текст или выделение области на экране"
                  : "Voice, text, or select anything on screen"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={ru ? "Закрыть" : "Close"}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground/8 text-muted-foreground transition-colors hover:bg-foreground/14 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Captured photo preview */}
        {capturedImage && (
          <div className="mb-3 flex items-center gap-3 rounded-2xl border border-border/70 bg-muted/40 p-2">
            <img
              src={capturedImage}
              alt={ru ? "Выбранная область экрана" : "Selected screen area"}
              className="h-14 w-20 shrink-0 rounded-xl border border-border/60 object-cover"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">
                {ru ? "Выбранная область экрана" : "Selected screen region"}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {busy
                  ? ru ? "Автоматически читаю фото…" : "Reading photo automatically…"
                  : ru ? "Фото прикреплено к запросу" : "Image attached to query"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCapturedImage(null);
                setCapturedText("");
              }}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={ru ? "Убрать фото" : "Remove image"}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Answer card */}
        {(answer || busy || errorMsg) && (
          <div className="mb-3 max-h-[38dvh] overflow-y-auto rounded-2xl border border-border/70 bg-muted/35 p-3.5 text-sm leading-relaxed">
            {errorMsg ? (
              <p className="text-xs text-destructive">{errorMsg}</p>
            ) : answer ? (
              <div className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-foreground">
                {answer}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>
                  {status === "reading"
                    ? ru ? "Читаю содержимое фото…" : "Reading photo content…"
                    : ru ? "Генерирую ответ…" : "Generating answer…"}
                </span>
              </div>
            )}

            {answer && !busy && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-2.5">
                {onOpenInChat && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenInChat({
                        userText: userPromptUsed || input || (ru ? "Анализ экрана" : "Screen analysis"),
                        assistantText: answer,
                        imageDataUrl: capturedImage || undefined,
                      });
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-3 py-1.5 text-[11px] font-semibold text-background transition-opacity hover:opacity-90"
                  >
                    <ExternalLink className="h-3 w-3" />
                    {ru ? "Открыть в чате" : "Open in chat"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(answer);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1600);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background/80 px-2.5 py-1.5 text-[11px] font-medium text-foreground"
                >
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied ? (ru ? "Скопировано" : "Copied") : (ru ? "Копировать" : "Copy")}
                </button>
                <button
                  type="button"
                  onClick={toggleSpeakAnswer}
                  className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background/80 px-2.5 py-1.5 text-[11px] font-medium text-foreground"
                >
                  {speaking ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                  {speaking ? (ru ? "Стоп" : "Stop") : (ru ? "Озвучить" : "Read aloud")}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Quick screen-assist chips */}
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => void startScreenSelection()}
            className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-foreground/[0.06] px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-foreground/[0.11] active:scale-95"
          >
            <Crop className="h-3.5 w-3.5" />
            {ru ? "Выбрать на экране" : "Select on screen"}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-foreground/[0.06] px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-foreground/[0.11] active:scale-95"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            {ru ? "Фото / Скриншот" : "Photo / Screenshot"}
          </button>
          <button
            type="button"
            onClick={() => void handleCaptureFullScreen()}
            className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-foreground/[0.06] px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-foreground/[0.11] active:scale-95"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {ru ? "Спросить об экране" : "Ask about screen"}
          </button>
        </div>

        {/* Input bar: Text + Voice + Send */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendToAssistant();
          }}
          className="flex items-center gap-2 rounded-full border border-border/80 bg-muted/50 px-2 py-1.5"
        >
          <button
            type="button"
            onClick={() => void voice.toggle()}
            disabled={voice.isTranscribing}
            aria-label={ru ? "Голосовой ввод" : "Voice input"}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all ${
              voice.isRecording
                ? "animate-pulse bg-red-500 text-white shadow-[0_0_16px_rgba(239,68,68,0.55)]"
                : "bg-foreground/10 text-foreground hover:bg-foreground/15"
            }`}
          >
            {voice.isTranscribing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : voice.isRecording ? (
              <MicOff className="h-4 w-4" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              voice.isRecording
                ? ru ? "Говорите…" : "Speak now…"
                : ru ? "Спроси голосом или текстом…" : "Ask by voice or text…"
            }
            className="min-w-0 flex-1 bg-transparent px-1 text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />

          {busy ? (
            <button
              type="button"
              onClick={() => {
                stopGeneration();
                setStatus("idle");
              }}
              aria-label={ru ? "Остановить" : "Stop"}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground text-background"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim() && !capturedImage}
              aria-label={ru ? "Отправить" : "Send"}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity disabled:opacity-35"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          )}
        </form>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleUploadPhoto(file);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
