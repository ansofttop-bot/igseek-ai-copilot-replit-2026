import { normalizeWebQuery } from "./normal-search-query";
import { selectNormalSearchHits } from "./normal-search-relevance";
import {
  parseResearchQuery,
  selectResearchHits,
  focusedResearchQuery,
} from "./research-relevance";

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
  source: string;
}

export interface WebSearchRichResult {
  hits: WebSearchHit[];
  groundedSummary?: string;
  discardedCount?: number;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripHtmlTags(input: string): string {
  const firstPass = decodeHtmlEntities(input).replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(firstPass).replace(/\s+/g, " ").trim();
}

type Provider = (
  query: string,
  research: boolean,
  signal?: AbortSignal,
) => Promise<WebSearchHit[]>;
const PER_PROVIDER = 12;
const READ_LIMIT = 512 * 1024;
const NORMAL_BUDGET_MS = 6500;
const USER_AGENT = "Mozilla/5.0 (compatible; IGseekSearch/1.0)";

function providerSignal(
  signal: AbortSignal | undefined,
  timeout: number,
): AbortSignal {
  const local = AbortSignal.timeout(timeout);
  return signal ? AbortSignal.any([signal, local]) : local;
}

// Call only fixed provider origins and never follow a redirect or fetch a candidate URL.
// Keep the provider's quoted description, not arbitrary landing-page navigation.
async function providerText(
  url: URL,
  timeout: number,
  signal?: AbortSignal,
  headers?: Record<string, string>,
): Promise<string> {
  const response = await fetch(url.toString(), {
    headers: { "user-agent": USER_AGENT, ...headers },
    redirect: "error",
    signal: providerSignal(signal, timeout),
  });
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length")) > READ_LIMIT
  ) {
    await response.body?.cancel();
    return "";
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let text = "",
    bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > READ_LIMIT) {
        await reader.cancel();
        return "";
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function providerUrl(base: string, params: Record<string, string>): URL {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, value);
  return url;
}

const searchDuckDuckGoInstant: Provider = async (q, _research, signal) => {
  const url = providerUrl("https://api.duckduckgo.com/", {
    q,
    format: "json",
    no_html: "1",
    skip_disambig: "1",
  });
  const data = JSON.parse(await providerText(url, 3000, signal));
  // Answer alone has no source. Never manufacture a title from the query itself.
  if (
    !data ||
    typeof data.Heading !== "string" ||
    !data.Heading.trim() ||
    typeof data.AbstractText !== "string" ||
    typeof data.AbstractURL !== "string"
  )
    return [];
  return [
    {
      title: data.Heading.slice(0, 200),
      url: data.AbstractURL,
      snippet: data.AbstractText.slice(0, 420),
      source:
        typeof data.AbstractSource === "string"
          ? data.AbstractSource
          : "DuckDuckGo IA",
    },
  ];
};

const searchDuckDuckGoHtml: Provider = async (q, _research, signal) => {
  const url = providerUrl("https://html.duckduckgo.com/html/", { q });
  const html = await providerText(url, 4500, signal, {
    accept: "text/html",
    "accept-language": /[а-яё]/iu.test(q) ? "ru,en;q=0.7" : "en",
  });
  // Only interstitial markup, not an ordinary result about "challenges" or "captcha".
  if (
    /<form\b[^>]*(?:anomaly\.js|challenge-form)|id=["']anomaly-modal|bots use duckduckgo too/i.test(
      html,
    )
  )
    return [];
  const hits: WebSearchHit[] = [];
  for (const block of html
    .split(/class="result\s+results_links/)
    .slice(1, 19)) {
    const link = block.match(
      /<a\b[^>]*\bclass=["']result__a["'][^>]*>([\s\S]*?)<\/a>/i,
    );
    const href = link?.[0].match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (!link || !href) continue;
    try {
      const redirect = new URL(decodeHtmlEntities(href), url);
      const target =
        /(?:^|\.)duckduckgo\.com$/i.test(redirect.hostname) &&
        redirect.pathname === "/l/"
          ? redirect.searchParams.get("uddg")
          : redirect.href;
      if (!target || !/^https?:\/\//i.test(target)) continue;
      const title = stripHtmlTags(link[1]).slice(0, 200);
      const snip = block.match(
        /class=["']result__snippet["'][^>]*>([\s\S]*?)<\/(?:a|div|span)>/i,
      );
      if (title)
        hits.push({
          title,
          url: target,
          snippet: snip ? stripHtmlTags(snip[1]).slice(0, 420) : "",
          source: "DuckDuckGo",
        });
      if (hits.length >= PER_PROVIDER) break;
    } catch {
      /* malformed provider result */
    }
  }
  return hits;
};

// Scope independent lookups to ONE item. A missing description/date must not
// steal the next item's text and attach it to the previous item's citation.
function rssItems(xml: string, source: "Bing" | "Google News"): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  for (const match of xml.matchAll(
    /<item(?:\s[^>]*)?>([\s\S]*?)<\/item\s*>/gi,
  )) {
    const field = (tag: "title" | "link" | "description" | "pubDate"): string =>
      match[1].match(
        new RegExp(
          "<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + "\\s*>",
          "i",
        ),
      )?.[1] || "";
    const title = stripHtmlTags(field("title")).slice(0, 200);
    const url = decodeHtmlEntities(field("link")).trim();
    if (!title || !/^https?:\/\//i.test(url)) continue;
    let snippet = stripHtmlTags(field("description"));
    if (source === "Google News") {
      // GNews descriptions often consist only of the linked headline. A date
      // is metadata, not on-topic article text, and we don't synthesize a quote.
      if (snippet === title) snippet = "";
      const pub = stripHtmlTags(field("pubDate"));
      if (snippet && pub) snippet += " • Date: " + pub;
    }
    hits.push({ title, url, snippet: snippet.slice(0, 420), source });
    if (hits.length >= PER_PROVIDER) break;
  }
  return hits;
}

const searchBingRss: Provider = async (q, _research, signal) => {
  const params: Record<string, string> = { q, format: "rss" };
  if (/[а-яё]/iu.test(q)) params.cc = "RU";
  return rssItems(
    await providerText(
      providerUrl("https://www.bing.com/search", params),
      4500,
      signal,
    ),
    "Bing",
  );
};

const searchGoogleNewsRss: Provider = async (q, _research, signal) => {
  const ru = /[а-яё]/iu.test(q);
  const url = providerUrl("https://news.google.com/rss/search", {
    q,
    hl: ru ? "ru" : "en-US",
    gl: ru ? "RU" : "US",
    ceid: ru ? "RU:ru" : "US:en",
  });
  return rssItems(await providerText(url, 4000, signal), "Google News");
};

const searchWikipedia: Provider = async (q, research, signal) => {
  const hosts = /[а-яё]/iu.test(q)
    ? ["ru.wikipedia.org", "en.wikipedia.org"]
    : ["en.wikipedia.org", "ru.wikipedia.org"];
  // Normal retries belong to the ranked query plan. Never truncate qualifiers
  // or perform nested per-provider retries. Research keeps its two locales.
  for (const host of research ? hosts : hosts.slice(0, 1)) {
    if (signal?.aborted) break;
    try {
      const url = providerUrl("https://" + host + "/w/api.php", {
        action: "query",
        list: "search",
        srsearch: q,
        format: "json",
        srlimit: research ? "3" : "6",
      });
      const data = JSON.parse(await providerText(url, 3500, signal));
      const items = data?.query?.search;
      if (!Array.isArray(items)) continue;
      const hits: WebSearchHit[] = [];
      for (const item of items.slice(0, research ? 3 : 6)) {
        if (!item || typeof item.title !== "string" || !item.title.trim())
          continue;
        hits.push({
          title: item.title.slice(0, 200),
          url:
            "https://" +
            host +
            "/wiki/" +
            encodeURIComponent(item.title.replace(/ /g, "_")),
          snippet:
            typeof item.snippet === "string"
              ? stripHtmlTags(item.snippet).slice(0, 360)
              : "",
          source: host === "ru.wikipedia.org" ? "Wikipedia RU" : "Wikipedia EN",
        });
      }
      if (hits.length) return hits;
    } catch {
      /* unavailable locale */
    }
  }
  return [];
};

async function collect(
  query: string,
  providers: Provider[],
  research: boolean,
  signal?: AbortSignal,
) {
  const results = await Promise.allSettled(
    providers.map((p) => p(query, research, signal)),
  );
  const hits: WebSearchHit[] = [],
    answered: Provider[] = [];
  results.forEach((result, index) => {
    if (result.status !== "fulfilled" || !result.value.length) return;
    hits.push(...result.value);
    answered.push(providers[index]);
  });
  return { hits, answered };
}

export async function searchWebRich(
  query: string,
  limit = 6,
  profile: "normal" | "research" = "normal",
  signal?: AbortSignal,
): Promise<WebSearchRichResult> {
  const raw = query.trim();
  if (!raw || signal?.aborted || !Number.isFinite(limit) || limit < 1)
    return { hits: [] };
  const providers = [
    searchDuckDuckGoInstant,
    searchDuckDuckGoHtml,
    searchBingRss,
    searchWikipedia,
  ];
  if (profile === "research") {
    const parsed = parseResearchQuery(raw),
      focused = focusedResearchQuery(raw);
    if (parsed.invalidSite || !parsed.text || !focused)
      return { hits: [], discardedCount: 0 };
    const round = await collect(
      focused,
      [...providers, searchGoogleNewsRss],
      true,
      signal,
    );
    return signal?.aborted
      ? { hits: [] }
      : selectResearchHits(raw, round.hits, limit);
  }

  const plan = normalizeWebQuery(raw);
  if (!plan.query) return { hits: [], discardedCount: 0 };
  if (plan.isNews) providers.push(searchGoogleNewsRss);
  const deadline = Date.now() + NORMAL_BUDGET_MS;
  const budget = providerSignal(signal, NORMAL_BUDGET_MS);
  const first = await collect(plan.query, providers, false, budget);
  if (signal?.aborted) return { hits: [] };
  const selected = selectNormalSearchHits(plan.query, first.hits, limit);
  const alternative = plan.variants.find((term) => term && term !== plan.query);
  if (
    selected.hits.length ||
    !alternative ||
    !first.answered.length ||
    budget.aborted ||
    deadline - Date.now() < 700
  )
    return selected;

  // One intent-preserving retry ONLY after an off-topic result. A provider
  // that returned no candidates, failed, or blocked us is not retried.
  const second = await collect(alternative, first.answered, false, budget);
  if (signal?.aborted) return { hits: [] };
  return selectNormalSearchHits(
    plan.query,
    [...first.hits, ...second.hits],
    limit,
  );
}

export async function searchWebLive(
  query: string,
  limit = 6,
): Promise<WebSearchHit[]> {
  return (await searchWebRich(query, limit)).hits;
}
