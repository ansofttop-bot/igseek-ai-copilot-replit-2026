import { safePhotoUrl } from "./photo-relevance.ts";

export type WebImagePayload = {
  id: string;
  query: string;
  caption?: string;
  unavailable?: boolean;
  images: Array<{
    title: string;
    url: string;
    thumbnail?: string;
    source?: string;
  }>;
};
// Keep only display data. Empty arrays are valid (no results or a provider outage).
export function readWebImageFrame(data: string): WebImagePayload | null {
  try {
    const raw = JSON.parse(data);
    if (!raw || typeof raw.id !== "string" || !raw.id || typeof raw.query !== "string" ||
        !raw.query.trim() || !Array.isArray(raw.images)) return null;
    const images: WebImagePayload["images"] = [];
    for (const item of raw.images.slice(0, 4)) {
      if (!item || !safePhotoUrl(item.url)) continue;
      images.push({ url: item.url, title: typeof item.title === "string" ? item.title.slice(0, 150) : "",
        ...(safePhotoUrl(item.thumbnail) ? { thumbnail: item.thumbnail } : {}),
        ...(typeof item.source === "string" ? { source: item.source.slice(0, 140) } : {}) });
    }
    if (raw.images.length && !images.length) return null;
    return { id: raw.id.slice(0, 128), query: raw.query.slice(0, 160), images,
      ...(raw.unavailable === true ? { unavailable: true } : {}),
      ...(typeof raw.caption === "string" ? { caption: raw.caption.slice(0, 300) } : {}) };
  } catch { return null; }
}
