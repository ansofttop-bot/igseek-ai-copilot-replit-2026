import test from "node:test";
import assert from "node:assert/strict";
import { searchWebRich } from "../src/lib/web-search";

const response = (xml: string) =>
  new Response("<rss><channel>" + xml + "</channel></rss>");
const item = (title: string, url: string, desc: string) =>
  "<item><title>" +
  title +
  "</title><link>" +
  url +
  "</link><description>" +
  desc +
  "</description></item>";
const ignored = () => new Response(null, { status: 503 });
const mos = {
  url: "https://city.example.org/about/Moscow",
  title: "Город Москва: история столицы",
  snippet:
    "Москва — столица России. История города Москвы, культура, районы и география.",
};

test("ordinary search ranks across all providers and never fetches a candidate page to overwrite its snippet", async (t) => {
  const calls: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    calls.push(url);
    if (url.hostname === "api.duckduckgo.com")
      return Response.json({
        Answer: "Москва!",
        AbstractText: "Карты Японии",
        AbstractURL: "https://japan.example.org/maps",
      }); // No Heading: must not synthesize query as its title.
    if (url.hostname === "www.bing.com") {
      const wrong = Array.from({ length: 8 }, (_, i) =>
        item(
          "Карты Японии " + i,
          "https://maps.example.org/japan/" + i,
          "Токио и районы Осаки.",
        ),
      );
      return response(
        [...wrong, item(mos.title, mos.url, mos.snippet)].join(""),
      );
    }
    return ignored();
  });
  const result = await searchWebRich(
    "Найди информацию о городе Москва на просторах интернета",
    1,
  );
  assert.deepEqual(
    result.hits.map((h) => h.url),
    [mos.url],
  );
  assert.equal(result.hits[0].snippet, mos.snippet);
  assert.ok(
    calls.every((u) =>
      [
        "api.duckduckgo.com",
        "html.duckduckgo.com",
        "www.bing.com",
        "ru.wikipedia.org",
      ].includes(u.hostname),
    ),
  );
  assert.ok(
    calls.every((u) =>
      /Москва/iu.test(
        u.searchParams.get("q") || u.searchParams.get("srsearch") || "",
      ),
    ),
  );
});

test("wrong entity is not presented as evidence and search-page answers are not sources", async (t) => {
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const u = new URL(input);
    if (u.hostname === "www.bing.com")
      return response(
        item(
          "Менеджер Нурмагомедова",
          "https://sports.example.org/manager",
          "Менеджер спортсмена дал интервью о поединке.",
        ) +
          item(
            "Менеджер Wildberries",
            "https://shop.example.org/role",
            "Вакансии менеджеров маркетплейса.",
          ),
      );
    if (u.hostname === "api.duckduckgo.com")
      return Response.json({
        Answer: "Менеджер Telegram без указанного источника.",
      });
    return ignored();
  });
  const result = await searchWebRich(
    "Найди в интернете информацию о менеджере телеграмм",
  );
  assert.deepEqual(result.hits, []);
  assert.ok((result.discardedCount || 0) >= 2);
});

test("RSS fields stay inside each item; optional source/date cannot swallow a neighboring citation", async (t) => {
  const calls: URL[] = [];
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const u = new URL(input);
    calls.push(u);
    if (!["news.google.com", "www.bing.com"].includes(u.hostname))
      return ignored();
    const prefix = u.hostname === "news.google.com" ? "news" : "web";
    return response(
      "<item><title>Карты Японии</title><link>https://unrelated.example.org/japan</link></item>" +
        "<item><title>Город Москва сегодня</title><link>https://city.example.org/" +
        prefix +
        "</link>" +
        "<pubDate>Mon, 28 Dec 2026 12:00:00 GMT</pubDate><source url='https://city.example.org'>Издание</source>" +
        "<description>" +
        mos.snippet +
        "</description></item>",
    );
  });
  const result = await searchWebRich("Новости города Москва");
  assert.ok(calls.some((u) => u.hostname === "news.google.com"));
  assert.deepEqual(result.hits.map((x) => x.url).sort(), [
    "https://city.example.org/news",
    "https://city.example.org/web",
  ]);
  assert.ok(result.hits.every((hit) => hit.snippet.includes(mos.snippet)));
});

test("aborted normal search cannot emit stale results or fan out retry calls", async (t) => {
  const ac = new AbortController();
  const calls: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string, init: RequestInit) => {
      calls.push(input);
      const signal = init.signal!;
      if (signal.aborted) throw signal.reason;
      return new Promise<Response>((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        }),
      );
    },
  );
  const search = searchWebRich(
    "What is Telegram Business?",
    6,
    "normal",
    ac.signal,
  );
  ac.abort();
  assert.deepEqual((await search).hits, []);
  assert.ok(calls.length <= 4);
  const old = calls.length;
  assert.deepEqual(
    (await searchWebRich("Москва", 6, "normal", ac.signal)).hits,
    [],
  );
  assert.equal(calls.length, old);
});

test("single optional retry preserves every subject qualifier and skips blocked providers", async (t) => {
  const byHost = new Map<string, string[]>(),
    target = "https://docs.example.org/telegram-business-bot";
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const u = new URL(input),
      q = u.searchParams.get("q") || u.searchParams.get("srsearch") || "";
    const terms = byHost.get(u.hostname) || [];
    terms.push(q);
    byHost.set(u.hostname, terms);
    if (u.hostname === "html.duckduckgo.com")
      return new Response(
        "<form action='/anomaly.js' id='challenge-form'>Verify</form>",
      );
    if (u.hostname === "www.bing.com") {
      return terms.length === 1
        ? response(
            item(
              "Marketplace manager",
              "https://shop.example.org/role",
              "A retail job.",
            ),
          )
        : response(
            item(
              "Telegram Business Bot API",
              target,
              "Telegram Business Bot API connects Telegram Business accounts with bots.",
            ),
          );
    }
    return ignored();
  });
  const result = await searchWebRich("What is Telegram Business Bot API?");
  assert.deepEqual(
    result.hits.map((x) => x.url),
    [target],
  );
  assert.equal(byHost.get("www.bing.com")?.length, 2);
  assert.ok(
    byHost
      .get("www.bing.com")!
      .every((q) => q.includes("Telegram Business Bot API")),
  );
  assert.equal(byHost.get("html.duckduckgo.com")?.length, 1);
});

test("DDG honors its interstitial without dropping ordinary challenge-related headlines", async (t) => {
  const target = "https://docs.example.org/challenge";
  t.mock.method(globalThis, "fetch", async (input: string) => {
    if (new URL(input).hostname !== "html.duckduckgo.com") return ignored();
    return new Response(
      '<div class="result results_links"><a href="//duckduckgo.com/l/?uddg=' +
        encodeURIComponent(target) +
        '" class="result__a">Programming challenge</a><a class="result__snippet">Programming challenge problems and practice examples.</a></div>',
    );
  });
  assert.deepEqual(
    (await searchWebRich("Programming challenge")).hits.map((x) => x.url),
    [target],
  );
});
