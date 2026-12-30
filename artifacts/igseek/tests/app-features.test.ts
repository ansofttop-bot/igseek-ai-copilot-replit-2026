import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import dns from "node:dns/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildEnginePreviewHtml,
  parseEngineFileBlocks,
  transformModuleCodeForBrowserPreview,
} from "../src/lib/engine-preview";
import { buildHeuristicFlowPlan, executeFlowStep } from "../src/lib/flow-engine";
import {
  CURATED_LOCAL_MODELS,
  isAllowedDownloadUrl,
  LocalModelDownloadManager,
} from "../src/lib/local-models";
import {
  generateCodeVideoSpec,
  getVideoCapabilities,
  parseChatVideoRequest,
  renderCodeVideoStudioHtml,
} from "../src/lib/video-service";

test("Engine: parses multi-file blocks + artifacts and builds TypeScript React preview", () => {
  const raw = `Создал приложение.\n\`\`\`file: src/components/Header.tsx\nimport React from "react";\nexport function Header({ title }: { title: string }) {\n  return <header>{title}</header>;\n}\n\`\`\`\n\`\`\`file:src/App.tsx\nimport React, {\n  useState\n} from 'react';\nimport { Header } from './components/Header';\nexport default function App() {\n  const [count, setCount] = useState<number>(1);\n  return <div><Header title="Test" /><span>{count}</span></div>;\n}\n\`\`\`\n\`\`\`file:styles.css\nbody { color: #111; }\n\`\`\``;

  const parsed = parseEngineFileBlocks(raw);
  assert.deepEqual(parsed.updatedList, [
    "src/components/Header.tsx",
    "src/App.tsx",
    "styles.css",
  ]);
  assert.equal(parsed.cleanChatText, "Создал приложение.");

  const transformed = transformModuleCodeForBrowserPreview(parsed.filesMap["src/App.tsx"]);
  assert.ok(!transformed.includes("import "));
  assert.ok(!transformed.includes("export default"));

  const html = buildEnginePreviewHtml(parsed.filesMap);
  assert.ok(html.includes('data-presets="react,typescript"'));
  assert.ok(html.includes("src/components/Header.tsx"));
  assert.ok(html.includes("body { color: #111; }"));
  assert.ok(html.includes("ReactDOM.createRoot"));
});

test("Flow: goal-aware planner and real terminal + library execution", async (t) => {
  const urlPlan = buildHeuristicFlowPlan("Check https://nodejs.org status and email ops@nodejs.org", "autopilot");
  assert.ok(urlPlan.steps.some((s) => s.tool === "web_monitor"));
  assert.ok(urlPlan.steps.some((s) => s.tool === "email"));
  assert.ok(urlPlan.steps.some((s) => s.tool === "library"));

  let now = Date.now();
  const clock = t.mock.method(Date, "now", () => ++now);
  const termRes = await executeFlowStep(
    {
      id: "s1",
      title: "Echo sandbox check",
      description: "Verify terminal execution",
      tool: "terminal",
      toolParams: { command: "echo flow-smoke-ok" },
      status: "pending",
      requiresApproval: false,
    },
    { goal: "smoke test", autonomy: "autopilot" },
  );
  clock.mock.restore();
  assert.equal(termRes.error, undefined);
  assert.ok(termRes.output.includes("flow-smoke-ok"));

  const scope = `test_scope_${Date.now()}`;
  const libCreate = await executeFlowStep(
    {
      id: "s2",
      title: "Create report",
      description: "Write test markdown",
      tool: "library",
      toolParams: {
        action: "create",
        filename: "smoke_report.md",
        title: "Smoke Report",
        content: "# Smoke Report\n\nVerified real Flow library creation and persistence on disk cleanly.",
      },
      status: "pending",
      requiresApproval: false,
    },
    { goal: "smoke test", autonomy: "autopilot", userScope: scope },
  );
  assert.equal(libCreate.error, undefined);
  assert.ok(libCreate.artifact?.name === "smoke_report.md");

  const libCheck = await executeFlowStep(
    {
      id: "s3",
      title: "Verify report",
      description: "Verify disk file",
      tool: "library",
      toolParams: { action: "check", filename: "smoke_report.md" },
      status: "pending",
      requiresApproval: false,
    },
    { goal: "smoke test", autonomy: "autopilot", userScope: scope },
  );
  assert.equal(libCheck.error, undefined);
  assert.ok(libCheck.output.includes("verified on disk"));
});

test("Video: honest capabilities, intent parsing, and Code Video Studio rendering", async () => {
  const origApimira = process.env.APIMIRA_API_KEY;
  const origGemini = process.env.GEMINI_API_KEY;
  delete process.env.APIMIRA_API_KEY;
  delete process.env.GEMINI_API_KEY;

  try {
    const caps = getVideoCapabilities();
    assert.equal(caps.defaultMethod, "code-studio");
    const codeCap = caps.methods.find((c) => c.id === "code-studio");
    const apimiraCap = caps.methods.find((c) => c.id === "apimira-cloud");
    const geminiCap = caps.methods.find((c) => c.id === "gemini-omni");

    assert.equal(codeCap?.enabled, true);
    assert.equal(apimiraCap?.enabled, false);
    assert.ok(apimiraCap?.reason && apimiraCap.reason.length > 5);
    assert.equal(geminiCap?.enabled, false);

    const parsedVideo = parseChatVideoRequest({
      messages: [{ role: "user", content: "Сделай видео про локальные нейросети" }],
    });
    assert.ok(parsedVideo !== null);

    // Verify explicit code video intents
    const codeIntent1 = parseChatVideoRequest({ messages: [{ role: "user", content: "видео кодом про стартап" }] });
    const codeIntent2 = parseChatVideoRequest({ messages: [{ role: "user", content: "генерация видео кодом" }] });
    const codeIntent3 = parseChatVideoRequest({ messages: [{ role: "user", content: "кинетическое видео на 8 сек" }] });
    assert.equal(codeIntent1?.mode, "code");
    assert.equal(codeIntent2?.mode, "code");
    assert.equal(codeIntent3?.mode, "code");
    assert.equal(
      parseChatVideoRequest({ messages: [{ role: "user", content: "Сколько будет 2+2?" }] }),
      null,
    );

    const spec = await generateCodeVideoSpec("Local AI launch trailer", 6);
    assert.ok(spec.scenes.length >= 3);
    const totalDur = spec.scenes.reduce((sum, s) => sum + s.duration, 0);
    assert.ok(totalDur >= 4 && totalDur <= 15);

    const encoded = Buffer.from(JSON.stringify(spec), "utf8").toString("base64url");
    const html = renderCodeVideoStudioHtml(encoded);
    assert.ok(html.includes("<canvas"));
    assert.ok(html.includes("MediaRecorder"));
    assert.ok(html.includes("codeEditor"));
    assert.ok(html.includes(spec.title));
  } finally {
    if (origApimira !== undefined) process.env.APIMIRA_API_KEY = origApimira;
    if (origGemini !== undefined) process.env.GEMINI_API_KEY = origGemini;
  }
});

test("LocalModels: streaming download, cancel/pause, HTTP Range resume, SHA-256 verification, error mapping", async (t) => {
  assert.ok(CURATED_LOCAL_MODELS.length >= 5);
  for (const m of CURATED_LOCAL_MODELS) {
    assert.ok(m.license.length > 0);
    assert.ok(m.minRamGb > 0);
    assert.ok(m.downloadUrl.startsWith("https://"));
  }
  assert.equal(isAllowedDownloadUrl("https://huggingface.co/test/model.gguf"), true);
  assert.equal(isAllowedDownloadUrl("http://evil.example.com/model.gguf"), false);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "igseek-local-dl-test-"));
  const payload = Buffer.alloc(512 * 1024, "A"); // 512 KB deterministic test weights
  for (let i = 0; i < payload.length; i += 4096) {
    payload[i] = i % 251;
  }
  const expectedHash = crypto.createHash("sha256").update(payload).digest("hex");
  let throttleFirstRequest = true;

  const server = http.createServer((req, res) => {
    if (req.url === "/forbidden.gguf") {
      res.writeHead(403);
      res.end("Gated model");
      return;
    }
    if (req.url === "/missing.gguf") {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    if (req.url === "/model.gguf") {
      const rangeHeader = req.headers.range;
      if (rangeHeader && rangeHeader.startsWith("bytes=")) {
        const start = Number(rangeHeader.replace("bytes=", "").split("-")[0] || 0);
        const end = payload.length - 1;
        res.writeHead(206, {
          "content-length": String(payload.length - start),
          "content-range": `bytes ${start}-${end}/${payload.length}`,
        });
        res.end(payload.subarray(start));
        return;
      }

      res.writeHead(200, {
        "content-length": String(payload.length),
        "accept-ranges": "bytes",
      });

      if (throttleFirstRequest) {
        throttleFirstRequest = false;
        // Send first 128 KB immediately, then delay the rest so test can cancel cleanly
        res.write(payload.subarray(0, 128 * 1024));
        const timer = setTimeout(() => {
          if (!res.destroyed) res.end(payload.subarray(128 * 1024));
        }, 1200);
        res.on("close", () => clearTimeout(timer));
        return;
      }

      res.end(payload);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address() as { port: number };
  const localFixtureUrl = `http://127.0.0.1:${addr.port}`;
  const baseUrl = "https://huggingface.co";
  // Exercise the real URL policy and downloader without external network access.
  // Only test-local DNS and transport are mocked; production SSRF checks are unchanged.
  const realFetch = globalThis.fetch;
  t.mock.method(dns, "lookup", async (hostname: string) => {
    assert.equal(hostname, "huggingface.co");
    return [{ address: "93.184.216.34", family: 4 }];
  });
  const fixtureTransport = async (input: string, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.origin, baseUrl);
    return realFetch(`${localFixtureUrl}${url.pathname}`, init);
  };

  try {
    const manager = new LocalModelDownloadManager(tmpRoot,fixtureTransport);
    await assert.rejects(() => manager.startOrResumeDownload({modelId:'blocked',source:'huggingface',repoId:'test/blocked',filename:'blocked.gguf',downloadUrl:`${localFixtureUrl}/model.gguf`,license:'MIT'}), /Недопустимый URL/);

    // 1. Start and cancel mid-stream to verify .part preservation
    const job1 = await manager.startOrResumeDownload({
      modelId: "test-gguf-1",
      source: "huggingface",
      repoId: "test/model",
      filename: "test-model.gguf",
      downloadUrl: `${baseUrl}/model.gguf`,
      license: "Apache-2.0",
      expectedSha256: expectedHash,
    });

    await new Promise((r) => setTimeout(r, 150));
    const cancelled = await manager.cancelDownload(job1.id, false);
    assert.ok(cancelled);
    await new Promise((r) => setTimeout(r, 100));
    const afterCancel = manager.getJob(job1.id);
    assert.ok(afterCancel?.status === "paused" || afterCancel?.status === "cancelled");
    assert.ok((afterCancel?.bytesDownloaded ?? 0) > 0);
    assert.ok(fs.existsSync(afterCancel!.partPath));

    // 2. Resume download via HTTP 206 Range and verify SHA-256 completion
    const resumedJob = await manager.startOrResumeDownload({
      modelId: "test-gguf-1",
      source: "huggingface",
      repoId: "test/model",
      filename: "test-model.gguf",
      downloadUrl: `${baseUrl}/model.gguf`,
      license: "Apache-2.0",
      expectedSha256: expectedHash,
    });

    for (let i = 0; i < 40; i++) {
      const cur = manager.getJob(resumedJob.id);
      if (cur?.status === "completed" || cur?.status === "error") break;
      await new Promise((r) => setTimeout(r, 50));
    }

    const doneJob = manager.getJob(resumedJob.id);
    assert.equal(doneJob?.status, "completed");
    assert.equal(doneJob?.bytesDownloaded, payload.length);
    assert.equal(doneJob?.integrityStatus, "verified");
    assert.equal(doneJob?.actualSha256, expectedHash);
    assert.ok(fs.existsSync(doneJob!.filePath));

    // 3. Corrupted checksum detection
    const badJob = await manager.startOrResumeDownload({
      modelId: "test-gguf-bad",
      source: "huggingface",
      repoId: "test/bad",
      filename: "bad-model.gguf",
      downloadUrl: `${baseUrl}/model.gguf`,
      license: "MIT",
      expectedSha256: "0".repeat(64),
    });
    for (let i = 0; i < 40; i++) {
      const cur = manager.getJob(badJob.id);
      if (cur?.status === "completed" || cur?.status === "error") break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const failedBad = manager.getJob(badJob.id);
    assert.equal(failedBad?.status, "error");
    assert.equal(failedBad?.integrityStatus, "mismatch");
    assert.equal(failedBad?.errorCode, "CHECKSUM_MISMATCH");

    // 4. HTTP 403 error reporting
    const gatedJob = await manager.startOrResumeDownload({
      modelId: "test-gguf-403",
      source: "huggingface",
      repoId: "test/gated",
      filename: "gated-model.gguf",
      downloadUrl: `${baseUrl}/forbidden.gguf`,
      license: "Llama-3",
    });
    for (let i = 0; i < 30; i++) {
      const cur = manager.getJob(gatedJob.id);
      if (cur?.status === "error") break;
      await new Promise((r) => setTimeout(r, 40));
    }
    const gatedDone = manager.getJob(gatedJob.id);
    assert.equal(gatedDone?.status, "error");
    assert.equal(gatedDone?.errorCode, "HTTP_403");
    assert.ok((gatedDone?.error || "").includes("403"));
  } finally {
    server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("Memory receipts: failed backup never becomes a local success, Firestore can still acknowledge", async (t) => {
  const keys = ["DATA_DIR", "SUPABASE_DB_URL", "SUPABASE_POSTGRES_URL", "POSTGRES_URL",
    "POSTGRES_PRISMA_URL", "POSTGRES_URL_NON_POOLING", "DATABASE_URL", "PG_CONNECTION_STRING",
    "PGHOST", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY", "VERCEL"];
  const original = keys.map((key) => [key, process.env[key]] as const);
  t.after(() => {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  for (const key of keys) delete process.env[key];
  process.env.VERCEL = "1";
  const { createMemory, listAllMemories, updateMemory } = await import("../src/lib/memory-server");
  const { listSyncedDocsWithStatus } = await import("../src/lib/sync-server");
  const { handleSyncRequest } = await import("../src/routes/api/sync");
  const actor = crypto.randomUUID();
  const token = "fixture.test.token";
  const local = () => listAllMemories(null, actor);
  let status = 503;
  t.mock.method(globalThis, "fetch", async () => Response.json({
    name: "memories/primary", fields: { user_id: { stringValue: actor }, content: { stringValue: "confirmed" } },
  }, { status }));
  const unauthorized = await handleSyncRequest(new Request("https://test.invalid/api/sync"));
  assert.equal(unauthorized.status, 401);
  await assert.rejects(createMemory(actor, token, { content: "failed" }), /unavailable/);
  assert.deepEqual(await local(), []);
  assert.deepEqual(await listSyncedDocsWithStatus(actor, "memories"), { docs: [], durable: false });
  status = 403;
  await assert.rejects(createMemory(actor, token, { content: "forbidden" }), { status: 403 });
  status = 200;
  await createMemory(actor, token, { content: "confirmed" });
  assert.equal((await local())[0]?.content, "confirmed");
  status = 503;
  await assert.rejects(updateMemory(actor, token, "primary", { content: "failed edit" }), /unavailable/);
  assert.equal((await local())[0]?.content, "confirmed");
});

test("Chat tools: fragmented names, final snapshots, mixed text and calls, interrupted calls", async (t) => {
  const { handleChatPost } = await import("../src/routes/api/chat");
  const { SseDecoder } = await import("../src/lib/sse-decoder");
  const originalKey = process.env.AIKEYS_API_KEY;
  process.env.AIKEYS_API_KEY = "local-chat-fixture";
  t.after(() => {
    if (originalKey === undefined) delete process.env.AIKEYS_API_KEY;
    else process.env.AIKEYS_API_KEY = originalKey;
  });
  const args = JSON.stringify({ title: "notes.md", language: "markdown", content: "# Notes" });
  const full = { id: "call_1", type: "function", function: { name: "create_artifact", arguments: args } };
  const responses: Response[] = [];
  const requests: any[] = [];
  t.mock.method(globalThis, "fetch", async (_input: unknown, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return responses.shift() ?? Response.json({ choices: [{ message: { content: "Done" }, finish_reason: "stop" }] });
  });
  const turn = async (result: Response, prompt = "Создай файл notes.md") => {
    requests.length = 0;
    responses.push(result);
    const response = await handleChatPost(new Request("https://test.invalid/api/chat", {
      method: "POST",
      body: JSON.stringify({ messages: [{ role: "user", content: prompt }] }),
    }));
    assert.equal(response.status, 200);
    return new SseDecoder().push(new Uint8Array(await response.arrayBuffer()), true);
  };
  const stream = (choices: unknown[]) => new Response(
    choices.map((choice) => "data: " + JSON.stringify({ choices: [choice] }) + "\r\n\r\n").join("") + "data: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );
  const split = [
    { delta: { tool_calls: [{ index: 0, id: full.id, function: { name: "create_", arguments: args.slice(0, 9) } }] } },
    { delta: { tool_calls: [{ index: 0, function: { name: "artifact", arguments: args.slice(9) } }] }, finish_reason: "tool_calls" },
  ];
  const json = (finish_reason: string) => Response.json({
    choices: [{ message: { content: "Notes", tool_calls: [full] }, finish_reason }],
  });
  for (const result of [stream(split), stream([...split, { message: { tool_calls: [full] } }]), json("stop")]) {
    const events = await turn(result);
    assert.equal(events.filter((event) => event.event === "artifact").length, 1);
    assert.deepEqual(events.filter((frame) => frame.event === "tool_activity").map((frame) => JSON.parse(frame.data)), [
      { id: 1, tool: "create_artifact", state: "running" },
      { id: 1, tool: "create_artifact", state: "complete" },
    ]);
    assert.ok(events.findIndex((e) => e.event === "tool_activity") < events.findIndex((e) => e.event === "artifact"));
    assert.equal(events.at(-1)?.event, "done");
    assert.equal(requests.length, 2);
    const messages = requests[1].messages;
    assert.deepEqual(messages.at(-2).tool_calls, [full]);
    assert.equal(messages.at(-1).tool_call_id, full.id);
    assert.equal(JSON.parse(messages.at(-1).content).ok, true);
  }
  for (const reason of ["length", "content_filter"]) {
    assert.equal((await turn(json(reason))).some((event) => event.event === "artifact"), false);
    assert.equal(requests.length, 1);
  }
  assert.equal((await turn(json("stop"), "Привет")).some((event) => event.event === "artifact"), false);
  assert.equal(JSON.parse(requests[1].messages.at(-1).content).ok, false);
  const missing = { ...full, function: { name: "manage_memory", arguments: '{"action":"create","content":"private fixture"}' } };
  const denied = await turn(Response.json({
    choices: [{ message: { tool_calls: [missing] }, finish_reason: "tool_calls" }],
  }), "Запомни мой любимый цвет");
  assert.deepEqual(denied.filter((frame) => frame.event === "tool_activity").map((frame) => JSON.parse(frame.data)), [
    { id: 1, tool: "manage_memory", state: "running" },
    { id: 1, tool: "manage_memory", state: "failed" },
  ]);
  assert.ok(!requests[1].tools?.some((tool: any) => tool.function.name === "manage_memory"));
});

test("Image tools: local limits, atomic REST reservations and replay-safe refunds", async t => {
  const { reserveImageSlot, refundImageSlot } = await import("../src/lib/image-quota-store");
  const saved = process.env;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"igseek-image-quota-"));
  process.env={NODE_ENV:"test",DATA_DIR:dir};
  t.after(()=>{process.env=saved;fs.rmSync(dir,{recursive:true,force:true});});
  const actor = "test:" + crypto.randomUUID();
  // A local dev instance retains a rolling, replay-safe counter.
  const local = await Promise.all(Array.from({ length: 6 }, () => reserveImageSlot(actor, "free")));
  assert.equal(local.filter((slot) => slot.allowed).length, 5);
  await refundImageSlot(actor, "free", local[0].id!);
  await refundImageSlot(actor, "free", local[0].id!);
  assert.equal((await reserveImageSlot(actor, "free")).allowed, true);
  assert.equal((await reserveImageSlot(actor, "free")).allowed, false);
  process.env.KV_REST_API_URL = "https://kv.example.invalid";
  process.env.KV_REST_API_TOKEN = "test";
  const values = new Map<string,string>();
  let unavailable = true;
  t.mock.method(globalThis, "fetch", async (_input: unknown, init: RequestInit) => {
    if (unavailable) return new Response(null, { status: 503 });
    const cmd = JSON.parse(String(init.body));
    if (cmd[0] === "GET") return Response.json({result:values.get(cmd[1]) ?? null});
    assert.equal(cmd[0], "EVAL");
    const [, , ,key,previous,next] = cmd;
    if ((values.get(key) ?? "") !== previous) return Response.json({result:0});
    values.set(key,next);
    return Response.json({result:1});
  });
  // Once a store is configured, a failure must never silently switch to a local counter.
  await assert.rejects(() => reserveImageSlot(actor, "free"), /лимит/);
  unavailable = false;
  const slots = await Promise.all(Array.from({length:10},()=>reserveImageSlot(actor,"free")));
  const accepted = slots.filter(slot=>slot.allowed);
  assert.equal(accepted.length,5);
  for (let i=0;i<2;i++) await refundImageSlot(actor,"free",accepted[0].id!);
  assert.equal((await reserveImageSlot(actor,"free")).allowed,true);
  assert.equal((await reserveImageSlot(actor,"free")).allowed,false);
  assert.equal((await reserveImageSlot("other","free")).used,1);
});

test("Image quota uses one complete Redis provider pair even with partial KV settings", async t => {
  const { reserveImageSlot } = await import("../src/lib/image-quota-store");
  const saved = process.env;
  process.env = {
    VERCEL: "1",
    KV_REST_API_URL: "https://partial.invalid",
    UPSTASH_REDIS_REST_URL: "https://complete.invalid",
    UPSTASH_REDIS_REST_TOKEN: "test-only",
  };
  t.after(() => { process.env = saved; });
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: unknown, init: RequestInit) => {
    calls.push(String(input));
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer test-only");
    const [cmd] = JSON.parse(String(init.body));
    return Response.json({ result: cmd === "GET" ? null : 1 });
  });
  assert.equal((await reserveImageSlot("actor", "free")).allowed, true);
  assert.deepEqual(calls, ["https://complete.invalid", "https://complete.invalid"]);
});

test("Local image quota enforces both two-hour rolling windows; production fails closed without durable quota", async t => {
  const { reserveImageSlot, completeImageSlot, refundImageSlot } = await import("../src/lib/image-quota-store");
  const saved = process.env;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"igseek-image-quota-"));
  process.env={NODE_ENV:"test",DATA_DIR:dir};
  t.after(()=>{process.env=saved;fs.rmSync(dir,{recursive:true,force:true});});
  const actor = crypto.randomUUID();
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  for (const [tier, limit, windowMs] of [["free", 5, 7200000], ["pro", 5, 7200000]] as const) {
    for (let i = 1; i <= limit; i++) {
      const slot = await reserveImageSlot(actor, tier);
      assert.ok(slot.allowed && slot.id);
      assert.equal(slot.used, i);
      assert.equal(slot.resetAt, i === limit ? now + windowMs : 0);
      completeImageSlot(slot.id);
      await refundImageSlot(actor, tier, slot.id);
    }
    now += windowMs - 1;
    assert.equal((await reserveImageSlot(actor, tier)).allowed, false);
    now++;
    const next = await reserveImageSlot(actor, tier);
    assert.ok(next.allowed);
    assert.equal(next.used, 1);
    completeImageSlot(next.id);
  }
  process.env.VERCEL="1";
  await assert.rejects(()=>reserveImageSlot(actor,"free"),/лимит/);
  await assert.rejects(()=>reserveImageSlot(actor,"pro"),/лимит/);
});

test("Russian direct image requests do not depend on chat model tool calls", async t => {
  const { handleChatPost } = await import("../src/routes/api/chat");
  const saved = process.env;
  process.env = { VERCEL:"1", SUPABASE_URL:"https://test.invalid", SUPABASE_SECRET_KEY:"fixture",
    POLLINATIONS_API_KEY:"unused-pollinations-test-secret" };
  t.after(()=>{process.env=saved;});
  let state: unknown = null;
  let providerCalls = 0;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  let imageBody = png;
  const externalRequests: string[] = [];
  const queries: string[] = [];
  t.mock.method(globalThis,"fetch",async (input: unknown,init:RequestInit) => {
    const url = new URL(String(input));
    if(url.pathname.includes("igseek_image_quota_cas")){
      const {p_next,p_previous} = JSON.parse(String(init.body));
      if (!p_next) return Response.json(state);
      assert.deepEqual(p_previous,state);
      state = p_next;
      return Response.json(true);
    }
    externalRequests.push(JSON.stringify([url.href, [...new Headers(init?.headers)], init?.body]));
    if(url.hostname==="image.pollinations.ai"){
      assert.equal(new Headers(init.headers).has("authorization"),false);assert.equal(init.redirect,"error");
      assert.ok(url.pathname.startsWith("/prompt/"));
      assert.equal(url.searchParams.get("width"),"768");assert.equal(url.searchParams.get("height"),"768");providerCalls++;
      return new Response(new Uint8Array(imageBody),{headers:{"x-model-used":"sana","x-cache":"MISS"}});
    }
    queries.push(url.searchParams.get("gsrsearch") || url.searchParams.get("q") || "");
    return Response.json({});
  });
  const ask = async (content:string) => (await handleChatPost(new Request("https://test.invalid/api/chat",{
    method:"POST",body:JSON.stringify({messages:[{role:"user",content}]})
  }))).text();
  const photos=await ask("Покажи фото осла");
  assert.match(photos,/event: web_image/);
  assert.match(photos,/event: done/);
  assert.ok(queries.includes("осел"));
  assert.equal(providerCalls,0);
  const generated=await ask("Сгенерируй фото осла");
  assert.match(generated,/event: image\n/);
  assert.match(generated,/event: photo_usage/);
  assert.equal(providerCalls,1);
  assert.ok(generated.includes(png.toString("base64")));
  assert.equal((state as {slots:unknown[]}).slots.length, 1);
  imageBody = Buffer.from("html, not image");
  const rejected=await ask("Сгенерируй фото кота");
  assert.match(rejected,/event: image_error/);
  assert.doesNotMatch(rejected,/event: image\n/);
  assert.equal((state as {slots:unknown[]}).slots.length,1);
  for (const partial of [png.subarray(0, 8), png.subarray(0, -12)]) {
    imageBody = partial;
    const broken = await ask("Сгенерируй фото дома");
    assert.match(broken, /event: image_error/);
    assert.doesNotMatch(broken, /event: (?:image|photo_usage)\n/);
    assert.equal((state as {slots:unknown[]}).slots.length, 1);
  }
  assert.equal(providerCalls, 4);
  assert.doesNotMatch(externalRequests.join(" "), /unused-pollinations-test-secret|gen\.pollinations\.ai|\.hf\.space/);
});

test("AIKeys routes every standard mode and Ultra council member to the current catalog", async () => {
  const { getKeyVault24FallbackChain, isValidUltraModelId, ULTRA_COUNCIL_MODELS } = await import("../src/lib/deepseek-models");
  for (const mode of ["instinct", "chat", "f1"] as const) {
    for (const reasoning of [true, false]) {
      assert.deepEqual(getKeyVault24FallbackChain(mode, reasoning), ["deepseek-v4.1-flash"]);
    }
  }
  assert.deepEqual([...ULTRA_COUNCIL_MODELS].sort(), ["deepseek-v4-pro", "glm-5.4", "qwen4-max"]);
  assert.ok(ULTRA_COUNCIL_MODELS.every(isValidUltraModelId));
  assert.equal(isValidUltraModelId("gpt-6.3-astra"), false);
});

test("AIKeys ignores legacy credentials and uses the matching server URL", async t => {
  const { getAiKeysApiKey, getAiKeysBaseUrl, AIKEYS_DEFAULT_BASE_URL } = await import("../src/lib/deepseek-models");
  const saved = process.env;
  t.after(() => { process.env = saved; });
  process.env = { KEYVAULT24_API_KEY: "fixture", KEYVAULT24_BASE_URL: "https://legacy.invalid/v1/" };
  assert.equal(getAiKeysApiKey(), "");
  assert.equal(getAiKeysBaseUrl(), "https://api.aikeysforyou.com/v1");
  process.env.AIKEYS_API_KEY = " Bearer fixture-primary ";
  assert.equal(getAiKeysApiKey(), "fixture-primary");
  assert.equal(getAiKeysBaseUrl(), AIKEYS_DEFAULT_BASE_URL);
  process.env.AIKEYS_BASE_URL = " https://primary.invalid/v1/ ";
  assert.equal(getAiKeysBaseUrl(), "https://primary.invalid/v1");
});

test("Russian photo search returns the verified Wikipedia image when other sources fail", async t => {
  const { searchWebImages } = await import("../src/lib/photo-search");
  const original = "https://upload.wikimedia.org/example/Donkey.jpg";
  const thumbnail = "https://upload.wikimedia.org/example/Donkey-960.jpg";
  t.mock.method(globalThis, "fetch", async (input: unknown) => {
    const url = new URL(String(input));
    if (url.hostname !== "ru.wikipedia.org") return new Response(null, {status:503});
    return Response.json({query:{pages:{
      1: {title:"Серый волк", original:{source:"https://upload.wikimedia.org/example/Wolf.jpg"}},
      2: {title:"Домашний осёл", thumbnail:{source:thumbnail}, original:{source:original}},
    }}});
  });
  const checked: string[] = [];
  t.mock.method(dns, "lookup", async () => [{address:"93.184.216.34", family:4}]);
  t.mock.method(https, "request", (url:URL, _opts:unknown, respond:(response:Readable)=>void) => ({
    setTimeout() {},
    on() {},
    end() {
      checked.push(url.href);
      respond(Object.assign(Readable.from([]), {
        statusCode: url.href === thumbnail ? 404 : 200,
        headers: {"content-type": "image/jpeg"},
      }));
    },
  }));
  const photos = await searchWebImages("осла");
  assert.deepEqual(checked,[thumbnail, original]);
  assert.deepEqual(photos, [{title:"Домашний осёл", url:original, thumbnail:original, source:"ru.wikipedia.org"}]);
});

test("signed short-term Pro keys round trip every duration from one to seven days", async (t) => {
  const { generateSignedLicenseKey, verifySignedLicenseKey, isValidLicenseKeyFormat } = await import("../src/lib/license-keys");
  const previous = process.env.LICENSE_KEY_SIGNING_SECRET;
  process.env.LICENSE_KEY_SIGNING_SECRET = crypto.randomBytes(32).toString("hex");
  t.after(() => {
    if (previous === undefined) delete process.env.LICENSE_KEY_SIGNING_SECRET;
    else process.env.LICENSE_KEY_SIGNING_SECRET = previous;
  });
  for (const days of [1, 2, 3, 4, 5, 6, 7, 30]) {
    const key = generateSignedLicenseKey(days);
    assert.ok(isValidLicenseKeyFormat(key));
    assert.deepEqual(verifySignedLicenseKey(key), { valid: true, durationDays: days });
  }
});

import "./sync-client.test";

test("GitHub OAuth only reports success after both exchange and identity are confirmed", async t => {
  const { handleGitHubAuth } = await import("../src/routes/api/auth-github");
  const original = { ...process.env };
  t.after(() => {
    for (const key of ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"]) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });
  const base = "https://example.invalid/api/auth/github/";
  process.env.GITHUB_CLIENT_ID = "fixture";
  delete process.env.GITHUB_CLIENT_SECRET;
  assert.equal((await (await handleGitHubAuth(new Request(base+"url"))).json()).hasClientId, false);
  for (const endpoint of ["status","url"]) {
    const response = await handleGitHubAuth(new Request(base+endpoint));
    assert.deepEqual(await response.json(), {hasClientId:false});
    assert.equal(response.headers.has("set-cookie"), false);
  }
  process.env.GITHUB_CLIENT_SECRET = "test";
  const status = await handleGitHubAuth(new Request(base+"status"));
  assert.deepEqual(await status.json(), {hasClientId:true});
  assert.equal(status.headers.has("set-cookie"), false);
  const auth = await handleGitHubAuth(new Request(base+"url?scopes=repo:issues,repo:read,repo"));
  assert.equal(new URL((await auth.json()).url).searchParams.get("scope"), "read:user");
  let stage = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => url.endsWith("/user")
    ? Response.json(stage === 2 ? {login:"fixture"} : {}, {status:stage === 2 ? 200 : 403})
    : Response.json(stage ? {access_token:"test-only"} : {}));
  for (stage = 0; stage <= 2; stage++) {
    const start = await handleGitHubAuth(new Request(base+"url"));
    const state = new URL((await start.json()).url).searchParams.get("state");
    const headers = {cookie:start.headers.get("set-cookie")!.split(";")[0]};
    const finish = await handleGitHubAuth(new Request(base+"callback?code=example-code&state="+state, {headers}));
    const html = await finish.text();
    assert.equal(html.includes("GITHUB_OAUTH_SUCCESS"), stage === 2);
    assert.equal(html.includes("GITHUB_OAUTH_ERROR"), stage !== 2);
    assert.equal(html.includes("example-code"), false);
    if (stage !== 2) assert.doesNotMatch(html, /test-only/);
  }
  assert.equal((await handleGitHubAuth(new Request(base+"callback?code=example-code"))).status, 400);
});
import "./workspace-client.test";
import "./github-client.test";

test("Flow distinguishes private lists, search, open issues and PRs", async t => {
  const request = t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://api.github.com");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture");
    const path = url.pathname;
    if (path === "/user") return Response.json({login:"dev"});
    if (path === "/user/repos") return Response.json([{full_name:"dev/demo"}]);
    if (path === "/search/repositories") return Response.json({items:[]});
    if (path.endsWith("/issues")) return Response.json([{number:2,title:"bug"},{number:3,title:"patch",pull_request:{}}]);
    if (path.endsWith("/pulls")) return Response.json([{number:3,title:"patch"}]);
    return Response.json(path === "/repos/dev/demo" ? {full_name:"dev/demo"} : []);
  });
  const run = (action: string, githubToken?: string) => executeFlowStep({
    id:"gh", title:"GitHub", description:"Inspect", tool:"github", status:"pending",
    toolParams:{action, repo:"dev/demo"}, requiresApproval:false,
  }, {goal:"Check dev/demo",autonomy:"autopilot",githubToken});
  assert.match((await run("list_repos")).error || "", /Connect GitHub/);
  assert.equal(request.mock.callCount(), 0);
  assert.match((await run("list_repos","fixture")).output, /Connected GitHub: @dev/);
  assert.match((await run("search","fixture")).output, /No matching/);
  const inspection = await run("inspect_repo","fixture");
  assert.match(inspection.output, /Open Issues .*\n#2: bug\n\nOpen Pull Requests .*\n#3: patch/);
  assert.equal(request.mock.callCount(), 8);
});
