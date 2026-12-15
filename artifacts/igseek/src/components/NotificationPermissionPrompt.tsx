import { useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { useLang } from "@/lib/i18n";
import {
  getNotificationPermission,
  requestPushNotificationPermission,
  restoreScheduledPushNotifications,
} from "@/lib/notifications";

const DISMISS_KEY = "igseek:notif_prompt_dismissed_at";
const DISMISS_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Asks for notification permission when the user enters the site, so the AI
 * can deliver reminders, timers and Tasks/Calendar/Gmail alerts. Browsers only
 * show the native prompt reliably after a user gesture, so we show a small
 * in-app card whose button triggers the native request.
 */
export function NotificationPermissionPrompt() {
  const lang = useLang();
  const ru = lang === "ru";
  const [visible, setVisible] = useState(false);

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

  if (!visible) return null;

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
  );
}
