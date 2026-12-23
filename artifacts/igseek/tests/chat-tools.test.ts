import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { ToolCallStream, type ToolCall } from "../src/lib/chat-tool-calls";
import { ToolSession, serializeReceipt } from "../src/lib/chat-tool-runtime";
import { chatTools, toolsFor, type ChatTool } from "../src/lib/chat-tools";
import { toolNames } from "../src/lib/tool-activity";
import { chatVisualIntent, visualBrief } from "../src/lib/chat-visual-intent";
import { prepareImagePrompt } from "../src/lib/image-prompt";
import { generateImage, matchesPollinationsJob } from "../src/lib/openrouter-image";
import { runSubagentTask } from "../src/lib/subagent-runtime";
import { findLibraryFiles } from "../src/lib/library-server";
import { handleChatPost } from "../src/routes/api/chat";
import { mockSpace, png } from "./fixtures/image-provider.mjs";

const call = (name: string, args: unknown, id = "call_1"): ToolCall => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const completion = (content: string, calls?: ToolCall[], finish_reason = calls ? "tool_calls" : "stop") =>
  Response.json({ choices: [{ finish_reason, message: { content, tool_calls: calls } }] });
const signal = new AbortController().signal;
const host = "http://127.0.0.1:1/fixture";
function fixture(t: TestContext, fetcher: typeof fetch) {
  const saved = process.env;
  process.env = { AIKEYS_API_KEY: "test-key", AIKEYS_BASE_URL: host };
  t.after(() => {
    process.env = saved;
  });
  t.mock.method(globalThis, "fetch", fetcher);
}
const chat = async (text: string, params = {}) => {
  const res = await handleChatPost(
    new Request("https://test.invalid/api/chat", {
      method: "POST",
      body: JSON.stringify({ messages: [{ role: "user", content: text }], ...params }),
    }),
  );
  assert.equal(res.status, 200);
  const frames = await res.text();
  assert.match(frames, /event: done/);
  return frames;
};

test("the 21 callable schemas and activity names agree; parameters are valid JSON schemas", () => {
  const names = Object.keys(chatTools) as ChatTool[];
  assert.deepEqual(names.sort(), toolNames.filter((n) => n !== "council" && n !== "skill").sort());
  const tools = toolsFor(...names, false, "debian_files");
  assert.equal(tools.length, 21);
  for (const { function: fn } of tools) {
    assert.equal(fn.parameters.type, "object");
    assert.equal(fn.parameters.additionalProperties, false);
    assert.ok(fn.description && fn.parameters.properties);
    assert.ok(!("$schema" in fn.parameters));
  }
});

test("tool fragments stay in order across interleaved calls, cumulative snapshots and old gateways", () => {
  const parts = new ToolCallStream();
  parts.push({
    tool_calls: [
      { index: 1, id: "b", function: { name: "web_", arguments: '{"q' } },
      { index: 0, id: "a", function: { name: "debian_", arguments: '{"action":"' } },
    ],
  });
  parts.push({ tool_calls: [{ id: "b", function: { name: "search", arguments: '{"query":"foo"}' } }] });
  parts.push({ tool_calls: [{ index: 0, function: { name: "files", arguments: 'list"}' } }] });
  assert.deepEqual(parts.finish("stop"), [
    call("debian_files", { action: "list" }, "a"),
    call("web_search", { query: "foo" }, "b"),
  ]);
  parts.push({ tool_calls: [call("web_search", { query: "foo" }, "b")] }, true);
  assert.equal(parts.finish().length, 1);
  assert.deepEqual(parts.finish("length"), []);
  const legacy = new ToolCallStream();
  legacy.push({ function_call: { name: "web_search", arguments: { query: "fox" } } });
  assert.equal(legacy.finish("function_call")[0].function.arguments, '{"query":"fox"}');
  const conflict = new ToolCallStream();
  conflict.push({
    tool_calls: [
      { index: 0, id: "a" },
      { index: 1, id: "a" },
    ],
  });
  assert.deepEqual(conflict.finish(), []);
});

test("invalid arguments, unoffered tools, duplicates and abort never reach a handler twice", async () => {
  const controller = new AbortController();
  const session = new ToolSession(controller.signal);
  let writes = 0;
  const offered = toolsFor("debian_files");
  const handlers = {
    debian_files: () => {
      writes++;
      return { ok: true };
    },
  };
  const run = (tc: ToolCall) => session.run(tc, offered, handlers);
  const good = call("debian_files", { action: "write", content: "hello", path: "a.txt" });
  assert.equal((await session.run(good, [], handlers)).error, "tool_unavailable_for_this_turn");
  assert.ok((await run(good)).ok);
  assert.equal((await run(good)).error, "duplicate_tool_call_id");
  assert.equal(
    (await run(call("debian_files", { path: "a.txt", action: "write", content: "hello" }, "reordered"))).error,
    "already_executed",
  );
  for (const [i, args] of [
    null,
    [],
    { action: "delete" },
    { action: "move", path: "x" },
    { action: "write", path: "x" },
    { action: "invalid" },
    { action: "list", recursive: "true" },
    { action: "list", scope: "x" },
  ].entries()) {
    assert.equal((await run(call("debian_files", args, "bad" + i))).error, "invalid_tool_arguments");
  }
  controller.abort();
  await assert.rejects(run({ ...good, id: "aborted" }), /abort/i);
  assert.equal(writes, 1);
  assert.ok(JSON.parse(serializeReceipt({ ok: true, text: '"'.repeat(10000) }, 1000)).truncated);
});

test("a 422 retry retains the catalog, hides premature success and returns a receipt for each id", async (t) => {
  const requests: any[] = [];
  fixture(t, async (_input, opts) => {
    const req = JSON.parse(String(opts?.body));
    requests.push(req);
    if (requests.length === 1) return new Response(null, { status: 422 });
    if (requests.length === 2)
      return completion("Premature success", [
        call("create_artifact", { title: "a.md", language: "markdown", content: "# A" }, "a"),
        call("create_artifact", { title: "b.md", language: "markdown", content: "# B" }, "b"),
        call("manage_memory", { action: "delete", memory_id: "x" }, "x"),
      ]);
    return completion("Готово.");
  });
  const result = await chat("Создай файл a.md");
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[0].tools, requests[1].tools);
  assert.equal(requests[1].reasoning_effort, undefined);
  assert.equal(result.match(/^event: artifact$/gm)?.length, 1);
  assert.doesNotMatch(result, /Premature success/);
  const receipts = requests[2].messages.filter((m: any) => m.role === "tool");
  assert.deepEqual(
    receipts.map((m: any) => [m.tool_call_id, JSON.parse(m.content).ok]),
    [
      ["a", true],
      ["b", false],
      ["x", false],
    ],
  );
});

test("disabling tools for a compatibility retry revokes dispatch for that response", async (t) => {
  const requests: any[] = [];
  fixture(t, async (_input, opts) => {
    requests.push(JSON.parse(String(opts?.body)));
    if (requests.length <= 2) return new Response(null, { status: 400 });
    if (requests.length === 3)
      return completion("", [call("create_artifact", { title: "x", language: "text", content: "x" })]);
    return completion("No file");
  });
  assert.doesNotMatch(await chat("Создай файл a.txt"), /event: artifact/);
  assert.equal(requests[2].tools, undefined);
  assert.equal(JSON.parse(requests[3].messages.at(-1).content).error, "tool_unavailable_for_this_turn");
});

test("a broken stream cannot trigger execution or a second call through recovery", async (t) => {
  let count = 0;
  fixture(t, async () => {
    count++;
    const data = {
      choices: [
        { delta: { tool_calls: [call("create_artifact", { title: "x", language: "text", content: "x" })] } },
      ],
    };
    return new Response("data: " + JSON.stringify(data) + "\n\n", {
      headers: { "content-type": "text/event-stream" },
    });
  });
  const result = await chat("Создай файл notes.md");
  assert.equal(count, 1);
  assert.match(result, /event: stream_warning/);
  assert.doesNotMatch(result, /event: artifact/);
});

test("subagents share the browser contract and close every parallel tool id", async (t) => {
  const requests: any[] = [];
  fixture(t, async (_input, opts) => {
    requests.push(JSON.parse(String(opts?.body)));
    return requests.length === 1
      ? completion(
          "",
          Array.from({ length: 5 }, (_, i) => call("debian_browser", { action: "status" }, "job" + i)),
        )
      : completion("Checked");
  });
  const result = await runSubagentTask({
    role: "review",
    task: "Inspect browser status",
    useDebian: true,
    scope: "fixture",
    agent: "universal",
    workspace: "chat",
  });
  assert.equal(result.ok, true);
  assert.deepEqual(requests[0].tools.at(-1), toolsFor("debian_browser")[0]);
  const receipts = requests[1].messages.filter((m: any) => m.role === "tool");
  assert.equal(receipts.length, 5);
  assert.equal(JSON.parse(receipts[4].content).error, "subagent_call_limit");
});

test("image prompts preserve subject, scene, text and distinction between search, edit and creation", async (t) => {
  fixture(t, async (_input, opts) => {
    const req = JSON.parse(String(opts?.body));
    assert.match(req.messages.at(-1).content, /два осла на фоне гор/);
    return completion(JSON.stringify({ prompt: 'two donkeys in front of mountains, sign "Привет"' }));
  });
  assert.equal(await prepareImagePrompt("Сгенерируй фото осла", false, signal), "Realistic photograph of a donkey");
  assert.equal(
    await prepareImagePrompt("Создай фото два осла на фоне гор, вывеска «Привет»", false, signal),
    'Realistic photograph of two donkeys in front of mountains, sign "Привет"',
  );
  assert.equal(
    await prepareImagePrompt("Create an image of an elephant in the snow", false, signal),
    "an elephant in the snow",
  );
  assert.ok(chatVisualIntent("Найди фото осла", true, true).search);
  assert.ok(chatVisualIntent("Сделай фон белым", true, true).edit);
  assert.ok(!chatVisualIntent("Нарисуй лису и опиши её", false, false).direct);
  assert.ok(chatVisualIntent("Нарисуй лису", false, true).direct);
  assert.equal(visualBrief("Сгенерируй фото осла и отправь на test@example.com"), "Сгенерируй фото осла");
});

test("Pollinations metadata must bind the image to the exact prompt and seed", () => {
  const bytes = Buffer.concat([
    Buffer.from("ffd8ffe10000", "hex"),
    Buffer.from('Exif\0\0ASCII\0\0\0{"originalPrompt":"a donkey","seed":42,"enhance":false}\0'),
  ]);
  bytes.writeUInt16BE(bytes.length - 4, 4);
  assert.ok(matchesPollinationsJob(bytes, "a donkey", 42));
  assert.ok(!matchesPollinationsJob(bytes, "a vase of flowers", 42));
  assert.ok(!matchesPollinationsJob(bytes, "a donkey", 43));
  assert.ok(!matchesPollinationsJob(bytes.subarray(0, -2), "a donkey", 42));
});

test("a stale job and a vision mismatch never produce an image or a success event", async (t) => {
  const wrong = mockSpace(() => png, { wrongSeed: true });
  const right = mockSpace(() => png);
  let checks = 0;
  fixture(t, async (input, opts) => {
    const url = new URL(String(input));
    if (url.hostname === "image.pollinations.ai") return new Response(null, { status: 503 });
    if (url.hostname.endsWith(".hf.space"))
      return url.hostname.includes("schnell") ? wrong(url, opts) : right(url, opts);
    if (url.href === host + "/chat/completions") {
      checks++;
      return completion("MISMATCH");
    }
    throw Error("Unexpected request");
  });
  process.env.IGSEEK_IMAGE_VERIFY_MODEL = "test-vision";
  const result = await chat("Сгенерируй фото осла");
  assert.equal(checks, 1);
  assert.match(result, /event: image_error/);
  assert.match(result, /"state":"failed"/);
  assert.doesNotMatch(result, /event: (?:image|photo_usage)\n|Изображение готово/);
});

test("free edits never turn into a fresh picture or consume a generation", async (t) => {
  let requests = 0;
  fixture(t, async () => {
    requests++;
    throw Error("unexpected request");
  });
  const result = await chat("Сделай фон белым", {
    previousGeneratedImage: { dataUrl: "data:image/png;base64," + png.toString("base64") },
  });
  assert.match(result, /event: image_error/);
  assert.doesNotMatch(result, /event: (?:image|photo_usage)\n/);
  assert.equal(requests, 0);
  await assert.rejects(
    generateImage({ tier: "pro", mode: "edit", prompt: "edit", originalRequest: "edit", signal }),
    /missing_reference/,
  );
});

test("a missing library item never selects an unrelated document", () => {
  const items = [{ id: "x", name: "x.txt", type: "text", content: "hello" }] as any;
  assert.deepEqual(findLibraryFiles(items, { id: "no-such-id", filename: "x.txt" }), []);
  assert.deepEqual(findLibraryFiles(items, { query: "does-not-exist" }), []);
});

test("Firestore memory edits and deletes check the real owner before changing any copy", async (t) => {
  const { generateKeyPairSync, randomUUID, sign } = await import("node:crypto");
  const { deleteMemory, updateMemory, listAllMemories } = await import("../src/lib/memory-server");
  const actor = randomUUID();
  const project = "igseek-test";
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "RS256", kid: actor });
  const claims = encode({
    sub: actor,
    iat: now,
    exp: now + 600,
    aud: project,
    iss: "https://securetoken.google.com/" + project,
  });
  const token = [
    header,
    claims,
    sign("sha256", Buffer.from(header + "." + claims), privateKey).toString("base64url"),
  ].join(".");
  const changes: string[] = [];
  let owner = actor;
  fixture(t, async (input, init) => {
    if (new URL(String(input)).hostname === "www.googleapis.com") {
      return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: actor }] });
    }
    const method = init?.method || "GET";
    if (method !== "GET") changes.push(method);
    return Response.json({
      name: "memories/item",
      fields: { userId: { stringValue: owner }, content: { stringValue: "edited" } },
    });
  });
  process.env.FIREBASE_PROJECT_ID = project;
  assert.equal((await updateMemory(actor, token, "item", { content: "edited" })).content, "edited");
  owner = "someone-else";
  await assert.rejects(updateMemory(actor, token, "item", { content: "other" }), /Forbidden/);
  await assert.rejects(deleteMemory(token, "item"), /Forbidden/);
  assert.equal((await listAllMemories(null, actor))[0]?.content, "edited");
  owner = actor;
  await deleteMemory(token, "item");
  assert.deepEqual(changes, ["PATCH", "DELETE"]);
  assert.deepEqual(await listAllMemories(null, actor), []);
});

test("an explicit photo lookup overrides image mode and offers a second search after empty results", async (t) => {
  const requests: any[] = [];
  const hosts: string[] = [];
  fixture(t, async (input, opts) => {
    if (String(input) === host + "/chat/completions") {
      requests.push(JSON.parse(String(opts?.body)));
      return requests.length === 1
        ? completion("", [call("find_web_image", { query: "donkey" })])
        : completion("Нет подходящих фото.");
    }
    hosts.push(new URL(String(input)).hostname);
    return Response.json({ batchcomplete: "", query: { pages: {} } });
  });
  const result = await chat("Найди фото осла и опиши его", { imageMode: true });
  assert.ok(requests[0].tools.some((tool: any) => tool.function.name === "find_web_image"));
  assert.equal(requests[1].messages.at(-1).role, "tool");
  assert.equal(JSON.parse(requests[1].messages.at(-1).content).query, "donkey");
  assert.match(result, /event: web_image/);
  assert.doesNotMatch(result, /event: (?:image|photo_usage|web_search)\n/);
  assert.ok(hosts.length > 0 && hosts.every((h) => !h.includes("pollinations") && !h.endsWith("hf.space")));
});

test("a short image rate limit retries the same job once and rejects corrupted fallback pixels", async (t) => {
  const attempts: string[] = [];
  const damaged = Buffer.from(png);
  damaged[45] ^= 1;
  const corrupt = mockSpace(() => damaged);
  const good = mockSpace(() => png);
  fixture(t, async (input, opts) => {
    const url = new URL(String(input));
    if (url.hostname === "image.pollinations.ai") {
      attempts.push(url.href);
      return new Response(null, { status: 429, headers: { "retry-after": "0" } });
    }
    return url.hostname.includes("schnell") ? corrupt(url, opts) : good(url, opts);
  });
  const result = await generateImage({
    prompt: "a donkey",
    originalRequest: "photo of a donkey",
    tier: "free",
    mode: "generate",
    signal,
  });
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0], attempts[1]);
  assert.match(result.modelUsed, /merged/);
  assert.equal(result.dataUrl, "data:image/png;base64," + png.toString("base64"));
});

test("Google actions return review receipts and private requests never enter web prefetch", async (t) => {
  const requests: any[] = [];
  const other: string[] = [];
  fixture(t, async (input, opts) => {
    if (String(input) !== host + "/chat/completions") {
      other.push(String(input));
      return Response.json({});
    }
    requests.push(JSON.parse(String(opts?.body)));
    return requests.length === 1
      ? completion("", [
          call("manage_google_task", { action: "list" }, "a"),
          call("manage_gmail", { action: "send", body: "draft without address" }, "b"),
        ])
      : completion("Проверь карточку.");
  });
  const result = await chat("Найди мои задачи и письма в Gmail");
  assert.deepEqual(other, []);
  assert.match(result, /event: task_event/);
  assert.doesNotMatch(result, /event: (?:gmail_event|web_search)\n/);
  const receipts = requests[1].messages
    .filter((m: any) => m.role === "tool")
    .map((m: any) => JSON.parse(m.content));
  assert.equal(receipts[0].pendingConfirmation, true);
  assert.equal(receipts[1].ok, false);
  assert.doesNotMatch(JSON.stringify(receipts), /draft without address/);
});

test("a reminder can recover a Russian relative hour but never replays on the next turn", async (t) => {
  const requests: any[] = [];
  fixture(t, async (_input, opts) => {
    requests.push(JSON.parse(String(opts?.body)));
    return completion("Понял.");
  });
  const ask = "Напомни через час сделать перерыв";
  const result = await chat(ask);
  assert.match(result, /"delaySeconds":3600/);
  assert.equal(result.match(/event: notification_event/g)?.length, 1);
  const followup = await chat("", {
    messages: [
      { role: "user", content: ask },
      { role: "assistant", content: "OK" },
      { role: "user", content: "Привет" },
    ],
  });
  assert.doesNotMatch(followup, /event: notification_event/);
  assert.ok(!requests.at(-1).tools?.some((tool: any) => tool.function.name === "send_push_notification"));
});

test("failed mixed image tasks never print a model's invented success", async (t) => {
  let completions = 0;
  fixture(t, async (input) => {
    if (String(input) === host + "/chat/completions") {
      completions++;
      return completions === 1
        ? completion("Изображение готово", [call("generate_image", { prompt: "a donkey" })])
        : completion("Изображение готово");
    }
    return new Response(null, { status: 503 });
  });
  const result = await chat("Сгенерируй фото осла и опиши его");
  assert.equal(completions, 2);
  assert.match(result, /event: image_error/);
  assert.doesNotMatch(result, /Изображение готово|event: (?:image|photo_usage)\n/);
});

test("explicit document sources cannot resolve to a different upload or saved file", async (t) => {
  const { translateFileWithDeepSeek } = await import("../src/lib/file-translator");
  const ctx = {
    messages: [],
    lastUserMessage: "read",
    userAttachments: [{ name: "notes.txt", dataUrl: "data:text/plain;base64,aGVsbG8=" }],
    libraryItems: [],
    memories: [{ id: "saved", attachment: { name: "notes.txt", textContent: "an unrelated memory" } }] as any,
  };
  let requests = 0;
  fixture(t, async () => {
    requests++;
    return completion("Unrelated text");
  });
  for (const selector of [
    { memory_id: "missing" },
    { library_id: "missing" },
    { filename: "other.txt", source: "memory" as const },
  ]) {
    assert.equal((await translateFileWithDeepSeek(selector, ctx)).ok, false);
  }
  await assert.rejects(translateFileWithDeepSeek({ attachment_index: 2 }, ctx), /out of range/);
  await assert.rejects(translateFileWithDeepSeek({ attachment_index: 1, memory_id: "saved" }, ctx), /Conflicting/);
  assert.equal(requests, 0);
});
