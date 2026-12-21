import { publicHttpsDestination, safeTextFilename, type DeviceTaskKind, type SharedTextFile } from "./device-task-browser.ts";

export type DevicePlatform = "linux" | "windows" | "macos" | "android" | "browser";
export type DevicePair = { deviceId: string; code: string; deviceToken: string; expiresAt: number; tokenExpiresAt?: number };
export type DeviceTask = { id: string; filename: string; text: string; status: "queued" | "awaiting_confirmation"; expiresAt: number };
export type BrowserTask = (DeviceTask & { kind: "save_text" })
  | (Pick<DeviceTask, "id" | "status" | "expiresAt"> & ({ kind: "choose_text_files" } | { kind: "open_https_link"; url: string }));
export type DeviceOutcome = { status: "saved"; detail: "system_write" | "user_confirmed" } | { status: "cancelled" | "error" }
  | { status: "completed"; detail: "user_shared"; result: {files: SharedTextFile[]} }
  | { status: "completed"; detail: "browser_open_requested" };
export type DeviceProgress = DeviceOutcome | { status: "awaiting_confirmation" };
type PairStart = { action: "pair_start"; name: string; platform: DevicePlatform; capabilities?: DeviceTaskKind[] };
type TokenAction = { action: "pair_status" | "task_next" } | ({ action: "task_progress"; taskId: string } & DeviceProgress);
export const DEVICE_MAX_BYTES = 96 * 1024;
const ID = /^[A-Za-z0-9_-]{1,96}$/;
const CODE = /^\d{8}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function detectDevicePlatform(ua: string): DevicePlatform {
  if (/android/i.test(ua)) return "android";
  if (/(ipad|iphone|ipod)/i.test(ua)) return "browser";
  if (/linux/i.test(ua)) return "linux";
  if (/windows/i.test(ua)) return "windows";
  if (/macintosh/i.test(ua)) return "macos";
  return "browser";
}

export class DeviceResponseError extends Error {
  readonly status: number;
  constructor(status: number) { super("Device request failed"); this.status = status; }
}

type Request = ({ payload: PairStart; ownerToken: string } | { payload: TokenAction; deviceToken: string }) & { signal?: AbortSignal };

export async function deviceRequest(options: Request, send = fetch): Promise<unknown> {
  const credential: Record<string, string> = "ownerToken" in options
    ? { Authorization: `Bearer ${options.ownerToken}` }
    : { "X-IGseek-Device-Token": options.deviceToken };
  const response = await send("/api/device-connector", {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/json", ...credential },
    body: JSON.stringify(options.payload), signal: options.signal,
  });
  if (!response.ok) throw new DeviceResponseError(response.status);
  return response.json();
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw Error("Invalid device response");
  return value as Record<string, unknown>;
}

export function readDevicePair(value: unknown): DevicePair {
  const { deviceId, code, deviceToken, expiresAt, tokenExpiresAt } = object(value);
  const expiry = typeof expiresAt === "string" ? Date.parse(expiresAt) : expiresAt;
  if (typeof deviceId !== "string" || !ID.test(deviceId) || typeof code !== "string" || !CODE.test(code) ||
      typeof deviceToken !== "string" || !TOKEN.test(deviceToken) ||
      typeof expiry !== "number" || !Number.isFinite(expiry) || expiry < 1) throw Error("Invalid pairing response");
  const tokenExpiry = typeof tokenExpiresAt === "string" ? Date.parse(tokenExpiresAt) : NaN;
  return { deviceId, code, deviceToken, expiresAt: expiry, ...(Number.isFinite(tokenExpiry) ? {tokenExpiresAt: tokenExpiry} : {}) };
}

export function readDevicePairStatus(value: unknown, deviceId: string): "pending" | "paired" {
  const body = object(value);
  if (body.deviceId !== deviceId || (body.state !== "pending" && body.state !== "paired")) throw Error("Invalid pairing status");
  return body.state;
}

export function readDeviceTokenExpiry(value: unknown): number | undefined {
  const expiry = object(value).tokenExpiresAt;
  const time = typeof expiry === "string" ? Date.parse(expiry) : NaN;
  return Number.isFinite(time) ? time : undefined;
}

export function secureDeviceOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  } catch { return false; }
}

export function devicePairUrl(origin: string, code: string): string {
  if (!CODE.test(code)) throw Error("Invalid pairing code");
  const url = new URL("/app?tab=assistant", origin);
  if (!secureDeviceOrigin(origin)) throw Error("Invalid pairing origin");
  url.hash = "device-pair=" + code;
  return url.href;
}

export function readDeviceTask(value: unknown): DeviceTask | null {
  const { task } = object(value);
  if (task === null) return null;
  const { id, filename, text, status, expiresAt } = object(task);
  const expiry = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
  if (typeof id !== "string" || !ID.test(id) || typeof filename !== "string" || !safeTextFilename(filename) ||
      typeof text !== "string" || !text || /[\u0000\uD800-\uDFFF]/u.test(text) || text.length > DEVICE_MAX_BYTES || new TextEncoder().encode(text).length > DEVICE_MAX_BYTES ||
      (status !== "queued" && status !== "awaiting_confirmation") || !Number.isFinite(expiry)) throw Error("Invalid text task");
  return { id, filename, text, status, expiresAt: expiry };
}

export function readBrowserTask(value: unknown): BrowserTask | null {
  const { task } = object(value);
  if (task === null) return null;
  const { kind, id, status, expiresAt, url } = object(task);
  if (kind === undefined || kind === "save_text") {
    const save = readDeviceTask(value);
    return save && { ...save, kind: "save_text" };
  }
  const expiry = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
  if (typeof id !== "string" || !ID.test(id) || (status !== "queued" && status !== "awaiting_confirmation") || !Number.isFinite(expiry)) throw Error("Invalid browser task");
  if (kind === "choose_text_files") return { id, status, expiresAt: expiry, kind };
  if (kind === "open_https_link" && typeof url === "string" && publicHttpsDestination(url)) return { id, status, expiresAt: expiry, kind, url };
  throw Error("Unsupported browser task");
}

export type DeviceSavePicker = (options: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
  excludeAcceptAllOption: boolean;
}) => Promise<{ createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void>; abort(): Promise<void> }> }>;

export function getDeviceSavePicker(): DeviceSavePicker | undefined {
  const host = window as Window & { showSaveFilePicker?: DeviceSavePicker };
  return host.isSecureContext && typeof host.showSaveFilePicker === "function" ? host.showSaveFilePicker.bind(host) : undefined;
}

export async function writeDeviceTask(task: DeviceTask, picker: DeviceSavePicker, signal: AbortSignal, recheck: () => Promise<void>): Promise<"saved" | "cancelled" | "unavailable"> {
  signal.throwIfAborted();
  const ext = task.filename.toLowerCase().endsWith(".md") ? ".md" : ".txt";
  let handle: Awaited<ReturnType<DeviceSavePicker>>;
  try {
    handle = await picker({
      suggestedName: task.filename,
      types: [{ description: "Text files", accept: { "text/plain": [ext] } }],
      excludeAcceptAllOption: true,
    });
  } catch (error) {
    if (error instanceof DOMException && !signal.aborted) {
      if (error.name === "AbortError") return "cancelled";
      if (["SecurityError", "NotAllowedError", "NotSupportedError"].includes(error.name)) return "unavailable";
    }
    throw error;
  }
  signal.throwIfAborted();
  await recheck();
  signal.throwIfAborted();
  const writable = await handle.createWritable();
  try {
    signal.throwIfAborted();
    await writable.write(new Blob([task.text], { type: "text/plain;charset=utf-8" }));
    signal.throwIfAborted();
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
  return "saved";
}
