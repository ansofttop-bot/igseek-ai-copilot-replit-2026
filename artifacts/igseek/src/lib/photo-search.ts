import { photoMatches, photoQuery, safePhotoUrl } from "./photo-relevance";
import { safeFetchPublicUrl } from "./ssrf-guard";

type Photo = { title: string; url: string; thumbnail: string; source: string };
type WikiPage = {
  title: string;
  index?: number;
  thumbnail?: { source: string };
  original?: { source: string };
  imageinfo?: { url: string; thumburl?: string; width: number; mime: string }[];
};
const headers = { "user-agent": "IGseek/1.0 (https://igseekai.vercel.app/)" };

async function wiki(term: string, commons: boolean): Promise<Photo[]> {
  const host = commons
    ? "commons.wikimedia.org"
    : /[а-яё]/i.test(term)
      ? "ru.wikipedia.org"
      : "en.wikipedia.org";
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: term,
    gsrlimit: "12",
    format: "json",
    ...(commons
      ? {
          gsrnamespace: "6",
          prop: "imageinfo",
          iiprop: "url|mime|size",
          iiurlwidth: "640",
        }
      : {
          gsrnamespace: "0",
          prop: "pageimages",
          piprop: "thumbnail|original",
          pithumbsize: "640",
        }),
  });
  const res = await fetch("https://" + host + "/w/api.php?" + params, {
    headers,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error("Wiki search unavailable");
  const data = (await res.json()) as {
    error?: unknown;
    query?: { pages?: Record<string, WikiPage> };
    batchcomplete?: string;
  };
  if (data.error || (!data.query && data.batchcomplete === undefined))
    throw new Error("Invalid wiki response");
  const photos: Photo[] = [];
  for (const page of Object.values(data.query?.pages ?? {}).sort(
    (a, b) => (a.index ?? 0) - (b.index ?? 0),
  )) {
    const info = page.imageinfo?.[0];
    if (
      commons &&
      (!info || info.width < 280 || !/^image\/(jpeg|png|webp)$/.test(info.mime))
    )
      continue;
    const url = info?.url || page.original?.source || page.thumbnail?.source;
    const thumb = info?.thumburl || page.thumbnail?.source;
    const title = page.title
      .replace(/^File:/i, "")
      .replace(/\.(jpe?g|webp|png)$/i, "")
      .replaceAll("_", " ");
    if (safePhotoUrl(url) && photoMatches(term, title)) {
      photos.push({
        title: title.slice(0, 150),
        url,
        thumbnail: safePhotoUrl(thumb) ? thumb : url,
        source: host,
      });
    }
  }
  return photos;
}

// Direct article lookup resolves redirects even when full-text search is busy.
async function articleImage(term: string): Promise<Photo[]> {
  const host = /[а-яё]/i.test(term) ? "ru.wikipedia.org" : "en.wikipedia.org";
  const key = term[0].toUpperCase() + term.slice(1).replaceAll(" ", "_");
  const res = await fetch(
    "https://" + host + "/api/rest_v1/page/summary/" + encodeURIComponent(key),
    {
      headers,
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!res.ok) throw new Error("Article unavailable");
  const data = (await res.json()) as {
    title?: string;
    type?: string;
    thumbnail?: { source: string };
    originalimage?: { source: string };
  };
  const url = data.originalimage?.source || data.thumbnail?.source;
  // This endpoint resolves the exact article title and its editorial redirects,
  // unlike full-text search. A verified alias need not share the canonical name.
  if (!data.title || data.type !== "standard" || !safePhotoUrl(url))
    return [];
  return [
    {
      title: data.title.slice(0, 150),
      url,
      thumbnail: safePhotoUrl(data.thumbnail?.source)
        ? data.thumbnail.source
        : url,
      source: host,
    },
  ];
}

// A second catalogue is useful when Commons returns a 200 response carrying
// cirrussearch-too-busy-error. Keep the creator and license with each image.
async function openverse(term: string): Promise<Photo[]> {
  const params = new URLSearchParams({ q: term, page_size: "10" });
  const result = await fetch("https://api.openverse.org/v1/images/?" + params, {
    headers,
    signal: AbortSignal.timeout(6500),
  });
  if (!result.ok) throw new Error("Openverse unavailable");
  const { results } = (await result.json()) as {
    results: Array<{
      title?: string;
      url?: string;
      thumbnail?: string;
      creator?: string;
      license?: string;
      mature?: boolean;
    }>;
  };
  return results.flatMap((item) => {
    if (item.mature || !item.title || !photoMatches(term, item.title) || !safePhotoUrl(item.url)) return [];
    return [{
      title: item.title.slice(0, 150),
      url: item.url,
      thumbnail: safePhotoUrl(item.thumbnail) ? item.thumbnail : item.url,
      source: [item.creator, item.license?.toUpperCase(), "Openverse"].filter(Boolean).join(" · ").slice(0, 140),
    }];
  });
}

async function duck(term: string): Promise<Photo[]> {
  const signal = AbortSignal.timeout(4500);
  const page = await fetch(
    "https://duckduckgo.com/?" + new URLSearchParams({ q: term }),
    { headers, signal },
  );
  const vqd =
    page.ok &&
    (await page.text()).match(/["']?vqd["']?\s*[:=]\s*["']?([\w-]+)/)?.[1];
  if (!vqd) throw new Error("Image search unavailable");
  const res = await fetch(
    "https://duckduckgo.com/i.js?" +
      new URLSearchParams({ q: term, o: "json", vqd }),
    {
      headers: { ...headers, referer: "https://duckduckgo.com/" },
      signal,
    },
  );
  if (!res.ok) throw new Error("Image search unavailable");
  const { results } = (await res.json()) as {
    results: {
      image?: string;
      thumbnail?: string;
      url?: string;
      title?: string;
    }[];
  };
  const photos: Photo[] = [];
  for (const item of results.slice(0, 30)) {
    const title = item.title
      ?.replace(/<[^>]*>/g, "")
      .replace(/&amp;/g, "&")
      .trim();
    if (!title || !safePhotoUrl(item.image) || !photoMatches(term, title))
      continue;
    photos.push({
      title: title.slice(0, 150),
      url: item.image,
      thumbnail: safePhotoUrl(item.thumbnail) ? item.thumbnail : item.image,
      source: new URL(item.image).hostname,
    });
  }
  return photos;
}

async function available(url: string) {
  try {
    const options = {
      headers: { ...headers, range: "bytes=0-511", accept: "image/*" },
      signal: AbortSignal.timeout(8000),
    };
    // Only fixed catalogue thumbnail and Wikimedia CDN origins use this transport.
    // Never follow its redirects. All other hosts require the pinned address guard.
    const parsed = new URL(url);
    const res =
      (["https://upload.wikimedia.org", "https://thumb.wikimedia.org"].includes(parsed.origin)
        && parsed.pathname.startsWith("/wikipedia/")) ||
      (parsed.origin === "https://api.openverse.org" && /^\/v1\/images\/[a-f0-9-]{36}\/thumb\/$/.test(parsed.pathname))
        ? await fetch(parsed, { ...options, redirect: "error" })
        : await safeFetchPublicUrl(url, options, { maxRedirects: 3 });
    const ok =
      res.ok &&
      /^image\/(?:jpeg|png|webp|avif)(?:;|$)/i.test(
        res.headers.get("content-type") || "",
      );
    await res.body?.cancel().catch(() => {});
    return ok;
  } catch {
    return false;
  }
}

export async function searchWebImages(query: string): Promise<Photo[]> {
  const term = photoQuery(query.slice(0, 160));
  if (!term) return [];
  const seen = new Set<string>();
  let answered = false;
  async function check(candidates: Photo[]) {
    const unique: Photo[] = [];
    for (const p of candidates) {
      if (seen.has(p.url)) continue;
      seen.add(p.url);
      unique.push(p);
      if (unique.length === 4) break;
    }
    const checked = await Promise.all(
      unique.map(async (item) => {
        if (await available(item.thumbnail)) return item;
        if (item.thumbnail !== item.url && (await available(item.url)))
          return { ...item, thumbnail: item.url };
        return null;
      }),
    );
    return checked.filter((item): item is Photo => item !== null).slice(0, 4);
  }
  // Check independent indices together. A failed thumbnail must not suppress the next provider.
  const languageTerm = term.replace(
    /^(кота|коту|котика|кошку|кот домашний|домашнего кота)$/u,
    "кошка",
  );
  const indices = Promise.allSettled([
    wiki(languageTerm, false),
    wiki(term, true),
  ]);
  const article = await articleImage(languageTerm).catch(() => []);
  // Exact title lookups are independent of a throttled full-text index.
  if (article.length) {
    const exact = await check(article);
    if (exact.length) return exact;
    // The full index may carry a different thumbnail for the same original.
    seen.delete(article[0].url);
  }
  const sources = await indices;
  const candidates = sources.flatMap((source) => {
    if (source.status === "rejected") return [];
    answered = true;
    return source.value;
  });
  const found = await check(candidates);
  if (found.length) return found;
  const alternatives = await Promise.allSettled([openverse(term), duck(term)]);
  const more = alternatives.flatMap((source) => {
    if (source.status === "rejected") return [];
    answered = true;
    return source.value;
  });
  const verified = await check(more);
  if (verified.length) return verified;
  if (!answered || seen.size || article.length)
    throw new Error("Photo providers unavailable");
  return [];
}

export async function handlePhotoSearch(request: Request) {
  const params = new URL(request.url).searchParams;
  const query = params.get("q")?.trim().slice(0, 160);
  if (!query)
    return Response.json(
      { error: "Missing query parameter q" },
      { status: 400 },
    );
  const limit = Number(params.get("limit") ?? 2);
  if (!Number.isInteger(limit) || limit < 1 || limit > 4)
    return Response.json({ error: "Invalid limit" }, { status: 400 });
  try {
    return Response.json({
      query,
      photos: (await searchWebImages(query)).slice(0, limit),
    });
  } catch {
    return Response.json(
      { error: "Image search unavailable" },
      { status: 503, headers: { "retry-after": "30" } },
    );
  }
}
