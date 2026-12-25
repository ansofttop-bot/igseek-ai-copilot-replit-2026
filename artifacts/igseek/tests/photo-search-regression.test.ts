import { strict as assert } from "node:assert";
import { test } from "node:test";
import { handlePhotoSearch, searchWebImages } from "../src/lib/photo-search.ts";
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

test("an unrelated direct Wikimedia article title is not matching evidence", async t => {
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url=new URL(String(input));
    if(url.hostname==="upload.wikimedia.org") return new Response(null,{headers:{"content-type":"image/jpeg"}});
    if(url.pathname.startsWith("/api/rest_v1/page/summary/")) return Response.json({title:"Banana",type:"standard",originalimage:{source:img("banana")}});
    if(url.pathname==="/w/api.php") return Response.json({batchcomplete:""});
    return new Response(null,{status:503});
  });
  const result=await handlePhotoSearch(new Request("https://example.invalid/api/photo-search?q=Eiffel+Tower"));
  assert.equal(result.status,200);assert.deepEqual((await result.json()).photos,[]);
});

test("Bing and DuckDuckGo exclude unrelated or unlabeled media, but accept a genuine matching title", async t=>{
  const checked:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown)=>{
    const url=new URL(String(input));
    if(url.hostname==="upload.wikimedia.org"){checked.push(url.href);return new Response(null,{headers:{"content-type":"image/jpeg"}});}
    if(url.pathname.startsWith("/api/rest_v1/page/summary/")) return new Response(null,{status:404});
    if(url.pathname==="/w/api.php") return Response.json({batchcomplete:""});
    if(url.hostname==="www.bing.com"){
      return new Response([ {murl:img("banana"),t:"Banana on deck"}, {murl:img("unknown")}, {murl:img("eiffel-bing"),t:"Eiffel Tower at dusk"} ].map(entry=>'m="'+JSON.stringify(entry).replaceAll('"','&quot;')+'"').join(" "));
    }
    if(url.hostname==="duckduckgo.com") {
      return url.pathname==="/i.js"?Response.json({results:[{image:img("duck-banana"),title:"Banana"}, {image:img("eiffel-duck"),title:"Eiffel Tower in Paris"}]}):new Response('vqd="fixture"');
    }
    return new Response(null,{status:503});
  });
  const result=await handlePhotoSearch(new Request("https://example.invalid/api/photo-search?q=Eiffel+Tower&limit=4"));
  assert.equal(result.status,200);const data=await result.json();assert.deepEqual(new Set(data.photos.map((p:{url:string})=>p.url)),new Set([img("eiffel-bing"),img("eiffel-duck")]));
  assert.ok(checked.every(url=>url.includes("eiffel")));
});


test("model alternate lookup keeps explicit Wikimedia scope when clipped to a bounded subject", async t => {
  const unexpected:string[]=[];
  t.mock.method(globalThis,"fetch",async (input:unknown)=>{
    const url=new URL(String(input));
    if(["ru.wikipedia.org","en.wikipedia.org","commons.wikimedia.org"].includes(url.hostname))
      return url.pathname.includes("/summary/")?new Response(null,{status:404}):Response.json({batchcomplete:""});
    unexpected.push(url.href); return new Response(null,{status:503});
  });
  assert.deepEqual(await searchWebImages("Eiffel Tower "+ "Paris ".repeat(31) + "from Wikipedia"),[]);
  assert.deepEqual(unexpected,[]);
});

for (const [subject, exactTitle, namesake] of [
  ["Эйфелевой башни", "Эйфелева башня", "Эйфелева башня (Харьков)"],
  ["Eiffel Tower", "Eiffel Tower", "Eiffel Tower (Las Vegas)"],
  ["Apollo 8", "Apollo 8", "Apollo 11"],
]) {
  test(`scoped Wikipedia lookup prefers the actual article over a different entity: ${subject}`, async t => {
    const checked: string[] = [];
    t.mock.method(globalThis, "fetch", async (input: unknown) => {
      const url = new URL(String(input));
      if (url.hostname === "upload.wikimedia.org") {
        checked.push(url.href);
        return new Response(null, {headers: {"content-type": "image/jpeg"}});
      }
      if (url.pathname.includes("/summary/")) return new Response(null, {status: 404});
      if (url.hostname.endsWith(".wikipedia.org") && url.pathname === "/w/api.php") {
        return Response.json({query: {pages: [
          {title: namesake, index: 1, original: {source: img("different-subject")}},
          {title: exactTitle, index: 2, original: {source: img("actual-subject")}},
        ]}});
      }
      if (url.hostname === "commons.wikimedia.org") return Response.json({batchcomplete: ""});
      throw new Error("Unrequested provider");
    });
    const res = await handlePhotoSearch(new Request("https://example.invalid/api/photo-search?" + new URLSearchParams({q: subject + " from Wikipedia", limit: "4"})));
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).photos.map((p: {title:string}) => p.title), [exactTitle]);
    assert.deepEqual(checked, [img("actual-subject")], "namesake must not consume probe/latency budget");
  });
}

test("an unreachable canonical Wikipedia image is reported unavailable, not replaced with the other city's tower", async t => {
  const checked: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = new URL(String(input));
    if (url.pathname.includes("/summary/")) return new Response(null, {status: 404});
    if (url.hostname === "en.wikipedia.org") return Response.json({query: {pages:[
      {title:"Eiffel Tower", original:{source:img("missing")}},
      {title:"Eiffel Tower (Las Vegas)", original:{source:img("replica")}},
    ]}});
    if (url.hostname === "commons.wikimedia.org") return Response.json({batchcomplete:""});
    checked.push(url.href);
    return url.href === img("replica") ? new Response(null, {headers:{"content-type":"image/jpeg"}}) : new Response(null, {status:404});
  });
  const res = await handlePhotoSearch(new Request("https://example.invalid/api/photo-search?q=Eiffel+Tower+from+Wikipedia"));
  assert.equal(res.status,503);
  assert.deepEqual(checked,[img("missing")]);
});

test("explicitly asking for the replica does not silently yield the original", async t => {
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = new URL(String(input));
    if (url.pathname.includes("/summary/")) return new Response(null,{status:404});
    if (url.hostname === "en.wikipedia.org") return Response.json({query:{pages:[
      {title:"Eiffel Tower",original:{source:img("original")}},
      {title:"Eiffel Tower (Las Vegas)",original:{source:img("replica")}},
    ]}});
    if (url.hostname === "commons.wikimedia.org") return Response.json({batchcomplete:""});
    return new Response(null,{headers:{"content-type":"image/jpeg"}});
  });
  const found = await searchWebImages("Eiffel Tower Las Vegas from Wikipedia");
  assert.deepEqual(found.map(p=>p.url),[img("replica")]);
});

test("stale canonical media can use a corroborating same-subject Commons file", async t => {
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = new URL(String(input));
    if (url.pathname.includes("/summary/")) return new Response(null,{status:404});
    if (url.hostname === "en.wikipedia.org") return Response.json({query:{pages:[
      {title:"Apollo 8", original:{source:img("missing")}},
      {title:"Apollo 8 (film)", original:{source:img("film")}},
    ]}});
    if (url.hostname === "commons.wikimedia.org") return Response.json({query:{pages:[
      {title:"File:Apollo 8.jpg",imageinfo:[{mime:"image/jpeg", width:900, url:img("commons-same-subject")}]}
    ]}});
    return url.href === img("missing") ? new Response(null,{status:404}) : new Response(null,{headers:{"content-type":"image/jpeg"}});
  });
  const result = await searchWebImages("Apollo 8 on Wikipedia");
  assert.deepEqual(result.map(p=>p.url),[img("commons-same-subject")]);
});

test("Commons-only lookup preserves the source and probes only matching raster media from its own CDN", async t => {
  const requests:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown)=>{
    const u=new URL(String(input));requests.push(u.href);
    if(u.hostname==="commons.wikimedia.org"){
      assert.equal(u.searchParams.get("gsrsearch"),"eiffel tower");
      return Response.json({query:{pages:[
        {title:"File:Banana.jpg",imageinfo:[{width:900,mime:"image/jpeg",url:img("banana")}]},
        {title:"File:Eiffel Tower remote.jpg",imageinfo:[{width:900,mime:"image/jpeg",url:"https://example.invalid/eiffel.jpg"}]},
        {title:"File:Eiffel Tower Wikipedia local.jpg",imageinfo:[{width:900,mime:"image/jpeg",url:"https://upload.wikimedia.org/wikipedia/en/eiffel.jpg"}]},
        {title:"File:Eiffel Tower tiny.jpg",imageinfo:[{width:64,mime:"image/jpeg",url:img("tiny")}]},
        {title:"File:Eiffel Tower vector.svg",imageinfo:[{width:900,mime:"image/svg+xml",url:img("svg")}]},
        {title:"File:Eiffel Tower.jpg",imageinfo:[{width:900,mime:"image/jpeg",url:img("actual"),thumburl:"https://example.invalid/false.jpg"}]},
      ]}});
    }
    if(u.href===img("actual"))return new Response(null,{headers:{"content-type":"image/jpeg"}});
    throw new Error("Unrequested lookup or probe");
  });
  assert.deepEqual((await searchWebImages("Eiffel Tower from Wikimedia Commons")).map(p=>p.url),[img("actual")]);
  assert.deepEqual(requests.map(s=>new URL(s).hostname),["commons.wikimedia.org","upload.wikimedia.org"]);
});

for (const state of ["empty","unavailable","stale"] as const) test("Commons-only "+state+" never changes the source or synthesizes an image",async t=>{
  const requests:string[]=[];
  t.mock.method(globalThis,"fetch",async(input:unknown)=>{
    const url=new URL(String(input));requests.push(url.hostname);
    if(url.hostname==="commons.wikimedia.org"){
      if(state==="unavailable")return new Response(null,{status:503});
      return Response.json(state==="empty"?{batchcomplete:""}:{query:{pages:[{title:"File:Eiffel Tower.jpg",imageinfo:[{width:900,mime:"image/jpeg",url:img("stale")}]}]}});
    }
    if(url.href===img("stale"))return new Response(null,{status:404});
    throw Error("Source escape");
  });
  const result=await handlePhotoSearch(new Request("https://example.invalid/api/photo-search?"+new URLSearchParams({q:"Eiffel Tower from Wikimedia Commons"})));
  assert.equal(result.status,state==="empty"?200:503);
  if(state==="empty")assert.deepEqual((await result.json()).photos,[]);
  assert.deepEqual(requests,state==="stale"?["commons.wikimedia.org","upload.wikimedia.org"]:["commons.wikimedia.org"]);
});
