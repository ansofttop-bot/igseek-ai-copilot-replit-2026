// Download verification only; no external requests, browsers or provisioned VMs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fetchVerified } from "../sandbox/install-browser.mjs";

test("VM installer requires an exact SHA-512 before extracting any browser archive", async t => {
  const d = await mkdtemp(join(tmpdir(),"igseek-pin-test-"));
  t.after(() => rm(d,{recursive:true,force:true}));
  const bytes = Buffer.from("bounded browser distribution fixture");
  const url = "https://registry.npmjs.org/example/-/fixture.tgz";
  let body = bytes;
  t.mock.method(globalThis,"fetch",async (u,opts) => {
    assert.equal(u,url);
    assert.equal(opts.redirect,"error"); assert.equal(opts.credentials,"omit");
    return new Response(body);
  });
  const sha512 = createHash("sha512").update(bytes).digest("base64");
  await fetchVerified(join(d,"match"),url,sha512,bytes.length);
  assert.deepEqual(await readFile(join(d,"match")),bytes);
  body = Buffer.from([1]);
  await assert.rejects(fetchVerified(join(d,"changed"),url,sha512,bytes.length),/integrity/);
  body = Buffer.alloc(bytes.length+1);
  await assert.rejects(fetchVerified(join(d,"too-large"),url,sha512,bytes.length),/too large/);
});
