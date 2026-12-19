import { deviceRequest, hasDeviceBridge } from "./device";
import { replyLocale } from "./speech-locale";

// Open the output path on Start/Send, while the browser still has user activation.
// The response and TTS request usually finish long after that activation expires.
export function primeWaveOutput(current: AudioContext | null): AudioContext | null {
  try { window.speechSynthesis?.getVoices(); } catch {}
  try {
    const Context = window.AudioContext || (window as any).webkitAudioContext;
    const context: AudioContext = current ?? new Context();
    void context.resume().catch(() => {});
    return context;
  } catch { return null; }
}

function playBuffer(context: AudioContext, buffer: AudioBuffer, signal: AbortSignal) {
  if (signal.aborted || context.state !== "running" || !buffer.length) return false;
  return new Promise<boolean>((resolve) => {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const stop = () => finish(false);
    const timer = setTimeout(stop, buffer.duration * 1000 + 3000);
    function finish(played: boolean) {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      source.onended = null;
      if (!played) { try { source.stop(); } catch {} }
      source.disconnect();
      resolve(played);
    }
    source.onended = () => finish(true);
    signal.addEventListener("abort", stop, { once: true });
    try { source.start(); } catch { finish(false); }
  });
}

function playAudioElement(blob: Blob, signal: AbortSignal) {
  return new Promise<boolean>((resolve) => {
    const audio = new Audio();
    const url = URL.createObjectURL(blob);
    const cancel = () => finish(false);
    let timer = setTimeout(cancel, 5000);
    function finish(played: boolean) {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      audio.onended = audio.onerror = audio.onplaying = null;
      audio.pause();
      URL.revokeObjectURL(url);
      resolve(played);
    }
    audio.onplaying = () => {
      clearTimeout(timer);
      timer = setTimeout(cancel, Number.isFinite(audio.duration) ? audio.duration * 1000 + 3000 : 120000);
    };
    audio.onended = () => finish(true);
    audio.onerror = cancel;
    signal.addEventListener("abort", cancel, { once: true });
    audio.src = url;
    void audio.play().catch(cancel);
  });
}

async function playServerSpeech(
  text: string, context: AudioContext | null, signal: AbortSignal, headers: () => Promise<Record<string, string>>,
) {
  const request = new AbortController();
  const cancel = () => request.abort();
  const timeout = setTimeout(cancel, 10000);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const response = await fetch("/api/wave/tts", {
      method: "POST", signal: request.signal, headers: await headers(),
      body: JSON.stringify({ text, voiceName: "Kore" }),
    });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("audio/")) return false;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength <= 44 || signal.aborted) return false;
    if (context?.state === "running") {
      const buffer = await context.decodeAudioData(bytes);
      return playBuffer(context, buffer, signal);
    }
    return playAudioElement(new Blob([bytes], { type: "audio/wav" }), signal);
  } catch { return false; }
  finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
  }
}

function sayChunk(synth: SpeechSynthesis, text: string, locale: string, signal: AbortSignal) {
  const utter = new SpeechSynthesisUtterance(text);
  const voices = synth.getVoices();
  const language = locale.split("-")[0];
  const voice = voices.find(v => v.lang.replace("_", "-").toLowerCase() === locale.toLowerCase())
    ?? voices.find(v => v.lang.toLowerCase().split(/[-_]/)[0] === language);
  if (voice) utter.voice = voice;
  utter.lang = locale;
  utter.rate = 1.03;
  return new Promise<boolean>((resolve) => {
    const cancel = () => finish(false);
    let timer = setTimeout(cancel, 5000);
    function finish(played: boolean) {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      utter.onstart = utter.onend = utter.onerror = null;
      if (!played) synth.cancel();
      resolve(played);
    }
    utter.onstart = () => {
      clearTimeout(timer);
      timer = setTimeout(cancel, 30000);
    };
    utter.onend = () => finish(true);
    utter.onerror = cancel;
    signal.addEventListener("abort", cancel, { once: true });
    try { synth.speak(utter); } catch { cancel(); }
  });
}

export async function playWaveReply(
  raw: string, preferred: string, context: AudioContext | null, signal: AbortSignal,
  headers: () => Promise<Record<string, string>>, replay = false,
): Promise<boolean> {
  const text = raw.replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*#_`>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 2000);
  if (!text || signal.aborted) return false;
  const locale = replyLocale(text, preferred);
  if (hasDeviceBridge()) {
    const native = deviceRequest("speak", { text, locale });
    const cancel = () => { deviceRequest("stopSpeaking", { target: native.id }); };
    signal.addEventListener("abort", cancel, { once: true });
    const { status } = await native.result;
    signal.removeEventListener("abort", cancel);
    if (status === "ok") return true;
    if (signal.aborted || status === "aborted") return false;
  }

  // On replay use the click directly for browsers that restrict speech after an async request.
  if (!replay && await playServerSpeech(text, context, signal, headers)) return true;
  if (signal.aborted) return false;
  try {
    const synth = window.speechSynthesis;
    if (synth && typeof SpeechSynthesisUtterance !== "undefined") {
      if (synth.paused) synth.resume();
      const chunks = text.match(/.{1,160}(?:\s+|$)|.{1,160}/gu) ?? [text];
      for (const chunk of chunks) {
        if (signal.aborted) return false;
        if (!(await sayChunk(synth, chunk, locale, signal))) {
          return replay && chunk === chunks[0] && !signal.aborted && playServerSpeech(text, context, signal, headers);
        }
      }
      return true;
    }
  } catch { return false; }
  return replay && !signal.aborted && playServerSpeech(text, context, signal, headers);
}
