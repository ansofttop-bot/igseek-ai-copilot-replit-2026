// Display-only SSE frames. Never put this data in model messages or persisted transcripts.
import { uploadSource } from "./browser-upload-path";
const actions = ["open", "click", "fill", "submit_form", "extract", "download", "back", "forward", "reload", "status", "screenshot", "scroll", "close"] as const;
type BrowserAction = typeof actions[number];
function isBrowserAction(value: unknown): value is BrowserAction {
  return typeof value === "string" && actions.some(action => action === value);
}
export type BrowserPreview = {
  status: "ready" | "unavailable" | "error" | "closed" | "expired";
  origin?: string;
  title?: string;
  action?: BrowserAction;
  screenshot?: string;
  suggestedUpload?: string;
};

const MAX_IMAGE_CHARS = 409_600;
function safeTitle(value: unknown): string | undefined {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, 160) || undefined : undefined;
}

function safeOrigin(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 4096) return;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url.origin;
  } catch { /* Missing or untrusted metadata is not a navigable page. */ }
  return undefined;
}

function screenshot(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > MAX_IMAGE_CHARS) return;
  // Never load a third-party image, an active format, or an arbitrary data URI.
  if (!value.startsWith("data:image/jpeg;base64,/9j/") && !value.startsWith("data:image/png;base64,iVBORw0KGgo")) return;
  return /^[A-Za-z0-9+/]+={0,2}$/.test(value.slice(value.indexOf(",") + 1)) ? value : undefined;
}

export function readBrowserPreview(raw: string): BrowserPreview | undefined {
  if (raw.length > MAX_IMAGE_CHARS + 8192) return;
  try {
    const data = JSON.parse(raw);
    if (!data || !["ready", "unavailable", "error", "closed","expired"].includes(data.status)) return;
    if (data.status !== "ready") return { status: data.status };
    const source=uploadSource(data.suggestedUpload);
    return { status: "ready",...(source?{suggestedUpload:"/workspace/"+source.rel}:{}), ...(isBrowserAction(data.action) ? {action: data.action} : {}), title: safeTitle(data.title), origin: safeOrigin(data.url), screenshot: screenshot(data.screenshot) };
  } catch { return; }
}
