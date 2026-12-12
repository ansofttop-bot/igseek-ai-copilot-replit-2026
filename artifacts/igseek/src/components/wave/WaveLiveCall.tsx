import { useEffect, useRef, useState } from "react";
import { auth } from "@/lib/firebase";
import { readApiError, readApiJson, apiErrorMessage } from "@/lib/api-response";
import { useT } from "@/lib/i18n";
import { sanitizeErrorForUser } from "@/lib/error-sanitizer";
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
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";

type WaveCallState = "idle" | "listening" | "transcribing" | "thinking" | "speaking" | "error";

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
  const [bars, setBars] = useState<number[]>(() => new Array(16).fill(18));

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
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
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
    setBars(new Array(16).fill(18));
  };

  const setupAnalyser = (stream: MediaStream) => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      audioCtxRef.current = ctx;

      const freq = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        if (!callActiveRef.current) return;
        analyser.getByteFrequencyData(freq);
        const nextBars = Array.from({ length: 16 }, (_, idx) => {
          const val = freq[idx] || 0;
          return mutedRef.current ? 12 : Math.max(12, Math.min(100, Math.round((val / 255) * 100) + 12));
        });
        setBars(nextBars);
        analyserRafRef.current = requestAnimationFrame(loop);
      };
      analyserRafRef.current = requestAnimationFrame(loop);
    } catch {
      // Fallback animated level bars if AudioContext is restricted
    }
  };

  const speakResponse = async (replyText: string) => {
    const clean = replyText
      .replace(/```[\s\S]*?```/g, "")
      .replace(/[*#_`>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 750);
    if (!clean || !callActiveRef.current) {
      if (callActiveRef.current && autoListenRef.current && !mutedRef.current) {
        startListeningTurn();
      } else if (callActiveRef.current) {
        setCallState("listening");
      }
      return;
    }

    setCallState("speaking");
    playbackInterruptedRef.current = false;

    // 1. Try server Gemini TTS endpoint first. A 200 response is not proof that
    // audio actually played: the browser can reject the blob (unsupported codec,
    // decode error) or block playback. Only skip the SpeechSynthesis fallback when
    // sound really was produced, otherwise Wave goes silent for the whole reply.
    let serverAudioPlayed = false;
    try {
      const ttsRes = await fetch("/api/wave/tts", {
        method: "POST",
        headers: await getWaveAuthHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({ text: clean, voiceName: "Kore" }),
      });
      if (ttsRes.ok && callActiveRef.current && !playbackInterruptedRef.current) {
        const blob = await ttsRes.blob();
        // 44 bytes is a bare WAV header with no samples — treat it as "no audio".
        if (blob.size > 44) {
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
    if (playbackInterruptedRef.current || !callActiveRef.current) return;

    if (serverAudioPlayed) {
      if (callActiveRef.current) {
        if (autoListenRef.current && !mutedRef.current) {
          startListeningTurn();
        } else {
          setCallState("idle");
        }
      }
      return;
    }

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

      await new Promise<void>((resolve) => {
        try {
          const wasSpeaking = window.speechSynthesis.speaking || window.speechSynthesis.pending;
          window.speechSynthesis.cancel();

          const doSpeak = () => {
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

    if (callActiveRef.current) {
      if (autoListenRef.current && !mutedRef.current) {
        startListeningTurn();
      } else {
        setCallState("idle");
      }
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
                let errMsg = "Ошибка ИИ при голосовом ответе";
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
        throw new Error(isEn ? "Empty reply from AI" : "Сервер вернул пустой ответ");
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
      await speakResponse(fullReply.trim());
    } catch (err: any) {
      if (err?.name === "AbortError" || epoch !== sessionEpochRef.current || controller.signal.aborted) return;
      const msg = apiErrorMessage(err, t);
      setErrorBanner(msg);
      setCallState("error");
      toast.error(msg);
    } finally {
      if (chatAbortRef.current === controller) chatAbortRef.current = null;
    }
  };

  const startMediaRecorderTurn = () => {
    const stream = mediaStreamRef.current;
    if (!stream || typeof MediaRecorder === "undefined") {
      setErrorBanner(
        isEn
          ? "Browser speech recognition is unavailable and MediaRecorder is not supported. Type a message below during the call."
          : "Распознавание речи браузера недоступно. Используйте поле ввода ниже во время звонка.",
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
      if (!callActiveRef.current || mutedRef.current || epoch !== sessionEpochRef.current || chunks.length === 0) return;
      setCallState("transcribing");
      try {
        const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
        const form = new FormData();
        form.append("audio", blob, "wave-turn.webm");
        const trRes = await fetch("/api/transcribe", { method: "POST", headers: await getWaveAuthHeaders(), body: form });
        const trData = await readApiJson<{ text?: string }>(trRes);
        if (!callActiveRef.current || mutedRef.current || epoch !== sessionEpochRef.current) return;
        const spoken = String(trData?.text || "").trim();
        if (spoken) {
          await submitVoiceTurn(spoken);
        } else if (callActiveRef.current) {
          setCallState("listening");
        }
      } catch (e: any) {
        if (!callActiveRef.current || mutedRef.current || epoch !== sessionEpochRef.current) return;
        setErrorBanner(sanitizeErrorForUser(e?.message, "Транскрибация недоступна. Введите реплику текстом ниже."));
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

    const rec = new Recognition();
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

    rec.onerror = (ev: any) => {
      if (ev?.error === "no-speech" && callActiveRef.current && autoListenRef.current && !mutedRef.current) {
        setTimeout(() => startListeningTurn(), 300);
        return;
      }
      if (ev?.error === "not-allowed") {
        // If getUserMedia never produced a stream either, the real problem is a
        // browser/OS-level permission block, not something this app's code did.
        if (!mediaStreamRef.current) {
          setErrorBanner(
            isEn
              ? "Microphone access is blocked at the browser/OS level (no audio stream was ever obtained). Check your browser site settings and OS privacy settings for microphone access, then retry."
              : "Доступ к микрофону заблокирован на уровне браузера или ОС (аудиопоток не был получен вообще). Проверьте настройки сайта в браузере и настройки приватности ОС, затем повторите попытку.",
          );
        } else {
          setErrorBanner(isEn ? "Microphone permission denied." : "Доступ к микрофону запрещён браузером.");
        }
        setCallState("error");
        return;
      }
      if (ev?.error && ev.error !== "aborted") {
        startMediaRecorderTurn();
      }
    };

    rec.onend = () => {
      recognitionRef.current = null;
      const text = finalText.trim();
      if (text && callActiveRef.current) {
        void submitVoiceTurn(text);
      } else if (callActiveRef.current && autoListenRef.current && !mutedRef.current && callState !== "thinking") {
        setTimeout(() => {
          if (callActiveRef.current && !mutedRef.current) {
            try {
              startListeningTurn();
            } catch {}
          }
        }, 250);
      }
    };

    try {
      rec.start();
    } catch {
      startMediaRecorderTurn();
    }
  };

  const handleStartCall = async () => {
    if (callActiveRef.current) return;
    setErrorBanner(null);
    const epoch = ++sessionEpochRef.current;
    callActiveRef.current = true;
    setIsCallActive(true);
    setCallState("listening");

    const hasGetUserMedia = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

    if (!hasGetUserMedia) {
      // This is NOT the same as the user denying permission: the browser never even
      // showed a permission prompt because navigator.mediaDevices is unavailable,
      // which almost always means the page is not running in a secure context
      // (HTTPS or localhost) or the browser is too old to support getUserMedia.
      setErrorBanner(
        isEn
          ? "Microphone is unavailable: this site must be opened over HTTPS or localhost (a secure browser context) for microphone access to work. The browser never showed a permission prompt — this is not a denied permission."
          : "Микрофон недоступен: сайт должен открываться через HTTPS или localhost (защищённый контекст браузера), чтобы запрос доступа к микрофону работал. Браузер даже не показал запрос разрешения — это не отказ пользователя.",
      );
      startListeningTurn();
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
          isEn
            ? "Microphone access is blocked in your browser settings. Open the site settings (click the icon near the address bar) and allow microphone access manually, then retry the call."
            : "Доступ к микрофону заблокирован в настройках браузера. Откройте настройки сайта (иконка рядом с адресной строкой) и разрешите доступ к микрофону вручную, затем повторите попытку.",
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
      setupAnalyser(stream);
    } catch {
      if (!callActiveRef.current || epoch !== sessionEpochRef.current) return;
      setErrorBanner(
        isEn
          ? "Microphone access was denied by you or is unavailable. You can still test Wave via the text input below."
          : "Доступ к микрофону был отклонён вами или недоступен. Вы всё равно можете вести живой Wave-диалог через поле ниже.",
      );
    }

    startListeningTurn();
  };

  const handleEndCall = () => {
    endCallCleanup();
    setIsCallActive(false);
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
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
      return;
    }
    if (isCallActive && !isMuted) {
      startListeningTurn();
    }
  };

  const formattedTime = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;

  const statusText =
    callState === "listening"
      ? isMuted
        ? (isEn ? "Microphone muted" : "Микрофон выключен")
        : (isEn ? "Listening to you..." : "Слушаю вас...")
      : callState === "transcribing"
        ? (isEn ? "Transcribing audio..." : "Распознаю речь...")
        : callState === "thinking"
          ? (isEn ? "IGseek is thinking..." : "IGseek формирует ответ...")
          : callState === "speaking"
            ? (isEn ? "IGseek is speaking (tap Interrupt to chime in)" : "IGseek отвечает голосом (можно перебить)")
            : callState === "error"
              ? (isEn ? "Attention required" : "Требуется внимание")
              : (isEn ? "Ready for a live voice call" : "Готово к живому голосовому звонку");

  const capabilities = [
    {
      icon: Mic,
      title: isEn ? "Voice without typing" : "Голос без печати",
      desc: isEn ? "Hands-free continuous dialogue with Web Speech & server Whisper/Gemini STT fallback." : "Живой разговор без клавиатуры (Web Speech + серверное распознавание).",
    },
    {
      icon: Volume2,
      title: isEn ? "Spoken AI replies" : "Живые голосовые ответы ИИ",
      desc: isEn ? "Server Gemini TTS audio with instant browser SpeechSynthesis fallback." : "Озвучка ответов через серверный синтез или встроенный голос браузера.",
    },
    {
      icon: Radio,
      title: isEn ? "Two-way real-time flow" : "Двусторонний диалог",
      desc: isEn ? "Automatic turn-taking with live microphone spectrum bars and call timer." : "Автоматический цикл «вопрос → ответ → прослушивание» и индикатор уровня.",
    },
    {
      icon: AudioLines,
      title: isEn ? "Natural interruptions" : "Естественное перебивание",
      desc: isEn ? "Stop AI playback mid-sentence in one tap and steer the conversation immediately." : "Остановите озвучку в любой момент и сразу продолжите мысль.",
    },
  ];

  return (
    <div className={`space-y-4 pb-8 ${nativeLayout ? "px-1" : ""}`}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">IGseek Wave</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {isCallActive ? `${formattedTime} · LIVE` : "LIVE VOICE"}
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            {isEn
              ? "Live two-way voice conversation mode with IGseek — just like a regular phone call."
              : "Полноценный режим живого голосового общения с ИИ — как обычный телефонный звонок."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={voiceLang}
            onChange={(e) => setVoiceLang(e.target.value as "ru-RU" | "en-US")}
            className="rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground"
            aria-label="Voice recognition language"
          >
            <option value="ru-RU">Русский (ru-RU)</option>
            <option value="en-US">English (en-US)</option>
          </select>
          <button
            type="button"
            aria-pressed={autoListen}
            onClick={() => setAutoListen((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              autoListen
                ? "border-brand/40 bg-brand/10 text-foreground"
                : "border-border bg-surface text-muted-foreground"
            }`}
          >
            {autoListen ? (isEn ? "Auto-listen: ON" : "Авто-слушание: ВКЛ") : (isEn ? "Auto-listen: OFF" : "Авто-слушание: ВЫКЛ")}
          </button>
        </div>
      </div>

      {/* Live Waveform Card */}
      <div className="ig-page-card ig-ux-wave rounded-2xl border border-border bg-surface p-5" data-wave-state={callState}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-xl border ${
                isCallActive
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                  : "border-brand/30 bg-brand/10 text-brand"
              }`}
            >
              {callState === "thinking" || callState === "transcribing" ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <PhoneCall className="h-5 w-5" />
              )}
            </div>
            <div>
              <div role="status" aria-live="polite" className="text-sm font-semibold text-foreground">{statusText}</div>
              <div className="text-xs text-muted-foreground">
                {liveCaption
                  ? liveCaption
                  : isCallActive
                    ? (isEn ? `Session active · ${formattedTime}` : `Активный звонок · ${formattedTime}`)
                    : (isEn ? "Press the Start Wave button below to connect." : "Нажмите кнопку запуска внизу, чтобы начать звонок.")}
              </div>
            </div>
          </div>

          {isCallActive && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={isMuted}
                onClick={toggleMicrophone}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  isMuted
                    ? "border-red-500/40 bg-red-500/10 text-red-500"
                    : "border-border bg-surface-elevated text-foreground"
                }`}
              >
                {isMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                <span>{isMuted ? (isEn ? "Unmute" : "Вкл. мик") : (isEn ? "Mute" : "Выкл. мик")}</span>
              </button>
              <button
                type="button"
                onClick={handleInterrupt}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground hover:border-brand/40 cursor-pointer"
              >
                <VolumeX className="h-3.5 w-3.5" />
                <span>{isEn ? "Interrupt / Send" : "Перебить"}</span>
              </button>
            </div>
          )}
        </div>

        {/* Dynamic equalizer bars */}
        <div aria-hidden="true" className="ig-ux-waveform mt-5 flex h-16 items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-surface-elevated/40 px-4">
          {bars.map((val, idx) => (
            <span
              key={idx}
              className={`w-1.5 rounded-full transition-all duration-100 ${
                callState === "speaking"
                  ? "bg-emerald-500"
                  : isCallActive && !isMuted
                    ? "bg-brand"
                    : "bg-muted-foreground/30"
              }`}
              style={{
                height: `${
                  callState === "speaking"
                    ? Math.max(16, Math.round(20 + Math.abs(Math.sin(Date.now() / 180 + idx)) * 38))
                    : Math.round((val / 100) * 52)
                }px`,
              }}
            />
          ))}
        </div>

        {errorBanner && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorBanner}</span>
          </div>
        )}

        {/* Quick text fallback input during or outside voice call */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!typedTurn.trim()) return;
            if (!isCallActive) {
              callActiveRef.current = true;
              setIsCallActive(true);
            }
            const msg = typedTurn;
            setTypedTurn("");
            void submitVoiceTurn(msg);
          }}
          className="mt-4 flex items-center gap-2"
        >
          <input
            type="text"
            value={typedTurn}
            onChange={(e) => setTypedTurn(e.target.value)}
            placeholder={
              isEn
                ? "Or send a phrase directly into the live Wave dialogue..."
                : "Или отправьте фразу голосом/текстом в живой диалог Wave..."
            }
            className="flex-1 rounded-xl border border-border bg-background px-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-brand/50"
          />
          <button
            type="submit"
            disabled={!typedTurn.trim() || callState === "thinking"}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-3.5 py-2 text-xs font-medium text-foreground hover:border-brand/40 disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{isEn ? "Send" : "Сказать"}</span>
          </button>
        </form>
      </div>

      {/* Live Transcript */}
      {transcript.length > 0 && (
        <div className="rounded-2xl border border-border bg-surface p-4 space-y-2.5 max-h-72 overflow-y-auto">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>{isEn ? "Live Call Transcript" : "Живая расшифровка звонка"}</span>
            <button
              type="button"
              onClick={() => setTranscript([])}
              className="text-[11px] hover:text-foreground cursor-pointer"
            >
              {isEn ? "Clear" : "Очистить"}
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
                <span>{item.role === "user" ? (isEn ? "You" : "Вы") : "IGseek Wave"}</span>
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

      {/* Bottom Launch Bar */}
      <div className="sticky bottom-2 z-20 flex flex-col gap-3 rounded-2xl border border-border bg-surface/95 p-4 shadow-lg backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Sparkles className="h-4 w-4 text-brand shrink-0" />
          <span>
            {isCallActive
              ? (isEn ? "Wave voice call is active — speak naturally." : "Звонок Wave активен — говорите свободно.")
              : (isEn ? "Click Start Wave Call to begin a real-time voice dialogue." : "Нажмите «Запустить Wave», чтобы начать живой голосовой диалог.")}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!isCallActive ? (
            <button
              type="button"
              onClick={() => void handleStartCall()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 py-2.5 text-xs font-bold text-white shadow-md transition-all cursor-pointer"
            >
              <PhoneCall className="h-4 w-4" />
              <span>{isEn ? "Start Wave Call" : "Запустить Wave"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleEndCall}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-500 px-5 py-2.5 text-xs font-bold text-white shadow-md transition-all cursor-pointer"
            >
              <PhoneOff className="h-4 w-4" />
              <span>{isEn ? "End Call" : "Завершить звонок"}</span>
            </button>
          )}
          {onOpenLibrary && (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-border bg-surface-elevated px-4 py-2.5 text-xs font-semibold text-foreground transition-colors hover:border-brand/50 cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5 text-brand" />
              <span>Library</span>
            </button>
          )}
          <button
            type="button"
            onClick={onGoToChat}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-foreground px-4 py-2.5 text-xs font-semibold text-background transition-opacity hover:opacity-90 cursor-pointer"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>{isEn ? "Open Chat" : "В чат"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
