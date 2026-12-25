import test from "node:test";
import assert from "node:assert/strict";
import { ApiResponseError, readApiError, readApiJson, apiErrorMessage } from "../src/lib/api-response.ts";
import { skillRequestLine, requestedSkillId } from "../src/lib/skill-request.ts";
import { MAX_CHAT_MESSAGES, recentTurns } from "../src/lib/chat-window.ts";

test("long chats fit the API window and keep the latest request and Engine instructions", () => {
  const turns = Array.from({ length: 101 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", id: i }));
  for (const withSystem of [true, false]) {
    const sent = recentTurns(turns, withSystem);
    assert.ok(sent.length + Number(withSystem) <= MAX_CHAT_MESSAGES);
    assert.equal(sent[0].role, "user");
    assert.equal(sent.at(-1), turns.at(-1));
    assert.deepEqual(sent, turns.slice(-49));
  }
  assert.equal(turns.length, 101);
  assert.deepEqual(recentTurns(turns.slice(0, 3)), turns.slice(0, 3));
});

test("JSON responses are decoded without changing payload", async () => {
  assert.deepEqual(await readApiJson(Response.json({items:[1,2]})), {items:[1,2]});
});
test("HTTP status and retry-after are preserved; requests are not replayed", async () => {
  const err = await readApiError(Response.json({error:{message:"rate limit"}}, {status:429,headers:{"retry-after":"20"}}));
  assert.equal(err.status,429); assert.equal(err.retryAfter,"20"); assert.equal(err.message,"rate limit");
});
test("HTML errors do not display upstream markup", async () => {
  const err = await readApiError(new Response("<html>internal data</html>",{status:503,headers:{"content-type":"text/html"}}));
  assert.equal(err.message,"HTTP 503");
  await assert.rejects(readApiJson(new Response("<html>login</html>", {headers:{"content-type":"text/html"}})), ApiResponseError);
});
test("invalid JSON is surfaced as a typed response failure", async () => {
  await assert.rejects(readApiJson(new Response("{", {headers:{"content-type":"application/json"}})), ApiResponseError);
});
test("skills use a visible marker and only valid ids are recognized", () => {
  assert.equal(requestedSkillId("Help me\n"+skillRequestLine("project-map")), "project-map");
  assert.equal(requestedSkillId("[IGseek skill: ../secret]"), null);
  assert.equal(requestedSkillId("ordinary project-map text"), null);
  assert.equal(requestedSkillId("[IGseek skill: project-map] other"), null);
  assert.equal(requestedSkillId("[IGseek skill: project-map]\n\nQuestion"), "project-map");
});

test("transport messages distinguish quota, rate limits, offline and cancellation", () => {
  const t = (key: string) => key;
  assert.match(apiErrorMessage(new ApiResponseError(402, "secret"), t), /not a subscription requirement/);
  assert.match(apiErrorMessage(new ApiResponseError(429, "secret", "10"), t), /10 s/);
  assert.match(apiErrorMessage(new TypeError("fetch failed"), t), /connection/);
  assert.equal(apiErrorMessage(new DOMException("cancelled", "AbortError"), t), "");
  assert.doesNotMatch(apiErrorMessage(new ApiResponseError(500, "secret"), t), /secret/);
});


// Synthetic examples only: no issued or redeemable plaintext keys in tests.
test("license normalization supports legacy and long formats", async () => {
  const { normalizeLicenseKey, isValidLicenseKeyFormat } = await import("../src/lib/license-key-format.ts");
  const legacy = "IGSK-ABCD-EFGH-JKLM";
  const long = "IGSK-D1ABCD-EFGH-JKLM-NPQR-STUV";
  for (const [input, expected] of [
    ["  «igsk—abcd—efgh—jklm»  ", legacy],
    ["IGSKABCDЕFGHJKLM", legacy],
    ["IGSK D1ABCD EFGH JKLM NPQR STUV", long],
    ["igskd1abcdefghjklmnpqrstuv", long],
    ["IGSK-D1ABCD-EFGH-JKLM-NPQR-STUV\u200b", long],
  ]) {
    assert.equal(normalizeLicenseKey(input), expected);
    assert.equal(isValidLicenseKeyFormat(expected), true);
  }
  for (const input of ["", "IGSK-ABCD", "IGSK-ABCD-EFGH-JKLO", long.slice(0, 24), legacy + "-ABCD"]) {
    assert.equal(isValidLicenseKeyFormat(normalizeLicenseKey(input)), false);
  }
});

test("Cloud retries honor the server pause, stay with their owner and never replay a deleted edit", async (t) => {
  const { createSyncOutbox } = await import("../src/lib/sync-outbox.ts");
  let owner = "a";
  let value = JSON.stringify({
    "projects/p1": { collection: "projects", docId: "p1", data: { user_id: "a" }, at: 1 },
    "chats/c0": { collection: "chats", docId: "c0", data: { title: "unknown owner" }, at: 2 },
  });
  const queued = createSyncOutbox({
    storage: () => ({ getItem: () => value, setItem: (_key, next) => { value = next; } }),
    owner: () => owner, token: async () => owner, retry: () => {},
  });
  let now = 100_000;
  t.mock.method(Date, "now", () => now);
  const sent: any[] = [];
  t.mock.method(globalThis, "fetch", async (_input: unknown, init?: RequestInit) => {
    sent.push({ token: new Headers(init?.headers).get("authorization"), ...JSON.parse(String(init?.body)) });
    return sent.length === 1
      ? Response.json({}, { status: 503, headers: { "Retry-After": "300" } })
      : Response.json({ ok: true });
  });
  const save = (docId: string) => queued.enqueue({ action: "upsert", collection: "chats", docId, data: { user_id: owner } });
  await queued.flush();
  assert.equal(queued.remaining(), 300_000);
  await Promise.all([save("c1"), save("c2"), queued.flush()]);
  await queued.enqueue({ action: "delete", collection: "chats", docId: "c2" });
  assert.deepEqual([...queued.pending("chats")], ["c1"]);
  assert.equal(sent.length, 1);
  owner = "b";
  now += 300_001;
  await queued.flush();
  assert.equal(sent.length, 1);
  assert.equal(queued.pending("chats").size, 0);
  assert.equal(await save("c1"), true);
  owner = "a";
  await queued.flush();
  assert.deepEqual(sent.map((r) => [r.token, r.action, r.docId]), [
    ["Bearer a", "upsert", "p1"], ["Bearer b", "upsert", "c1"], ["Bearer a", "upsert", "c1"],
    ["Bearer a", "delete", "c2"], ["Bearer a", "upsert", "p1"],
  ]);
  assert.equal(queued.pending("chats").size, 0);
});

test("An older cloud receipt cannot clear a later edit or use a different account's token", async (t) => {
  const { createSyncOutbox } = await import("../src/lib/sync-outbox.ts");
  let value = "", owner = "a", calls = 0;
  let proceed!: () => void, started!: () => void;
  const waiting = new Promise<void>((resolve) => { proceed = resolve; });
  const ready = new Promise<void>((resolve) => { started = resolve; });
  const queue = createSyncOutbox({
    storage: () => ({ getItem: () => value, setItem: (_key, next) => { value = next; } }),
    owner: () => owner, token: async () => owner, retry: () => {},
  });
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    started();
    await waiting;
    return Response.json({ ok: true });
  });
  const save = (title: string) => queue.enqueue({ action: "upsert", collection: "chats", docId: "c1", data: { title } });
  const first = save("first");
  await ready;
  const second = save("second");
  owner = "b";
  proceed();
  assert.deepEqual(await Promise.all([first, second]), [true, false]);
  assert.equal(calls, 1);
  owner = "a";
  assert.equal(queue.pending("chats").size, 1);
  assert.match(value, /second/);
  await queue.flush();
  assert.equal(queue.pending("chats").size, 0);
});

test("drawer search combines project and title, falling back when a project disappears", async () => {
  const { drawerHistory } = await import("../src/lib/drawer-history.ts");
  const chats = [
    { id: "a", title: "План запуска", project_id: "work", is_saved: false },
    { id: "b", title: "План поездки", project_id: null, is_saved: true },
    { id: "c", title: "", project_id: null, is_saved: false },
  ];
  const projects = [{ id: "work" }, { id: "empty" }];
  const untitled = "Новый чат";
  const selected = drawerHistory(chats, projects, "work", " ПЛАН ", untitled);
  assert.deepEqual(selected.matches, [chats[0]]);
  assert.equal(selected.filtered, true);
  assert.deepEqual(drawerHistory(chats, [], "work", "  ", untitled), {
    projectId: "", filtered: false, matches: chats,
  });
  assert.deepEqual(drawerHistory(chats, projects, "", "новый", untitled).matches, [chats[2]]);
  assert.deepEqual(drawerHistory(chats, projects, "empty", "", untitled).matches, []);
});

test("Ultra has a paid execution profile for every model and keeps its tier", async () => {
  const { getModelExecutionProfile } = await import("../src/lib/deepseek-models.ts");
  for (const model of ["f1", "chat", "instinct"] as const) {
    const ultra = getModelExecutionProfile(model, "ultra", "high");
    const pro = getModelExecutionProfile(model, "pro", "high");
    assert.equal(ultra.tier, "ultra");
    assert.equal(ultra.reasoningEffort, "high");
    assert.ok(ultra.maxTokens >= pro.maxTokens);
    assert.ok(ultra.maxHistoryMessages >= pro.maxHistoryMessages);
    assert.equal(getModelExecutionProfile(model, "free", "high").reasoningEffort, "low");
  }
});

import { saveWelcomeDraft, takeWelcomeDraft, validTerm } from "../src/lib/launch.ts";

test("expired and malformed subscriptions cannot be restored by cached days or lifetime markers", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  const cached = { daysLeft: 9999, lastKeyId: "pro_lifetime", expiresAt: new Date(now).toISOString() };
  assert.equal(validTerm(cached, now - 1), true);
  assert.equal(validTerm(cached, now), false);
  assert.equal(validTerm(cached, now + 1), false);
  assert.equal(validTerm({ ...cached, status: "expired" }, now - 1), false);
  assert.equal(validTerm({ expiresAt: "invalid" }, now), false);
  assert.equal(validTerm({ expiresAt: null }, now), false);
});

test("welcome draft survives sign-in exactly once and clearing cancels pending transfer", () => {
  const data = new Map<string,string>();
  const storage = {
    setItem: (key:string, value:string) => data.set(key, value),
    getItem: (key:string) => data.get(key) ?? null,
    removeItem: (key:string) => data.delete(key),
  } as unknown as Storage;
  const draft = "Привет!\n  const a = 1;";
  saveWelcomeDraft(draft, storage);
  assert.equal(takeWelcomeDraft(storage), draft);
  assert.equal(takeWelcomeDraft(storage), "");
  saveWelcomeDraft(draft, storage);
  saveWelcomeDraft("  ", storage);
  assert.equal(takeWelcomeDraft(storage), "");
});

import { examples } from "../src/lib/start-examples.ts";

test("both landing languages have three distinct editable prompts with offline sample responses", () => {
  for (const items of Object.values(examples)) {
    assert.equal(items.length, 3);
    for (const field of [0, 1, 2] as const) {
      assert.equal(new Set(items.map(item => item[field].trim())).size, 3);
      assert.ok(items.every(item => item[field].trim().length > 0));
    }
    assert.ok(items.every(([, prompt, answer]) => !answer.includes(prompt)));
  }
});

test("a successful HTTP status without a sync receipt never removes the edit", async t => {
  const { createSyncOutbox } = await import("../src/lib/sync-outbox.ts");
  let value = "";
  const queue = createSyncOutbox({
    storage: () => ({ getItem: () => value, setItem: (_key, next) => { value = next; } }),
    owner: () => "a", token: async () => "fixture", retry: () => {},
  });
  t.mock.method(globalThis, "fetch", async () => new Response("<html>sign in</html>"));
  assert.equal(await queue.enqueue({ action: "upsert", collection: "chats", docId: "c", data: { user_id: "a" } }), false);
  assert.deepEqual([...queue.pending("chats")], ["c"]);
});

test("Chat and Assistant GitHub reads stay on GitHub and separate issues from PRs", async t => {
  const { githubLookup, readGitHub } = await import("../src/lib/github-read.ts");
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer fixture");
    assert.equal(options.redirect, "error");
    assert.equal(options.method ?? "GET", "GET");
    assert.ok(url.startsWith("https://api.github.com/"));
    calls.push(url);
    if (url.endsWith("README.md")) return Response.json({type:"file",encoding:"base64",content:Buffer.from("Привет").toString("base64")});
    if (url.includes("/issues?")) return Response.json([{number:1,title:"Bug"},{number:2,title:"PR",pull_request:{}}]);
    if (url.includes("/commits?")) return Response.json([{sha:"12345678",commit:{message:"Fix"}}]);
    if (url.includes("/pulls?")) return Response.json([{number:2,title:"PR"}]);
    return Response.json([{full_name:"team/project"}]);
  });
  const run = (text: string) => readGitHub(githubLookup(text)!, "fixture", new AbortController().signal);
  assert.equal(await run("Покажи мои репозитории GitHub"),"team/project");
  assert.equal(await run("GitHub team/project issues"),"#1 Bug");
  assert.equal(await run("GitHub team/project PR"),"#2 PR");
  assert.equal(await run("Коммиты https://github.com/team/project"),"1234567 Fix");
  assert.equal(await run("GitHub team/project файл README.md"),"Привет");
  assert.equal(githubLookup("merge PR GitHub team/project"),null);
  assert.equal(githubLookup("GitHub team/project file ../x"),null);
  assert.equal(calls.length,5);
});

import { validateWorkspaceAction, busySlots } from "../src/lib/workspace-action.ts";

test("Workspace never guesses a target or falls through to another service operation", () => {
  for (const kind of ["calendar", "tasks", "gmail"] as const) {
    for (const action of kind === "gmail" ? ["read", "trash", "delete"] : kind === "tasks" ? ["update","complete","delete"] : ["update","delete"]) {
      for (const id of [undefined, "", " ", "local_1"]) assert.throws(() => validateWorkspaceAction(kind, action, id));
      validateWorkspaceAction(kind, action, "item-42");
    }
    assert.throws(() => validateWorkspaceAction(kind, "unknown", "item-42"));
  }
  assert.throws(() => validateWorkspaceAction("gmail", "send"));
  assert.throws(() => validateWorkspaceAction("gmail", "create", "item", "a@example.com"));
  validateWorkspaceAction("gmail", "send", undefined, "a@example.com");
});
test("Calendar API errors are not an empty schedule", () => {
  assert.throws(() => busySlots({}));
  assert.throws(() => busySlots({calendars:{primary:{errors:[{}],busy:[]}}}));
  assert.deepEqual(busySlots({calendars:{primary:{busy:[]}}}), []);
});

import { recentDriveFiles } from "../src/lib/google-drive.ts";
test("Drive reads metadata only after consent and surfaces a denied scope", async t => {
  const request = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const target = new URL(url);
    assert.equal(target.origin, "https://www.googleapis.com");
    assert.equal(target.searchParams.get("fields"), "files(id,name)");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture");
    return Response.json({files:[{id:"1",name:"Plan",extra:true}]});
  });
  await assert.rejects(recentDriveFiles(""));
  assert.equal(request.mock.callCount(), 0);
  assert.deepEqual(await recentDriveFiles("fixture"), [{id:"1",name:"Plan"}]);
  request.mock.mockImplementation(async () => new Response(null, {status:403}));
  await assert.rejects(recentDriveFiles("fixture"), /403/);
});

test("drawer shows the latest attachment and count without exposing another account or the contents", async () => {
  const { historyFiles } = await import("../src/lib/drawer-history.ts");
  const file = (name: string) =>
    `<!--IGFILE:${encodeURIComponent(JSON.stringify({name, size: "14.52 KB"}))}-->private text<!--/IGFILE-->`;
  const message = { user_id: "one", chat_id: "a", role: "user", position: 2, content: file("Отчёт.md") };
  const previews = historyFiles([
    message,
    { ...message, position: 1, content: file("notes.txt") + file("b.pdf") },
    { ...message, role: "assistant", content: file("reply.doc") },
    { ...message, user_id: "two", content: file("foreign.doc") },
    { userId: "one", chatId: "b", role: "user", content: "![photo.jpg](data:image/jpeg;base64,AAAA)" },
    { ...message, chat_id: "c", content: "Only text" },
  ], "one");
  assert.equal(previews.size, 2);
  assert.deepEqual(previews.get("a"), { name: "Отчёт.md", image: false, size: "14.52 KB", count: 3 });
  assert.deepEqual(previews.get("b"), { name: "photo.jpg", image: true, size: undefined, count: 1 });
});

test("malformed file metadata cannot break history or expose file text", async () => {
  const { historyFiles, splitUserContent } = await import("../src/lib/drawer-history.ts");
  const content = "<!--IGFILE:%xx-->body<!--/IGFILE-->\nCheck it";
  assert.deepEqual(splitUserContent(content), [{ type: "file", name: "file" }, { type: "text", text: "Check it" }]);
  assert.equal(historyFiles([{ user_id: "u", chat_id: "a", role: "user", content }], "u").get("a")?.name, "file");
});

test("keyboard bounds follow visual frames and the keyboard's closing tail", async () => {
  const { keyboardBounds } = await import("../src/lib/keyboard-bounds.ts");
  assert.deepEqual(keyboardBounds(844, 509.5, 28.1, 1, true, false), { height: 510, top: 28 });
  assert.deepEqual(keyboardBounds(844, 800, 58, 1, false, true), { height: 800, top: 44 });
  assert.equal(keyboardBounds(844, 844, 0, 1, false, true), null);
});

test("keyboard tracking never applies a second inset, follows pinch zoom or starts without an editor", async () => {
  const { keyboardBounds } = await import("../src/lib/keyboard-bounds.ts");
  assert.equal(keyboardBounds(500, 500, 0, 1, true, false), null);
  assert.equal(keyboardBounds(844, 440, 0, 1.7, true, true), null);
  assert.equal(keyboardBounds(844, 500, 0, 1, false, false), null);
});

test("keyboard motion starts on the first frame beyond the idle browser chrome", async () => {
  const { keyboardBounds } = await import("../src/lib/keyboard-bounds.ts");
  assert.equal(keyboardBounds(844, 804, 0, 1, true, false, 40), null);
  assert.deepEqual(keyboardBounds(844, 795, 0, 1, true, false, 40), { height: 795, top: 0 });
  assert.equal(keyboardBounds(844, 804, 0, 1, false, true, 40), null);
});

test("AIR fast path skips the Instinct verification request at effective Low without changing effort or paid higher profiles", async () => {
  const { getModelExecutionProfile } = await import("../src/lib/deepseek-models.ts");
  for (const tier of ["free", "pro", "ultra"] as const) {
    for (const effort of ["none", "minimal", "low"] as const)
      assert.equal(getModelExecutionProfile("instinct", tier, effort).useVerificationPass, false);
  }
  for (const tier of ["pro", "ultra"] as const) {
    for (const effort of ["medium", "high", "xhigh"] as const)
      assert.equal(getModelExecutionProfile("instinct", tier, effort).useVerificationPass, true);
    assert.equal(getModelExecutionProfile("instinct", tier, "low", true).useVerificationPass, true);
  }
  // Existing plan locks are unchanged.
  assert.equal(getModelExecutionProfile("instinct", "free", "xhigh").reasoningEffort, "low");
  assert.equal(getModelExecutionProfile("instinct", "free", "xhigh").useVerificationPass, false);
  assert.equal(getModelExecutionProfile("chat", "pro", "high").useVerificationPass, false);
  assert.equal(getModelExecutionProfile("f1", "pro", "high").useVerificationPass, false);
});
