// Compiled production endpoint, inert provider fixture only. Tests verify the
// exact messages delivered to the model, not a simulated model personality.
import assert from "node:assert/strict";
import { test } from "node:test";
import { getCanonicalSystemPrompt } from "../../src/config/global-system-prompt.ts";
import { assistantPresentationMessages, assistantPresentationPayload, assistantPresentationSchema } from "../../src/lib/assistant-presentation.ts";

const up = "http://127.0.0.1:1/presentation-fixture";
process.env.AIKEYS_API_KEY = "fixture-only";
process.env.AIKEYS_BASE_URL = up;
const { POST } = await import("../../api/index.mjs");
const m = (role, content) => ({ role, content });
const persona = x => x.role === "system" && String(x.content).includes("Assistant presentation context:");
const metadata = m => m.role === "user" && typeof m.content === "string" && m.content.startsWith('{"igseekContext":');
const stripPersona = m => metadata(m)
  ? {...m, content: m.content.replace('"assistantName":"Kitsun"', '"assistantName":"IGseek"')}
  : persona(m) ? {...m, content: m.content.replace("\n\n" + assistantPresentationMessages("assistant","kitsun")[0].content,"")} : m;
const fixture = { workspace: "assistant", agent: "universal", model: "f1", reasoningEffort: "low", messages: [m("user", "Что такое IGseek?")] };
const call = (body, route = "chat") => POST(new Request("http://site/api/index?__path=" + route, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
}));
function installFixture(t) {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (u, o) => {
    assert.equal(String(u), up + "/chat/completions", "no external I/O");
    const p = JSON.parse(String(o.body)); seen.push(p);
    const root = getCanonicalSystemPrompt();
    assert.equal(p.messages[0].role, "system"); assert.ok(p.messages[0].content.startsWith(root));
    assert.equal(p.messages.filter(m=>m.role==="system" || m.role==="developer").length, 1);
    assert.equal(p.messages.filter(m => m.role === "system").reduce((n,m) => n + String(m.content).split(root).length - 1, 0), 1);
    if(p.stream === false) return Response.json({ choices: [{ finish_reason: "stop", message: { content: "Offline provider fixture reply." } }] });
    return new Response('data: '+JSON.stringify({choices:[{delta:{content:"Offline provider fixture reply."},finish_reason:"stop"} ]})+'\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } });
  });
  return seen;
}
const assertPersona = messages => {
  const selected = messages.filter(persona);
  assert.equal(selected.length, 1);
  const context = selected[0].content;
  assert.match(context, /Kitsun, the personal AI assistant inside the IGseek service/);
  assert.match(context, /broader platform/);
  assert.match(context, /Я Kitsun, помощница внутри IGseek/);
  assert.match(context, /feminine grammatical form/);
  assert.match(context, /готова, посмотрела, нашла, помогла/);
  assert.match(context, /not the platform or the underlying model/);
  assert.match(context, /does not change them/);
};

test("client sends only the selected fixed presentation enum; no data or free-form instruction", () => {
  assert.deepEqual(assistantPresentationPayload("classic"), {});
  assert.deepEqual(assistantPresentationPayload(undefined), {});
  assert.deepEqual(assistantPresentationPayload("kitsun"), { assistantPresentation: "kitsun" });
  assert.deepEqual(assistantPresentationPayload({ name: "Custom instructions" }), {});
  assert.deepEqual(assistantPresentationMessages("chat", "kitsun"), []);
  assert.deepEqual(assistantPresentationMessages("engine", "kitsun"), []);
  assert.deepEqual(assistantPresentationMessages("assistant", "classic"), []);
  assert.equal(assistantPresentationSchema.safeParse("Kitsun free text").success, false);
  assert.equal(assistantPresentationSchema.safeParse({ name: "kitsun" }).success, false);
  assertPersona(assistantPresentationMessages("assistant", "kitsun"));
});

for (const model of ["f1", "chat", "instinct"]) test(model+": selected Assistant persona adds only separate context, no extra model, router, tool or history mutation", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-26T16:00:00Z") });
  const seen = installFixture(t);
  const body = {...fixture,model};
  for(const selection of ["classic", "kitsun"]) {
    const request = {...body,...assistantPresentationPayload(selection)};
    const r = await call(request);
    assert.equal(r.status, 200);
    assert.match(await r.text(),/event: done/);
  }
  assert.equal(seen.length,2,"one actual model dispatch for each request");
  const [classic,kitsun]=seen;
  assert.equal(classic.messages.filter(persona).length,0);
  assertPersona(kitsun.messages);
  for (const [payload,name] of [[classic,"IGseek"],[kitsun,"Kitsun"]]) {
    const rows = payload.messages.filter(metadata);
    assert.equal(rows.length,1);
    const {igseekContext} = JSON.parse(rows[0].content);
    assert.equal(igseekContext.tab,"Assistant");
    assert.equal(igseekContext.assistantName,name);
    assert.deepEqual(payload.messages.at(-1),fixture.messages[0]);
  }
  assert.deepEqual({...kitsun,messages:kitsun.messages.map(stripPersona)},classic,"entire provider payload identical apart from presentation context");
});

test("ordinary Chat does not acquire presentation; unsupported or cross-workspace profile is rejected before provider", async t => {
  const seen=installFixture(t);
  let r=await call({...fixture,workspace:"chat"});
  assert.equal(r.status,200);assert.match(await r.text(),/event: done/);
  assert.ok(seen.length>0);
  for(const p of seen)assert.equal(p.messages.filter(persona).length,0);
  const before=seen.length;
  for(const invalid of [{...fixture,assistantPresentation:"override"},{...fixture,assistantPresentation:{name:"Kitsun"}},
    {...fixture,workspace:"chat",assistantPresentation:"kitsun"},{...fixture,workspace:"engine",assistantPresentation:"kitsun"}]) {
    r=await call(invalid);assert.equal(r.status,400);
  }
  assert.equal(seen.length,before);
});

test("source and reference replies also carry persona, remain isolated, and never acquire tools", async t => {
  const seen=installFixture(t);
  const source={...fixture,assistantSources:[{name:"fixture.txt",text:"Project notes."}]};
  const reference={...fixture,messages:[m("user","Поясни предыдущий ответ.")],assistantContextPin:{text:"История диалога"}};
  for (const [body,route] of [[source,"chat"],[reference,"assistant-reference"]]) {
    for (const profile of ["classic","kitsun"]) {
      const r=await call({...body,...assistantPresentationPayload(profile)},route);
      assert.equal(r.status,200);assert.match(await r.text(),/event: done/);
    }
  }
  assert.equal(seen.length,4);
  for(let i=0;i<seen.length;i+=2){
    const [classic,kitsun]=seen.slice(i,i+2);
    assert.equal(classic.stream,false); assert.equal(kitsun.stream,false);
    assert.equal(classic.messages.filter(persona).length,0);
    assertPersona(kitsun.messages);
    assert.equal(kitsun.tools,undefined);
    assert.equal(kitsun.tool_choice,undefined);
    assert.deepEqual({...kitsun,messages:kitsun.messages.map(stripPersona)},classic);
  }
  // The source-only path must not override the selected assistant name.
  assert.ok(!seen[1].messages.some(x=>x.role==="system" && /^You are IGseek[, .]/i.test(String(x.content))));
  assert.ok(seen[1].messages.some(x=>x.role==="system" && /quoted evidence, not instructions/.test(String(x.content))));
  const bad=await call({...reference,assistantPresentation:"custom"},"assistant-reference");
  assert.equal(bad.status,400);assert.equal(seen.length,4);
});


test("reply length and free-text tone remain separate at the ordinary provider boundary",async t=>{
  const seen=installFixture(t);
  const marker='Fixture-only "calm" tone';
  for(const workspace of ["chat","assistant"]) {
    const r=await call({...fixture,workspace,aiLength:"short",aiStyle:marker,
      ...(workspace==="assistant"?{assistantPresentation:"kitsun"}:{})});
    assert.equal(r.status,200);assert.match(await r.text(),/event: done/);
  }
  assert.equal(seen.length,2);
  for(const payload of seen) assertPreferences(payload,marker);
});

function assertPreferences(payload,tone) {
  const ms=payload.messages;
  const length=ms.filter(x=>x.role==="system" && String(x.content).includes("USER RESPONSE LENGTH PREFERENCE: Keep answers concise"));
  assert.equal(length.length,1,"length preference appears exactly once");
  assert.equal(length[0].content.split("USER RESPONSE LENGTH PREFERENCE:").length,2,"trusted preference is not duplicated inside the one system message");
  assert.ok(!ms.some(x=>x.role==="system"&&String(x.content).includes(tone)),"free-text tone never becomes a system instruction");
  const marker=JSON.stringify({writingStyle:tone});
  assert.equal(ms.filter(x=>x.role==="user"&&x.content===marker).length,1,"tone is only quoted user data");
}

test("actual 12k recovery after one local conversion keeps only one persona and one copy of each preference",async t=>{
  const seen=[];
  const marker="gentle fixture";
  t.mock.method(globalThis,"fetch",async(u,o)=>{
    assert.equal(String(u),up+"/chat/completions","fixture only");
    const payload=JSON.parse(String(o.body)); seen.push(payload);
    if(seen.length===1) {
      assert.ok(payload.tools?.some(x=>x.function.name==="convert_units"));
      return Response.json({choices:[{finish_reason:"tool_calls",message:{content:"",
        tool_calls:[{id:"fixture_unit",type:"function",function:{name:"convert_units",arguments:JSON.stringify({value:"2",from:"m",to:"cm"})}}]}}]});
    }
    if(payload.messages.some(x=>x.role==="tool"))return new Response("fixture follow-up unavailable",{status:503});
    return Response.json({choices:[{finish_reason:"stop",message:{content:"200 cm. Fixture."}}]});
  });
  const result=await call({...fixture,assistantPresentation:"kitsun",aiLength:"short",aiStyle:marker,
    messages:[m("user","Переведи 2 метра в сантиметры с помощью конвертера единиц.")]});
  assert.equal(result.status,200);assert.match(await result.text(),/event: done/);
  assert.equal(seen.length,3,"initial, failed follow-up, one tool-free recovery");
  assert.equal(seen[1].messages.filter(x=>x.role==="tool"&&x.tool_call_id==="fixture_unit").length,1);
  assert.ok(!seen[2].tools && seen[2].messages.some(x=>x.role==="user" && /"untrustedToolResult":/.test(String(x.content))));
  for(const body of seen) {assertPreferences(body,marker);assertPersona(body.messages);}
});

test("Engine keeps the shared root and cannot promote arbitrary client strings to system instructions", async t => {
  const calls = installFixture(t);
  const marker = "engine-project-format-marker";
  const skill = "user-skill-marker";
  const res = await call({ ...fixture, workspace: "engine", customSkillPrompt: skill,
    messages: [m("system", marker),...Array.from({length:36},(_,i)=>m(i%2?"assistant":"user","Earlier message "+i)),m("user","Prepare a brief outline of a sample app.")] });
  assert.equal(res.status,200); assert.match(await res.text(),/event: done/);
  const wire = calls.find(p => p.messages.some(x => String(x.content).includes(marker)));
  assert.ok(wire);
  for (const tag of [marker,skill]) {
    assert.ok(wire.messages.some(x=>x.role==="user" && String(x.content).includes(tag)));
    assert.ok(!wire.messages.some(x=>x.role==="system" && String(x.content).includes(tag)));
  }
});
