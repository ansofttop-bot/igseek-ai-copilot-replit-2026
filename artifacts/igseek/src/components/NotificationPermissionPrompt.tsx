import { useEffect, useId, useState } from "react";
import { Bell, Calendar, CheckSquare, Mail, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { useT } from "@/lib/i18n";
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
      return <Bell className="h-4 w-4" />;
  }
}

/**
 * 1) Shows in-app alerts even in WebViews without browser notifications.
 * 2) Prompts for browser notification permission when available and not yet granted.
 */
export function NotificationPermissionPrompt() {
  const t = useT();
  const [visible, setVisible] = useState(false);
  const [asking, setAsking] = useState(false);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPush = (ev: Event) => {
      const detail = (ev as CustomEvent<InAppPushBannerItem>).detail;
      if (!detail || (!detail.title && !detail.body)) return;
      // Use the same stack for in-app push, copy feedback and errors.
      toast(detail.title || "IGseek", {
        id: detail.id ? `push:${detail.id}` : undefined,
        description: detail.body,
        icon: sourceIcon(detail.source),
        duration: 9000,
      });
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
    setAsking(true);
    try {
      const result = await requestPushNotificationPermission();
      if (result === "granted") restoreScheduledPushNotifications();
      if (result === "granted" || result === "denied") setVisible(false);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div data-igseek-push-host="1">
      {visible && (
        <div className="ig-notification-prompt" role="dialog" aria-live="polite"
          aria-labelledby={titleId} aria-describedby={descriptionId}
          onKeyDown={event => {
            if (event.key === "Escape" && !asking) {
              event.stopPropagation();
              dismiss();
            }
          }}>
          <div className="ig-window-header">
            <Bell size={18} aria-hidden />
            <h2 id={titleId}>{t("Turn on notifications?")}</h2>
            <button type="button" className="ig-window-close" disabled={asking}
              aria-label={t("Close")} onClick={dismiss}>
              <X size={18} aria-hidden />
            </button>
          </div>
          <p id={descriptionId}>
            {t("Get reminders for tasks, timers and meetings, and alerts for new emails.")}
          </p>
          <div className="ig-window-actions">
            <Button type="button" variant="ghost" disabled={asking} onClick={dismiss}>
              {t("Not now")}
            </Button>
            <Button type="button" aria-busy={asking} disabled={asking} onClick={() => void allow()}>
              {t("Allow")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
