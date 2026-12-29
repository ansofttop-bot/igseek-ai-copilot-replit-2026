import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import vm from "node:vm";

// Load the actual browser client in isolated tabs. Only the Firebase transport,
// network and browser storage are replaced. No credentials or real network.
const { build } = createRequire(new URL("../../api-server/package.json", import.meta.url))("esbuild");
const bundle = build({
  stdin: {
    resolveDir: new URL("../src/lib/", import.meta.url).pathname,
    contents: 'export * from "./assistant-history"; export * from "./cloud-sync"; export * from "./firebase-service"; export * from "./sync-repair"; export * from "./subscription-client";',
  },
  format: "iife", globalName: "client", bundle: true, write: false,
  plugins: [{
    name: "isolated-cloud",
    setup(builder: any) {
      builder.onResolve({ filter: /^\.\/(firebase|device-fingerprint|prompt-limits)$/ },
        ({ path }: any) => ({ path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
        contents: "module.exports = globalThis.transport",
      }));
    },
  }],
}).then((r: any) => r.outputFiles[0].text);

type Row = Record<string, any>;
const owner = "test-user";
function cloud() {
  const data = new Map<string, Row>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach(fn => fn());
  return { data, listeners, emit };
}

async function device(server: ReturnType<typeof cloud>, backup = false) {
  const values = new Map<string, string>();
  const window = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      get length() { return values.size; },
      key: (i: number) => [...values.keys()][i] ?? null,
    },
    setInterval: () => 1, clearInterval: () => {},
  });
  const auth = { currentUser: { uid: owner, getIdToken: async () => "fixture" } };
  const doc = (_: unknown, name: string, id: string) => ({ name, id });
  let blocked = false;
  function read({ name, id, fields = [] }: any) {
    if (blocked) throw new Error("offline");
    const docs = [...server.data].filter(([key, row]) =>
      key.startsWith(name + "/") && (!id || key === name + "/" + id) &&
      fields.every(([field, value]: any) => row[field] === value)
    ).map(([key, row]) => ({ id: key.split("/")[1], data: () => row }));
    const metadata = { fromCache: false, hasPendingWrites: false };
    if (id) return { ...docs[0], id, exists: () => !!docs.length, metadata };
    return { docs, metadata, empty: !docs.length, docChanges: () => docs.map(doc => ({ doc, type: "added" })) };
  }
  async function send(ref: any, row: Row) {
    if (blocked) throw new Error("offline");
    const key = ref.name + "/" + ref.id;
    server.data.set(key, { ...server.data.get(key), ...row });
    server.emit();
  }
  const transport = {
    auth, db: {}, doc, OperationType: {}, setUserProStatus() {},
    collection: (_: unknown, name: string) => name,
    where: (key: string, _: unknown, value: string) => [key, value],
    query: (name: string, ...fields: any[]) => ({ name, fields }),
    onSnapshot(ref: any, ...args: any[]) {
      const notify = () => args.at(-2)(read(ref));
      if (blocked) { queueMicrotask(() => args.at(-1)(new Error("offline"))); return () => {}; }
      server.listeners.add(notify);
      queueMicrotask(notify);
      return () => server.listeners.delete(notify);
    },
    getDocs: async (ref: any) => read(ref), getDocsFromServer: async (ref: any) => read(ref),
    getDoc: async (ref: any) => read(ref), getDocFromServer: async (ref: any) => read(ref),
    setDoc: send, updateDoc: send,
  };
  const context = vm.createContext({
    transport, window, localStorage: window.localStorage, document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    console, URLSearchParams, AbortSignal, CustomEvent, Event, navigator: { onLine: true },
    setTimeout: (...args: any[]) => (setTimeout as any)(...args).unref(), clearTimeout,
    fetch: async (url: string, options: any) => {
      if (url === "/api/subscription" && backup) return Response.json({
        plan: "ultra", isPro: true, isUltra: true, expiresAt: "2099-01-01T00:00:00Z",
      });
      if (!backup) return Response.json({ durable: false }, { status: 503 });
      if (options.method === "POST") {
        const { collection, docId, data } = JSON.parse(options.body);
        server.data.set(collection + "/" + docId, data);
        return Response.json({ ok: true });
      }
      const col = new URL(url, "https://example.invalid").searchParams.get("collection");
      const docs = [...server.data].filter(([k]) => k.startsWith(col + "/")).map(([k, row]) => ({ ...row, id: k.split("/")[1] }));
      return Response.json({ docs, durable: true });
    },
  });
  vm.runInContext(await bundle, context);
  return { api: context.client, values, window, auth, block: (value: boolean) => { blocked = value; } };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test("an open conversation receives both naming conventions and live changes from a second device", async () => {
  const server = cloud(), a = await device(server), b = await device(server);
  server.data.set("chats/old",{userId:owner,title:"Old"});
  server.data.set("chats/new",{user_id:owner,title:"New"});
  server.data.set("chat_messages/old",{userId:owner,chatId:"new",content:"one",position:0});
  server.data.set("chat_messages/new",{user_id:owner,chat_id:"new",content:"two",position:1});
  server.data.set("chat_messages/private",{user_id:"another",chat_id:"new",content:"private"});
  server.data.set("chat_messages/other",{userId:owner,chatId:"other",content:"different"});
  const chats: string[] = [], texts: string[] = [];
  const stop = b.api.subscribeCloudChats(owner,(rows:Row[])=>chats.splice(0,chats.length,...rows.map(r=>r.id)));
  const stopMessages = b.api.subscribeCloudChatMessages(owner,"new",(rows:Row[])=>texts.splice(0,texts.length,...rows.map(r=>r.content)));
  await tick();
  assert.deepEqual(chats.sort(),["new","old"]);
  assert.deepEqual(texts,["one","two"]);
  await a.api.firebaseClient.from("chat_messages").insert({id:"third",user_id:owner,chat_id:"new",content:"three",position:2});
  await a.api.firebaseClient.from("chat_messages").update({content:"3"}).eq("id","third");
  await tick();
  assert.deepEqual(texts,["one","two","3"]);
  const c = await device(server);
  assert.equal((await c.api.forceCloudSync(owner)).ok,true);
  assert.equal(c.api.readLocalCollection("chat_messages").old.content,"one");
  stop(); stopMessages();
  assert.equal(server.listeners.size,0);
});

test("chat backup remains visible when Firestore pauses and browser storage is full",async()=>{
  const server = cloud(), a = await device(server,true), b = await device(server,true);
  a.api.tripClientFirestoreQuota();
  b.api.tripClientFirestoreQuota();
  b.window.localStorage.setItem=()=>{throw new Error("storage full")};
  let text="";
  const stop=b.api.subscribeCloudChatMessages(owner,"c",(rows:Row[])=>{text=rows[0]?.content || ""});
  await tick();
  await a.api.firebaseClient.from("chat_messages").insert({id:"m",user_id:owner,chat_id:"c",content:"from phone"});
  await tick();
  b.window.dispatchEvent(new Event("online"));
  await tick();
  assert.equal(text,"from phone");
  assert.equal(b.api.readLocalCollection("chat_messages").m.content,"from phone");
  stop();
});

test("Assistant retains the legacy transcript and syncs independent named text-only threads",async()=>{
  const server = cloud(), a = await device(server), b = await device(server);
  const legacy = `assistant_${owner}`, fresh = `assistant-${owner}-00000000-0000-4000-8000-000000000001`;
  const at = (n:number) => `2026-01-01T10:00:0${n}Z`;
  // Old clients may already have reset the legacy transcript: do not resurrect erased turns.
  server.data.set("chat_messages/old",{id:"old",user_id:owner,chat_id:legacy,role:"user",content:"old",created_at:at(0)});
  server.data.set("chat_messages/assist_reset_"+owner,{user_id:owner,chat_id:legacy,role:"user",content:"",created_at:at(1)});
  let first:Row[]=[], second:Row[]=[], index:Row[]=[];
  const stop1 = b.api.watchAssistantHistory(owner,legacy,(merge:any)=>{first=merge(first)});
  const stop2 = b.api.watchAssistantHistory(owner,fresh,(merge:any)=>{second=merge(second)});
  const stop3 = b.api.subscribeCloudChats(owner,(rows:Row[])=>{index=rows.filter(r=>r.chat_type==="assistant")});
  await tick();
  await a.api.saveAssistantTurn(owner,legacy,{id:"u1",role:"user",content:"First conversation",createdAt:at(2)});
  await a.api.saveAssistantTurn(owner,fresh,{id:"u2",role:"user",content:"Second conversation",createdAt:at(3)});
  await a.api.saveAssistantTurn(owner,fresh,{id:"a2",role:"assistant",content:"Second answer",createdAt:at(4),workspaceCards:[{action:"execute"}]});
  await a.api.saveAssistantThread(owner,{id:fresh,title:"Renamed thread",updatedAt:at(5)});
  assert.deepEqual(Array.from(first,m=>m.content), ["First conversation"]);
  assert.deepEqual(Array.from(second,m=>m.content), ["Second conversation","Second answer"]);
  assert.deepEqual(Array.from(index,t=>t.title), ["Renamed thread"]);
  assert.equal(server.data.get("chat_messages/a2")?.workspaceCards,undefined);
  await a.api.saveAssistantTurn("other",fresh,{id:"no",role:"user",content:"unrelated",createdAt:at(6)});
  await a.api.saveAssistantTurn(owner,"regular-chat",{id:"no",role:"user",content:"unrelated",createdAt:at(6)});
  await a.api.saveAssistantThread(owner,{id:"regular-chat",title:"No",updatedAt:at(7)});
  assert.equal(server.data.has("chat_messages/no"),false);
  assert.equal(server.data.has("chats/regular-chat"),false);
  stop1(); stop2(); stop3();
});

test("manual sync does not acknowledge local-only data or discard guest buffers on failure", async () => {
  const a = await device(cloud());
  a.block(true);
  a.values.set("igseek:guest-store", JSON.stringify({ chats: [{ id: "c", title: "Keep me" }] }));
  a.api.tripClientFirestoreQuota();
  const result = await a.api.forceCloudSync(owner);
  assert.equal(result.ok, false);
  assert.ok(a.values.has("igseek:guest-store"));
  assert.equal(a.api.getCloudSyncState().lastSyncedAt, null);
  assert.equal(a.values.has("igseek:cloud_migrated_v1:" + owner), false);
});

test("offline edits recover on manual sync and reach a second device, excluding foreign and deleted rows", async () => {
  const server = cloud();
  const a = await device(server);
  a.block(true);
  for (const [table, row] of Object.entries({
    chats: { title: "Plan" }, chat_messages: { chat_id: "chats", content: "Hi" },
    projects: { name: "Coffee" }, memories: { content: "Tea" },
    library_files: { name: "menu.txt", content: "Latte" }, engine_projects: { files: { "a.ts": "ok" } },
  })) {
    await a.api.firebaseClient.from(table).insert({ id: table, user_id: owner, ...row });
  }
  a.api.writeLocalCollection("chats", { ...a.api.readLocalCollection("chats"),
    foreign: { user_id: "another", title: "Private" }, removed: { user_id: owner, title: "Deleted" } });
  a.api.markDocsDeleted("chats", ["removed"]);
  a.block(false);
  assert.equal((await a.api.forceCloudSync(owner)).ok, true);
  assert.equal(server.data.size, 6);
  assert.ok(!server.data.has("chats/foreign") && !server.data.has("chats/removed"));
  const b = await device(server);
  assert.equal((await b.api.forceCloudSync(owner)).ok, true);
  assert.equal(b.api.readLocalCollection("chat_messages").chat_messages.content, "Hi");
  assert.equal(b.api.readLocalCollection("memories").memories.content, "Tea");
  assert.equal(b.api.readLocalCollection("projects").projects.name, "Coffee");
  assert.equal(b.api.readLocalCollection("library_files").library_files.content, "Latte");
  assert.equal(b.api.readLocalCollection("engine_projects").engine_projects.files["a.ts"], "ok");
  assert.equal(b.api.readLocalCollection("chats").chats.title, "Plan");
});

test("a stale listener cannot replace a newer draft, and reconnect restores a failed listener", async () => {
  const server = cloud(), a = await device(server);
  const old = { user_id: owner, title: "old", updated_at: "2025-01-01T00:00:00Z" };
  server.data.set("chats/c", old);
  a.block(true);
  let title = "";
  const stop = a.api.subscribeCloudChats(owner, (rows: Row[]) => { title = rows[0]?.title; });
  await tick();
  a.block(false);
  a.window.dispatchEvent(new Event("online"));
  await tick();
  assert.equal(title, "old");
  a.api.writeLocalCollection("chats", { c: { ...old, title: "new", updated_at: "2026-01-01T00:00:00Z" } });
  server.emit();
  assert.equal(title, "new");
  assert.equal(a.api.readLocalCollection("chats").c.title, "new");
  stop();
  assert.equal(server.listeners.size, 0);
});

test("a durable backup can acknowledge guest migration during a Firebase quota pause", async () => {
  const server = cloud(), a = await device(server, true);
  a.values.set("igseek:guest-store", JSON.stringify({ chats: [{ id: "c", title: "Draft" }] }));
  a.api.tripClientFirestoreQuota();
  assert.equal((await a.api.forceCloudSync(owner)).ok, true);
  assert.equal(server.data.get("chats/c")?.title, "Draft");
  assert.ok(!a.values.has("igseek:guest-store"));
});

test("profile changes propagate without trusting a plan or echoing private fields", async () => {
  const server = cloud(), a = await device(server), b = await device(server);
  server.data.set("profiles/" + owner, { theme: "dark", lang: "ru", plan: "ultra" });
  let prefs: Row = {}, checks = 0;
  const stop = b.api.subscribeCloudProfile(owner, (row: Row) => { prefs = row; }, () => checks++);
  await tick();
  assert.equal(prefs.theme, "dark");
  assert.equal(prefs.plan, undefined);
  await a.api.firebaseClient.from("profiles").update({ theme: "light", lang: "en", new_chat_layout: "old" }).eq("id", owner);
  await tick();
  assert.equal(prefs.theme, "light");
  assert.equal(prefs.lang, "en");
  assert.equal(prefs.new_chat_layout, "old");
  server.data.set("profiles/" + owner, { ...server.data.get("profiles/" + owner), subscription_proof: "signed.fixture" });
  server.emit();
  assert.equal(checks, 1);
  assert.equal(prefs.subscription_proof, undefined);
  b.auth.currentUser.uid = "different";
  server.data.set("profiles/" + owner, { theme: "dark" });
  server.emit();
  assert.equal(prefs.theme, "light");
  stop();
});

test("manual subscription refresh requires a server response and keeps valid cache on outage", async () => {
  const server = cloud(), a = await device(server), b = await device(server, true);
  const verified = await b.api.fetchSubscriptionStatus("fixture", owner, { requireServer: true });
  assert.equal(verified.plan, "ultra");
  a.api.saveCachedSubscription(owner, verified);
  const result = await a.api.forceCloudSync(owner, () => a.api.fetchSubscriptionStatus("fixture", owner, { requireServer: true }));
  assert.equal(result.ok, false);
  assert.equal(a.api.getCloudSyncState().status, "error");
  assert.equal(a.api.readCachedSubscription(owner).plan, "ultra");
  assert.equal((await a.api.fetchSubscriptionStatus("fixture", owner)).plan, "ultra");
});

test("switching accounts while reading cannot import the previous account's data", async () => {
  const server = cloud(), a = await device(server);
  server.data.set("chats/old", { user_id: owner, title: "Private" });
  const result = a.api.forceCloudSync(owner);
  a.auth.currentUser.uid = "other";
  assert.equal((await result).ok, false);
  assert.equal(a.api.readLocalCollection("chats").old, undefined);
});

test("coming online replays unconfirmed writes even without backup and stops retrying after Firebase confirms", async () => {
  const server = cloud(), a = await device(server);
  a.block(true);
  await a.api.firebaseClient.from("chats").insert({ id: "c", user_id: owner, title: "Offline" });
  const stop = a.api.recoverCloudWrites(owner);
  await tick();
  assert.equal(server.data.size, 0);
  assert.equal(a.api.getPendingSyncDocIds("chats").size, 1);
  a.block(false);
  a.window.dispatchEvent(new Event("online"));
  await tick();
  assert.equal(server.data.get("chats/c")?.title, "Offline");
  assert.equal(a.api.getPendingSyncDocIds("chats").size, 0);
  server.data.delete("chats/c");
  a.window.dispatchEvent(new Event("online"));
  await tick();
  assert.equal(server.data.size, 0);
  stop();
});

test("recovery never rolls back a fresher edit from the other device", async () => {
  const server = cloud(), a = await device(server);
  a.block(true);
  await a.api.firebaseClient.from("projects").insert({ id: "p", user_id: owner, name: "Old" });
  server.data.set("projects/p", { user_id: owner, name: "New", updated_at: "2099-01-01T00:00:00Z" });
  a.block(false);
  await a.api.forceCloudSync(owner);
  assert.equal(a.api.readLocalCollection("projects").p.name, "New");
  assert.equal(server.data.get("projects/p")?.name, "New");
  assert.equal(a.api.getPendingSyncDocIds("projects").size, 0);
});

test("an interrupted sync retains guest buffers and succeeds after reconnect", async () => {
  const server = cloud(), a = await device(server);
  a.values.set("igseek:guest-store", JSON.stringify({
    chats: [{ id: "guestChat", title: "Menu" }],
    messages: { guestChat: [{ id: "guestMessage", role: "user", content: "Latte" }] },
  }));
  a.block(true);
  assert.equal((await a.api.forceCloudSync(owner)).ok, false);
  assert.equal(a.api.getCloudSyncState().status, "error");
  assert.ok(a.values.has("igseek:guest-store"));
  a.block(false);
  assert.equal((await a.api.forceCloudSync(owner)).ok, true);
  assert.equal(server.data.get("chat_messages/guestMessage")?.content, "Latte");
  assert.equal(a.api.getCloudSyncState().status, "synced");
  assert.equal(a.values.has("igseek:guest-store"), false);
});

test("a failed subscription refresh cannot advance the last successful sync time", async () => {
  const a = await device(cloud());
  const status = await a.api.forceCloudSync(owner, async () => { throw new Error("offline"); });
  assert.equal(status.ok, false);
  assert.equal(a.api.getCloudSyncState().lastSyncedAt, null);
});
