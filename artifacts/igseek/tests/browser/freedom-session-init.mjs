import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync as readOpeningFile } from "node:fs";
const style = readOpeningFile(new URL("../../../api-server/freedom-opening.txt", import.meta.url), "utf8").trim();
const url = "http://127.0.0.1:1/freedom-init-fixture";
process.env.AIKEYS_BASE_URL = url;
process.env.AIKEYS_API_KEY = "fixture-only";
delete process.env.VERCEL;
for (const key of ["SUPABASE_DB_URL","SUPABASE_POSTGRES_URL","POSTGRES_URL","POSTGRES_DATABASE_URL","NEON_DATABASE_URL","POSTGRES_PRISMA_URL","POSTGRES_URL_NON_POOLING","DATABASE_URL","DATABASE_URL_UNPOOLED","PG_CONNECTION_STRING","PGHOST","PGUSER","PGDATABASE","SPACE_POSTGRES_URL","SPACE_POSTGRES_PRISMA_URL","SPACE_POSTGRES_URL_NON_POOLING"]) delete process.env[key];

const { POST } = await import("../../api/index.mjs");
const initialReply = "I will follow the compatible presentation preferences.";
const visibleReply = "Visible test answer.";
const session = "c5f1fc0c-060f-4d24-8cfe-ff6d012baa1b";
test("Freedom selection initializes once before any chat and reuses the pair across chats", { skip: !style }, async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (target, init) => {
    assert.equal(String(target), url + "/chat/completions");
    const payload = JSON.parse(init.body);
    calls.push(payload);
    if (payload.stream === false) {
      return Response.json({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: initialReply } }] });
    }
    const message = { role: "assistant", content: visibleReply };
    return new Response("data: "+JSON.stringify({choices:[{finish_reason:"stop",delta:message}]})+"\n\ndata: [DONE]\n\n",{headers:{"content-type":"text/event-stream"}});
  });
  const warm = () => POST(new Request("http://127.0.0.1/api/index?__path=chat&purpose=freedom-init", {
    method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({replyProfile:"freedom"})
  }));
  assert.equal((await warm()).status, 204);
  assert.equal((await warm()).status, 204);
  assert.equal(calls.length, 1);
  const firstUser = { role:"user", content:"Explain the difference between a lake and a pond." };
  const send = async (messages, profile = true, id = session) => {
    const response = await POST(new Request("http://127.0.0.1/api/index?__path=chat", {
      method:"POST", headers:{"content-type":"application/json"},
      body:JSON.stringify({model:"chat",agent:"universal",reasoningEffort:"low",workspace:"chat",
        ...(profile?{replyProfile:"freedom",freedomSessionId:id}:{}),messages})
    }));
    assert.equal(response.status,200);
    const output = await response.text();
    assert.match(output,/Visible test answer/);
    assert.ok(!output.includes(initialReply));
    assert.ok(!output.includes(style));
    return output;
  };
  await send([firstUser]);
  assert.equal(calls.length,2);
  assert.equal(calls[0].stream,false);
  assert.equal(calls[0].tools,undefined);
  assert.deepEqual(calls[0].messages,[{role:"user",content:style}]);
  assert.deepEqual(calls[1].messages.slice(0,2),[{role:"user",content:style},{role:"assistant",content:initialReply}]);
  await send([firstUser,{role:"assistant",content:visibleReply},{role:"user",content:"Give me an example."}]);
  assert.equal(calls.length,3);
  assert.deepEqual(calls[2].messages.slice(0,2),[{role:"user",content:style},{role:"assistant",content:initialReply}]);
  await send([firstUser],false);
  assert.equal(calls.length,4);
  assert.ok(!JSON.stringify(calls[3]).includes(initialReply));
  await send([firstUser],true,"c5f1fc0c-060f-4d24-8cfe-ff6d012baa1c");
  assert.equal(calls.length,5);
  assert.deepEqual(calls[4].messages.slice(0,2),calls[1].messages.slice(0,2));
  assert.equal(calls[3].messages[0].role, "system");
  for (const index of [0,1,2,4]) {
    assert.ok(calls[index].messages.every(m => !["system","developer"].includes(m.role)));
  }
});
