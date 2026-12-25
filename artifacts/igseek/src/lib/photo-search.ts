import { exactPhotoArticle, photoMatches, photoQuery, safePhotoUrl, wikiPhotoScope, boundedPhotoLookupQuery } from "./photo-relevance.ts";
import { safeFetchPublicUrl } from "./ssrf-guard.ts";

type Photo = { title: string; url: string; thumbnail: string; source: string };
type WikiPage = {
  title: string;
  index?: number;
  thumbnail?: { source: string };
  original?: { source: string };
  imageinfo?: { url: string; thumburl?: string; width: number; mime: string }[];
};
const headers = { "user-agent": "IGseek/1.0 (https://igseekai.vercel.app/)" };
const browserHeaders = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "accept-language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
};

// An explicit Commons lookup only accepts media from the named catalog's
// own CDN, not arbitrary URLs in upstream metadata.
function commonsMediaUrl(raw: unknown): raw is string {
  if (!safePhotoUrl(raw)) return false;
  const url = new URL(raw);
  return ["https://upload.wikimedia.org","https://thumb.wikimedia.org"].includes(url.origin)
    && url.pathname.startsWith("/wikipedia/commons/");
}

async function wiki(term: string, commons: boolean, strictCommons = false): Promise<Photo[]> {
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
    if (strictCommons && !/^File:/i.test(page.title)) continue;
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
    const safeMedia = strictCommons ? commonsMediaUrl : safePhotoUrl;
    if (safeMedia(url) && photoMatches(term, title)) {
      photos.push({
        title: title.slice(0, 150),
        url,
        thumbnail: safeMedia(thumb) ? thumb : url,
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
  if (!data.title || data.type !== "standard" || !safePhotoUrl(url) ||
      !photoMatches(term, data.title))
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

// Openverse catalogue (Creative Commons) — reliable when Commons CirrusSearch is busy.
async function openverse(term: string): Promise<Photo[]> {
  const params = new URLSearchParams({ q: term, page_size: "12" });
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

// Keyless Bing Images HTML search — natively ranks Russian & English multi-word queries
// (e.g. "собака хаски", "эйфелева башня ночью") and serves fast *.mm.bing.net thumbnails.
async function bingImages(term: string): Promise<Photo[]> {
  const url =
    "https://www.bing.com/images/search?" +
    new URLSearchParams({ q: term, form: "HDRSC2", first: "1" });
  const res = await fetch(url, {
    headers: browserHeaders,
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) throw new Error(`Bing images HTTP ${res.status}`);
  const html = await res.text();
  const matches = html.matchAll(/m="(\{[^"]*?&quot;murl&quot;:[^"]*?\})"/g);
  const photos: Photo[] = [];
  for (const m of matches) {
    if (photos.length >= 10) break;
    try {
      const decoded = m[1]
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&")
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">");
      const obj = JSON.parse(decoded) as { murl?: string; turl?: string; t?: string };
      const imgUrl = obj.murl;
      const thumbUrl = obj.turl;
      if (!safePhotoUrl(imgUrl)) continue;
      const title = typeof obj.t === "string" ? obj.t.replace(/<[^>]*>/g, "").trim() : "";
      if (!title || !photoMatches(term, title)) continue;
      photos.push({
        title: title.slice(0, 150),
        url: imgUrl,
        thumbnail: safePhotoUrl(thumbUrl) ? thumbUrl : imgUrl,
        source: new URL(imgUrl).hostname,
      });
    } catch {
      // skip malformed metadata block
    }
  }
  return photos;
}

async function duck(term: string): Promise<Photo[]> {
  const signal = AbortSignal.timeout(4500);
  const page = await fetch(
    "https://duckduckgo.com/?" + new URLSearchParams({ q: term }),
    { headers: browserHeaders, signal },
  );
  const vqd =
    page.ok &&
    (await page.text()).match(/["']?vqd["']?\s*[:=]\s*["']?([\w-]+)/)?.[1];
  if (!vqd) throw new Error("Image search unavailable");
  const res = await fetch(
    "https://duckduckgo.com/i.js?" +
      new URLSearchParams({ q: term, o: "json", vqd }),
    {
      headers: { ...browserHeaders, referer: "https://duckduckgo.com/" },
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
    if (!title || !photoMatches(term, title) || !safePhotoUrl(item.image)) continue;
    photos.push({
      title: title.slice(0, 150),
      url: item.image,
      thumbnail: safePhotoUrl(item.thumbnail) ? item.thumbnail : item.image,
      source: new URL(item.image).hostname,
    });
  }
  return photos;
}

async function available(url: string, signal: AbortSignal) {
  try {
    if (signal.aborted) return false;
    const options = {
      headers: { ...headers, range: "bytes=0-511", accept: "image/*" },
      signal,
    };
    const parsed = new URL(url);
    const isTrustedCdn =
      (["https://upload.wikimedia.org", "https://thumb.wikimedia.org"].includes(parsed.origin) &&
        parsed.pathname.startsWith("/wikipedia/")) ||
      (parsed.origin === "https://api.openverse.org" &&
        /^\/v1\/images\/[a-f0-9-]{36}\/thumb\/$/.test(parsed.pathname)) ||
      (parsed.protocol === "https:" && /\.mm\.bing\.net$/i.test(parsed.hostname));

    const res = isTrustedCdn
      ? await fetch(parsed, { ...options, redirect: "error" })
      : await safeFetchPublicUrl(url, options, { maxRedirects: 3 });
    const ok =
      res.ok &&
      /^image\/(?:jpeg|jpg|png|webp|avif)(?:;|$)/i.test(
        res.headers.get("content-type") || "",
      );
    await res.body?.cancel().catch(() => {});
    return ok;
  } catch {
    return false;
  }
}

export async function searchWebImages(query: string): Promise<Photo[]> {
  const scoped = wikiPhotoScope(boundedPhotoLookupQuery(query));
  const term = photoQuery(scoped.subject);
  if (!term) return [];
  const seen = new Set<string>();
  let answered = false;

  async function check(groups: Photo[][], signal = AbortSignal.timeout(6500)) {
    // Interleave providers so a stale first index cannot hide another provider's hits.
    // Keep at most six probes in flight, with one shared time budget per stage.
    const unique: Photo[] = [];
    const scheduled = new Set<string>();
    const longest = Math.max(0, ...groups.map(group => group.length));
    for (let i = 0; i < longest && unique.length < 12; i++) {
      for (const group of groups) {
        const p = group[i];
        if (!p || seen.has(p.url) || scheduled.has(p.url)) continue;
        scheduled.add(p.url);
        unique.push(p);
        if (unique.length === 12) break;
      }
    }
    for (let start = 0; start < unique.length && !signal.aborted; start += 6) {
      const checked = await Promise.all(unique.slice(start, start + 6).map(async item => {
        seen.add(item.url);
        if (await available(item.thumbnail, signal)) return item;
        if (item.thumbnail !== item.url && await available(item.url, signal))
          return { ...item, thumbnail: item.url };
        return null;
      }));
      const verified = checked.filter((item): item is Photo => item !== null);
      if (verified.length) return verified.slice(0, 4);
    }
    return [];
  }

  if (scoped.commonsOnly) {
    // A named Commons-only source is stricter than general Wikimedia search.
    // No article, other index or generation fallback when it is unavailable.
    const candidates = await wiki(term, true, true);
    const found = await check([candidates]);
    if (found.length) return found;
    if (seen.size) throw new Error("Requested Commons media unavailable");
    return [];
  }

  const languageTerm = term.replace(
    /^(кота|коту|котика|кошку|кот домашний|домашнего кота)$/u,
    "кошка",
  );
  const indices = Promise.allSettled([
    wiki(languageTerm, false),
    wiki(term, true),
  ]);
  const article = await articleImage(languageTerm).catch(() => []);
  if (article.length && (!scoped.wikiOnly || exactPhotoArticle(languageTerm, article[0].title))) {
    const exact = await check([article]);
    if (exact.length) return exact;
    seen.delete(article[0].url);
  }

  const sources = await indices;
  const candidates = sources.flatMap((source) => {
    if (source.status === "rejected") return [];
    answered = true;
    return [source.value];
  });
  if (scoped.wikiOnly) {
    // When the direct article URL missed (e.g. Russian grammatical case),
    // pageimages search can return a film/replica/namesake alongside the
    // requested entity. Prefer the actual article, irrespective of search rank.
    const index = sources[0];
    const canonical = index.status === "fulfilled"
      ? index.value.filter(p => exactPhotoArticle(languageTerm, p.title))
      : [];
    if (canonical.length) {
      const signal = AbortSignal.timeout(6500);
      const confirmed = await check([canonical], signal);
      if (confirmed.length) return confirmed;
      // The exact article has stale media. Keep a corroborating Commons file
      // when explicitly labeled with that same subject, but don't replace the
      // article with a namesake or replica just to fill the card.
      const commons = sources[1];
      if (commons.status === "fulfilled") {
        const alternative = await check([commons.value.filter(p => exactPhotoArticle(languageTerm, p.title))], signal);
        if (alternative.length) return alternative;
      }
      throw new Error("Requested Wikipedia article image unavailable");
    }
    // A redirect with a descriptive title may still be useful when the index
    // has no exact article (e.g. common names); retain that fallback.
    if (article.length) candidates.push(article);
  }
  const found = await check(candidates);
  if (found.length) return found;

  if (scoped.wikiOnly) {
    if (!answered || seen.size || article.length)
      throw new Error("Requested Wikimedia photo source unavailable");
    return [];
  }
  // Fallback to Bing Images + Openverse + DuckDuckGo in parallel so multi-word and Russian queries work reliably.
  const alternatives = await Promise.allSettled([
    bingImages(term),
    openverse(term),
    duck(term),
  ]);
  const more = alternatives.flatMap((source) => {
    if (source.status === "rejected") return [];
    answered = true;
    return [source.value];
  });
  const verified = await check(more);
  if (verified.length) return verified;

  if (!answered || seen.size || article.length)
    throw new Error("Photo providers unavailable");
  return [];
}

export async function handlePhotoSearch(request: Request) {
  const params = new URL(request.url).searchParams;
  const rawQuery = params.get("q")?.trim();
  const query = rawQuery ? boundedPhotoLookupQuery(rawQuery) : "";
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
