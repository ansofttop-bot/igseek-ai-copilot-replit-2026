// Contract checks with an in-memory SDK. No cloud account, VM, quota or browser is used.
import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import fs from "node:fs/promises";
import {
  runVercelSandboxBrowser as run,
  managedBrowserName,
} from "../src/lib/vercel-sandbox-browser.ts";

function fixture() {
  const handles = new Map(),
    creates = [],
    cmds = [],
    payloads = [];
  const provider = {
    async get({ name, resume }) {
      assert.equal(resume, false);
      const vm = handles.get(name);
      if (!vm) throw { response: { status: 404 } };
      return vm;
    },
    async create(opts) {
      creates.push(opts);
      const files = new Map();
      const session = {
        async writeFiles(fs) {
          for (const f of fs) files.set(f.path, f.content);
        },
        async readFileToBuffer({ path }) {
          return files.get(path) ?? null;
        },
        async readFile({ path }) {
          return files.has(path) ? Readable.from([files.get(path)]) : null;
        },
        async runCommand(c) {
          cmds.push(c);
          const [worker, mode, id] = c.args;
          assert.equal(c.cmd, "node");
          assert.equal(worker, "/tmp/igseek-browser/worker.mjs");
          assert.equal(mode, "call");
          assert.match(id, /^[a-f0-9-]{36}$/);
          const input = JSON.parse(
            files.get("/tmp/igseek-browser/" + id + ".in"),
          );
          payloads.push(input);
          const downloaded = input.action === "download";
          if (downloaded) files.set("/tmp/igseek-browser/workspace/downloads/sample.csv", Buffer.from("a,b\n"));
          files.set(
            "/tmp/igseek-browser/" + id + ".out",
            Buffer.from(
              JSON.stringify({
                ok: true,
                engine: "chromium",
                action: input.action,
                active: true,
                ...(downloaded ? {savedPath:"/workspace/downloads/sample.csv", bytes:4} : {}),
              }),
            ),
          );
          return { exitCode: 0 };
        },
      };
      const vm = {
        name: opts.name,
        status: "running",
        persistent: false,
        tags: opts.tags,
        currentSession: () => session,
        async delete() {
          handles.delete(opts.name);
        },
      };
      handles.set(opts.name, vm);
      return vm;
    },
  };
  const bootstrap = async (vm) =>
    vm
      .currentSession()
      .writeFiles([
        { path: "/tmp/igseek-browser/ready", content: Buffer.from("v1") },
      ]);
  return { handles, creates, cmds, payloads, provider, bootstrap };
}
const workspace = () => {
  throw Error("Workspace should not be read");
};
const a = "1".repeat(64),
  b = "2".repeat(64);

test("explicit backend opt-in, per-owner private transport and bounded lifetime", async (t) => {
  const old = process.env.VERCEL,
    oldBackend = process.env.IGSEEK_BROWSER_BACKEND;
  process.env.VERCEL = "1";
  process.env.IGSEEK_BROWSER_BACKEND = "vercel-sandbox";
  t.after(() => {
    for (const [k, v] of [
      ["VERCEL", old],
      ["IGSEEK_BROWSER_BACKEND", oldBackend],
    ]) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  const f = fixture(),
    call = (scope, action, rest = {}) =>
      run({ scope, action, ...rest }, workspace, f.provider, f.bootstrap);
  const cold = fixture();
  const workspaceDir = await fs.mkdtemp("/tmp/igseek-download-");
  const downloadsDir = workspaceDir + "/downloads";
  t.after(() => fs.rm(workspaceDir, {recursive:true,force:true}));
  await fs.mkdir(downloadsDir);
  const direct = (url) => run({scope:a,workspaceScope:"local-account",action:"download",url},
    async scope => {
      assert.equal(scope, "local-account");
      return { workspaceDir, downloadsDir };
    }, cold.provider, cold.bootstrap);
  assert.equal((await direct("http://127.0.0.1/")).code,"browser_blocked_url");
  assert.equal(cold.creates.length,0);
  const file = await direct("https://example.com/sample.csv");
  assert.equal(file.savedPath,"/workspace/downloads/sample.csv");
  assert.equal(await fs.readFile(downloadsDir+"/sample.csv","utf8"),"a,b\n");
  const copy = await direct("https://example.com/sample.csv");
  assert.equal(copy.savedPath,"/workspace/downloads/sample-1.csv");
  assert.equal(await fs.readFile(downloadsDir+"/sample-1.csv","utf8"),"a,b\n");
  assert.equal(cold.creates.length,1);
  assert.notEqual(managedBrowserName(a), managedBrowserName(b));
  assert.equal(
    (await call("guest", "open", { url: "https://example.com" })).code,
    "browser_auth_required",
  );
  assert.equal((await call(a, "fill")).code, "browser_no_session");
  assert.equal((await call(a, "status")).active, false);
  assert.equal((await call(a, "close")).ok, true);
  assert.equal(
    (await call(a, "open", { url: "http://localhost/" })).code,
    "browser_blocked_url",
  );
  assert.equal(f.creates.length, 0);
  assert.equal(
    (await call(a, "open", { url: "https://example.com/private?q=fixture" }))
      .ok,
    true,
  );
  assert.equal(
    (
      await call(a, "fill", {
        elementIndex: 1,
        value: "private fixture content",
        workspaceScope: "local-account",
      })
    ).ok,
    true,
  );
  assert.equal(f.creates.length, 1);
  const c = f.creates[0];
  assert.equal(c.persistent, false);
  assert.equal(c.timeout, 900_000);
  assert.equal(c.resources.vcpus, 1);
  assert.deepEqual(c.ports, []);
  assert.deepEqual(c.env, {});
  for (const field of ["credentials", "mounts", "source", "token", "onResume"])
    assert.equal(c[field], undefined);
  assert.ok(c.networkPolicy.subnets.deny.includes("169.254.0.0/16"));
  assert.deepEqual(f.payloads[1], {
    action: "fill",
    elementIndex: 1,
    value: "private fixture content",
  });
  assert.doesNotMatch(
    JSON.stringify(f.cmds),
    /example\.com|private fixture content|local-account/,
  );
  const upload={name:"sample.csv",mime:"text/csv",origin:"https://forms.example",base64:Buffer.alloc(110_000,65).toString("base64")};
  assert.equal((await call(a,"manual_upload",{upload})).ok,true);
  assert.deepEqual(f.payloads.at(-1),{action:"manual_upload",upload});
  assert.equal((await call(a,"fill",{upload})).code,"invalid_browser_arguments");
  assert.doesNotMatch(JSON.stringify(f.cmds),/forms\.example|sample\.csv|QUFB/);
  assert.equal((await call(b, "extract")).code, "browser_no_session");
  assert.equal((await call(a, "close")).ok, true);
  assert.equal(f.handles.size, 0);
  assert.equal((await call(a, "extract")).code, "browser_no_session");
  assert.equal(f.creates.length, 1);
  // A failed bootstrap is deleted without retries, and an unrelated resource is untouched.
  const failed = await run(
    { scope: a, action: "open", url: "https://example.com" },
    workspace,
    f.provider,
    async () => {
      throw Error("secret");
    },
  );
  assert.equal(failed.code, "browser_unavailable");
  assert.equal(f.handles.size, 0);
  assert.doesNotMatch(JSON.stringify(failed), /secret/);
  f.handles.set(managedBrowserName(a), {
    name: managedBrowserName(a),
    persistent: true,
    tags: { adapter: "foreign" },
  });
  assert.equal((await call(a, "close")).ok, false);
  assert.equal(f.handles.size, 1);
  delete process.env.IGSEEK_BROWSER_BACKEND;
  assert.equal(
    (await call(b, "open", { url: "https://example.com" })).ok,
    false,
  );
  assert.equal(f.creates.length, 2);
});
