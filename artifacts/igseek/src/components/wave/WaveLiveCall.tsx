import { getStoredSubscriptionProof } from "@/lib/subscription-client";
import { chatWithGitHub } from "@/lib/github-agent";
import { SpeechLanguage } from "@/components/SpeechLanguage";
import { useSpeechLocale } from "@/hooks/useSpeechLocale";
import { recognitionText } from "@/lib/speech-locale";
import { playWaveReply, primeWaveOutput } from "@/lib/wave-playback";
import { handleNotificationFrame } from "@/lib/notifications";
import { getSpeechRecognitionCtor, microphoneMessage, requestMicrophone } from "@/lib/microphone";
import { useEffect, useRef, useState } from "react";
import { SseDecoder, readTextDelta } from "@/lib/sse-decoder";
import { auth } from "@/lib/firebase";
import { readApiError, readApiJson, apiErrorMessage } from "@/lib/api-response";
import { useT } from "@/lib/i18n";
async function getWaveAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const h: Record<string, string> = { ...(extra || {}) };
  try {
    const user = auth.currentUser;
    const tok = await user?.getIdToken();
    if (tok && user && auth.currentUser?.uid===user.uid) {
      h.authorization = `Bearer ${tok}`;
      const proof=getStoredSubscriptionProof(user.uid);
      if (proof) h["x-igseek-sub-proof"]=proof;
    }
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
  Check,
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
  const [callState, setCallState] = useState<WaveCallState>("idle");
  const [isCallActive, setIsCallActive] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const sessionEpochRef = useRef(0);
  const [autoListen, setAutoListen] = useState(true);
  const { locale: voiceLang } = useSpeechLocale(lang);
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
  const useRecorderRef = useRef(false);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const outputRef = useRef<AudioContext | null>(null);
  const transcriptRef = useRef<WaveTranscriptEntry[]>([]);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [playbackFailed, setPlaybackFailed] = useState(false);

  const primeAudio = () => { outputRef.current = primeWaveOutput(outputRef.current); };

  useEffect(() => {
    mutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    autoListenRef.current = autoListen;
  }, [autoListen]);

  useEffect(() => {
    if (voiceLangRef.current === voiceLang) return;
    voiceLangRef.current = voiceLang;
    if (callActiveRef.current && (recognitionRef.current || mediaRecorderRef.current)) {
      setLiveCaption("");
      startListeningTurn();
    }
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
        recognitionRef.current.abort();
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
    void outputRef.current?.close().catch(() => {});
    outputRef.current = null;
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
    if (callActiveRef.current && autoListenRef.current && !mutedRef.current &&
        (!useRecorderRef.current || mediaStreamRef.current)) startListeningTurn();
    else setCallState("idle");
  };

  const speakResponse = async (text: string, signal: AbortSignal, replay = false) => {
    setCallState("speaking");
    setPlaybackFailed(false);
    const played = await playWaveReply(text, voiceLangRef.current, outputRef.current, signal,
      () => getWaveAuthHeaders({ "content-type": "application/json" }), replay);
    if (!signal.aborted) setPlaybackFailed(!played);
  };

  const replayResponse = async (text: string) => {
    if (chatAbortRef.current) return;
    primeAudio();
    stopListeningHardware();
    setLiveCaption("");
    const controller = new AbortController();
    chatAbortRef.current = controller;
    try {
      await speakResponse(text, controller.signal, true);
    } finally {
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null;
        resumeAfterTurn();
      }
    }
  };

  const submitVoiceTurn = async (userUtterance: string) => {
    const clean = userUtterance.trim();
    if (!clean || chatAbortRef.current) return;
    const epoch = sessionEpochRef.current;
    stopListeningHardware();
    setPlaybackFailed(false);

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
            "You are in IGseek Wave live phone-call voice mode. Reply concisely, naturally, in spoken conversational style (1-3 short sentences unless user asked for detail). Avoid markdown tables or long code blocks. Reply in the user’s language. Preferred speech locale: " + voiceLangRef.current,
        },
        ...nextHistory.slice(-10).map((entry) => ({
          role: entry.role,
          content: entry.text,
        })),
      ];

      const res = await chatWithGitHub({
        method: "POST",
        headers: await getWaveAuthHeaders({ "content-type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({
          messages: apiMessages,
          model,
          agent,
          workspace: "chat",
          chatSurface: "wave",
          aiLength: "short",
        }),
      }, {workspace:"wave"});

      if (!res.ok) throw await readApiError(res);
      if (!res.body || !res.headers.get("content-type")?.includes("text/event-stream")) throw new Error("Unexpected voice response");

      const reader = res.body.getReader();
      const decoder = new SseDecoder();
      let fullReply = "";
      while (!controller.signal.aborted && epoch === sessionEpochRef.current) {
        const { done, value } = await reader.read();
        for (const { event, data } of decoder.push(value, done)) {
          if (event === "delta") {
            fullReply += readTextDelta(data);
            setLiveCaption(fullReply.slice(-180));
          } else if (event === "notification_event" || event === "notification") {
            handleNotificationFrame(event, data);
          } else if (event === "error") {
            let message = t("Voice request failed");
            try {
              const parsed = JSON.parse(data);
              if (typeof parsed === "string" && parsed.trim()) message = parsed.trim();
            } catch {}
            throw new Error(message);
          }
        }
        if (done) break;
      }

      if (controller.signal.aborted || epoch !== sessionEpochRef.current) return;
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
    const epoch = sessionEpochRef.current;
    if (!stream && typeof navigator.mediaDevices?.getUserMedia === "function" && typeof MediaRecorder !== "undefined") {
      void requestMicrophone()
        .then((freshStream) => {
          if (!callActiveRef.current || mutedRef.current || sessionEpochRef.current !== epoch || chatAbortRef.current) {
            for (const tr of freshStream.getTracks()) tr.stop();
            return;
          }
          mediaStreamRef.current = freshStream;
          setupAnalyser(freshStream);
          recordTurn();
        })
        .catch((err) => {
          if (!callActiveRef.current) return;
          setErrorBanner(microphoneMessage(err, t));
          setCallState("idle");
        });
      return;
    }
    if (!stream || typeof MediaRecorder === "undefined") {
      endCallCleanup();
      setErrorBanner(
        t("Browser speech recognition is unavailable and MediaRecorder is not supported. Type a message below during the call."),
      );
      setCallState("error");
      return;
    }
    const chunks: BlobPart[] = [];
    const mimeType = MediaRecorder.isTypeSupported?.("audio/webm") ? "audio/webm" : "";
    let rec: MediaRecorder;
    try {
      rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch (error) {
      endCallCleanup();
      setErrorBanner(microphoneMessage(error, t));
      setCallState("error");
      return;
    }
    mediaRecorderRef.current = rec;
    setCallState("listening");

    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const recordingLocale = voiceLangRef.current;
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
        form.append("lang", recordingLocale);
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
    rec.onerror = () => {
      if (mediaRecorderRef.current !== rec) return;
      endCallCleanup();
      setCallState("error");
      setErrorBanner(t("Voice request failed"));
    };
    try { rec.start(); } catch {
      endCallCleanup();
      setErrorBanner(t("Voice transcription failed"));
      setCallState("error");
      return;
    }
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
    if (!Recognition || useRecorderRef.current) {
      startMediaRecorderTurn();
      return;
    }

    let rec;
    try { rec = new Recognition(); } catch { useRecorderRef.current = true; return startMediaRecorderTurn(); }
    recognitionRef.current = rec;
    rec.lang = voiceLangRef.current;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 3;
    setCallState("listening");

    let finalText = "";
    rec.onresult = (event: any) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const phrase = recognitionText(event.results[i], rec.lang);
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
      if (ev?.error === "not-allowed") {
        setErrorBanner(t("Microphone permission denied"));
        setCallState("idle");
      } else if (ev?.error === "no-speech") retry();
      else if (ev?.error === "aborted") setCallState("idle");
      else {
        useRecorderRef.current = true;
        startMediaRecorderTurn();
      }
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
      useRecorderRef.current = true;
      startMediaRecorderTurn();
    }
  };

  const handleStartCall = async () => {
    if (callActiveRef.current) return;
    primeAudio();
    setPlaybackFailed(false);
    setErrorBanner(null);
    const epoch = ++sessionEpochRef.current;
    callActiveRef.current = true;
    setCallState("connecting");

    const hasSpeechRec = Boolean(getSpeechRecognitionCtor());
    useRecorderRef.current = !hasSpeechRec;

    // In Android WebView, holding an open getUserMedia MediaStream while SpeechRecognition
    // runs causes Android AudioRecord focus eviction -> track "ended" -> false "permission denied".
    // When SpeechRecognition is available, start the call immediately using SpeechRecognition
    // and only request getUserMedia on-demand if we actually fall back to MediaRecorder.
    if (hasSpeechRec) {
      setIsCallActive(true);
      startListeningTurn();
      return;
    }

    try {
      const stream = await requestMicrophone();
      if (!callActiveRef.current || epoch !== sessionEpochRef.current) {
        for (const tr of stream.getTracks()) tr.stop();
        return;
      }
      mediaStreamRef.current = stream;
      for (const track of stream.getAudioTracks()) track.enabled = !mutedRef.current;
      stream.getAudioTracks()[0]?.addEventListener("ended", () => {
        if (mediaStreamRef.current !== stream) return;
        mediaStreamRef.current = null;
      });
      setIsCallActive(true);
      setupAnalyser(stream);
      startListeningTurn();
    } catch (error) {
      if (!callActiveRef.current || epoch !== sessionEpochRef.current) return;
      // Keep Wave call open in text+TTS mode with a clear non-fatal notice instead of hard-crashing
      setIsCallActive(true);
      setCallState("idle");
      setErrorBanner(microphoneMessage(error, t));
    }
  };

  const handleEndCall = () => {
    endCallCleanup();
    setErrorBanner(null);
    setPlaybackFailed(false);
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
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
      chatAbortRef.current = null;
    }
    setLiveCaption("");
    if (isCallActive && !isMuted) startListeningTurn();
    else setCallState("idle");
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
    idle: isCallActive ? t("Ready") : t("Ready to call"),
  }[mode];

  return (
    <div className={`ig-wave-page space-y-4 pb-8 ${nativeLayout ? "px-1" : ""}`}>
      {/* Header */}
      <header className="ig-section-heading">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-semibold text-foreground">IGseek Wave</h1>
            {isCallActive && (
              <span className="ig-wave-clock">
                {isMuted ? <MicOff size={14} /> : <AudioLines size={14} />}
                {formattedTime}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            {t("Speak or type a message. Wave reads the reply aloud.")}
          </p>
        </div>

        <div className="ig-wave-buttons">
          <SpeechLanguage lang={lang} />
          <button type="button" aria-pressed={autoListen} onClick={() => setAutoListen(v => !v)}>
            {autoListen && <Check size={16} aria-hidden="true" />}
            {t("Auto-listen")}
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

        {playbackFailed && (
          <p role="alert" className="mb-3 text-sm text-muted-foreground">
            {t("Could not play audio. Check the voice language on your device or replay the reply below.")}
          </p>
        )}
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
          primeAudio();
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
        <div className="studio-wave-transcript rounded-2xl border border-border bg-surface p-4 space-y-3 max-h-80 overflow-y-auto">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <h2>{t("Live Call Transcript")}</h2>
            <button
              type="button"
              onClick={() => { setTranscript([]); setPlaybackFailed(false); }}
              className="text-xs hover:text-foreground cursor-pointer"
            >
              {t("Clear")}
            </button>
          </div>
          {transcript.map((item) => (
            <div
              key={item.id}
              className={`rounded-xl px-3 py-2 text-sm leading-relaxed ${
                item.role === "user"
                  ? "bg-surface-elevated text-foreground ms-6"
                  : "text-foreground me-6"
              }`}
            >
              <div className="mb-1 flex items-center justify-between text-xs font-medium tabular-nums text-muted-foreground">
                <span>{item.role === "user" ? (t("You")) : "IGseek Wave"}</span>
                <span>{item.timestamp}</span>
              </div>
              <div dir="auto">{item.text}</div>
              {item.role === "assistant" && (
                <button type="button" className="inline-flex items-center gap-2 text-sm text-foreground"
                  onClick={() => void replayResponse(item.text)} disabled={busy || connecting || callState === "transcribing"}>
                  <Volume2 size={16} />{t("Play reply")}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="ig-wave-tips">
        <p><Mic size={16} />{t("Auto-listen turns the microphone back on after each reply.")}</p>
        <p><VolumeX size={16} />{t("Tap Interrupt to stop the reply and speak again.")}</p>
      </div>
    </div>
  );
}
