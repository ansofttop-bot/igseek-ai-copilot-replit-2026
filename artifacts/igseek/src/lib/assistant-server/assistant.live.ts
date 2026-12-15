import { getAiKeysApiKey, getAiKeysBaseUrl } from "../deepseek-models";
// Opt-in provider smoke tests. Google responses are fixtures, never real account data.
// KeyVault24 requests are real and may consume provider credit. No Google mutation is allowed.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { getPostgresPool } from "../../db/postgres";
import { defaultSettings, initStore, localClock, read } from "./store";
import { briefing, buildPlan, draft, inbox } from "./intelligence";
import type { AssistantPlan } from "../assistant-contract";

const owner = `assistant-live-${randomUUID()}`;
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url.startsWith("https://www.googleapis.com/")) {
    assert.ok(!init?.method || init.method === "GET", "A smoke test must not mutate Google data");
    const data = url.includes("/calendar/v3/") ? {items:[]}
      : url.includes("/tasks/v1/users/") ? {items:[{id:"test-list"}]}
      : url.includes("/tasks/v1/lists/") ? {items:[{id:"test-task",title:"Проверить тестовый отчёт",status:"needsAction",due:`${localClock("Europe/Moscow").date}T00:00:00.000Z`}]}
      : url.includes("/messages?") ? {messages:[{id:"test-email",threadId:"test-thread"}]}
      : url.includes("/messages/test-email") ? {id:"test-email",threadId:"test-thread",snippet:"Подтвердите, пожалуйста, получение тестового отчёта.",payload:{headers:[{name:"Subject",value:"Тестовый отчёт"},{name:"From",value:"colleague@example.invalid"},{name:"Message-ID",value:"<test@example.invalid>"}]}}
      : null;
    assert.notEqual(data,null,"Unexpected Google fixture request");
    return new Response(JSON.stringify(data),{headers:{"content-type":"application/json"}});
  }
  // Only the configured KeyVault24 gateway may receive the synthetic AI prompt.
  assert.ok(url.startsWith(getAiKeysBaseUrl()+"/"));
  return realFetch(input,init);
};
after(async()=>{
  globalThis.fetch=realFetch;
  await getPostgresPool().query("DELETE FROM igseek_assistant_records WHERE owner_id=$1",[owner]);
  await getPostgresPool().end();
});
test("live KeyVault24: briefing returns validated priorities with fixture source IDs",async()=>{
  assert.ok(getAiKeysApiKey(),"AIKEYS_API_KEY or KEYVAULT24_API_KEY must be configured");
  await initStore();
  const result=await briefing(owner,"fixture-only",defaultSettings());
  assert.ok(result.summary.length>0);
  assert.ok(result.priorities.every(p=>result.sources.some(s=>s.id===p.sourceId)));
  assert.equal(result.sources.length,2);
});
test("live KeyVault24: Inbox Zero classifies synthetic email",async()=>{
  const result=await inbox(owner,"fixture-only","Europe/Moscow");
  assert.equal(result.items.length,1);
  assert.equal(result.items[0].sourceId,"email:test-email");
  assert.ok(["reply","important","later"].includes(result.items[0].priority));
});
test("live KeyVault24: reply stays a saved, unexecuted draft",async()=>{
  const result=await draft(owner,"email:test-email","Кратко и вежливо, без выдуманных обещаний.");
  assert.equal(result.steps[0].kind,"email");
  assert.equal(result.steps[0].to,"colleague@example.invalid");
  assert.ok(result.steps[0].body.length>0);
  assert.equal(Object.keys(result.results).length,0);
  assert.ok(await read<AssistantPlan>(owner,`plan:${result.id}`));
});
test("live KeyVault24: Autopilot produces a validated multi-step plan, not side effects",async()=>{
  const result=await buildPlan(owner,"Создай задачу «Подготовить тестовый отчёт» со сроком 2030-01-02, затем подготовь письмо на colleague@example.invalid с темой «Тест» и текстом «Отчёт будет подготовлен». Только план.","Europe/Moscow");
  assert.ok(result.steps.some(s=>s.kind==="task"));
  assert.ok(result.steps.some(s=>s.kind==="email"));
  assert.equal(Object.keys(result.results).length,0);
  assert.equal(result.reviewed,undefined);
});
