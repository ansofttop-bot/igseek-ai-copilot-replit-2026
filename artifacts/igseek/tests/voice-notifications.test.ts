import test from "node:test";
import assert from "node:assert/strict";
import { speechLocale, replyLocale, recognitionText } from "../src/lib/speech-locale";
import { getSpeechRecognitionCtor } from "../src/lib/microphone";
import { playWaveReply } from "../src/lib/wave-playback";
import {
  getNotificationPermission, handleNotificationFrame, requestPushNotificationPermission,
  setPushNotificationsEnabled, triggerOrSchedulePushNotification,
} from "../src/lib/notifications";

function setup() {
  const calls: any[] = [];
  const values = new Map<string, string>();
  const port = Object.assign(new EventTarget(), {
    postMessage(data: string) { calls.push(JSON.parse(data)); },
  });
  const reply = (status: string, text?: string, id = calls.at(-1)?.id) => {
    port.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ id, status, text }) }));
  };
  Object.assign(globalThis, { window: Object.assign(new EventTarget(), {
    IGseekDevice: port,
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  }) });
  return { calls, values, reply };
}

test("all interface languages resolve to a speech locale, including region tags", () => {
  assert.deepEqual(["ru", "en", "es", "fr", "ar", "RU_ru"].map(speechLocale),
    ["ru-RU", "en-US", "es-ES", "fr-FR", "ar-SA", "ru-RU"]);
  assert.equal(replyLocale("Привет", "en-US"), "ru-RU");
  assert.equal(replyLocale("Bonjour", "fr"), "fr-FR");
});

test("Russian dictation prefers Cyrillic over Latin homophones without rewriting product names", () => {
  const results = [{ transcript: "privet" }, { transcript: "привет" }];
  assert.equal(recognitionText(results, "ru-RU"), "привет");
  assert.equal(recognitionText(results, "en-US"), "privet");
  assert.equal(recognitionText([{ transcript: "IGseek" }], "ru-RU"), "IGseek");
});

test("native dictation forwards the locale and waits for final text after Stop", async () => {
  const { calls, reply } = setup();
  const Recognition = getSpeechRecognitionCtor()!;
  const rec = new Recognition();
  rec.lang = "ru-RU";
  rec.interimResults = true;
  const results: string[] = [];
  rec.onresult = (e: any) => results.push(e.results[0][0].transcript);
  const end = new Promise<void>(resolve => { rec.onend = resolve; });
  rec.start();
  assert.equal(calls[0].locale, "ru-RU");
  reply("partial", "при");
  rec.stop();
  assert.equal(calls[1].target, calls[0].id);
  reply("ok");
  reply("ok", "привет", calls[0].id);
  await end;
  assert.deepEqual(results, ["при", "привет"]);
});

test("Wave stops the correct Android utterance without starting a second voice", async () => {
  const { calls, reply } = setup();
  const abort = new AbortController();
  const playing = playWaveReply("**Привет**", "en-US", null, abort.signal, async () => assert.fail());
  assert.equal(calls[0].locale, "ru-RU");
  assert.equal(calls[0].text, "Привет");
  abort.abort();
  assert.equal(calls[1].action, "stopSpeaking");
  assert.equal(calls[1].target, calls[0].id);
  reply("ok");
  reply("aborted", "", calls[0].id);
  assert.equal(await playing, false);
});

test("a failed server response selects a matching browser voice and reports playback errors", async () => {
  const voices = [{ lang: "en-US" }, { lang: "ru-RU" }];
  let utterance: any;
  let success = true;
  Object.assign(globalThis, {
    window: { speechSynthesis: {
      getVoices: () => voices,
      cancel() {},
      speak(u: any) { utterance = u; success ? u.onend() : u.onerror(); },
    } },
    SpeechSynthesisUtterance: class {},
  });
  const play = () => playWaveReply("Проверка", "ru", { state: "running" } as AudioContext,
    new AbortController().signal, async () => { throw new Error("offline"); });
  assert.equal(await play(), true);
  assert.equal(utterance.voice, voices[1]);
  success = false;
  assert.equal(await play(), false);
});

test("permission denial and a banner alone never count as OS delivery", async () => {
  const { calls, reply } = setup();
  const permission = requestPushNotificationPermission();
  reply("denied");
  assert.equal(await permission, "denied");
  assert.equal(getNotificationPermission(), "denied");
  const payload = { id: "denied", source: "general" as const, title: "Test", body: "Test" };
  assert.equal((await triggerOrSchedulePushNotification(payload)).delivered, false);
  assert.equal(calls.length, 1);
  const retry = requestPushNotificationPermission();
  reply("granted");
  assert.equal(await retry, "granted");
  const sent = triggerOrSchedulePushNotification(payload);
  reply("ok");
  assert.equal((await sent).delivered, true);
});

test("notification_event reaches Android and scheduled alarms do not also run in the tab", async () => {
  const { calls, reply, values } = setup();
  const permission = requestPushNotificationPermission();
  reply("granted");
  await permission;
  assert.equal(handleNotificationFrame("notification_event", "bad JSON"), undefined);
  const before = Date.now();
  handleNotificationFrame("notification_event", JSON.stringify({
    id: "timer", title: "Таймер", body: "Готово", delaySeconds: 30,
  }));
  assert.equal(calls[1].action, "notify");
  assert.equal(calls[1].title, "Таймер");
  assert.ok(calls[1].fireAt >= before + 30_000);
  reply("ok");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(values.get("igseek:scheduled_notifications_v1"), "[]");
  setPushNotificationsEnabled(false);
  assert.equal(calls[2].action, "pauseNotifications");
  reply("ok");
});
