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
  const catalog=await api.GET(new Request("https://example.invalid/api/skills"));
  assert.equal(catalog.status,200);
  assert.ok((await catalog.json()).skills.some(s=>s.id==="project-map"));
  const skill=await api.GET(new Request("https://example.invalid/api/skills?id=project-map"));
  assert.equal(skill.status,200);
  assert.equal((await skill.json()).id,"project-map");
  assert.equal((await api.GET(new Request("https://example.invalid/api/not-a-route"))).status,404);
}
for(const file of ["../api/index.mjs","../api/_skills.mjs","../../../api/[...path].mjs","../../../api/_skills.mjs"]){
  const source=await readFile(new URL(file,import.meta.url),"utf8");
  assert.doesNotMatch(source,/from\s+['"][^'"]+\.tsx?['"]/,"Raw TypeScript import in "+file);
}
console.log("Vercel JS entry, both root layouts, health and skills checks passed");
