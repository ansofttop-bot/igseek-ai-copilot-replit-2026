import { toast } from "sonner";
import { getWorkspaceAccessToken } from "./google-workspace-auth";
import { listCalendarEvents } from "./google-calendar";
import { listGoogleTasks } from "./google-tasks";
import { listGmailMessages } from "./gmail";
import { deviceRequest, hasDeviceBridge } from "./device";

export type PushNotificationSource = "tasks" | "calendar" | "gmail" | "general";

export interface PushNotificationPayload {
  id: string;
  title: string;
  body: string;
  source: PushNotificationSource;
  delaySeconds?: number;
  scheduledAt?: string;
  createdAt?: string;
  delivered?: boolean;
}

const ENABLED_KEY = "igseek:push_notifications_enabled";
const SCHEDULED_KEY = "igseek:scheduled_notifications_v1";
const SEEN_WORKSPACE_KEY = "igseek:seen_workspace_notifs_v1";

const activeTimers = new Map<string, ReturnType<typeof setTimeout>>();

function hasNativeNotificationBridge(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as any;
  return Boolean(
    typeof w.IGseekNative?.showNotification === "function" ||
    typeof w.Android?.showNotification === "function" ||
    typeof w.ReactNativeWebView?.postMessage === "function" ||
    typeof w.webkit?.messageHandlers?.notification?.postMessage === "function",
  );
}

function sendViaNativeBridge(payload: PushNotificationPayload, title: string, body: string): boolean {
  if (typeof window === "undefined") return false;
  const w = window as any;
  try {
    if (typeof w.IGseekNative?.showNotification === "function") {
      return w.IGseekNative.showNotification(title, body, payload.source, payload.id) !== false;
    }
    if (typeof w.Android?.showNotification === "function") {
      return w.Android.showNotification(title, body) !== false;
    }
    if (typeof w.ReactNativeWebView?.postMessage === "function") {
      w.ReactNativeWebView.postMessage(
        JSON.stringify({
          type: "SHOW_NOTIFICATION",
          id: payload.id,
          title,
          body,
          source: payload.source,
        }),
      );
      return true;
    }
    if (typeof w.webkit?.messageHandlers?.notification?.postMessage === "function") {
      w.webkit.messageHandlers.notification.postMessage({
        id: payload.id,
        title,
        body,
        source: payload.source,
      });
      return true;
    }
  } catch {
    // fall back to Web / in-app banner
  }
  return false;
}

function playSoftNotificationChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // audio context may require user gesture — ignore silently
  }
}

export function isBrowserNotificationApiSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof window.Notification?.requestPermission === "function"
  );
}

let devicePermission: NotificationPermission = "default";

export function isPushNotificationSupported(): boolean {
  return hasDeviceBridge() || hasNativeNotificationBridge() || isBrowserNotificationApiSupported();
}

export function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (hasDeviceBridge()) return devicePermission;
  if (isBrowserNotificationApiSupported()) return Notification.permission;
  if (hasNativeNotificationBridge()) return isPushNotificationsEnabled() ? "granted" : "default";
  return "unsupported";
}

function preferenceChanged() {
  window.dispatchEvent(new CustomEvent("igseek:notifications-pref-changed"));
}

async function refreshPermission(request = false) {
  const { status } = await deviceRequest(request ? "requestPermission" : "permission").result;
  devicePermission = status === "granted" || status === "denied" ? status : "default";
  preferenceChanged();
  return devicePermission;
}

export function isPushNotificationsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(ENABLED_KEY);
    if (raw !== null) return raw === "1";
  } catch {}
  return hasDeviceBridge() ? devicePermission === "granted"
    : hasNativeNotificationBridge() || (isBrowserNotificationApiSupported() && Notification.permission === "granted");
}

export function setPushNotificationsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(ENABLED_KEY, enabled ? "1" : "0"); } catch {}
  if (!enabled) {
    if (hasDeviceBridge()) deviceRequest("pauseNotifications");
    for (const timer of activeTimers.values()) clearTimeout(timer);
    activeTimers.clear();
    writeScheduledQueue([]);
  }
  preferenceChanged();
}

export async function requestPushNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  if (typeof window === "undefined") return "unsupported";
  let result = getNotificationPermission();
  try {
    if (hasDeviceBridge()) {
      result = await refreshPermission(true);
    } else if (isBrowserNotificationApiSupported()) {
      if (result === "default") result = await Notification.requestPermission();
    } else if (hasNativeNotificationBridge()) {
      const w = window as any;
      const native = w.IGseekNative ?? w.Android;
      const allowed = await native?.requestNotificationPermission?.();
      if (w.ReactNativeWebView) w.ReactNativeWebView.postMessage(JSON.stringify({ type: "REQUEST_NOTIFICATION_PERMISSION" }));
      result = allowed === false || allowed === "denied" ? "denied" : "granted";
    }
  } catch { return getNotificationPermission(); }
  if (result === "granted") setPushNotificationsEnabled(true);
  else preferenceChanged();
  return result;
}

function sourceTagLabel(source: PushNotificationSource): string {
  switch (source) {
    case "calendar":
      return "Google Calendar";
    case "tasks":
      return "Google Tasks";
    case "gmail":
      return "Gmail";
    default:
      return "IGseek AI";
  }
}

export async function notificationWorker(path = `${import.meta.env.BASE_URL}sw.js`) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        await navigator.serviceWorker.register(path);
        return navigator.serviceWorker.ready;
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Service Worker не запустился. Обновите страницу и повторите.")), 6000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function notifyDevice(payload: PushNotificationPayload, fireAt = 0) {
  const { status } = await deviceRequest("notify", {
    tag: `igseek-${payload.source}-${payload.id}`,
    title: payload.title || sourceTagLabel(payload.source),
    body: payload.body || "",
    fireAt,
  }).result;
  if (status === "denied") void refreshPermission();
  return status === "ok";
}

const deliveredIds = new Set<string>();

async function deliverBrowserPush(payload: PushNotificationPayload): Promise<boolean> {
  if (payload.id && deliveredIds.has(payload.id)) {
    return true;
  }
  const delivered = () => {
    if (payload.id) deliveredIds.add(payload.id);
    return true;
  };
  const tag = `igseek-${payload.source}-${payload.id}`;
  const title = payload.title || sourceTagLabel(payload.source);
  const body = payload.body || "";

  // A foreground banner is useful even if the OS declines the notification.
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("igseek:inapp-push", {
        detail: {
          id: payload.id || `push_${Date.now()}`,
          title,
          body,
          source: payload.source || "general",
          createdAt: payload.createdAt || new Date().toISOString(),
        },
      }),
    );
    if (!isPushNotificationsEnabled() || getNotificationPermission() !== "granted") {
      playSoftNotificationChime();
    }
  }

  // Other screens may not mount the in-app banner.
  if (typeof document !== "undefined" && !document.querySelector("[data-igseek-push-host]")) {
    toast(title, {
      description: body,
      duration: 8000,
    });
  }

  if (!isPushNotificationsEnabled()) return false;
  if (hasDeviceBridge()) return (await notifyDevice(payload)) && delivered();
  if (sendViaNativeBridge(payload, title, body)) return delivered();
  if (!isBrowserNotificationApiSupported() || Notification.permission !== "granted") return false;

  try {
    if ("serviceWorker" in navigator) {
      const reg = await notificationWorker();
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(title, {
          body,
          icon: "/apple-touch-icon.png",
          badge: "/favicon.ico",
          tag,
          data: { source: payload.source, id: payload.id, url: `${import.meta.env.BASE_URL}app` },
        });
        return delivered();
      }
    }
  } catch {
    // fallback to window Notification API
  }

  try {
    new Notification(title, {
      body,
      icon: "/apple-touch-icon.png",
      tag,
    });
    return delivered();
  } catch {
    return false;
  }
}

interface StoredScheduledNotification {
  payload: PushNotificationPayload;
  fireAtMs: number;
}

function readScheduledQueue(): StoredScheduledNotification[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SCHEDULED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeScheduledQueue(items: StoredScheduledNotification[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SCHEDULED_KEY, JSON.stringify(items.slice(-50)));
  } catch {
  }
}

function removeScheduledById(id: string): void {
  const next = readScheduledQueue().filter((item) => item.payload.id !== id);
  writeScheduledQueue(next);
}

/** Shared chat SSE contract, including the legacy assistant event name. */
export function handleNotificationFrame(event: string, data: string): PushNotificationPayload | undefined {
  if (event !== "notification_event" && event !== "notification") return;
  try {
    const payload = JSON.parse(data);
    if (!payload || (!payload.title && !payload.body)) return;
    const notification: PushNotificationPayload = {
      id: String(payload.id || `notif_${Date.now()}`),
      title: String(payload.title || "IGseek"),
      body: String(payload.body || ""),
      source: ["calendar", "tasks", "gmail"].includes(payload.source) ? payload.source : "general",
      delaySeconds: typeof payload.delaySeconds === "number" ? payload.delaySeconds : undefined,
      scheduledAt: typeof payload.scheduledAt === "string" ? payload.scheduledAt : undefined,
      createdAt: payload.createdAt,
    };
    void triggerOrSchedulePushNotification(notification);
    return notification;
  } catch { return; }
}

export async function triggerOrSchedulePushNotification(
  payload: PushNotificationPayload,
): Promise<{ delivered: boolean; scheduledForMs: number | null }> {
  const now = Date.now();
  let fireAtMs = now;

  if (typeof payload.delaySeconds === "number" && Number.isFinite(payload.delaySeconds) && payload.delaySeconds > 0) {
    fireAtMs = now + Math.round(payload.delaySeconds * 1000);
  } else if (payload.scheduledAt) {
    const parsed = Date.parse(payload.scheduledAt);
    if (!Number.isNaN(parsed) && parsed > now + 1500) {
      fireAtMs = parsed;
    }
  }

  const delayMs = fireAtMs - now;
  if (delayMs <= 1500) {
    const delivered = await deliverBrowserPush(payload);
    return { delivered, scheduledForMs: null };
  }

  // Only install one timer. Android can wake the receiver even after the WebView exits.
  if (hasDeviceBridge() && isPushNotificationsEnabled() && await notifyDevice(payload, fireAtMs)) {
    const previous = activeTimers.get(payload.id);
    if (previous) clearTimeout(previous);
    activeTimers.delete(payload.id);
    removeScheduledById(payload.id);
    return { delivered: false, scheduledForMs: fireAtMs };
  }

  // Persist scheduled notification so it survives tab reloads
  const existing = readScheduledQueue().filter((item) => item.payload.id !== payload.id);
  existing.push({ payload, fireAtMs });
  writeScheduledQueue(existing);

  // Schedule in-memory timer (capped to safe setTimeout range ~24 days)
  if (delayMs < 2_100_000_000) {
    const prevTimer = activeTimers.get(payload.id);
    if (prevTimer) clearTimeout(prevTimer);
    const timer = setTimeout(() => {
      activeTimers.delete(payload.id);
      removeScheduledById(payload.id);
      void deliverBrowserPush(payload);
    }, delayMs);
    activeTimers.set(payload.id, timer);
  }

  return { delivered: false, scheduledForMs: fireAtMs };
}

export function restoreScheduledPushNotifications(): void {
  if (typeof window === "undefined") return;
  const now = Date.now();
  const queue = readScheduledQueue();
  const remaining: StoredScheduledNotification[] = [];

  for (const item of queue) {
    const delayMs = item.fireAtMs - now;
    if (delayMs <= 1000) {
      // Fire missed notifications that are less than 12 hours old
      if (now - item.fireAtMs < 12 * 3600_000) {
        const prevTimer = activeTimers.get(item.payload.id);
        if (prevTimer) {
          clearTimeout(prevTimer);
          activeTimers.delete(item.payload.id);
        }
        void deliverBrowserPush(item.payload);
      }
      continue;
    }
    remaining.push(item);
    if (delayMs < 2_100_000_000 && !activeTimers.has(item.payload.id)) {
      const timer = setTimeout(() => {
        activeTimers.delete(item.payload.id);
        removeScheduledById(item.payload.id);
        void deliverBrowserPush(item.payload);
      }, delayMs);
      activeTimers.set(item.payload.id, timer);
    }
  }
  writeScheduledQueue(remaining);
}

function getSeenWorkspaceIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(SEEN_WORKSPACE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function markWorkspaceIdSeen(id: string): void {
  if (typeof window === "undefined") return;
  try {
    const seen = getSeenWorkspaceIds();
    seen.add(id);
    const arr = Array.from(seen).slice(-300);
    window.localStorage.setItem(SEEN_WORKSPACE_KEY, JSON.stringify(arr));
  } catch {
  }
}

export async function pollWorkspacePushAlerts(initialSeedOnly = false): Promise<void> {
  if (typeof window === "undefined") return;
  if (!isPushNotificationsEnabled()) return;
  if (!getWorkspaceAccessToken()) return;

  const seen = getSeenWorkspaceIds();
  const now = Date.now();

  try {
    const events = await listCalendarEvents({
      timeMin: new Date(now).toISOString(),
      timeMax: new Date(now + 16 * 60_000).toISOString(),
      maxResults: 10,
    });
    for (const ev of events) {
      const key = `cal:${ev.id}:${ev.start?.dateTime || ev.start?.date || ""}`;
      if (seen.has(key)) continue;
      markWorkspaceIdSeen(key);
      if (initialSeedOnly) continue;
      const startMs = ev.start?.dateTime ? Date.parse(ev.start.dateTime) : NaN;
      const minsLeft = Number.isNaN(startMs) ? null : Math.max(1, Math.round((startMs - now) / 60_000));
      await deliverBrowserPush({
        id: key,
        title: ev.summary || "Upcoming Calendar Event",
        body: minsLeft !== null ? `Starts in ${minsLeft} min${ev.location ? ` · ${ev.location}` : ""}` : "Starting soon",
        source: "calendar",
      });
    }
  } catch {}

  try {
    const tasks = await listGoogleTasks("@default", false);
    const todayIso = new Date(now).toISOString().slice(0, 10);
    for (const task of tasks) {
      if (task.status === "completed" || !task.due) continue;
      if (task.due.slice(0, 10) !== todayIso) continue;
      const key = `task:${task.id}:${todayIso}`;
      if (seen.has(key)) continue;
      markWorkspaceIdSeen(key);
      if (initialSeedOnly) continue;
      await deliverBrowserPush({
        id: key,
        title: `Task due today: ${task.title}`,
        body: task.notes?.slice(0, 140) || "Open Google Tasks in IGseek to complete it.",
        source: "tasks",
      });
    }
  } catch {}

  try {
    const unread = await listGmailMessages({ q: "in:inbox is:unread", maxResults: 5 });
    for (const msg of unread) {
      const key = `gmail:${msg.id}`;
      if (seen.has(key)) continue;
      markWorkspaceIdSeen(key);
      if (initialSeedOnly) continue;
      await deliverBrowserPush({
        id: key,
        title: msg.subject || "New email in Gmail",
        body: `${msg.from ? `${msg.from}: ` : ""}${msg.snippet || ""}`.slice(0, 180),
        source: "gmail",
      });
    }
  } catch {}
}

export function startPushNotificationEngine(): () => void {
  if (typeof window === "undefined") return () => {};

  if (hasDeviceBridge()) void refreshPermission();
  restoreScheduledPushNotifications();
  let seeded = false;

  const runPoll = () => {
    if (!isPushNotificationsEnabled() || !getWorkspaceAccessToken()) return;
    if (!seeded) {
      seeded = true;
      void pollWorkspacePushAlerts(true);
      return;
    }
    void pollWorkspacePushAlerts(false);
  };

  const intervalId = window.setInterval(runPoll, 3 * 60_000);
  const scheduledTickId = window.setInterval(() => {
    restoreScheduledPushNotifications();
  }, 5_000);
  const onWake = () => {
    if (hasDeviceBridge() && !document.hidden) void refreshPermission();
    restoreScheduledPushNotifications();
  };
  const onWorkspaceAuth = () => {
    seeded = false;
    runPoll();
  };
  window.addEventListener("igseek:workspace-auth-changed", onWorkspaceAuth);
  window.addEventListener("igseek:notifications-pref-changed", runPoll);
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);
  runPoll();

  return () => {
    window.clearInterval(intervalId);
    window.clearInterval(scheduledTickId);
    window.removeEventListener("igseek:workspace-auth-changed", onWorkspaceAuth);
    window.removeEventListener("igseek:notifications-pref-changed", runPoll);
    window.removeEventListener("focus", onWake);
    document.removeEventListener("visibilitychange", onWake);
  };
}
