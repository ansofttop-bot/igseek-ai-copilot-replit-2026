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

type RGB = [number, number, number];

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function normalizeHexColor(raw: string, fallback = "#e52430"): string {
  const s = String(raw || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return fallback;
}

function hexToRgb(hex: string): RGB {
  const clean = normalizeHexColor(hex).slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex([r, g, b]: RGB): string {
  const h = (v: number) => clampByte(v).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [
    clampByte(a[0] + (b[0] - a[0]) * t),
    clampByte(a[1] + (b[1] - a[1]) * t),
    clampByte(a[2] + (b[2] - a[2]) * t),
  ];
}

function getContrastForeground(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  const linear = (v: number) => v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4;
  const lum = .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
  return (lum + .05) / .053 > 1.05 / (lum + .05) ? "#09090b" : "#ffffff";
}

function makePreset(
  id: Exclude<AccentId, "custom">,
  name: string,
  darkHex: string,
  lightHex: string,
  swatch?: string,
): AccentPreset {
  const [dr, dg, db] = hexToRgb(darkHex);
  const [lr, lg, lb] = hexToRgb(lightHex);
  return {
    id,
    name,
    swatch: swatch ?? darkHex,
    darkVal: darkHex,
    lightVal: lightHex,
    darkSoft: `rgba(${dr}, ${dg}, ${db}, 0.15)`,
    darkBorder: `rgba(${dr}, ${dg}, ${db}, 0.44)`,
    darkActiveBg: rgbToHex(mixRgb([9, 9, 11], [dr, dg, db], 0.18)),
    darkBubbleBg: rgbToHex(mixRgb([9, 9, 11], [dr, dg, db], 0.14)),
    darkShadow: `0 0 22px rgba(${dr}, ${dg}, ${db}, 0.30)`,
    darkGlowShadow: `rgba(${dr}, ${dg}, ${db}, 0.48)`,
    lightSoft: `rgba(${lr}, ${lg}, ${lb}, 0.09)`,
    lightBorder: `rgba(${lr}, ${lg}, ${lb}, 0.28)`,
    lightShadow: `0 6px 18px rgba(${lr}, ${lg}, ${lb}, 0.16)`,
    lightGlowShadow: `rgba(${lr}, ${lg}, ${lb}, 0.22)`,
    logoFilter: "none",
  };
}

/**
 * Curated IGseek accent presets.
 * The base theme always remains pure Black (#09090b) or pure White (#ffffff);
 * accents tint interactive elements, focus highlights, badges, and live shaders.
 */
const SIGNATURE_PRESET: AccentPreset = makePreset(
  "default",
  "Signature",
  "#e52430",
  "#09090b",
  "linear-gradient(135deg, #e52430 50%, #09090b 50%)",
);

export const ACCENT_PRESETS: AccentPreset[] = [
  SIGNATURE_PRESET,
  makePreset("red", "Crimson", "#e52430", "#dc2626"),
  makePreset("blue", "Cobalt", "#3b82f6", "#2563eb"),
  makePreset("emerald", "Emerald", "#10b981", "#059669"),
  makePreset("purple", "Violet", "#8b5cf6", "#7c3aed"),
  makePreset("pink", "Rose", "#ec4899", "#db2777"),
  makePreset("orange", "Tangerine", "#f97316", "#ea580c"),
  makePreset("amber", "Amber", "#f59e0b", "#d97706"),
  makePreset("black", "Monochrome", "#e4e4e7", "#09090b", "linear-gradient(135deg, #e4e4e7 50%, #09090b 50%)"),
];

const VALID_ACCENT_IDS = new Set<AccentId>([
  "default",
  "red",
  "orange",
  "black",
  "emerald",
  "blue",
  "purple",
  "pink",
  "amber",
  "custom",
]);

const STORAGE_KEY = "igseek:theme";
const ACCENT_STORAGE_KEY = "igseek:accent";
const CUSTOM_ACCENT_HEX_KEY = "igseek:accent_custom_hex";
const DEFAULT_THEME: Theme = "dark";
const DEFAULT_CUSTOM_HEX = "#6366f1";

export function getStoredTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY) ?? (window as any).IGseekNativeBridge?.getItem?.(STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_THEME;
}

export function getStoredCustomAccentHex(): string {
  if (typeof window === "undefined") return DEFAULT_CUSTOM_HEX;
  try {
    const saved = window.localStorage.getItem(CUSTOM_ACCENT_HEX_KEY);
    if (saved) return normalizeHexColor(saved, DEFAULT_CUSTOM_HEX);
  } catch {
    // ignore storage errors
  }
  return DEFAULT_CUSTOM_HEX;
}

export function getStoredAccent(): AccentId {
  if (typeof window === "undefined") return "default";
  try {
    const saved = window.localStorage.getItem(ACCENT_STORAGE_KEY) as AccentId | null;
    if (saved && VALID_ACCENT_IDS.has(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return "default";
}

function applyRootColorVars(
  color: string,
  opts: {
    glow: string;
    deep: string;
    soft: string;
    border: string;
    activeBg: string;
    bubbleBg: string;
    shadow: string;
    glowShadow: string;
    logoFilter: string;
    primaryForeground: string;
    isLight: boolean;
  },
) {
  const root = document.documentElement;
  const [r, g, b] = hexToRgb(color);
  const rgbStr = `${r}, ${g}, ${b}`;

  root.style.setProperty("--brand", color);
  root.style.setProperty("--brand-rgb", rgbStr);
  root.style.setProperty("--brand-glow", opts.glow);
  root.style.setProperty("--brand-2", opts.deep);
  root.style.setProperty("--brand-soft", opts.soft);
  root.style.setProperty("--brand-border", opts.border);
  root.style.setProperty("--brand-active-bg", opts.activeBg);
  root.style.setProperty("--brand-bubble-bg", opts.bubbleBg);
  root.style.setProperty("--brand-shadow", opts.shadow);
  root.style.setProperty("--brand-glow-shadow", opts.glowShadow);
  root.style.setProperty("--logo-filter", opts.logoFilter);

  root.style.setProperty("--accent", opts.isLight ? opts.soft : opts.activeBg);
  root.style.setProperty("--brand-on", opts.primaryForeground);
  root.style.setProperty("--primary", color);
  root.style.setProperty("--primary-foreground", opts.primaryForeground);
  root.style.setProperty("--ring", color);
  root.style.setProperty("--gradient-brand", `linear-gradient(135deg, ${color}, ${opts.glow})`);
  root.style.setProperty(
    "--ig-hairline-strong",
    opts.isLight ? `rgba(${rgbStr}, 0.24)` : `rgba(${rgbStr}, 0.34)`,
  );
  root.style.setProperty("--fx-spot", opts.isLight ? `rgba(${rgbStr}, 0.06)` : `rgba(${rgbStr}, 0.10)`);
  root.style.setProperty("--fx-spot-edge", opts.isLight ? `rgba(${rgbStr}, 0.28)` : `rgba(${rgbStr}, 0.45)`);
  root.style.setProperty("--fx-ring", opts.isLight ? `rgba(${rgbStr}, 0.18)` : `rgba(${rgbStr}, 0.26)`);
}

export function applyCustomAccentHex(hex: string, theme: Theme = getStoredTheme()) {
  const normalized = normalizeHexColor(hex, DEFAULT_CUSTOM_HEX);
  try {
    window.localStorage.setItem(CUSTOM_ACCENT_HEX_KEY, normalized);
  } catch {
    // ignore storage errors
  }
  applyAccent("custom", theme);
}

export function applyAccent(accentId: AccentId = getStoredAccent(), theme: Theme = getStoredTheme()) {
  if (typeof document === "undefined") return;

  const safeId: AccentId = VALID_ACCENT_IDS.has(accentId) ? accentId : "default";
  document.documentElement.dataset.accent = safeId;
  const isLight = theme === "light";

  let color: string;
  let glow: string;
  let deep: string;
  let soft: string;
  let border: string;
  let activeBg: string;
  let bubbleBg: string;
  let shadow: string;
  let glowShadow: string;
  let logoFilter = "none";

  if (safeId === "custom") {
    const customHex = getStoredCustomAccentHex();
    const rgb = hexToRgb(customHex);
    const [r, g, b] = rgb;
    color = customHex;
    glow = rgbToHex(mixRgb(rgb, [255, 255, 255], isLight ? 0.14 : 0.22));
    deep = rgbToHex(mixRgb(rgb, [0, 0, 0], 0.24));
    soft = `rgba(${r}, ${g}, ${b}, ${isLight ? 0.10 : 0.16})`;
    border = `rgba(${r}, ${g}, ${b}, ${isLight ? 0.30 : 0.44})`;
    activeBg = isLight ? customHex : rgbToHex(mixRgb([9, 9, 11], rgb, 0.20));
    bubbleBg = isLight ? customHex : rgbToHex(mixRgb([9, 9, 11], rgb, 0.15));
    shadow = isLight ? `0 6px 18px rgba(${r}, ${g}, ${b}, 0.18)` : `0 0 22px rgba(${r}, ${g}, ${b}, 0.32)`;
    glowShadow = `rgba(${r}, ${g}, ${b}, ${isLight ? 0.24 : 0.48})`;
  } else {
    const preset = ACCENT_PRESETS.find((p) => p.id === safeId) ?? SIGNATURE_PRESET;
    color = isLight ? preset.lightVal : preset.darkVal;
    const rgb = hexToRgb(color);
    glow = rgbToHex(mixRgb(rgb, [255, 255, 255], isLight ? 0.16 : 0.22));
    deep = rgbToHex(mixRgb(rgb, [0, 0, 0], 0.24));
    soft = isLight ? preset.lightSoft : preset.darkSoft;
    border = isLight ? preset.lightBorder : preset.darkBorder;
    activeBg = isLight ? preset.lightVal : preset.darkActiveBg;
    bubbleBg = isLight ? preset.lightVal : preset.darkBubbleBg;
    shadow = isLight ? preset.lightShadow : preset.darkShadow;
    glowShadow = isLight ? preset.lightGlowShadow : preset.darkGlowShadow;
    if (safeId === "default" && isLight) {
      logoFilter = "brightness(0)";
    }
  }

  applyRootColorVars(color, {
    glow,
    deep,
    soft,
    border,
    activeBg,
    bubbleBg,
    shadow,
    glowShadow,
    logoFilter,
    primaryForeground: getContrastForeground(color),
    isLight,
  });

  try {
    window.localStorage.setItem(ACCENT_STORAGE_KEY, safeId);
  } catch {
    // ignore storage errors
  }

  window.dispatchEvent(new CustomEvent("igseek:accent-change", { detail: safeId }));
}

export function syncSystemChromeForTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  const isDark = theme === "dark";
  const root = document.documentElement;
  const bg = isDark ? "#09090B" : root.classList.contains("apk-shell") ? "#F8F8FA" : "#FFFFFF";
  root.style.setProperty("--ig-window-bg", bg);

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

  // Older Android hosts read the saved theme when creating their window.
  try {
    const bridge = (window as any).IGseekNativeBridge;
    if (bridge?.setItem && bridge.getItem?.(STORAGE_KEY) !== theme) {
      bridge.setItem(STORAGE_KEY, theme);
    }
  } catch {
    // Web storage and the native preference are independent.
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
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
    applyAccent(getStoredAccent(), getStoredTheme());

    const handleAccentChange = (e: Event) => {
      const customEvent = e as CustomEvent<AccentId>;
      if (customEvent.detail && VALID_ACCENT_IDS.has(customEvent.detail)) {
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
  }, []);

  const setAccent = (next: AccentId) => {
    const safeNext: AccentId = VALID_ACCENT_IDS.has(next) ? next : "default";
    setAccentState(safeNext);
    applyAccent(safeNext, getStoredTheme());
  };

  return [accent, setAccent];
}
