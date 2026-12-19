import { deviceRequest, hasDeviceBridge } from "./device";
// WebView-safe microphone & speech recognition helper.
// Call directly inside a user gesture handler. Never pre-block on navigator.permissions.query(),
// because Android WebView often reports "denied" or "prompt" before forwarding media permissions.

export function isEmbeddedWebView(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /\bwv\b/i.test(ua) ||
    /Android.*Version\/[\d.]+/i.test(ua) ||
    /(iPhone|iPod|iPad).*AppleWebKit(?!.*Safari)/i.test(ua) ||
    Boolean((window as any).ReactNativeWebView) ||
    Boolean((window as any).Android) ||
    Boolean((window as any).IGseekNative)
  );
}

// Adapt the Android recognizer to the same event shape used by Web Speech.
// Android returns a single final utterance, optionally preceded by partial text.
class DeviceRecognition {
  lang = "";
  interimResults = false;
  onstart?: () => void;
  onresult?: (event: unknown) => void;
  onerror?: (event: { error: string }) => void;
  onend?: () => void;
  private id = "";

  start() {
    const emit = (transcript: string, isFinal: boolean) => {
      if (!transcript || (!this.interimResults && !isFinal)) return;
      this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal })] });
    };
    const request = deviceRequest("listen", { locale: this.lang }, text => emit(text, false));
    this.id = request.id;
    this.onstart?.();
    void request.result.then(({ status, text }) => {
      if (this.id !== request.id) return;
      this.id = "";
      if (status === "ok" && text) emit(text, true);
      else this.onerror?.({ error: status === "ok" ? "no-speech" : status });
      this.onend?.();
    });
  }

  stop() { if (this.id) deviceRequest("stopListening", { target: this.id }); }
  abort() {
    if (this.id) deviceRequest("stopListening", { target: this.id, abort: true });
    this.id = "";
  }
}

export function getSpeechRecognitionCtor(): (new () => any) | null {
  if (typeof window === "undefined") return null;
  if (hasDeviceBridge()) return DeviceRecognition;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

/** Trigger native Android/iOS host audio permission dialog if the WebView wrapper exposes a bridge. */
export async function requestNativeAudioBridgePermission(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const w = window as any;
  try {
    if (typeof w.IGseekNative?.requestAudioPermission === "function") {
      const res = await Promise.resolve(w.IGseekNative.requestAudioPermission());
      return res !== false;
    }
    if (typeof w.Android?.requestAudioPermission === "function") {
      const res = await Promise.resolve(w.Android.requestAudioPermission());
      return res !== false;
    }
    if (typeof w.ReactNativeWebView?.postMessage === "function") {
      w.ReactNativeWebView.postMessage(JSON.stringify({ type: "REQUEST_AUDIO_PERMISSION" }));
      return true;
    }
    if (typeof w.webkit?.messageHandlers?.requestAudioPermission?.postMessage === "function") {
      w.webkit.messageHandlers.requestAudioPermission.postMessage({});
      return true;
    }
  } catch {
    // ignore bridge errors and fall through to standard Web APIs
  }
  return false;
}

export async function requestMicrophone(): Promise<MediaStream> {
  if (typeof window !== "undefined" && !window.isSecureContext) {
    throw new Error("insecure");
  }
  await requestNativeAudioBridgePermission();
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("unsupported");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (primaryErr) {
    // Some Android WebViews reject default AEC/NS constraints or need raw audio constraints.
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch {
      throw primaryErr;
    }
  }
}

export function microphoneMessage(error: unknown, t: (key: string) => string) {
  const name = error instanceof Error ? error.name : "";
  if (error instanceof Error && error.message === "insecure")
    return t("Open IGseek over HTTPS to use the microphone.");
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return t("Microphone not found");
  if (name === "NotReadableError" || name === "AbortError")
    return t("Microphone busy. Close other calls and retry.");
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
    return t(
      "Microphone access unavailable. Retry or check site and app permissions. If no prompt appears, open IGseek in your browser.",
    );
  }
  return t("Voice input is not supported in this browser");
}
