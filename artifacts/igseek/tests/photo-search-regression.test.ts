import { strict as assert } from "node:assert";
import { test } from "node:test";
import { handlePhotoSearch } from "../src/lib/photo-search.ts";
import { readWebImageFrame } from "../src/lib/web-image-payload.ts";
import { readAssistantStream } from "../src/lib/assistant-stream.ts";

const cdn = "https://upload.wikimedia.org/wikipedia/commons/";
const img = (id: string) => `${cdn}${id}.jpg`;
for (const mode of ["seventh candidate", "second provider"] as const) {
  test(`GET /api/photo-search reaches a verified match from the ${mode}`, async t => {
    const checked: string[] = [];
    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      const url = new URL(String(input));
      if (url.hostname === "upload.wikimedia.org") {
        checked.push(url.href);
        return url.href === img("working")
          ? new Response(null, { headers: { "content-type": "image/jpeg" } })
          : new Response(null, { status: 404 });
      }
      if (url.hostname === "en.wikipedia.org" && url.pathname === "/w/api.php") {
        const pages = Array.from({ length: mode === "seventh candidate" ? 7 : 12 }, (_, i) => ({
          title: `Aurora ${i}`, index: i, original: { source: img(mode === "seventh candidate" && i === 6 ? "working" : `missing-${i}`) },
        }));
        return Response.json({ query: { pages } });
      }
      if (mode === "second provider" && url.hostname === "commons.wikimedia.org") {
        return Response.json({ query: { pages: [{ title: "File:Aurora.jpg", imageinfo: [{ width: 800, mime: "image/jpeg", url: img("working") }] }] } });
      }
      return new Response(null, { status: 503 });
    });
    const res = await handlePhotoSearch(new Request("https://example.invalid/api/photo-search?q=aurora&limit=1"));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.deepEqual(data.photos.map((p: {url: string}) => p.url), [img("working")]);
    assert.ok(checked.includes(img("working")));
    assert.ok(checked.length <= (mode === "seventh candidate" ? 12 : 6));
  });
}

test("Assistant accepts streamed photo cards with no text and explicit empty results", async () => {
  const cards = [
    { id: "photo1", query: "Луна", images: [{ url: img("Moon"), title: "Луна" }] },
    { id: "photo2", query: "Луна", images: [], unavailable: true },
    { id: "photo3", query: "Луна", images: [] },
  ];
  const frames = cards.map(p => `event: web_image\ndata: ${JSON.stringify(p)}\n\n`).join("");
  const res = new Response(frames + "event: done\ndata: 1\n\n", { headers: {"content-type":"text/event-stream"} });
  const parsed = [];
  await readAssistantStream(res, new AbortController().signal, false, frame => {
    if (frame.event === "web_image") parsed.push(readWebImageFrame(frame.data));
  });
  assert.deepEqual(parsed, cards);
});

test("Malformed photo frames are ignored and unsafe links are not rendered", () => {
  assert.equal(readWebImageFrame("not json"), null);
  assert.equal(readWebImageFrame(JSON.stringify({ id: "bad", query: "Sky", images: [{ title: "bad", url: "data:text/plain,no" }] })), null);
  const photo = readWebImageFrame(JSON.stringify({ id: "good", query: "Sky", images: [{ title: {}, url: img("sky"), thumbnail: "http://example.invalid/bad" }] }));
  assert.deepEqual(photo?.images, [{ url: img("sky"), title: "" }]);
});
