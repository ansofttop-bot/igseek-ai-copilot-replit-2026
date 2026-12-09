import { useEffect, useState } from "react";

export type Theme = "light" | "dark";

export type AccentId = "default" | "red" | "orange" | "black" | "emerald" | "blue" | "purple" | "pink" | "amber" | "custom";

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

export const ACCENT_PRESETS: AccentPreset[] = [
  {
    id: "default",
    name: "Default",
    swatch: "linear-gradient(135deg, #ef4444 50%, #18181b 50%)",
    darkVal: "#ef4444",
    lightVal: "#18181b",
    darkSoft: "rgba(239, 68, 68, 0.15)",
    darkBorder: "rgba(239, 68, 68, 0.35)",
    darkActiveBg: "#381016",
    darkBubbleBg: "#3a131a",
    darkShadow: "0 0 16px rgba(239, 68, 68, 0.28)",
    darkGlowShadow: "rgba(239, 68, 68, 0.45)",
    lightSoft: "rgba(24, 24, 27, 0.08)",
    lightBorder: "rgba(24, 24, 27, 0.18)",
    lightShadow: "0 4px 12px rgba(0, 0, 0, 0.1)",
    lightGlowShadow: "rgba(0, 0, 0, 0.15)",
    logoFilter: "none",
  },
  {
    id: "red",
    name: "Red",
    swatch: "#ef4444",
    darkVal: "#ef4444",
    lightVal: "#dc2626",
    darkSoft: "rgba(239, 68, 68, 0.15)",
    darkBorder: "rgba(239, 68, 68, 0.35)",
    darkActiveBg: "#381016",
    darkBubbleBg: "#3a131a",
    darkShadow: "0 0 16px rgba(239, 68, 68, 0.28)",
    darkGlowShadow: "rgba(239, 68, 68, 0.45)",
    lightSoft: "rgba(220, 38, 38, 0.10)",
    lightBorder: "rgba(220, 38, 38, 0.28)",
    lightShadow: "0 4px 14px rgba(220, 38, 38, 0.20)",
    lightGlowShadow: "rgba(220, 38, 38, 0.30)",
    logoFilter: "none",
  },
  {
    id: "orange",
    name: "Orange",
    swatch: "#f97316",
    darkVal: "#f97316",
    lightVal: "#ea580c",
    darkSoft: "rgba(249, 115, 22, 0.16)",
    darkBorder: "rgba(249, 115, 22, 0.38)",
    darkActiveBg: "#3a1c0d",
    darkBubbleBg: "#3d2011",
    darkShadow: "0 0 16px rgba(249, 115, 22, 0.32)",
    darkGlowShadow: "rgba(249, 115, 22, 0.48)",
    lightSoft: "rgba(234, 88, 12, 0.10)",
    lightBorder: "rgba(234, 88, 12, 0.28)",
    lightShadow: "0 4px 14px rgba(234, 88, 12, 0.20)",
    lightGlowShadow: "rgba(234, 88, 12, 0.30)",
    logoFilter: "hue-rotate(28deg) saturate(1.35) brightness(1.05)",
  },
  {
    id: "black",
    name: "Black",
    swatch: "#18181b",
    darkVal: "#71717a",
    lightVal: "#18181b",
    darkSoft: "rgba(113, 113, 122, 0.15)",
    darkBorder: "rgba(113, 113, 122, 0.35)",
    darkActiveBg: "#27272a",
    darkBubbleBg: "#27272a",
    darkShadow: "0 0 16px rgba(113, 113, 122, 0.28)",
    darkGlowShadow: "rgba(113, 113, 122, 0.45)",
    lightSoft: "rgba(24, 24, 27, 0.08)",
    lightBorder: "rgba(24, 24, 27, 0.18)",
    lightShadow: "0 4px 12px rgba(0, 0, 0, 0.1)",
    lightGlowShadow: "rgba(0, 0, 0, 0.15)",
    logoFilter: "grayscale(1) brightness(0.75)",
  },
  {
    id: "emerald",
    name: "Emerald",
    swatch: "#10b981",
    darkVal: "#10b981",
    lightVal: "#059669",
    darkSoft: "rgba(16, 185, 129, 0.15)",
    darkBorder: "rgba(16, 185, 129, 0.35)",
    darkActiveBg: "#0b2e20",
    darkBubbleBg: "#0d3424",
    darkShadow: "0 0 16px rgba(16, 185, 129, 0.28)",
    darkGlowShadow: "rgba(16, 185, 129, 0.45)",
    lightSoft: "rgba(5, 150, 105, 0.10)",
    lightBorder: "rgba(5, 150, 105, 0.28)",
    lightShadow: "0 4px 14px rgba(5, 150, 105, 0.20)",
    lightGlowShadow: "rgba(5, 150, 105, 0.30)",
    logoFilter: "hue-rotate(130deg) saturate(1.2) brightness(0.95)",
  },
  {
    id: "blue",
    name: "Blue",
    swatch: "#3b82f6",
    darkVal: "#3b82f6",
    lightVal: "#2563eb",
    darkSoft: "rgba(59, 130, 246, 0.15)",
    darkBorder: "rgba(59, 130, 246, 0.35)",
    darkActiveBg: "#0f2240",
    darkBubbleBg: "#112749",
    darkShadow: "0 0 16px rgba(59, 130, 246, 0.28)",
    darkGlowShadow: "rgba(59, 130, 246, 0.45)",
    lightSoft: "rgba(37, 99, 235, 0.10)",
    lightBorder: "rgba(37, 99, 235, 0.28)",
    lightShadow: "0 4px 14px rgba(37, 99, 235, 0.20)",
    lightGlowShadow: "rgba(37, 99, 235, 0.30)",
    logoFilter: "hue-rotate(215deg) saturate(1.3) brightness(1.05)",
  },
  {
    id: "purple",
    name: "Purple",
    swatch: "#8b5cf6",
    darkVal: "#8b5cf6",
    lightVal: "#7c3aed",
    darkSoft: "rgba(139, 92, 246, 0.15)",
    darkBorder: "rgba(139, 92, 246, 0.35)",
    darkActiveBg: "#231238",
    darkBubbleBg: "#291642",
    darkShadow: "0 0 16px rgba(139, 92, 246, 0.28)",
    darkGlowShadow: "rgba(139, 92, 246, 0.45)",
    lightSoft: "rgba(124, 58, 237, 0.10)",
    lightBorder: "rgba(124, 58, 237, 0.28)",
    lightShadow: "0 4px 14px rgba(124, 58, 237, 0.20)",
    lightGlowShadow: "rgba(124, 58, 237, 0.30)",
    logoFilter: "hue-rotate(260deg) saturate(1.4) brightness(1.1)",
  },
  {
    id: "pink",
    name: "Pink",
    swatch: "#ec4899",
    darkVal: "#ec4899",
    lightVal: "#db2777",
    darkSoft: "rgba(236, 72, 153, 0.15)",
    darkBorder: "rgba(236, 72, 153, 0.35)",
    darkActiveBg: "#390f23",
    darkBubbleBg: "#421229",
    darkShadow: "0 0 16px rgba(236, 72, 153, 0.28)",
    darkGlowShadow: "rgba(236, 72, 153, 0.45)",
    lightSoft: "rgba(219, 39, 119, 0.10)",
    lightBorder: "rgba(219, 39, 119, 0.28)",
    lightShadow: "0 4px 14px rgba(219, 39, 119, 0.20)",
    lightGlowShadow: "rgba(219, 39, 119, 0.30)",
    logoFilter: "hue-rotate(320deg) saturate(1.3) brightness(1.05)",
  },
  {
    id: "amber",
    name: "Amber",
    swatch: "#f59e0b",
    darkVal: "#f59e0b",
    lightVal: "#d97706",
    darkSoft: "rgba(245, 158, 11, 0.15)",
    darkBorder: "rgba(245, 158, 11, 0.35)",
    darkActiveBg: "#362106",
    darkBubbleBg: "#3d2608",
    darkShadow: "0 0 16px rgba(245, 158, 11, 0.28)",
    darkGlowShadow: "rgba(245, 158, 11, 0.45)",
    lightSoft: "rgba(217, 119, 6, 0.10)",
    lightBorder: "rgba(217, 119, 6, 0.28)",
    lightShadow: "0 4px 14px rgba(217, 119, 6, 0.20)",
    lightGlowShadow: "rgba(217, 119, 6, 0.30)",
    logoFilter: "hue-rotate(42deg) saturate(1.5) brightness(1.1)",
  },
];

const STORAGE_KEY = "igseek:theme";
const ACCENT_STORAGE_KEY = "igseek:accent";
const CUSTOM_HEX_STORAGE_KEY = "igseek:accent_custom_hex";
const DEFAULT_THEME: Theme = "light";

function isValidHex(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex.trim());
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function getStoredTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
  }
  return DEFAULT_THEME;
}

export function getStoredCustomAccentHex(): string {
  if (typeof window === "undefined") return "#3b82f6";
  try {
    const saved = window.localStorage.getItem(CUSTOM_HEX_STORAGE_KEY);
    if (saved && isValidHex(saved)) return saved;
  } catch {
  }
  return "#3b82f6";
}

export function getStoredAccent(): AccentId {
  if (typeof window === "undefined") return "default";
  try {
    const saved = window.localStorage.getItem(ACCENT_STORAGE_KEY);
    if (saved === "custom") return "custom";
    if (saved && ACCENT_PRESETS.some((p) => p.id === saved)) return saved as AccentId;
  } catch {
  }
  return "default";
}

function applyRootColorVars(
  color: string,
  opts: {
    soft: string;
    border: string;
    activeBg: string;
    bubbleBg: string;
    shadow: string;
    glowShadow: string;
    logoFilter: string;
  },
) {
  const root = document.documentElement;
  root.style.setProperty("--brand", color);
  root.style.setProperty("--brand-glow", color);
  root.style.setProperty("--brand-soft", opts.soft);
  root.style.setProperty("--brand-border", opts.border);
  root.style.setProperty("--brand-active-bg", opts.activeBg);
  root.style.setProperty("--brand-bubble-bg", opts.bubbleBg);
  root.style.setProperty("--brand-shadow", opts.shadow);
  root.style.setProperty("--brand-glow-shadow", opts.glowShadow);
  root.style.setProperty("--logo-filter", opts.logoFilter);

  root.style.setProperty("--primary", color);
  const channel = (start: number) => {
    const c = parseInt(color.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const accentLuminance = channel(1) * 0.2126 + channel(3) * 0.7152 + channel(5) * 0.0722;
  root.style.setProperty("--primary-foreground", accentLuminance > 0.45 ? "#09090b" : "#ffffff");
  root.style.setProperty("--ring", color);
  root.style.setProperty("--gradient-brand", `linear-gradient(135deg, ${color}, ${color})`);
}

export function applyCustomAccentHex(hex: string, theme: Theme = getStoredTheme()) {
  if (typeof document === "undefined" || !isValidHex(hex)) return;
  const cleanHex = hex.trim().toLowerCase();
  const { r, g, b } = hexToRgb(cleanHex);
  const isLight = theme === "light";

  applyRootColorVars(cleanHex, {
    soft: `rgba(${r}, ${g}, ${b}, ${isLight ? 0.1 : 0.16})`,
    border: `rgba(${r}, ${g}, ${b}, ${isLight ? 0.28 : 0.36})`,
    activeBg: isLight ? cleanHex : `rgba(${r}, ${g}, ${b}, 0.24)`,
    bubbleBg: isLight ? cleanHex : `rgba(${r}, ${g}, ${b}, 0.28)`,
    shadow: isLight
      ? `0 4px 14px rgba(${r}, ${g}, ${b}, 0.20)`
      : `0 0 16px rgba(${r}, ${g}, ${b}, 0.30)`,
    glowShadow: `rgba(${r}, ${g}, ${b}, ${isLight ? 0.3 : 0.45})`,
    logoFilter: "none",
  });

  try {
    window.localStorage.setItem(CUSTOM_HEX_STORAGE_KEY, cleanHex);
    window.localStorage.setItem(ACCENT_STORAGE_KEY, "custom");
  } catch {
  }

  window.dispatchEvent(new CustomEvent("igseek:accent-change", { detail: "custom" }));
}

export function applyAccent(accentId: AccentId, theme: Theme = getStoredTheme()) {
  if (typeof document === "undefined") return;
  if (accentId === "custom") {
    applyCustomAccentHex(getStoredCustomAccentHex(), theme);
    return;
  }

  const preset = ACCENT_PRESETS.find((p) => p.id === accentId) ?? ACCENT_PRESETS[0];
  const isLight = theme === "light";
  const color = isLight ? preset.lightVal : preset.darkVal;
  const logoFilter =
    isLight && (accentId === "default" || accentId === "black") ? "brightness(0)" : preset.logoFilter;

  applyRootColorVars(color, {
    soft: isLight ? preset.lightSoft : preset.darkSoft,
    border: isLight ? preset.lightBorder : preset.darkBorder,
    activeBg: isLight ? preset.lightVal : preset.darkActiveBg,
    bubbleBg: isLight ? preset.lightVal : preset.darkBubbleBg,
    shadow: isLight ? preset.lightShadow : preset.darkShadow,
    glowShadow: isLight ? preset.lightGlowShadow : preset.darkGlowShadow,
    logoFilter,
  });

  try {
    window.localStorage.setItem(ACCENT_STORAGE_KEY, accentId);
  } catch {
  }

  window.dispatchEvent(new CustomEvent("igseek:accent-change", { detail: accentId }));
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

  root.style.colorScheme = theme === "dark" ? "dark" : "only light";

  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
  }

  applyAccent(getStoredAccent(), theme);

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
  const [accent, setAccentState] = useState<AccentId>(() => getStoredAccent());

  useEffect(() => {
    applyAccent(accent);

    const handleAccentChange = (e: Event) => {
      const customEvent = e as CustomEvent<AccentId>;
      if (customEvent.detail) {
        setAccentState(customEvent.detail);
      } else {
        setAccentState(getStoredAccent());
      }
    };

    window.addEventListener("igseek:accent-change", handleAccentChange);
    window.addEventListener("storage", handleAccentChange);

    return () => {
      window.removeEventListener("igseek:accent-change", handleAccentChange);
      window.removeEventListener("storage", handleAccentChange);
    };
  }, [accent]);

  const setAccent = (next: AccentId) => {
    setAccentState(next);
    applyAccent(next);
  };

  return [accent, setAccent];
}
