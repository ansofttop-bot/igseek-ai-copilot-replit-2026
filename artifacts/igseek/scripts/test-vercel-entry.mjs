import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as rootApi from "../../../api/[...path].mjs";
import * as appApi from "../api/index.mjs";
import * as handlers from "../server/_handlers.mjs";
assert.equal(handlers.IGSEEK_HANDLER_BUILD_ID,"igseek-global-stability-v2");
for(const name of ["handleChatPost","handleChatWithVideoOrTextPost","handleVideoRequest","handleWaveTtsPost","handleLocalModelsRequest","searchWebImages","buildSkillsPromptBlock","getSkillById"]){
  assert.equal(typeof handlers[name],"function",name);
}
for(const api of [rootApi,appApi]){
  assert.equal((await api.GET(new Request("https://example.invalid/api/health"))).status,200);
  assert.equal((await api.GET(new Request("https://example.invalid/api/index?__path=assistant/cron"))).status,401);
  assert.equal((await api.POST(new Request("https://example.invalid/api/index?__path=assistant",{method:"POST",body:JSON.stringify({action:"status"})}))).status,401);
  assert.deepEqual(await (await api.GET(new Request("https://example.invalid/api/health"))).json(),{ok:true});
  assert.equal((await api.POST(new Request("https://example.invalid/api/index?__path=telegram/igseek",{method:"POST"}))).status,404);
  const studio=await api.GET(new Request("https://example.invalid/api/video/studio"));
  assert.equal(studio.status,200);
  const sandbox=studio.headers.get("content-security-policy")?.split(";").find(d=>d.trim().startsWith("sandbox "));
  assert.deepEqual(sandbox?.trim().split(/\s+/).slice(1).sort(),["allow-downloads","allow-scripts"]);
  const catalog=await api.GET(new Request("https://example.invalid/api/skills"));
  assert.equal(catalog.status,200);
  const skills=(await catalog.json()).skills;
  assert.ok(skills.some(s=>s.id==="frontend-design"));
  assert.ok(!skills.some(s=>s.id==="project-map"));
  assert.match(handlers.getProjectMapDigest(),/IGSEEK PROJECT MAP/);
  const skill=await api.GET(new Request("https://example.invalid/api/skills?id=project-map"));
  assert.equal(skill.status,404);
  assert.equal((await api.GET(new Request("https://example.invalid/api/skills?id=PROJECT-MAP"))).status,404);
  assert.equal((await api.GET(new Request("https://example.invalid/api/skills?id=frontend-design"))).status,200);
  assert.equal((await api.GET(new Request("https://example.invalid/api/not-a-route"))).status,404);
}
for(const file of ["../api/index.mjs","../api/_skills.mjs","../../../api/[...path].mjs","../../../api/_skills.mjs"]){
  const source=await readFile(new URL(file,import.meta.url),"utf8");
  assert.doesNotMatch(source,/from\s+['"][^'"]+\.tsx?['"]/,"Raw TypeScript import in "+file);
}

// Test both layouts without relying on third-party network availability.
const originalFetch=globalThis.fetch;
try {
  for (const api of [rootApi,appApi]) {
    const request=()=>new Request("https://example.invalid/api/index?__path=photo-search&q=cute+domestic+cat+photo");
    globalThis.fetch=async (input,init)=>{
      const url=new URL(input);
      if(url.hostname==="thumb.wikimedia.org"){
        assert.equal(init.redirect,"error");
        return new Response(new Uint8Array([255,216,255]),{status:206,headers:{"content-type":"image/jpeg"}});
      }
      if(url.pathname.includes("/summary/")) return Response.json({type:"standard",title:"Cat",thumbnail:{source:"https://thumb.wikimedia.org/wikipedia/commons/thumb/cat.jpg"}});
      return Response.json({error:{code:"busy"}});
    };
    const result=await api.GET(request());
    assert.equal(result.status,200);
    assert.equal((await result.json()).photos[0].title,"Cat");
    globalThis.fetch=async()=>new Response(null,{status:503});
    assert.equal((await api.GET(request())).status,503);
    assert.equal((await api.GET(new Request("https://example.invalid/api/photo-search?q=cat&limit=oops"))).status,400);
  }
} finally { globalThis.fetch=originalFetch; }

// Exercise the real chat router and event stream without spending any provider quota.
const priorKey = process.env.AIKEYS_API_KEY;
const priorUrl = process.env.AIKEYS_BASE_URL;
process.env.AIKEYS_API_KEY = "local-contract-fixture";
process.env.AIKEYS_BASE_URL = "https://provider.invalid/v1";
try {
  let systemPrompt = "";
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.hostname === "provider.invalid") {
      const body = JSON.parse(init.body);
      systemPrompt = body.messages[0].content;
      const frame = JSON.stringify({ choices: [{ delta: { content: "OK" }, finish_reason: "stop" }] });
      return new Response("data: " + frame + "\n\ndata: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
    }
    if (url.hostname === "thumb.wikimedia.org") {
      return new Response(new Uint8Array([255, 216, 255]), { status: 206, headers: { "content-type": "image/jpeg" } });
    }
    if (url.pathname.includes("/summary/")) return Response.json({
      type: "standard", title: "Кошка", thumbnail: { source: "https://thumb.wikimedia.org/wikipedia/commons/thumb/cat.jpg" },
    });
    return new Response(null, {status:503});
  };
  const chat = async content => {
    const response = await rootApi.POST(new Request("https://example.invalid/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "chat", messages: [{ role: "user", content }] }),
    }));
    assert.equal(response.status, 200);
    const events = await response.text();
    assert.match(events, /event: done/);
    assert.doesNotMatch(events, /event: error|IGSEEK PROJECT MAP/);
    return events;
  };
  const events = await chat("Ладно просто покажи кота");
  assert.equal(events.match(/event: web_image/g)?.length, 1);
  assert.match(events, /"title":"Кошка"/);
  assert.doesNotMatch(systemPrompt, /IGSEEK PROJECT MAP/);
  await chat("Как устроен IGseek");
  assert.match(systemPrompt, /IGSEEK PROJECT MAP/);
} finally {
  globalThis.fetch = originalFetch;
  if (priorKey === undefined) delete process.env.AIKEYS_API_KEY;
  else process.env.AIKEYS_API_KEY = priorKey;
  if (priorUrl === undefined) delete process.env.AIKEYS_BASE_URL;
  else process.env.AIKEYS_BASE_URL = priorUrl;
}
console.log("Vercel JS entry, both root layouts, health, skills, streamed chat and photo checks passed");
