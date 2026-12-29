import { Switch } from "@/components/ui/switch";
import { isLifetimeTerm } from "@/lib/subscription-term";
import { AssistantAppearanceSetting } from "@/components/assistant/AssistantAppearanceSetting";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Check, Cloud, Crown, LogOut, Menu, Moon, Palette, RefreshCw, RotateCcw, Sun, UserRound,
} from "lucide-react";
import { ACCENT_PRESETS, applyAccent, applyCustomAccentHex, getStoredCustomAccentHex, type AccentId, type Theme } from "@/lib/theme";

type ThemeMode = "dark" | "light";
type UserInfo = { id: string; name: string; email: string; since?: string };
type SyncInfo = {
  status?: "idle" | "syncing" | "synced" | "offline" | "error";
  lastSyncedAt?: string | null;
  error?: string | null;
  counts?: { projects?: number; chats?: number; library?: number; memories?: number };
};
type PreferenceKey = "compactDensity" | "welcomeCards" | "haptics" | "biometricLock";

const readPreference = (key: PreferenceKey, fallback: boolean) => {
  try {
    const raw = window.localStorage.getItem(`igseek:apk:${key}`);
    return raw === null ? fallback : raw === "1";
  } catch { return fallback; }
};

function PreferenceSwitch({ title, subtitle, checked, onChange, disabled = false }: {
  title: string; subtitle: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  return (
    <div className="apk-settings-pref-row">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-foreground">{title}</div>
        <p className="mt-0.5 text-xs leading-[1.4] text-muted-foreground">{subtitle}</p>
      </div>
      <Switch aria-label={title} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}

function ThemePreview({ mode, selected, onClick, title }: {
  mode: ThemeMode; selected: boolean; onClick: () => void; title: string;
}) {
  const dark = mode === "dark";
  return (
    <button type="button" onClick={onClick} aria-pressed={selected}
      className={`apk-theme-preview ${dark ? "is-dark" : "is-light"} ${selected ? "is-selected" : ""}`}>
      <span className="apk-theme-preview-label">
        {dark ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
        {title}
        {selected && <Check className="ml-auto h-3.5 w-3.5" />}
      </span>
    </button>
  );
}

export function ApkSettingsScreen({
  t, lang, onLanguageChange, user, isGuest, subscription, sync, onSync, onSignOut,
  onOpenPro, theme, onThemeChange, accent, onAccentChange, onOpenDrawer, onClose, children, newChatSetting,
}: {
  t: (key: string) => string;
  lang: string;
  onLanguageChange: (lang: "ru" | "en") => void;
  user: UserInfo;
  isGuest: boolean;
  subscription: { isPro?: boolean; isUltra?: boolean; daysLeft?: number; lastKeyId?: string | null; durationDays?: number };
  sync: SyncInfo;
  onSync: () => void;
  onSignOut: () => void;
  onOpenPro: () => void;
  theme: string;
  onThemeChange: (theme: ThemeMode) => void;
  accent: string;
  onAccentChange: (accent: string) => void;
  onOpenDrawer: () => void;
  onClose: () => void;
  children?: ReactNode;
  newChatSetting?: ReactNode;
}) {
  const isEn = lang === "en";
  const isDark = theme === "dark";
  const isPro = Boolean(subscription.isPro);
  const planLabel = subscription.isUltra ? "IGseek Ultra" : isPro ? "IGseek Pro" : "IGseek Free";
  const [compactDensity, setCompactDensity] = useState(() => readPreference("compactDensity", false));
  const [welcomeCards, setWelcomeCards] = useState(() => readPreference("welcomeCards", true));
  const [haptics, setHaptics] = useState(() => readPreference("haptics", true));
  const [biometricLock, setBiometricLock] = useState(() => readPreference("biometricLock", false));
  const [customHex, setCustomHex] = useState(() => getStoredCustomAccentHex());
  const biometricAvailable = useMemo(() => {
    if (typeof window === "undefined") return false;
    try {
      const bridge = (window as Window & { IGseekNativeBridge?: { canUseBiometrics?: () => boolean } }).IGseekNativeBridge;
      return Boolean(bridge?.canUseBiometrics?.());
    } catch {
      return false;
    }
  }, []);
  const initials = useMemo(
    () => (user.name || user.email || "I").split(/[\s@]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase(),
    [user.name, user.email],
  );

  const updatePreference = (key: PreferenceKey, value: boolean) => {
    try {
      window.localStorage.setItem(`igseek:apk:${key}`, value ? "1" : "0");
      window.dispatchEvent(new CustomEvent("igseek:apk-preferences-changed", { detail: { key, value } }));
    } catch {}
    if (key === "compactDensity") setCompactDensity(value);
    if (key === "welcomeCards") setWelcomeCards(value);
    if (key === "haptics") setHaptics(value);
    if (key === "biometricLock") setBiometricLock(value);
  };

  useEffect(() => {
    document.documentElement.classList.toggle("apk-compact-messages", compactDensity);
  }, [compactDensity]);

  const syncLabel = sync.status === "syncing"
    ? (isEn ? "Syncing cloud…" : "Синхронизация…")
    : sync.status === "synced"
      ? (isEn ? "Cloud synced" : "Облако синхронизировано")
      : sync.status === "offline"
        ? (isEn ? "Offline mode" : "Нет сети")
        : sync.status === "error"
          ? (isEn ? "Sync paused" : "Ошибка синхронизации")
          : isGuest
            ? (isEn ? "Local guest mode" : "Локальный гостевой режим")
            : (isEn ? "Account connected" : "Аккаунт подключён");

  return (
    <main className="apk-settings-screen ig-settings-mobile">
      <header className="apk-settings-header">
        <button type="button" onClick={onOpenDrawer} aria-label={t("Toggle sidebar")} className="apk-settings-back">
          <Menu className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h1>{isEn ? "Settings" : "Настройки"}</h1>
          <p>{planLabel}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t("Close")} className="apk-settings-close">×</button>
      </header>

      <div className="apk-settings-scroll">
        <section className="apk-settings-section">
          <div className="apk-settings-account">
            <div className="apk-settings-account-top">
              <div className="apk-settings-avatar">{initials || <UserRound className="h-5 w-5" />}</div>
              <div className="min-w-0 flex-1">
                <div className="apk-settings-account-name">{user.name || "IGseek"}</div>
                <div className="apk-settings-account-email">{user.email || (isEn ? "Guest account" : "Гостевой аккаунт")}</div>
                <div className={`apk-settings-sync ${sync.status === "synced" ? "is-synced" : ""}`}>
                  <Cloud className="h-3.5 w-3.5" /><span>{syncLabel}</span>
                </div>
                {sync.error && <p role="alert" className="mt-1 text-xs text-destructive">{sync.error}</p>}
              </div>
              {!isGuest && (
                <button type="button" onClick={onSync} disabled={sync.status === "syncing"}
                  className="apk-settings-icon-action" title={isEn ? "Sync now" : "Синхронизировать"}>
                  <RefreshCw className={`h-4 w-4 ${sync.status === "syncing" ? "animate-spin" : ""}`} />
                </button>
              )}
            </div>
            <div className="apk-settings-account-actions">
              <button type="button" onClick={onSignOut} className="apk-settings-secondary">
                <LogOut className="h-4 w-4" />{t("Sign out")}
              </button>
              <button type="button" onClick={onOpenPro} className={`apk-settings-pro ${isPro ? "is-active" : ""}`}>
                <Crown className="h-4 w-4" />
                {isPro
                  ? (isLifetimeTerm(subscription) ? `${planLabel} ∞` : `${planLabel} · ${subscription.daysLeft ?? 0} ${isEn ? "d" : "дн."}`)
                  : "IGseek Pro"}
              </button>
            </div>
          </div>
        </section>

        <section className="apk-settings-section">
          <div className="apk-settings-section-heading">
            <h2>{isEn ? "Appearance" : "Оформление"}</h2>
            <span>{isDark ? (isEn ? "Black theme" : "Чёрная тема") : (isEn ? "White theme" : "Белая тема")}</span>
          </div>
          <div className="apk-settings-card ig-settings-appearance">
            <div className="apk-theme-grid" role="group" aria-label={isEn ? "Theme" : "Тема"}>
              <ThemePreview mode="dark" title={isEn ? "Dark" : "Тёмная"} selected={isDark} onClick={() => onThemeChange("dark")} />
              <ThemePreview mode="light" title={isEn ? "Light" : "Светлая"} selected={!isDark} onClick={() => onThemeChange("light")} />
            </div>
            <div className="mt-3.5 pt-3.5 border-t border-border/60">{newChatSetting}</div>
            <div className="mt-3.5 pt-3.5 border-t border-border/60">
              <AssistantAppearanceSetting ownerId={isGuest ? null : user.id} lang={lang} />
            </div>
            <div className="mt-3.5 pt-3.5 border-t border-border/60 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-foreground">
                  <Palette className="h-3.5 w-3.5 text-brand" />
                  <span>{isEn ? "Accent color" : "Акцентный цвет"}</span>
                </div>
                {accent !== "default" && (
                  <button
                    type="button"
                    onClick={() => {
                      applyAccent("default", (isDark ? "dark" : "light") as Theme);
                      onAccentChange("default");
                    }}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {isEn ? "Reset" : "Сброс"}
                  </button>
                )}
              </div>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {isEn
                  ? "Applies to highlights and selected controls, without changing your theme."
                  : "Меняет цвет выделения и выбранных элементов, не меняя тему."}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((preset) => {
                  const selected = accent === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.name}
                      aria-label={preset.name}
                      aria-pressed={selected}
                      onClick={() => {
                        applyAccent(preset.id as AccentId, (isDark ? "dark" : "light") as Theme);
                        onAccentChange(preset.id);
                      }}
                      className={`relative flex h-10 w-10 items-center justify-center rounded-full border transition-transform active:scale-95 ${
                        selected
                          ? "scale-110 ring-2 ring-offset-2 ring-[var(--brand)] ring-offset-background border-white/40"
                          : "border-black/15 dark:border-white/20"
                      }`}
                      style={{ background: preset.swatch }}
                    >
                      {selected && <Check className="h-3.5 w-3.5 text-white drop-shadow" />}
                    </button>
                  );
                })}
                <label
                  title={isEn ? "Pick custom accent color" : "Выбрать свой цвет акцента"}
                  className={`relative flex h-10 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium cursor-pointer transition-all ${
                    accent === "custom"
                      ? "border-[var(--brand)] bg-[var(--brand-soft)] text-foreground ring-1 ring-[var(--brand-border)]"
                      : "border-border bg-surface text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span
                    className="h-4 w-4 rounded-full border border-black/15 dark:border-white/25 shrink-0"
                    style={{ backgroundColor: customHex }}
                  />
                  <span>{isEn ? "Custom" : "Свой"}</span>
                  <span className="font-mono text-[10px] opacity-75 uppercase">{customHex}</span>
                  <input
                    type="color"
                    value={customHex}
                    aria-label={isEn ? "Custom accent color" : "Свой акцентный цвет"}
                    onChange={(e) => {
                      const nextHex = e.target.value;
                      setCustomHex(nextHex);
                      applyCustomAccentHex(nextHex, (isDark ? "dark" : "light") as Theme);
                      onAccentChange("custom");
                    }}
                    className="ig-custom-accent-input"
                  />
                </label>
              </div>
            </div>
            <div className="apk-settings-language">
              <div className="apk-settings-subheading">{isEn ? "Interface language" : "Язык интерфейса"}</div>
              <div className="apk-settings-language-toggle">
                <button type="button" onClick={() => onLanguageChange("ru")} aria-pressed={!isEn} className={!isEn ? "is-selected" : ""}>Русский</button>
                <button type="button" onClick={() => onLanguageChange("en")} aria-pressed={isEn} className={isEn ? "is-selected" : ""}>English</button>
              </div>
            </div>
          </div>
        </section>

        <section className="apk-settings-section">
          <div className="apk-settings-section-heading"><h2>{isEn ? "Mobile experience" : "Удобство и защита"}</h2></div>
          <div className="apk-settings-card apk-settings-preferences">
            <PreferenceSwitch title={isEn ? "Compact message density" : "Компактные отступы в чате"}
              subtitle={isEn ? "Show more message lines on screen" : "Больше текста на экране одновременно"}
              checked={compactDensity} onChange={(value) => updatePreference("compactDensity", value)} />
            <PreferenceSwitch title={isEn ? "Welcome suggestion cards" : "Карточки подсказок на старте"}
              subtitle={isEn ? "Show quick starter prompts in empty chat" : "Показывать быстрые идеи в пустом чате"}
              checked={welcomeCards} onChange={(value) => updatePreference("welcomeCards", value)} />
            <PreferenceSwitch title={isEn ? "Haptic feedback" : "Тактильный отклик"}
              subtitle={isEn ? "Subtle vibration on key actions" : "Мягкая вибрация при нажатиях"}
              checked={haptics} onChange={(value) => updatePreference("haptics", value)} />
            {children}
            <PreferenceSwitch title={isEn ? "Biometric app lock" : "Защита биометрией"}
              subtitle={biometricAvailable
                ? (isEn ? "Fingerprint, face or device PIN at launch and when returning to the app" : "Отпечаток, лицо или PIN при запуске и возвращении в приложение")
                : (isEn ? "Biometric authentication is not available on this device" : "Биометрическая аутентификация недоступна на этом устройстве")}
              checked={biometricLock}
              onChange={(value) => updatePreference("biometricLock", value)}
              disabled={!biometricAvailable} />
          </div>
        </section>

        <footer className="ig-settings-credit">
          {isEn ? "Design adapted from " : "Дизайн адаптирован из "}
          <a href="https://www.figma.com/community/file/1707078538037983611" target="_blank" rel="noopener noreferrer">Linear-style UI Kit</a>
          {" · Goop.so & Jordy Arnoldussen · "}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>
        </footer>
      </div>
    </main>
  );
}
