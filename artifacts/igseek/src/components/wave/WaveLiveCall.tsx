import { useEffect, useRef, useState } from "react";
import { auth } from "@/lib/firebase";
import { readApiError, readApiJson, apiErrorMessage } from "@/lib/api-response";
import { useT } from "@/lib/i18n";
async function getWaveAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const h: Record<string, string> = { ...(extra || {}) };
  try {
    const tok = await auth.currentUser?.getIdToken();
    if (tok) h.authorization = `Bearer ${tok}`;
  } catch {}
  return h;
}
import {
  AlertTriangle,
  AudioLines,
  BookOpen,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Radio,
  Send,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";

type WaveCallState = "idle" | "connecting" | "listening" | "transcribing" | "thinking" | "speaking" | "error";

interface WaveTranscriptEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
}

function getSpeechRecognitionCtor(): any {
  if (typeof window === "undefined") return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export function WaveLiveCall({
  onGoToChat,
  onOpenLibrary,
  nativeLayout = false,
  lang = "ru",
  model = "instinct",
  agent = "universal",
  onAppendToChat,
}: {
  onGoToChat: () => void;
  onOpenLibrary?: () => void;
  nativeLayout?: boolean;
  lang?: string;
  model?: "instinct" | "chat" | "f1";
  agent?: "universal" | "coder" | "hacker" | "mentor" | "psy" | "creative";
  onAppendToChat?: (userText: string, assistantText: string) => void;
}) {
  const t = useT();
  const isEn = lang !== "ru";
  const [callState, setCallState] = useState<WaveCallState>("idle");
  const [isCallActive, setIsCallActive] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const sessionEpochRef = useRef(0);
  const [autoListen, setAutoListen] = useState(true);
  const [voiceLang, setVoiceLang] = useState<"ru-RU" | "en-US">(isEn ? "en-US" : "ru-RU");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveCaption, setLiveCaption] = useState("");
  const [typedTurn, setTypedTurn] = useState("");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<WaveTranscriptEntry[]>([]);
  const meterRef = useRef<HTMLDivElement>(null);
  const transcribeRef = useRef<AbortController | null>(null);

  const callActiveRef = useRef(false);
  const mutedRef = useRef(false);
  const autoListenRef = useRef(true);
  const voiceLangRef = useRef(voiceLang);
  const recognitionRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const transcriptRef = useRef<WaveTranscriptEntry[]>([]);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const voicesPrimedRef = useRef(false);
  // Lets stopPlayback() unblock a speakResponse() that is awaiting audio playback,
  // and records that the user interrupted so no fallback voice kicks in afterwards.
  const ttsSettleRef = useRef<((played: boolean) => void) | null>(null);
  const playbackInterruptedRef = useRef(false);

  useEffect(() => {
    mutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    autoListenRef.current = autoListen;
  }, [autoListen]);

  useEffect(() => {
    voiceLangRef.current = voiceLang;
  }, [voiceLang]);

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  // Call duration timer
  useEffect(() => {
    if (!isCallActive) {
      setElapsedSec(0);
      return;
    }
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [isCallActive]);

  // Cleanup on unmount
  useEffect(() => {
    const onPageHide = () => { endCallCleanup(); setIsCallActive(false); setCallState("idle"); };
    window.addEventListener("pagehide", onPageHide);
    return () => { window.removeEventListener("pagehide", onPageHide); endCallCleanup(); };
  }, []);

  const stopPlayback = () => {
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.pause();
        ttsAudioRef.current.src = "";
      } catch {}
      ttsAudioRef.current = null;
    }
    // Unblock speakResponse() if it is awaiting playback; otherwise an interrupted
    // reply would hang forever and the call could never resume listening.
    playbackInterruptedRef.current = true;
    if (ttsSettleRef.current) ttsSettleRef.current(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  };

  const stopListeningHardware = () => {
    transcribeRef.current?.abort();
    transcribeRef.current = null;
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current) {
      try {
        mediaRecorderRef.current.onstop = null;
        if (mediaRecorderRef.current.state !== "inactive") mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;
  };

  const endCallCleanup = () => {
    callActiveRef.current = false;
    sessionEpochRef.current += 1;
    stopListeningHardware();
    stopPlayback();
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
      chatAbortRef.current = null;
    }
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {}
      }
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {}
      audioCtxRef.current = null;
    }
    mutedRef.current = false;
    setIsMuted(false);
    setIsCallActive(false);
    meterRef.current?.querySelectorAll("span").forEach(bar => bar.style.removeProperty("--level"));
  };

  const setupAnalyser = (stream: MediaStream) => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = .72;
      source.connect(analyser);
      audioCtxRef.current = ctx;
      void ctx.resume().catch(() => {});

      const freq = new Uint8Array(analyser.frequencyBinCount);
      const meter = meterRef.current;
      if (!meter) return;
      const bars = meter.querySelectorAll("span");
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
      // Distribute the visible bands over speech frequencies, not the full Nyquist range.
      const bins = Array.from(bars, (_, i) =>
        Math.max(1, Math.round(100 * 64 ** (i / (bars.length - 1)) * analyser.fftSize / ctx.sampleRate)));
      let lastFrame = 0;
      const loop = (now: number) => {
        if (mediaStreamRef.current !== stream) return;
        if (meter.dataset.mode === "listening" && !reduced.matches && now - lastFrame >= 32) {
          analyser.getByteFrequencyData(freq);
          bars.forEach((bar, i) => {
            const peak = Math.max(...freq.subarray(bins[i], Math.max(bins[i] + 1, bins[i + 1] ?? bins[i] + 1)));
            bar.style.setProperty("--level", String(.09 + .91 * (peak / 255)));
          });
          lastFrame = now;
        }
        analyserRafRef.current = requestAnimationFrame(loop);
      };
      analyserRafRef.current = requestAnimationFrame(loop);
    } catch {
      // Speech recognition can continue without an AudioContext.
    }
  };

  const resumeAfterTurn = () => {
    if (!callActiveRef.current) return;
    if (mediaStreamRef.current && autoListenRef.current && !mutedRef.current) startListeningTurn();
    else setCallState("idle");
  };

  const speakResponse = async (replyText: string, signal: AbortSignal) => {
    const clean = replyText
      .replace(/```[\s\S]*?```/g, "")
      .replace(/[*#_`>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 750);
    if (!clean || signal.aborted || !callActiveRef.current) return;

    setCallState("speaking");
    playbackInterruptedRef.current = false;

    // 1. Try server Gemini TTS endpoint first. A 200 response is not proof that
    // audio actually played: the browser can reject the blob (unsupported codec,
    // decode error) or block playback. Only skip the SpeechSynthesis fallback when
    // sound really was produced, otherwise Wave goes silent for the whole reply.
    let serverAudioPlayed = false;
    try {
      const ttsRes = await fetch("/api/wave/tts", {
        signal,
        method: "POST",
        headers: await getWaveAuthHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ text: clean, voiceName: "Kore" }),
      });
      if (ttsRes.ok && callActiveRef.current && !playbackInterruptedRef.current) {
        const blob = await ttsRes.blob();
        // 44 bytes is a bare WAV header with no samples — treat it as "no audio".
        if (!signal.aborted && blob.size > 44) {
          const url = URL.createObjectURL(blob);
          serverAudioPlayed = await new Promise<boolean>((resolve) => {
            const audio = new Audio(url);
            ttsAudioRef.current = audio;
            let settled = false;
            const finish = (played: boolean) => {
              if (settled) return;
              settled = true;
              if (ttsSettleRef.current === finish) ttsSettleRef.current = null;
              URL.revokeObjectURL(url);
              resolve(played);
            };
            ttsSettleRef.current = finish;
            audio.onended = () => finish(true);
            audio.onerror = () => finish(false);
            void audio.play().catch(() => finish(false));
          });
          ttsAudioRef.current = null;
        }
      }
    } catch {
      // Fall through cleanly to browser SpeechSynthesis
    }

    // An interrupted reply must stop here: playing the same text through the
    // browser voice right after the user hit Interrupt would talk over them.
    if (signal.aborted || playbackInterruptedRef.current || !callActiveRef.current) return;

    if (serverAudioPlayed) return;

    // 2. Fallback to browser SpeechSynthesis API
    if (typeof window !== "undefined" && "speechSynthesis" in window && callActiveRef.current) {
      // Chromium on Windows: getVoices() can return an empty list on the very first
      // speak() call right after page load, which makes the utterance play silently
      // or not at all. Prime the voice list once per call session before speaking.
      if (!voicesPrimedRef.current) {
        voicesPrimedRef.current = true;
        if (window.speechSynthesis.getVoices().length === 0) {
          await new Promise<void>((resolve) => {
            let settled = false;
            const onVoices = () => {
              if (settled) return;
              settled = true;
              window.speechSynthesis.removeEventListener("voiceschanged", onVoices);
              resolve();
            };
            window.speechSynthesis.addEventListener("voiceschanged", onVoices);
            setTimeout(() => {
              if (settled) return;
              settled = true;
              window.speechSynthesis.removeEventListener("voiceschanged", onVoices);
              resolve();
            }, 1500);
          });
        }
      }

      if (signal.aborted) return;
      await new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => resolve(), { once: true });
        try {
          const wasSpeaking = window.speechSynthesis.speaking || window.speechSynthesis.pending;
          window.speechSynthesis.cancel();

          const doSpeak = () => {
            if (signal.aborted) return resolve();
            const utter = new SpeechSynthesisUtterance(clean);
            utter.lang = voiceLangRef.current;
            utter.rate = 1.03;
            utter.onend = () => resolve();
            utter.onerror = () => resolve();
            window.speechSynthesis.speak(utter);
          };

          // Known Chrome bug: cancel() followed immediately by speak() in fast
          // succession can silently drop the first utterance. Give the engine a
          // brief moment to settle only when it was actually speaking/queued.
          if (wasSpeaking) {
            setTimeout(doSpeak, 80);
          } else {
            doSpeak();
          }
        } catch {
          resolve();
        }
      });
    }

  };

  const submitVoiceTurn = async (userUtterance: string) => {
    const clean = userUtterance.trim();
    if (!clean || !callActiveRef.current || chatAbortRef.current) return;
    const epoch = sessionEpochRef.current;
    stopListeningHardware();
    stopPlayback();

    const userEntry: WaveTranscriptEntry = {
      id: `wave-u-${Date.now()}`,
      role: "user",
      text: clean,
      timestamp: new Date().toLocaleTimeString(),
    };
    const nextHistory = [...transcriptRef.current, userEntry];
    setTranscript(nextHistory);
    setLiveCaption("");
    setErrorBanner(null);
    setCallState("thinking");

    const controller = new AbortController();
    chatAbortRef.current = controller;

    try {
      const apiMessages = [
        {
          role: "system",
          content:
            "You are in IGseek Wave live phone-call voice mode. Reply concisely, naturally, in spoken conversational style (1-3 short sentences unless user asked for detail). Avoid markdown tables or long code blocks.",
        },
        ...nextHistory.slice(-10).map((entry) => ({
          role: entry.role,
          content: entry.text,
        })),
      ];

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: await getWaveAuthHeaders({ "content-type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({
          messages: apiMessages,
          model,
          agent,
          workspace: "chat",
          aiLength: "short",
        }),
      });

      if (!res.ok) throw await readApiError(res);
      if (!res.body || !res.headers.get("content-type")?.includes("text/event-stream")) throw new Error("Unexpected voice response");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let evt = "delta";
      let fullReply = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done || controller.signal.aborted || epoch !== sessionEpochRef.current) break;
        buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        const chunks = buf.split("\n\n");
        buf = chunks.pop() ?? "";
        for (const chunk of chunks) {
          for (const line of chunk.split("\n")) {
            if (line.startsWith("event:")) evt = line.slice(6).trim();
            else if (line.startsWith("data:")) {
              const raw = line.slice(5).trim();
              if (evt === "delta") {
                try {
                  fullReply += JSON.parse(raw) as string;
                  setLiveCaption(fullReply.slice(-180));
                } catch {}
              } else if (evt === "error") {
                let errMsg = t("Voice request failed");
                try {
                  const p = JSON.parse(raw);
                  if (typeof p === "string" && p.trim()) errMsg = p.trim();
                } catch {}
                throw new Error(errMsg);
              }
            }
          }
        }
      }

      if (controller.signal.aborted || epoch !== sessionEpochRef.current || !callActiveRef.current) return;
      if (!fullReply.trim()) {
        throw new Error(t("Empty reply from AI"));
      }

      const botEntry: WaveTranscriptEntry = {
        id: `wave-a-${Date.now()}`,
        role: "assistant",
        text: fullReply.trim(),
        timestamp: new Date().toLocaleTimeString(),
      };
      setTranscript((prev) => [...prev, botEntry]);
      setLiveCaption("");
      onAppendToChat?.(clean, fullReply.trim());
      await speakResponse(fullReply.trim(), controller.signal);
      if (!controller.signal.aborted && epoch === sessionEpochRef.current) resumeAfterTurn();
    } catch (err: any) {
      if (err?.name === "AbortError" || epoch !== sessionEpochRef.current || controller.signal.aborted) return;
      const msg = apiErrorMessage(err, t);
      setErrorBanner(msg);
      setCallState("error");
      toast.error(msg);
    } finally {
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null;
        if (!mediaStreamRef.current) callActiveRef.current = false;
      }
    }
  };

  const startMediaRecorderTurn = () => {
    try {
      recordTurn();
    } catch {
      endCallCleanup();
      setErrorBanner(t("Voice input is not supported in this browser"));
      setCallState("error");
    }
  };

  const recordTurn = () => {
    const stream = mediaStreamRef.current;
    if (!stream || typeof MediaRecorder === "undefined") {
      endCallCleanup();
      setErrorBanner(
        t("Browser speech recognition is unavailable and MediaRecorder is not supported. Type a message below during the call."),
      );
      setCallState("error");
      return;
    }
    const chunks: BlobPart[] = [];
    const mimeType = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
    const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    mediaRecorderRef.current = rec;
    setCallState("listening");

    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const epoch = sessionEpochRef.current;
    rec.onstop = async () => {
      if (mediaRecorderRef.current !== rec || !callActiveRef.current || mutedRef.current || epoch !== sessionEpochRef.current) return;
      mediaRecorderRef.current = null;
      if (!chunks.length) return resumeAfterTurn();
      const controller = new AbortController();
      transcribeRef.current = controller;
      setCallState("transcribing");
      try {
        const blob = new Blob(chunks, { type: rec.mimeType || mimeType || "audio/webm" });
        const form = new FormData();
        form.append("audio", blob, blob.type.includes("mp4") ? "wave-turn.mp4" : "wave-turn.webm");
        const trRes = await fetch("/api/transcribe", { method: "POST", headers: await getWaveAuthHeaders(), signal: controller.signal, body: form });
        const trData = await readApiJson<{ text?: string }>(trRes);
        if (controller.signal.aborted || !callActiveRef.current || mutedRef.current || epoch !== sessionEpochRef.current) return;
        transcribeRef.current = null;
        const spoken = String(trData?.text || "").trim();
        if (spoken) {
          await submitVoiceTurn(spoken);
        } else resumeAfterTurn();
      } catch (e: any) {
        if (controller.signal.aborted || !callActiveRef.current || mutedRef.current || epoch !== sessionEpochRef.current) return;
        setErrorBanner(apiErrorMessage(e, t));
        setCallState("error");
      }
    };
    rec.start();
    // Auto-flush turn after 6 seconds in fallback recorder mode
    silenceTimerRef.current = setTimeout(() => {
      if (rec.state === "recording") {
        rec.stop();
      }
    }, 6500);
  };

  const startListeningTurn = () => {
    if (!callActiveRef.current || mutedRef.current) return;
    stopListeningHardware();
    setErrorBanner(null);

    const Recognition = getSpeechRecognitionCtor();
    if (!Recognition) {
      startMediaRecorderTurn();
      return;
    }

    let rec;
    try { rec = new Recognition(); } catch { return startMediaRecorderTurn(); }
    recognitionRef.current = rec;
    rec.lang = voiceLangRef.current;
    rec.interimResults = true;
    rec.continuous = false;
    setCallState("listening");

    let finalText = "";
    rec.onresult = (event: any) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const phrase = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) {
          finalText += ` ${phrase}`;
        } else {
          interim += phrase;
        }
      }
      setLiveCaption((finalText + " " + interim).trim());
    };

    const retry = () => {
      silenceTimerRef.current = setTimeout(resumeAfterTurn, 300);
    };
    rec.onerror = (ev: any) => {
      if (recognitionRef.current !== rec) return;
      rec.onend = rec.onresult = null;
      recognitionRef.current = null;
      if (ev?.error === "no-speech") retry();
      else if (ev?.error === "aborted") setCallState("idle");
      else startMediaRecorderTurn(); // WebView may expose recognition but lack a speech service.
    };

    rec.onend = () => {
      if (recognitionRef.current !== rec) return;
      recognitionRef.current = null;
      if (finalText.trim()) void submitVoiceTurn(finalText);
      else retry();
    };

    try {
      rec.start();
    } catch {
      stopListeningHardware();
      startMediaRecorderTurn();
    }
  };

  const handleStartCall = async () => {
    if (callActiveRef.current) return;
    setErrorBanner(null);
    const epoch = ++sessionEpochRef.current;
    callActiveRef.current = true;
    setCallState("connecting");

    const hasGetUserMedia = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

    if (!hasGetUserMedia) {
      // This is NOT the same as the user denying permission: the browser never even
      // showed a permission prompt because navigator.mediaDevices is unavailable,
      // which almost always means the page is not running in a secure context
      // (HTTPS or localhost) or the browser is too old to support getUserMedia.
      setErrorBanner(
        t("Microphone is unavailable: this site must be opened over HTTPS or localhost (a secure browser context) for microphone access to work. The browser never showed a permission prompt — this is not a denied permission."),
      );
      endCallCleanup();
      setCallState("error");
      return;
    }

    // Proactively check the Permissions API (not supported by every browser, hence
    // the try/catch) so we can give a clear, actionable message BEFORE calling
    // getUserMedia if the permission is already blocked at the browser level.
    try {
      const status = await navigator.permissions?.query?.({ name: "microphone" as PermissionName });
      if (!callActiveRef.current || epoch !== sessionEpochRef.current) return;
      if (status?.state === "denied") {
        setErrorBanner(
          t("Microphone access is blocked in your browser settings. Open the site settings (click the icon near the address bar) and allow microphone access manually, then retry the call."),
        );
        endCallCleanup();
        setIsCallActive(false);
        setCallState("error");
        return;
      }
    } catch {
      // Permissions API / "microphone" name not supported in this browser — ignore and fall through to getUserMedia.
    }

    if (!callActiveRef.current || epoch !== sessionEpochRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!callActiveRef.current || epoch !== sessionEpochRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      mediaStreamRef.current = stream;
      for (const track of stream.getAudioTracks()) track.enabled = !mutedRef.current;
      stream.getAudioTracks()[0]?.addEventListener("ended", () => {
        if (mediaStreamRef.current !== stream) return;
        endCallCleanup();
        setErrorBanner(t("Microphone permission denied."));
        setCallState("error");
      });
      setIsCallActive(true);
      setupAnalyser(stream);
    } catch {
      if (!callActiveRef.current || epoch !== sessionEpochRef.current) return;
      setErrorBanner(
        t("Microphone access was denied by you or is unavailable. You can still test Wave via the text input below."),
      );
      endCallCleanup();
      setCallState("error");
      return;
    }

    startListeningTurn();
  };

  const handleEndCall = () => {
    endCallCleanup();
    setErrorBanner(null);
    setCallState("idle");
    setLiveCaption("");
  };

  const toggleMicrophone = () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setIsMuted(next);
    for (const track of mediaStreamRef.current?.getAudioTracks() || []) track.enabled = !next;
    if (next) {
      stopListeningHardware();
      setLiveCaption("");
      if (callState === "transcribing" || callState === "listening") setCallState("idle");
    } else if (callActiveRef.current && (callState === "listening" || callState === "idle" || callState === "error")) {
      startListeningTurn();
    }
  };

  const handleInterrupt = () => {
    stopPlayback();
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
      chatAbortRef.current = null;
    }
    setLiveCaption("");
    if (isCallActive && !isMuted) startListeningTurn();
    else {
      callActiveRef.current = isCallActive;
      setCallState("idle");
    }
  };

  const finishInput = () => {
    if (mediaRecorderRef.current?.state === "recording") mediaRecorderRef.current.stop();
    else recognitionRef.current?.stop();
  };

  const formattedTime = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;

  const busy = callState === "thinking" || callState === "speaking";
  const connecting = callState === "connecting";
  const mode = isMuted && !busy ? "muted" : callState;
  const statusText = {
    connecting: t("Connecting…"),
    listening: t("Listening to you..."),
    transcribing: t("Transcribing audio..."),
    thinking: t("IGseek is thinking..."),
    speaking: t("IGseek is speaking (tap Interrupt to chime in)"),
    error: t("Attention required"),
    muted: t("Microphone muted"),
    idle: isCallActive ? t("Ready") : t("Ready for a live voice call"),
  }[mode];

  const capabilities = [
    {
      icon: Mic,
      title: t("Voice without typing"),
      desc: t("Hands-free continuous dialogue with Web Speech & server Whisper/Gemini STT fallback."),
    },
    {
      icon: Volume2,
      title: t("Spoken AI replies"),
      desc: t("Server Gemini TTS audio with instant browser SpeechSynthesis fallback."),
    },
    {
      icon: Radio,
      title: t("Two-way real-time flow"),
      desc: t("Automatic turn-taking with live microphone spectrum bars and call timer."),
    },
    {
      icon: AudioLines,
      title: t("Natural interruptions"),
      desc: t("Stop AI playback mid-sentence in one tap and steer the conversation immediately."),
    },
  ];

  return (
    <div className={`ig-wave-page space-y-4 pb-8 ${nativeLayout ? "px-1" : ""}`}>
      {/* Header */}
      <header className="ig-section-heading">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">IGseek Wave</h1>
            {isCallActive && (
              <span className="ig-wave-clock">
                {isMuted ? <MicOff size={14} /> : <AudioLines size={14} />}
                {formattedTime}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            {t("Live two-way voice conversation mode with IGseek — just like a regular phone call.")}
          </p>
        </div>

        <div className="ig-wave-buttons">
          <select
            value={voiceLang}
            onChange={(e) => setVoiceLang(e.target.value as "ru-RU" | "en-US")}
            aria-label={t("Voice recognition language")}
          >
            <option value="ru-RU">Русский</option>
            <option value="en-US">English</option>
          </select>
          <button type="button" aria-pressed={autoListen} onClick={() => setAutoListen(v => !v)}>
            {autoListen ? t("Auto-listen: ON") : t("Auto-listen: OFF")}
          </button>
        </div>
      </header>

      {/* Live Waveform Card */}
      <div className="ig-page-card ig-ux-wave rounded-2xl border border-border bg-surface p-5" data-wave-state={callState}>
        <div className="flex items-center gap-3">
          <span className="ig-wave-symbol">
            {busy || connecting || callState === "transcribing" ? <Loader2 className="animate-spin" size={20} />
              : isMuted ? <MicOff size={20} /> : <PhoneCall size={20} />}
          </span>
          <div className="min-w-0">
            <div role="status" aria-live="polite" className="text-sm font-semibold text-foreground">{statusText}</div>
            {liveCaption && <div className="text-sm text-muted-foreground break-words max-h-24 overflow-y-auto">{liveCaption}</div>}
          </div>
        </div>
        <div aria-hidden="true" ref={meterRef} className="ig-ux-waveform" data-mode={mode}>
          {Array.from({ length: 28 }, (_, i) => (
            <span key={i} style={{
              animationDelay: `${-i * .104}s`,
              "--shape": .23 + .66 * Math.sin(Math.PI * i / 27) * (.6 + .4 * Math.cos(i * 1.33)),
            } as React.CSSProperties} />
          ))}
        </div>

        {errorBanner && (
          <div role="alert" className="mb-3 flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-foreground">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorBanner}</span>
          </div>
        )}

        {(isCallActive || busy) && (
          <div className="ig-wave-buttons mb-2">
            {isCallActive && (
              <button type="button" aria-pressed={isMuted} onClick={toggleMicrophone}>
                {isMuted ? <MicOff size={16} /> : <Mic size={16} />}
                {isMuted ? t("Unmute") : t("Mute")}
              </button>
            )}
            {busy ? (
              <button type="button" onClick={handleInterrupt}><VolumeX size={16} />{t("Interrupt / Send")}</button>
            ) : !isMuted && callState !== "transcribing" && (
              callState === "listening"
                ? <button type="button" onClick={finishInput}><Send size={16} />{t("Send")}</button>
                : <button type="button" onClick={startListeningTurn}><Mic size={16} />{t("Voice input")}</button>
            )}
          </div>
        )}
        {(isCallActive || connecting) ? (
          <button type="button" className="ig-wave-primary" onClick={handleEndCall}>
            <PhoneOff size={18} />{connecting ? t("Cancel") : t("End Call")}
          </button>
        ) : !busy && (
          <button type="button" className="ig-wave-primary" onClick={() => void handleStartCall()}>
            <PhoneCall size={18} />{t("Start Wave Call")}
          </button>
        )}

        <form className="mt-3 flex items-center gap-2" onSubmit={(e) => {
          e.preventDefault();
          if (!typedTurn.trim() || busy || connecting || callState === "transcribing") return;
          // A typed turn may speak its reply, but must never start the microphone.
          callActiveRef.current = true;
          void submitVoiceTurn(typedTurn);
          setTypedTurn("");
        }}>
          <input type="text" aria-label={t("Message text")} value={typedTurn}
            onChange={e => setTypedTurn(e.target.value)} placeholder={t("Message text")}
            className="flex-1 rounded-xl border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground" />
          <button type="submit" className="ig-wave-submit" aria-label={t("Send")}
            disabled={!typedTurn.trim() || busy || connecting || callState === "transcribing"}>
            <Send size={18} />
          </button>
        </form>
      </div>
      <div className="ig-wave-buttons">
        {onOpenLibrary && <button type="button" onClick={onOpenLibrary}><BookOpen size={16} />{t("Library")}</button>}
        <button type="button" onClick={onGoToChat}><MessageSquare size={16} />{t("Open Chat")}</button>
      </div>

      {/* Live Transcript */}
      {transcript.length > 0 && (
        <div className="rounded-2xl border border-border bg-surface p-4 space-y-2.5 max-h-72 overflow-y-auto">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>{t("Live Call Transcript")}</span>
            <button
              type="button"
              onClick={() => setTranscript([])}
              className="text-[11px] hover:text-foreground cursor-pointer"
            >
              {t("Clear")}
            </button>
          </div>
          {transcript.map((item) => (
            <div
              key={item.id}
              className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                item.role === "user"
                  ? "bg-surface-elevated text-foreground ml-6"
                  : "border border-brand/20 bg-brand/5 text-foreground mr-6"
              }`}
            >
              <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span>{item.role === "user" ? (t("You")) : "IGseek Wave"}</span>
                <span>{item.timestamp}</span>
              </div>
              <div>{item.text}</div>
            </div>
          ))}
        </div>
      )}

      {/* Feature cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {capabilities.map((cap) => (
          <div
            key={cap.title}
            className="ig-page-card rounded-xl border border-border bg-surface p-4 transition-colors hover:border-brand/40"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-elevated text-brand">
                <cap.icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-foreground">{cap.title}</div>
                <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{cap.desc}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
