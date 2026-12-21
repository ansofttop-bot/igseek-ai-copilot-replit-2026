import test from "node:test";
import assert from "node:assert/strict";
import { searchWebLive } from "../src/lib/web-search.ts";

test("Russian search asks providers for the subject and freshness, not the polite command", async t => {
  const submitted: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== "www.bing.com") return new Response(null, { status: 503 });
    submitted.push(url.searchParams.get("q") || "");
    return new Response(`<rss><channel>
      <item><title>Сегодня открыли новый музей</title><link>https://example.org/museum.pdf</link><description>Выставка живописи</description></item>
      <item><title>Высота Эйфелевой башни</title><link>https://example.org/tower.pdf</link><description>Париж</description></item>
    </channel></rss>`);
  });
  const result = await searchWebLive("Найди, пожалуйста, высоту Эйфелевой башни сегодня");
  assert.equal(submitted[0], "высоту Эйфелевой башни сегодня");
  assert.deepEqual(result.map(hit => hit.url), ["https://example.org/tower.pdf"]);
});
