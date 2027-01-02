import { Switch } from "@/components/ui/switch";
import { AssistantAppearanceSetting } from "@/components/assistant/AssistantAppearanceSetting";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Check, Moon, Palette, RotateCcw, Sun,
} from "lucide-react";
import { ACCENT_PRESETS, applyAccent, applyCustomAccentHex, getStoredCustomAccentHex, type AccentId, type Theme } from "@/lib/theme";

type ThemeMode = "dark" | "light";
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
  t, lang, ownerId, theme, onThemeChange, accent, onAccentChange, newChatSetting,
}: {
  t: (key: string) => string;
  lang: string;
  ownerId: string | null;
  theme: string;
  onThemeChange: (theme: ThemeMode) => void;
  accent: string;
  onAccentChange: (accent: string) => void;
  newChatSetting?: ReactNode;
}) {
  const isEn = lang === "en";
  const isDark = theme === "dark";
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

  return (
    <>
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
              <AssistantAppearanceSetting ownerId={ownerId} lang={lang} />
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
    </>
  );
}
