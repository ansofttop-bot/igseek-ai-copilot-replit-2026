import { useEffect, useState } from "react";

export type Theme = "light" | "dark";

export type AccentId =
  | "default"
  | "red"
  | "orange"
  | "black"
  | "emerald"
  | "blue"
  | "purple"
  | "pink"
  | "amber"
  | "custom";

export type AccentPreset = {
  id: Exclude<AccentId, "custom">;
  name: string;
  swatch: string;
  darkVal: string;
  lightVal: string;
  darkSoft: string;
  darkBorder: string;
  darkActiveBg: string;
  darkBubbleBg: string;
  darkShadow: string;
  darkGlowShadow: string;
  lightSoft: string;
  lightBorder: string;
  lightShadow: string;
  lightGlowShadow: string;
  logoFilter: string;
};

/**
 * Strict dual-signature IGseek palette:
 * - Dark theme: Crimson Red (#e52430) on Obsidian Black (#050506)
 * - Light theme: Pure Ink Black (#09090b) on Alabaster White (#ffffff)
 */
const SIGNATURE_PRESET: AccentPreset = {
  id: "default",
  name: "Signature",
  swatch: "linear-gradient(135deg, #e52430 50%, #09090b 50%)",
  darkVal: "#e52430",
  lightVal: "#09090b",
  darkSoft: "rgba(229, 36, 48, 0.14)",
  darkBorder: "rgba(229, 36, 48, 0.42)",
  darkActiveBg: "#26090c",
  darkBubbleBg: "#21070a",
  darkShadow: "0 0 20px rgba(229, 36, 48, 0.30)",
  darkGlowShadow: "rgba(229, 36, 48, 0.48)",
  lightSoft: "rgba(9, 9, 11, 0.06)",
  lightBorder: "rgba(9, 9, 11, 0.18)",
  lightShadow: "0 6px 18px rgba(0, 0, 0, 0.08)",
  lightGlowShadow: "rgba(9, 9, 11, 0.14)",
  logoFilter: "none",
};

export const ACCENT_PRESETS: AccentPreset[] = [SIGNATURE_PRESET];

const STORAGE_KEY = "igseek:theme";
const ACCENT_STORAGE_KEY = "igseek:accent";
const DEFAULT_THEME: Theme = "dark";

export function getStoredTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_THEME;
}

export function getStoredCustomAccentHex(): string {
  return getStoredTheme() === "dark" ? "#e52430" : "#09090b";
}

export function getStoredAccent(): AccentId {
  return "default";
}

function applyRootColorVars(
  color: string,
  opts: {
    glow: string;
    soft: string;
    border: string;
    activeBg: string;
    bubbleBg: string;
    shadow: string;
    glowShadow: string;
    logoFilter: string;
    primaryForeground: string;
  },
) {
  const root = document.documentElement;
  root.style.setProperty("--brand", color);
  root.style.setProperty("--brand-glow", opts.glow);
  root.style.setProperty("--brand-2", opts.glow);
  root.style.setProperty("--brand-soft", opts.soft);
  root.style.setProperty("--brand-border", opts.border);
  root.style.setProperty("--brand-active-bg", opts.activeBg);
  root.style.setProperty("--brand-bubble-bg", opts.bubbleBg);
  root.style.setProperty("--brand-shadow", opts.shadow);
  root.style.setProperty("--brand-glow-shadow", opts.glowShadow);
  root.style.setProperty("--logo-filter", opts.logoFilter);

  root.style.setProperty("--primary", color);
  root.style.setProperty("--primary-foreground", opts.primaryForeground);
  root.style.setProperty("--ring", color);
  root.style.setProperty("--gradient-brand", `linear-gradient(135deg, ${color}, ${opts.glow})`);
}

export function applyCustomAccentHex(_hex: string, theme: Theme = getStoredTheme()) {
  applyAccent("default", theme);
}

export function applyAccent(_accentId: AccentId = "default", theme: Theme = getStoredTheme()) {
  if (typeof document === "undefined") return;

  const isLight = theme === "light";
  const color = isLight ? SIGNATURE_PRESET.lightVal : SIGNATURE_PRESET.darkVal;
  const glow = isLight ? "#27272a" : "#ff3b47";
  const logoFilter = isLight ? "brightness(0)" : "none";

  applyRootColorVars(color, {
    glow,
    soft: isLight ? SIGNATURE_PRESET.lightSoft : SIGNATURE_PRESET.darkSoft,
    border: isLight ? SIGNATURE_PRESET.lightBorder : SIGNATURE_PRESET.darkBorder,
    activeBg: isLight ? SIGNATURE_PRESET.lightVal : SIGNATURE_PRESET.darkActiveBg,
    bubbleBg: isLight ? SIGNATURE_PRESET.lightVal : SIGNATURE_PRESET.darkBubbleBg,
    shadow: isLight ? SIGNATURE_PRESET.lightShadow : SIGNATURE_PRESET.darkShadow,
    glowShadow: isLight ? SIGNATURE_PRESET.lightGlowShadow : SIGNATURE_PRESET.darkGlowShadow,
    logoFilter,
    primaryForeground: "#ffffff",
  });

  try {
    window.localStorage.setItem(ACCENT_STORAGE_KEY, "default");
  } catch {
    // ignore storage errors
  }

  window.dispatchEvent(new CustomEvent("igseek:accent-change", { detail: "default" }));
}

export function syncSystemChromeForTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const isDark = theme === "dark";
  const bg = isDark ? "#09090B" : "#FFFFFF";
  const root = document.documentElement;

  root.style.colorScheme = isDark ? "dark" : "only light";
  root.style.backgroundColor = bg;
  if (document.body) {
    document.body.style.backgroundColor = bg;
  }

  try {
    const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (colorSchemeMeta) {
      colorSchemeMeta.setAttribute("content", isDark ? "dark" : "only light");
    }
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", bg);
  } catch {
    // ignore meta errors
  }

  try {
    const bridge = (window as any).IGseekNativeBridge;
    if (bridge) {
      if (typeof bridge.setTheme === "function") bridge.setTheme(theme);
      if (typeof bridge.setSystemBars === "function") bridge.setSystemBars(bg, bg, !isDark);
      if (typeof bridge.setStatusBarColor === "function") bridge.setStatusBarColor(bg, !isDark);
      if (typeof bridge.setNavigationBarColor === "function") bridge.setNavigationBarColor(bg, !isDark);
    }
  } catch {
    // ignore native bridge errors
  }
}

export function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  if (theme === "light") {
    root.classList.add("light");
    root.classList.remove("dark");
  } else {
    root.classList.add("dark");
    root.classList.remove("light");
  }

  syncSystemChromeForTheme(theme);

  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }

  applyAccent("default", theme);

  window.dispatchEvent(new CustomEvent("igseek:theme-change", { detail: theme }));
}

export function useTheme(): [Theme, (next: Theme | ((prev: Theme) => Theme)) => void] {
  const [theme, setThemeState] = useState<Theme>(() => getStoredTheme());

  useEffect(() => {
    applyTheme(theme);

    const handleThemeChange = (e: Event) => {
      const customEvent = e as CustomEvent<Theme>;
      if (customEvent.detail && (customEvent.detail === "light" || customEvent.detail === "dark")) {
        setThemeState(customEvent.detail);
      } else {
        setThemeState(getStoredTheme());
      }
    };

    window.addEventListener("igseek:theme-change", handleThemeChange);
    window.addEventListener("storage", handleThemeChange);

    return () => {
      window.removeEventListener("igseek:theme-change", handleThemeChange);
      window.removeEventListener("storage", handleThemeChange);
    };
  }, [theme]);

  const setTheme = (next: Theme | ((prev: Theme) => Theme)) => {
    const nextTheme = typeof next === "function" ? next(theme) : next;
    setThemeState(nextTheme);
    applyTheme(nextTheme);
  };

  return [theme, setTheme];
}

export function useAccent(): [AccentId, (next: AccentId) => void] {
  const [accent, setAccentState] = useState<AccentId>("default");

  useEffect(() => {
    applyAccent("default");

    const handleAccentChange = () => {
      setAccentState("default");
    };

    window.addEventListener("igseek:accent-change", handleAccentChange);
    window.addEventListener("storage", handleAccentChange);

    return () => {
      window.removeEventListener("igseek:accent-change", handleAccentChange);
      window.removeEventListener("storage", handleAccentChange);
    };
  }, []);

  const setAccent = (_next: AccentId) => {
    setAccentState("default");
    applyAccent("default");
  };

  return [accent, setAccent];
}
