import { useEffect, useState } from "react";
import { Bell, Calendar, CheckSquare, Mail, Sparkles, X } from "lucide-react";
import { useLang } from "@/lib/i18n";
import {
  getNotificationPermission,
  requestPushNotificationPermission,
  restoreScheduledPushNotifications,
  type PushNotificationSource,
} from "@/lib/notifications";

const DISMISS_KEY = "igseek:notif_prompt_dismissed_at";
const DISMISS_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;

interface InAppPushBannerItem {
  id: string;
  title: string;
  body: string;
  source: PushNotificationSource;
  createdAt: string;
}

function sourceIcon(source: PushNotificationSource) {
  switch (source) {
    case "calendar":
      return <Calendar className="h-4 w-4" />;
    case "tasks":
      return <CheckSquare className="h-4 w-4" />;
    case "gmail":
      return <Mail className="h-4 w-4" />;
    default:
      return <Sparkles className="h-4 w-4" />;
  }
}

/**
 * 1) Renders a native-style top Push Banner for all notifications (critical for Android/iOS WebView
 *    where window.Notification is missing or restricted).
 * 2) Prompts for browser notification permission when available and not yet granted.
 */
export function NotificationPermissionPrompt() {
  const lang = useLang();
  const ru = lang === "ru";
  const [visible, setVisible] = useState(false);
  const [banners, setBanners] = useState<InAppPushBannerItem[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPush = (ev: Event) => {
      const detail = (ev as CustomEvent<InAppPushBannerItem>).detail;
      if (!detail || (!detail.title && !detail.body)) return;
      const item: InAppPushBannerItem = {
        id: detail.id || `push_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: detail.title || "IGseek",
        body: detail.body || "",
        source: detail.source || "general",
        createdAt: detail.createdAt || new Date().toISOString(),
      };
      setBanners((prev) => [item, ...prev.filter((b) => b.id !== item.id)].slice(0, 3));
      window.setTimeout(() => {
        setBanners((prev) => prev.filter((b) => b.id !== item.id));
      }, 9000);
    };
    window.addEventListener("igseek:inapp-push", onPush);
    return () => window.removeEventListener("igseek:inapp-push", onPush);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (getNotificationPermission() !== "default") return;
    try {
      const at = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
      if (at && Date.now() - at < DISMISS_COOLDOWN_MS) return;
    } catch {
    }
    const sync = () => setVisible(getNotificationPermission() === "default");
    const timer = window.setTimeout(sync, 2200);
    window.addEventListener("igseek:notifications-pref-changed", sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("igseek:notifications-pref-changed", sync);
    };
  }, []);

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
    }
    setVisible(false);
  };

  const allow = async () => {
    const result = await requestPushNotificationPermission();
    if (result === "granted") {
      restoreScheduledPushNotifications();
      setVisible(false);
    } else if (result === "denied") {
      setVisible(false);
    }
  };

  return (
    <div data-igseek-push-host="1">
      {banners.length > 0 && (
        <div
          aria-live="assertive"
          className="pointer-events-none fixed inset-x-0 top-[max(12px,env(safe-area-inset-top))] z-[140] flex flex-col items-center gap-2 px-3"
        >
          {banners.map((b) => (
            <div
              key={b.id}
              role="status"
              className="pointer-events-auto flex w-[min(calc(100vw-24px),400px)] items-start gap-3 rounded-2xl border border-border/80 bg-background/95 p-3.5 text-foreground shadow-[0_18px_46px_-14px_rgba(0,0,0,0.45)] backdrop-blur-xl animate-in fade-in slide-in-from-top-3 duration-200"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background">
                {sourceIcon(b.source)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-semibold leading-tight">{b.title}</p>
                  <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                    {ru ? "сейчас" : "now"}
                  </span>
                </div>
                {b.body && (
                  <p className="mt-1 line-clamp-3 text-xs leading-snug text-muted-foreground">
                    {b.body}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label={ru ? "Закрыть" : "Close"}
                onClick={() => setBanners((prev) => prev.filter((item) => item.id !== b.id))}
                className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {visible && (
        <div
          role="dialog"
          aria-live="polite"
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 z-[70] w-[min(calc(100vw-2rem),380px)] -translate-x-1/2 rounded-2xl border border-border bg-background p-4 text-foreground shadow-[0_18px_48px_-18px_rgba(0,0,0,0.35)] sm:bottom-5 sm:left-auto sm:right-5 sm:translate-x-0"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
              <Bell className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                {ru ? "Включить уведомления?" : "Turn on notifications?"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {ru
                  ? "IGseek сможет присылать напоминания, таймеры и оповещения о задачах, событиях и письмах."
                  : "IGseek can send you reminders, timers, and alerts about tasks, events, and emails."}
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => void allow()}
                  className="rounded-full bg-foreground px-4 py-1.5 text-xs font-semibold text-background transition-opacity hover:opacity-90"
                >
                  {ru ? "Разрешить" : "Allow"}
                </button>
                <button
                  type="button"
                  onClick={dismiss}
                  className="rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  {ru ? "Не сейчас" : "Not now"}
                </button>
              </div>
            </div>
            <button
              type="button"
              aria-label={ru ? "Закрыть" : "Close"}
              onClick={dismiss}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
