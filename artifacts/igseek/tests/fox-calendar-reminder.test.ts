import { strict as assert } from "node:assert";
import test from "node:test";
import { buildFoxReminder, parseReminderTime } from "../src/lib/fox-calendar-reminder.ts";
const uuid = "00000000-0000-4000-8000-000000000001";
const at = Date.parse("2035-02-02T03:04:00Z");
const before = Date.parse("2035-02-01T22:04:05Z");

test("writes one portable calendar event with one at-time alarm in UTC", () => {
  const app = buildFoxReminder("Review", at, before, uuid);
  assert.match(app, /DTSTART:20350202T030400Z\r\n/);
  assert.match(app, /DTSTAMP:20350201T220405Z\r\n/);
  assert.match(app, /BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:PT0M/);
  assert.ok(app.endsWith("\r\n"));
  assert.equal(app.split("BEGIN:VEVENT").length, 2);
  assert.equal(app.includes("METHOD:REQUEST"), false);
});
test("escapes event text, folds UTF-8 by octets, discards control text, no injected property", () => {
  const title = "🤖".repeat(34) + " Кофе, чай;\\дом\r\nATTENDEE:abc";
  const lines = buildFoxReminder(title, at, before, uuid).split("\r\n");
  assert.ok(lines.every(line => Buffer.byteLength(line) <= 75));
  const parts = lines.join("\r\n").replace(/\r\n /g, "").split("\r\n");
  assert.equal(parts.includes("ATTENDEE:abc"), false);
  assert.ok(parts.includes("SUMMARY:" + "🤖".repeat(34) + " Кофе\\, чай\\;\\\\дом  ATTENDEE:abc"));
  assert.equal(parts.filter(line => line.startsWith("DESCRIPTION:")).length, 1);
});
test("invalid identifier, date, and past slot never produce a ready file", () => {
  for (const [t, d, id] of [[at,before,"bad\r\n"],[at,at,uuid],[Infinity,before,uuid],[at,NaN,uuid]] as const) {
    assert.throws(() => buildFoxReminder("A", t, d, id));
  }
  for (const v of ["", "2035-02-29T12:00", "2035-02-01T24:00", "2020-03-01T11:60", "2020-12-00T10:00"]) {
    assert.deepEqual(parseReminderTime(v, 0), {ok:false,reason:"invalid"});
  }
  assert.deepEqual(parseReminderTime("2001-03-11T12:24", Date.UTC(2035,5)), {ok:false,reason:"past"});
});
test("resolves future local minute, rejects deleted and repeated DST times", () => {
  const original = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    assert.deepEqual(parseReminderTime("2030-03-10T02:05", 0), {ok:false,reason:"gap"});
    assert.deepEqual(parseReminderTime("2030-11-03T01:05", 0), {ok:false,reason:"overlap"});
    assert.deepEqual(parseReminderTime("2030-11-03T02:05", 0), {ok:true,at:Date.UTC(2030,10,3,7,5)});
    process.env.TZ = "Australia/Lord_Howe";
    assert.deepEqual(parseReminderTime("2030-04-07T01:45", 0), {ok:false,reason:"overlap"});
    assert.deepEqual(parseReminderTime("2030-10-06T02:15", 0), {ok:false,reason:"gap"});
    process.env.TZ = "Asia/Kathmandu";
    assert.deepEqual(parseReminderTime("2035-02-02T08:49", 0), {ok:true,at});
  } finally { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; }
});
