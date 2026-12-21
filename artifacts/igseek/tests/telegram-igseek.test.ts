import test from "node:test";
import assert from "node:assert/strict";
import { createTelegramIgseekHandler } from "../src/lib/telegram-igseek";

const now = 1710000000000;
const config = {
  token: "1234567:local_fixture_token_do_not_use",
  secret: "local_fixture_webhook_secret_never_use",
  owner: 111,
  chat: 222,
  providerKey: "local-fixture",
  providerUrl: "https://api.aikeysforyou.com/v1/chat/completions",
  model: "fixture-model",
};
const message = (fields: Record<string, unknown> = {}) => ({
  business_message: {
    business_connection_id: "fixture", message_id: 17, date: now / 1000,
    chat: { id: 222, type: "private" }, from: { id: 222, is_bot: false },
    text: "/igseek согласен: Как скачать отчёт?", ...fields,
  },
});
function fixture(settings: { enabled?: boolean; reserve?: boolean; revoke?: boolean; providerError?: boolean; sendError?: boolean; reserveError?: boolean; otherOwner?: boolean } = {}) {
  const calls: Array<{ kind: string; body: any }> = [];
  let checks = 0;
  let reserved = false;
  const handle = createTelegramIgseekHandler(() => settings.enabled === false ? null : config, {
    now: () => now,
    reserve: async (scope, id) => {
      calls.push({ kind: "reserve", body: { scope, id } });
      if (settings.reserveError) throw Error("database down");
      if (settings.reserve === false || reserved) return false;
      reserved = true;
      return true;
    },
    fetch: async (url, opts) => {
      const body = JSON.parse(String(opts?.body));
      const kind = new URL(String(url)).pathname.split("/").at(-1)!;
      calls.push({ kind, body });
      if (kind === "getBusinessConnection") {
        checks++;
        return Response.json({ ok: true, result: { id: "fixture", user: { id: settings.otherOwner ? 333 : 111 }, is_enabled: !(settings.revoke && checks > 1), rights: { can_reply: true } } });
      }
      if (kind === "completions") {
        assert.equal(new URL(String(url)).hostname, "api.aikeysforyou.com");
        return settings.providerError ? new Response(null, { status: 503 }) : Response.json({ choices: [{ message: { content: "Нажми «Скачать» под отчётом." } }] });
      }
      assert.equal(kind, "sendMessage");
      if (settings.sendError) throw Error("send result unknown");
      return Response.json({ ok: true, result: {} });
    },
  });
  const request = (body: unknown, secret = config.secret) => handle(new Request("https://example.invalid/api/telegram/igseek", {
    method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(body),
  }));
  return { request, calls };
}

test("disabled routes and unauthorized webhooks never touch storage or external APIs", async () => {
  const disabled = fixture({ enabled: false });
  assert.equal((await disabled.request(message())).status, 404);
  assert.deepEqual(disabled.calls, []);
  const active = fixture();
  assert.equal((await active.request(message(), "incorrect")).status, 403);
  assert.deepEqual(active.calls, []);
});

test("accepts only recent incoming text commands from the configured private chat", async () => {
  const f = fixture();
  for (const body of [
    { edited_business_message: message().business_message },
    message({ chat: { id: 223, type: "private" }, from: { id: 223, is_bot: false } }),
    message({ chat: { id: 222, type: "group" } }),
    message({ from: { id: 111, is_bot: false } }),
    message({ sender_business_bot: { id: 123 } }),
    message({ from: { id: 222, is_bot: true } }),
    message({ text: "Как скачать отчёт?" }),
    message({ date: now / 1000 - 901 }),
    message({ text: "X".repeat(66_000) }),
  ]) assert.equal((await f.request(body)).status, 200);
  assert.deepEqual(f.calls, []);
});

test("notice and secret warning never call the AI provider", async () => {
  for (const text of ["/igseek", "/igseek согласен: мой пароль секрет", "/igseek согласен: email test@example.com"]) {
    const f = fixture();
    await f.request(message({ text }));
    assert.equal(f.calls.some(x => x.kind === "completions"), false);
    assert.match(f.calls.find(x => x.kind === "sendMessage")?.body.text, /Автоответ IGseek/);
  }
});

test("consenting question sends only its text and sends one disclosed business reply", async () => {
  const f = fixture();
  await f.request(message());
  await f.request(message());
  const provider = f.calls.filter(x => x.kind === "completions");
  const sends = f.calls.filter(x => x.kind === "sendMessage");
  assert.equal(provider.length, 1);
  assert.deepEqual(provider[0].body.messages[1], { role: "user", content: "Как скачать отчёт?" });
  assert.equal("tools" in provider[0].body, false);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].body.business_connection_id, "fixture");
  assert.equal(sends[0].body.chat_id, 222);
  assert.match(sends[0].body.text, /^Автоответ IGseek: /);
  assert.equal("parse_mode" in sends[0].body, false);
});

test("a revoked connection, exhausted quota, storage failure or provider failure never sends", async () => {
  for (const opts of [{otherOwner:true}, {revoke:true}, {reserve:false}, {reserveError:true}, {providerError:true}]) {
    const f = fixture(opts);
    await f.request(message());
    assert.equal(f.calls.some(x => x.kind === "sendMessage"), false);
    if ("otherOwner" in opts || "reserve" in opts || "reserveError" in opts) assert.equal(f.calls.some(x => x.kind === "completions"), false);
  }
});

test("an ambiguous send is not repeated on Telegram redelivery", async () => {
  const f = fixture({ sendError: true });
  await f.request(message());
  await f.request(message());
  assert.equal(f.calls.filter(x => x.kind === "sendMessage").length, 1);
});
