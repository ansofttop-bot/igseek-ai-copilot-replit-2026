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
  assert.deepEqual(await (await api.GET(new Request("https://example.invalid/api/health"))).json(),{ok:true});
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
console.log("Vercel JS entry, both root layouts, health and skills checks passed");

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
      if(url.pathname.includes("/summary/")) return Response.json({title:"Cat",thumbnail:{source:"https://thumb.wikimedia.org/wikipedia/commons/thumb/cat.jpg"}});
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
