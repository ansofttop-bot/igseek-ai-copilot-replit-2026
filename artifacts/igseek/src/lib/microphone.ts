// Call directly in a tap handler. PermissionStatus is observational and some
// WebViews report "denied" before forwarding a media request to their host.
export function requestMicrophone(): Promise<MediaStream> {
  if (!window.isSecureContext) return Promise.reject(new Error("insecure"));
  if (!navigator.mediaDevices?.getUserMedia) return Promise.reject(new Error("unsupported"));
  return navigator.mediaDevices.getUserMedia({ audio: true });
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
