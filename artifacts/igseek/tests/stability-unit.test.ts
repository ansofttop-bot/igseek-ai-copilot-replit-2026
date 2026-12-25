import test from "node:test";
import assert from "node:assert/strict";
import { SseDecoder, readTextDelta } from "../src/lib/sse-decoder.ts";
import { createToolReporter, toolNames } from "../src/lib/tool-activity.ts";

test("each tool emits one start and one terminal event, never after abort", () => {
  const controller = new AbortController();
  const frames: unknown[] = [];
  const start = createToolReporter((kind, data) => {
    assert.equal(kind, "tool_activity");
    frames.push(JSON.parse(data));
  }, controller.signal);
  for (const [index, tool] of toolNames.entries()) {
    const finish = start(tool);
    finish(true);
    finish(false);
    assert.deepEqual(frames.slice(-2), [
      { id: index + 1, tool, state: "running" },
      { id: index + 1, tool, state: "complete" },
    ]);
  }
  const finish = start("web_search");
  controller.abort();
  finish(true);
  assert.equal(frames.length, toolNames.length * 2 + 1);
});
import { cleanAssistantMarkdown } from "../src/lib/assistant-markdown.ts";
import { explicitPhotoSubject, photoMatches, safePhotoUrl, photoSearchTerm } from "../src/lib/photo-relevance.ts";
import { createVideoProof, verifyVideoProof } from "../src/lib/video-access.ts";
test("SSE: arbitrary UTF8 chunks, CRLF split, comments, multiple data lines and EOF",()=>{
 const text=': ping\r\nevent: delta\r\ndata: "Привет 🌍"\r\n\r\nevent: done\ndata: 1\n\n';
 const bytes=new TextEncoder().encode(text);const d=new SseDecoder();const events=Array.from(bytes).flatMap(b=>d.push(new Uint8Array([b]))).concat(d.push(undefined,true));
 assert.deepEqual(events,[{event:"delta",data:'"Привет 🌍"'},{event:"done",data:"1"}]);assert.equal(readTextDelta(events[0].data),"Привет 🌍");
});
test("SSE event names do not leak across frames",()=>{const d=new SseDecoder();assert.deepEqual(d.push(new TextEncoder().encode("event: delta\ndata: one\n\ndata: two\n\n")), [{event:"delta",data:"one"},{event:"message",data:"two"}]);});
test("strip provider control syntax while preserving code and Markdown",()=>{
 assert.equal(cleanAssistantMarkdown("<think>internal\nnotes</think>\n##Заголовок\n**важно**\n[[PHOTO: test]]\n```ts\nconst x = '<think>';\n```"),"\n\n## Заголовок\n**важно**\n\n```ts\nconst x = '<think>';\n```");
 assert.equal(cleanAssistantMarkdown("Use `<think>` literally"),"Use `<think>` literally");
 assert.equal(cleanAssistantMarkdown("** жирный **"),"**жирный**");
 assert.equal(cleanAssistantMarkdown("<think>\n```\nprivate reasoning\n```\n</think>\nAnswer"),"\n\n\n\n\nAnswer");
});
test("photos distinguish retrieval from generation, reject unrelated titles and insecure URLs",()=>{
 assert.equal(explicitPhotoSubject("Покажи фото красной панды"),"красной панды");
 assert.equal(explicitPhotoSubject("Нарисуй фото панды"),null);
 assert.equal(explicitPhotoSubject("Ладно просто покажи кота"),"кота");
 assert.equal(explicitPhotoSubject("Покажи мне фотку лысой обезьяны"),"лысой обезьяны");
 assert.equal(photoMatches("cute domestic cat photo","Cat"),true);
 assert.equal(photoMatches("кот домашний фото","Кошка"),true);
 assert.equal(photoMatches("лысой обезьяны","обезьяна"),false);
 assert.equal(explicitPhotoSubject("Покажи мне реальное фото осла!"),"осла");
 assert.equal(explicitPhotoSubject("Сгенерируй фото осла"),null);
 assert.equal(explicitPhotoSubject("Покажи фото осла и расскажи о нём"),"осла");
 assert.equal(photoSearchTerm("осла"),"осел");
 assert.equal(photoMatches("осла","Домашний осёл"),true);
 assert.equal(photoMatches("осла","Серый волк"),false);
 assert.equal(photoMatches("кота","Чёрный кот"),true);
 assert.equal(photoMatches("красной панды","Красная панда"),true);
 assert.equal(photoMatches("красная панда","Красная поляна Панда Парк Фото 12"),false);
 assert.equal(photoMatches("red panda","Giant panda"),false);
 assert.equal(photoMatches("red panda","Himalayan red panda 2024"),true);
 assert.equal(photoMatches("Mars rover","Mars chocolate bar"),false);
 assert.equal(safePhotoUrl("http://example.org/a.jpg"),false);assert.equal(safePhotoUrl("https://example.org/icon.svg"),false);
});
test("video capability is scoped to job, signed and expires",()=>{
 process.env.VIDEO_PLAYBACK_SECRET="fixture-secret-for-tests-only";
 const token=createVideoProof("job-1","owner-a",1000);
 assert.deepEqual(verifyVideoProof(token,"job-1",1001),{owner:"owner-a"});
 assert.equal(verifyVideoProof(token,"job-2",1001),null);
 assert.equal(verifyVideoProof(token+"x","job-1",1001),null);
 assert.equal(verifyVideoProof(token,"job-1",1000+8*86400000),null);
});

test("tool display ignores unknown and stale events, and closes on cancellation or EOF", async () => {
  const { applyActivityFrame, settleActivities } = await import("../src/lib/tool-activity.ts");
  const frame = (state: string, id = 1, tool = "web_search") => JSON.stringify({ state, id, tool });
  const first = applyActivityFrame(undefined, frame("running"));
  for (const bad of ["", "null", frame("complete", 2), frame("running", 2, "other"), frame("failed", 1, "skill")]) {
    assert.equal(applyActivityFrame(first, bad), first);
  }
  assert.equal(settleActivities(first, true)?.[0].state, "cancelled");
  assert.equal(settleActivities(first, true)?.[0].unconfirmed, undefined);
  const uncertain = settleActivities(first, false);
  assert.equal(uncertain?.[0].state, "failed"); // legacy transport/persistence compatibility
  assert.equal(uncertain?.[0].unconfirmed, true);
  assert.equal(settleActivities(uncertain, false), uncertain);
  const explicitFailure = applyActivityFrame(first, JSON.stringify({id:1,tool:"web_search",state:"failed",unconfirmed:true}));
  assert.equal(explicitFailure[0].state, "failed");
  assert.equal(explicitFailure[0].unconfirmed, undefined); // metadata cannot be injected from a stream
  assert.equal(settleActivities(explicitFailure, false), explicitFailure);
  assert.equal(applyActivityFrame(uncertain, frame("complete")), uncertain);
  const completed = applyActivityFrame(first, frame("complete"));
  assert.equal(applyActivityFrame(completed, frame("running")), completed);
  assert.equal(settleActivities(completed, false), completed);
});
