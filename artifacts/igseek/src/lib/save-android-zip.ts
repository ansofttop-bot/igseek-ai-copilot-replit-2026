type Port = Pick<MessagePort, "postMessage" | "addEventListener" | "removeEventListener">;
type Host = Window & { IGseekSaveZip?: Port; IGseekNativeBridge?: unknown };

export const ANDROID_ZIP_MAX_BYTES = 1024 * 1024;
const CHUNK_BYTES = 24 * 1024;
const ERROR = "Could not save the ZIP file. Try again.";
const INVALID = "The ZIP file is invalid.";
const LIMIT = "ZIP files on Android are limited to 1 MiB.";
const FILENAME = /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.() -]*\.zip$/iu;
let sequence = 0;

export function hasAndroidZipBridge(): boolean {
  const port = typeof window !== "undefined" ? (window as Host).IGseekSaveZip : undefined;
  return !!port && typeof port.postMessage === "function" &&
    typeof port.addEventListener === "function" && typeof port.removeEventListener === "function";
}

/** Null means the caller's ordinary browser download path stays in charge. */
export async function saveAndroidZip(filename: string, blob: Blob): Promise<"saved" | "cancelled" | null> {
  const host = typeof window !== "undefined" ? window as Host : undefined;
  const port = host?.IGseekSaveZip;
  if (!host || !port) {
    if (host?.IGseekNativeBridge || /IGseekAndroidApp|IGseekNative|IGseekAPK/i.test(host?.navigator.userAgent ?? "")) {
      throw new Error("Update the Android app and System WebView to save ZIP files.");
    }
    return null;
  }
  if (host.navigator.userActivation?.isActive === false) throw new Error("Tap Download to save the ZIP file.");
  if (blob.size > ANDROID_ZIP_MAX_BYTES) throw new Error(LIMIT);
  if (blob.size < 22 || filename.length > 160 || new TextEncoder().encode(filename).length > 180 ||
      filename.includes("..") || !FILENAME.test(filename) ||
      /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\./iu.test(filename)) throw new Error(INVALID);

  const id = `${Date.now()}-${++sequence}`;
  // The maximum is checked above; the native bridge independently checks each
  // ordered chunk and never persists a transfer outside the chosen document.
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return new Promise<"saved" | "cancelled">((resolve, reject) => {
    let phase: "starting" | "sending" | "waiting" = "starting";
    const cleanup = () => {
      clearTimeout(timer);
      host.removeEventListener("pagehide", abandon);
      port.removeEventListener("message", receive);
    };
    const finish = (status: "saved" | "cancelled") => { cleanup(); resolve(status); };
    const fail = (message: string) => { cleanup(); reject(new Error(message)); };
    const abandon = () => finish("cancelled");
    const receive = (event: MessageEvent) => {
      let reply;
      try { reply = JSON.parse(event.data); } catch { return; }
      if (reply?.id !== id) return;
      if (reply.status === "ready" && phase === "starting") {
        phase = "sending";
        try {
          for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
            const bin = String.fromCharCode(...bytes.subarray(offset, offset + CHUNK_BYTES));
            port.postMessage(JSON.stringify({ id, action: "chunk", offset, data: btoa(bin) }));
          }
        } catch { fail(ERROR); }
      } else if (reply.status === "awaiting-user" && phase === "sending") {
        phase = "waiting";
        clearTimeout(timer); // The user can leave the Android chooser open.
      } else if (reply.status === "saved" && phase === "waiting") {
        finish("saved");
      } else if (reply.status === "cancelled") {
        finish("cancelled");
      } else {
        fail(reply.status === "too-large" ? LIMIT : reply.status === "invalid" ? INVALID :
          reply.status === "busy" ? "Finish the open file picker first." : ERROR);
      }
    };
    const timer = setTimeout(() => fail(ERROR), 20_000);
    try {
      host.addEventListener("pagehide", abandon);
      port.addEventListener("message", receive);
      port.postMessage(JSON.stringify({ id, action: "start", filename, size: bytes.length }));
    } catch { fail(ERROR); }
  });
}
