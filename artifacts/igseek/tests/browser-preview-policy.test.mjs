// Node 24+: no browser, network, or external test dependencies.
import assert from "node:assert/strict";
import test from "node:test";
import {readBrowserPreview} from "../src/lib/browser-preview.ts";

const frame = (value) => readBrowserPreview(JSON.stringify(value));
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jkmkAAAAASUVORK5CYII=";

test("ready card displays the origin, a bounded plain title and an inline screenshot only", () => {
  const clean = frame({status:"ready",url:"https://example.com/read/lesson?student=sample#exercise",
    title:"Class\u202e " + "A".repeat(200), screenshot:png, text:"not for this card"});
  assert.equal(clean.origin, "https://example.com");
  assert.equal(clean.screenshot,png);
  assert.ok(clean.title.startsWith("Class"));
  assert.equal(clean.title.length,160);
  assert.doesNotMatch(clean.title,/\u202e/);
  assert.deepEqual(Object.keys(clean).sort(), ["origin","screenshot","status","title"]);
});

test("card refuses external images, active formats, credentialed URLs and oversized/malformed frames", () => {
  for (const screenshot of ["https://example.com/image.jpg","data:image/svg+xml;base64,QQ==",
      "data:image/jpeg;base64,QQ==","data:image/png;base64,iVBORw0KGgo("+ "A".repeat(10),
      "data:image/jpeg;base64,/9j/"+"A".repeat(410000)]) {
    assert.equal(frame({status:"ready",screenshot})?.screenshot, undefined);
  }
  for(const url of ["https://user:pass@example.com/","file:///tmp/lesson","data:text/plain,note"]) {
    assert.equal(frame({status:"ready",url}).origin,undefined);
  }
  for(const raw of ["{","null","[]",'{"status":"open"}'," ".repeat(600000)]) assert.equal(readBrowserPreview(raw),undefined);
});

test("failure, unavailable and close frames discard all prior preview material", () => {
  for (const status of ["error","unavailable","closed"]) {
    assert.deepEqual(frame({status,url:"https://example.com/",title:"previous tab",screenshot:png,detail:"internal"}), {status});
  }
});
