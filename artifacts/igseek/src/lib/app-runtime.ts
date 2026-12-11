/**
 * Runtime detection for IGseek.
 *
 * The very same web build is served to two very different hosts:
 *
 *  - "browser"  — a normal tab / PWA. The UI stays exactly as it is on the web today.
 *  - "apk"      — the Android APK, which is a thin WebView wrapper around this site.
 *                 In this runtime we mount the native-looking shell (dock, safe areas,
 *                 transparent native chrome) so the switch from the old native screens
 *                 to the WebView is invisible for the user.
 *
 * The detection is intentionally strict: only our own markers count, so a random
 * Android WebView (Telegram / Instagram in-app browser) still gets the regular web UI.
 */

export type AppRuntime = "browser" | "apk";

export const RUNTIME_EVENT = "igseek:runtime";
export const RUNTIME_STORAGE_KEY = "igseek:runtime_override";

/** Marker appended to the WebView user agent inside our APK. */
const APK_USER_AGENT = /IGseekAndroidApp|IGseekNative|IGseekAPK/i;

let cachedRuntime: AppRuntime | null = null;
let appliedRuntime: AppRuntime | null = null;

function normalize(value: unknown): AppRuntime | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "apk" || v === "android" || v === "webview" || v === "1" || v === "true") return "apk";
  if (v === "browser" || v === "web" || v === "0" || v === "false") return "browser";
  return null;
}

function readBridgeRuntime(): AppRuntime | null {
  try {
    const bridge = (window as any).IGseekNativeBridge;
    if (!bridge) return null;
    if (typeof bridge.getRuntime === "function") {
      return normalize(bridge.getRuntime());
    }
    return normalize(bridge.runtime);
  } catch {
    return null;
  }
}

function readOverride(): AppRuntime | null {
  try {
    const params = new URLSearchParams(window.location.search || "");
    const fromUrl = normalize(params.get("runtime") ?? params.get("apk") ?? "");
    if (fromUrl) {
      try {
        window.sessionStorage.setItem(RUNTIME_STORAGE_KEY, fromUrl);
      } catch {
        /* storage may be unavailable — the URL param is enough for this page load */
      }
      return fromUrl;
    }
    return normalize(window.sessionStorage.getItem(RUNTIME_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Detects where the site is being rendered. Never throws. */
export function detectAppRuntime(): AppRuntime {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "browser";
  const w = window as any;

  const explicit = normalize(w.IGseekRuntime);
  if (explicit) return explicit;

  const fromBridge = readBridgeRuntime();
  if (fromBridge) return fromBridge;

  try {
    const fromDom = normalize(document.documentElement?.dataset?.runtime);
    if (fromDom) return fromDom;
  } catch {
    /* ignore */
  }

  const ua = navigator.userAgent || "";
  if (APK_USER_AGENT.test(ua)) return "apk";

  try {
    if (/^android-app:\/\//i.test(document.referrer || "")) return "apk";
  } catch {
    /* ignore */
  }

  try {
    if (w.Capacitor?.isNativePlatform?.() === true) return "apk";
  } catch {
    /* ignore */
  }

  const override = readOverride();
  if (override) return override;

  return "browser";
}

/** Cached runtime for the current page. */
export function getAppRuntime(): AppRuntime {
  if (!cachedRuntime) cachedRuntime = detectAppRuntime();
  return cachedRuntime;
}

export function isApkRuntime(): boolean {
  return getAppRuntime() === "apk";
}

export function isBrowserRuntime(): boolean {
  return getAppRuntime() === "browser";
}

function syncThemeColor(_runtime?: AppRuntime) {
  try {
    const isDark = document.documentElement.classList.contains("dark");
    const theme = isDark ? "dark" : "light";
    const color = isDark ? "#09090B" : "#FFFFFF";
    document.documentElement.style.backgroundColor = color;
    if (document.body) {
      document.body.style.backgroundColor = color;
    }
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", color);
    const bridge = (window as any).IGseekNativeBridge;
    if (bridge) {
      try { if (typeof bridge.setTheme === "function") bridge.setTheme(theme); } catch {}
      try { if (typeof bridge.setSystemBars === "function") bridge.setSystemBars(color, color, !isDark); } catch {}
      try { if (typeof bridge.setStatusBarColor === "function") bridge.setStatusBarColor(color, !isDark); } catch {}
      try { if (typeof bridge.setNavigationBarColor === "function") bridge.setNavigationBarColor(color, !isDark); } catch {}
    }
  } catch {
    /* ignore */
  }
}

/**
 * Publishes the detected runtime on <html> so CSS can theme both shells, and keeps
 * it in sync with the theme switcher (status bar colour of the native window).
 */
export function applyAppRuntime(runtime: AppRuntime = getAppRuntime()): AppRuntime {
  if (typeof document === "undefined") return runtime;
  const root = document.documentElement;

  root.dataset.runtime = runtime;
  root.classList.toggle("apk-shell", runtime === "apk");
  root.classList.toggle("web-shell", runtime === "browser");
  try {
    (window as any).IGseekRuntime = runtime;
  } catch {
    /* ignore */
  }
  syncThemeColor(runtime);

  if (appliedRuntime !== runtime) {
    appliedRuntime = runtime;
    try {
      window.dispatchEvent(new CustomEvent<AppRuntime>(RUNTIME_EVENT, { detail: runtime }));
    } catch {
      /* ignore */
    }
  }

  if (!(window as any).__igseekThemeColorHook) {
    (window as any).__igseekThemeColorHook = true;
    window.addEventListener("igseek:theme-change", () => syncThemeColor(getAppRuntime()));
  }

  return runtime;
}

/**
 * Called once the first real frame is on screen. The native wrapper listens for this
 * signal and fades its splash out on top of the already rendered page, which is what
 * makes the hand-off from the launcher to the WebView invisible.
 */
export function markRuntimeReady(): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.add("apk-ready");
  if (!isApkRuntime()) return;
  try {
    const bridge = (window as any).IGseekNativeBridge;
    if (typeof bridge?.pageReady === "function") bridge.pageReady();
    else if (typeof bridge?.onPageReady === "function") bridge.onPageReady();
  } catch {
    /* ignore */
  }
}
