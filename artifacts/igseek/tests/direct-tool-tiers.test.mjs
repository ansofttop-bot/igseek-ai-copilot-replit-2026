import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {build} from "../../api-server/node_modules/esbuild/lib/main.js";
import {owner,accountHeaders,localAuthority} from "./fixtures/tool-account.mjs";

const root=fileURLToPath(new URL("../",import.meta.url));
process.env.SUBSCRIPTION_SIGNING_SECRET="a-local-test-secret-used-only-in-this-suite";
const buildFile=await readFile(new URL("../../api-server/build.mjs",import.meta.url),"utf8");
const external=JSON.parse(buildFile.match(/const external = (\[[\s\S]*?\]);/)[1].replace(/,(\s*\])/g,"$1"));
const temp=await mkdtemp("/tmp/igseek-direct-entitlements-");
process.env.DATA_DIR=temp;
const paths={handleFlowRequest:"routes/api/flow",handleAssistantBrowserControl:"lib/assistant-browser-control",handleVideoRequest:"routes/api/studio-routes",handleChatWithVideoOrTextPost:"routes/api/studio-routes",handleWaveTtsPost:"routes/api/studio-routes",handleTranscribePost:"routes/api/transcribe",withMemoryCapacity:"lib/memory-server",handleSyncRequest:"routes/api/sync",signSubscriptionProof:"lib/subscription-server",flowStepFeature:"lib/direct-tool-access",isGitHubWrite:"lib/direct-tool-access"};
const built=await build({stdin:{contents:Object.entries(paths).map(([name,path])=>'export {'+name+'} from "./src/'+path+'";').join("\n"),resolveDir:root},platform:"node",bundle:true,format:"cjs",write:false,external,logLevel:"error",
 plugins:[{name:"router-fixture",setup(b){b.onResolve({filter:/^@tanstack\/react-router$/},()=>({path:"router",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:"export const createFileRoute=()=>x=>x;"}));}}]});
const box={exports:{}};new Function("module","exports","require","__dirname","__filename",built.outputFiles[0].text)(box,box.exports,createRequire(import.meta.url),root,fileURLToPath(import.meta.url));const f=box.exports;
const req=(path,body,headers=accountHeaders(),method="POST")=>new Request("https://fixture.invalid/api/"+path,{method,headers:{"content-type":"application/json",...headers},...(method==="POST"?{body:JSON.stringify(body)}:{})});
const paid=(tier)=>({...accountHeaders(),"x-igseek-sub-proof":f.signSubscriptionProof({uid:owner,plan:tier,txnId:"tier-"+tier,startedAt:Date.now()-1000,expiresAt:Date.now()+3600000,durationDays:1})});
let memoryIds=[];
globalThis.fetch=async (u,o)=>{
 if (String(u).includes(":runQuery")) return Response.json(memoryIds.length ? memoryIds.map(id=>({document:{name:"projects/fixture/databases/x/documents/memories/"+id}})) : [{readTime:"2025-01-01T10:00:00Z"}]);
 const ret=localAuthority(u); if(ret)return ret;
 throw Error("Unexpected external access");
};
test.after(()=>rm(temp,{force:true,recursive:true}));

test("direct handlers reject Free tools before dispatch even with an unverified tier in the request",async()=>{
 const spoof={...accountHeaders(),"x-igseek-sub-proof":"fake","x-igseek-tier":"ultra"};
 const requests=[
 [f.handleFlowRequest,"flow",{action:"terminal",command:"pwd",tier:"ultra"}],
 [f.handleFlowRequest,"flow",{action:"run_step",step:{tool:"terminal"},taskContext:{resourceTier:"ultra"}}],
 [f.handleFlowRequest,"flow",{action:"run_step",step:{tool:"web_monitor"},taskContext:{}}],
 [f.handleFlowRequest,"flow",{action:"run_step",step:{tool:"github",toolParams:{action:"create_issue"}},taskContext:{}}],
 [f.handleFlowRequest,"flow",{action:"plan",autonomy:"autopilot",goal:"plan my day"}],
 [f.handleVideoRequest,"video/code-studio",{prompt:"A trailer"}],
 [f.handleChatWithVideoOrTextPost,"chat",{messages:[{role:"user",content:"Generate a video via code about an igloo."}]}],
 [f.handleTranscribePost,"transcribe",{}],
 [f.handleWaveTtsPost,"wave/tts",{}],
 ];
 for(const [fn,path,body] of requests){const r=await fn(req(path,body,spoof));assert.equal(r.status,403,path+":"+JSON.stringify(body)+":"+await r.clone().text());assert.equal((await r.json()).code,"tool_tier_required");}
});
test("Video Studio rejects anonymous creation, accepts signed Pro/Ultra, and keeps shared playback public", async()=>{
 const spec={title:"Example",bpm:120,accent:"#fff",resolution:"720p",fps:30,scenes:[{bg:"#111",fg:"#fff",accent:"#555",duration:2,headline:"Example",style:"float"}]};
 assert.equal((await f.handleVideoRequest(req("video/code-studio",{spec},{}))).status,401);
 for(const tier of ["pro","ultra"]){ const r=await f.handleVideoRequest(req("video/code-studio",{spec},paid(tier)));assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).spec.title,"Example");}
 assert.equal((await f.handleVideoRequest(req("video/studio",null,{},"GET"))).status,200);
});
test("Free on the twelfth memory: updates and deletion stay available, creation and sync cap cannot be bypassed",async()=>{
 memoryIds=Array.from({length:12},(_,i)=>"fact"+i);const token=accountHeaders().authorization.slice(7);let writes=0;
 const go=id=>f.withMemoryCapacity(owner,token,"free",id,async()=>++writes);
 await assert.rejects(go(null),e=>e.code==="free_memory_full");assert.equal(await go("fact5"),1);
 const r=await f.handleSyncRequest(req("sync",{action:"upsert",collection:"memories",docId:"new",data:{content:"x"}}));assert.equal(r.status,429,await r.clone().text());
 memoryIds.pop();assert.equal(await go(null),2);
 memoryIds.push("last");assert.equal(await f.withMemoryCapacity(owner,token,"pro",null,async()=>++writes),3);
});
test("Free manual Google and library/search stay available; write classification is deny-by-default",()=>{
 for(const t of ["web_search","email","calendar","library"])assert.equal(f.flowStepFeature(t),null);
 assert.equal(f.flowStepFeature("github","contents"),null);
 assert.equal(f.isGitHubWrite("new_operation_not_yet_classified"),true);
});
