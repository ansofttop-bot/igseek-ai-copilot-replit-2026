// IGseekSaveText exists only in supported APKs on the configured HTTPS origin.
// Ordinary browsers use the caller's existing download/save path.
type Port = Pick<MessagePort, "postMessage" | "addEventListener" | "removeEventListener">;
type SaveResult = "saved" | "cancelled";
type Host = Window & { IGseekSaveText?: Port; IGseekNativeBridge?: unknown };
const MAX_BYTES = 96 * 1024;
const failure = "Could not save the file. Try again.";
const tooLarge = "Text exports on Android are limited to 96 KiB.";
let sequence = 0;

export function saveAndroidText(name: string, text: string): Promise<SaveResult> | null {
  const host = typeof window !== "undefined" ? window as Host : undefined;
  const port = host?.IGseekSaveText;
  if (!host || !port) {
    if (host?.IGseekNativeBridge || /IGseekAndroidApp|IGseekNative|IGseekAPK/i.test(host?.navigator.userAgent ?? "")) {
      return Promise.reject(new Error("Update the Android app and System WebView to save files."));
    }
    return null;
  }
  if (host.navigator.userActivation?.isActive === false) {
    return Promise.reject(new Error("Tap Save to choose a file."));
  }
  if (text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES) {
    return Promise.reject(new Error(tooLarge));
  }

  const id = `${Date.now()}-${++sequence}`;
  return new Promise<SaveResult>((resolve, reject) => {
    const cleanup = () => {
      port.removeEventListener("message", receive);
      host.removeEventListener("pagehide", abandon);
    };
    const abandon = () => { cleanup(); resolve("cancelled"); };
    const receive = (event: MessageEvent) => {
      let reply;
      try { reply = JSON.parse(event.data); } catch { return; }
      if (reply?.id !== id) return;
      cleanup();
      if (reply.status === "saved" || reply.status === "cancelled") resolve(reply.status);
      else reject(new Error(reply.status === "too-large" ? tooLarge :
        reply.status === "busy" ? "Finish the open file picker first." : failure));
    };
    try {
      port.addEventListener("message", receive);
      host.addEventListener("pagehide", abandon);
      // Match Blob/TextEncoder well-formed UTF-8 for lone UTF-16 surrogates, too.
      port.postMessage(JSON.stringify({ id, name: name.slice(0, 150) || "artifact.txt", text: text.replace(/[\uD800-\uDFFF]/gu, "\uFFFD") }));
    } catch { cleanup(); reject(new Error(failure)); }
  });
}
