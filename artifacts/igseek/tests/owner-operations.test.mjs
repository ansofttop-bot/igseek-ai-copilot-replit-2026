// Bundle the real owner handler, feature gate and provider entry against an
// isolated fixture. No production DB, owner UID, credentials or network.
import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
const {build}=await import(process.env.IGSEEK_TEST_ESBUILD||"../../api-server/node_modules/esbuild/lib/main.js");
const root=fileURLToPath(new URL("../",import.meta.url));
test("owner operations: real API, confirmation, CAS, restore, emergency runtime and provider gates",async t=>{
  const clean={maintenance:false,paused:false,disabledModels:[],disabledFeatures:[]};
  let row={revision:"1",settings:structuredClone(clean),previous_settings:null},events=[],reads=0,updates=0,failStore=false;
  const actions=new Map(),fetches=[];
  const old=Object.fromEntries(["IGSEEK_OWNER_ENABLED","IGSEEK_OWNER_OPERATIONS_ENABLED","AIKEYS_API_KEY","VERCEL_GIT_COMMIT_SHA","VERCEL_DEPLOYMENT_ID"].map(n=>[n,process.env[n]]));
  Object.assign(process.env,{IGSEEK_OWNER_ENABLED:"true",IGSEEK_OWNER_OPERATIONS_ENABLED:"1",AIKEYS_API_KEY:"fixture-only",VERCEL_GIT_COMMIT_SHA:"a".repeat(40),VERCEL_DEPLOYMENT_ID:"dpl_FIXTURE"});
  t.after(()=>{for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
  class AccessError extends Error{constructor(status,code){super(code);this.status=status;this.code=code;}}
  const db={
    async query(sql,args=[]){
      if(failStore)throw Error("private fixture text");
      if(sql.startsWith("SELECT revision::text, settings,")){reads++;return {rows:[structuredClone(row)]};}
      if(sql.startsWith("SELECT revision::text,operation,"))return {rows:structuredClone(events).reverse()};
      if(sql.startsWith("UPDATE igseek_owner_ops_v1.runtime_settings ")){
        updates++;assert.equal(args.length,2);
        if(row.revision!==args[0])return {rowCount:0,rows:[]};
        row={revision:String(BigInt(row.revision)+1n),settings:JSON.parse(args[1]),previous_settings:row.settings};
        return {rowCount:1,rows:[{revision:row.revision}]};
      }
      if(sql.startsWith("INSERT INTO igseek_owner_ops_v1.events(")){
        events.push({revision:args[0],operation:args[1],created_at:new Date().toISOString()});return {rowCount:1,rows:[]};
      }
      throw Error("Unexpected SQL: "+sql);
    },
  };
  let actionQueue=Promise.resolve();
  globalThis.__ownerOperationsFixture={
    AccessError,db,
    async requireOwner(req){
      const token=req.headers.get("authorization");
      if(token==="Bearer owner-fixture")return {uid:"owner-fixture"};
      throw new AccessError(token==="Bearer coowner-fixture"?403:401,"owner_forbidden");
    },
    ownerJson:(v,status=200)=>Response.json(v,{status}),
    ownerError:e=>Response.json({ok:false,code:e instanceof AccessError?e.code:"owner_service_unavailable"},{status:e instanceof AccessError?e.status:503}),
    async withOwnerTransaction(uid,work){assert.equal(uid,"owner-fixture");return work(db);},
    async prepareOwnerAction(uid,input){
      assert.equal(uid,"owner-fixture");const actionId=randomUUID();
      actions.set(actionId,{value:JSON.stringify(input),state:"prepared"});
      return {actionId,state:"prepared",expiresAt:new Date(Date.now()+60_000).toISOString()};
    },
    runOwnerAction(uid,input,work){
      assert.equal(uid,"owner-fixture");
      const exec=async()=>{
        const {actionId,...fields}=input,action=actions.get(actionId);
        if(!action||action.value!==JSON.stringify(fields))throw new AccessError(409,"owner_confirmation_invalid");
        if(action.state==="succeeded")return {state:"succeeded"};
        const backup=structuredClone(row),history=structuredClone(events);
        try{const result=await work(db);action.state="succeeded";return {state:"succeeded",result};}
        catch(e){row=backup;events=history;throw e;}
      };
      const next=actionQueue.then(exec,exec);actionQueue=next.catch(()=>{});return next;
    },
  };
  t.after(()=>delete globalThis.__ownerOperationsFixture);
  const bundle=await build({stdin:{contents:`
    export { handleOwnerOperations } from "./src/lib/owner-operations";
    export * from "./src/lib/owner-operations-runtime";
    export { callOpenRouterDeepSeekText } from "./src/lib/openrouter-deepseek";
  `,resolveDir:root},platform:"node",bundle:true,format:"cjs",write:false,logLevel:"error",plugins:[{
    name:"owner-operations-fixture",setup(b){
      b.onResolve({filter:/^\.\/(owner-access|owner-store)$/},a=>({path:a.path.slice(2),namespace:"fixture"}));
      b.onLoad({filter:/.*/,namespace:"fixture"},a=>({contents:a.path==="owner-access"?`
        const f=globalThis.__ownerOperationsFixture;
        export const OwnerAccessError=f.AccessError,requireOwner=f.requireOwner,ownerJson=f.ownerJson,ownerError=f.ownerError;
      `:`
        const f=globalThis.__ownerOperationsFixture;
        export const ownerSubsystemEnabled=(env=process.env)=>env.IGSEEK_OWNER_ENABLED==="true";
        export const getOwnerPool=()=>f.db,withOwnerTransaction=f.withOwnerTransaction,
            runOwnerAction=f.runOwnerAction,prepareOwnerAction=f.prepareOwnerAction;
      `}));
    },
  }]});
  const box={exports:{}};new Function("module","exports","require",bundle.outputFiles[0].text)(box,box.exports,createRequire(import.meta.url));
  const {handleOwnerOperations,guardOwnerRuntimeRequest,guardOwnerFeature,ownerTextProviderFetch,ownerBackgroundMayRun,callOpenRouterDeepSeekText}=box.exports;
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    fetches.push([String(url),JSON.parse(init.body).model]);
    return Response.json({choices:[{message:{content:"fixture completion"}}]});
  });
  const call=async(values,token="owner-fixture",method=values?"POST":"GET")=>{
    const resp=await handleOwnerOperations(new Request("https://fixture.invalid/api/owner?section=operations",{
      method,headers:{authorization:"Bearer "+token,"content-type":"application/json"},...(values?{body:JSON.stringify(values)}:{})}));
    return {status:resp.status,...await resp.json()};
  };
  const gate=(path,method="POST")=>guardOwnerRuntimeRequest(new Request("https://fixture.invalid"+path,{method}));
  const preview=(rev,settings)=>call({action:"preview",operation:"configure",expectedRevision:rev,settings});
  const confirm=(rev,settings,id)=>call({action:"configure",expectedRevision:rev,settings,actionId:id,confirm:true});
  assert.equal((await call(null,"coowner-fixture")).status,403);
  assert.equal((await call(null,"not-login")).status,401);
  assert.equal(reads,0);
  process.env.IGSEEK_OWNER_ENABLED="false";
  assert.equal(await gate("/api/chat"),null);
  assert.equal(reads,0);
  process.env.IGSEEK_OWNER_ENABLED="true";
  const first=await call(null);assert.equal(first.ok,true);assert.equal(first.available,true);assert.equal(first.revision,"1");
  assert.equal(first.health.deployment.commit,"a".repeat(40));
  assert.deepEqual(first.controls,{providerSwitch:{available:false,reason:"single_text_provider"},
    deploymentRollback:{available:false,reason:"infrastructure_action_not_configured"}});assert.deepEqual(first.health.provider.observations,[]);
  assert.equal((await preview("1",{...clean,disabledModels:["invalid"]})).status,400);
  assert.equal((await preview("1",{...clean,disabledFeatures:["chat","chat"]})).status,400);
  assert.equal((await preview("1",{...clean,unknown:true})).status,400);
  const settings={...clean,disabledModels:["deepseek-v4-pro"],disabledFeatures:["video"]};
  const p=await preview("1",settings);assert.equal(p.ok,true);assert.equal(p.preview.settings.disabledFeatures[0],"video");assert.equal(updates,0);
  assert.equal((await confirm("1",{...settings,paused:true},p.actionId)).status,409);
  assert.equal((await call({action:"configure",expectedRevision:"1",settings,actionId:p.actionId,confirm:false})).status,400);
  assert.equal(updates,0);
  const stale=await preview("1",{...clean,paused:true});
  const [a,b]=await Promise.all([confirm("1",settings,p.actionId),confirm("1",settings,p.actionId)]);
  assert.equal(a.data.revision,"2");assert.equal(b.data.revision,"2");assert.equal(updates,1);
  assert.equal((await confirm("1",{...clean,paused:true},stale.actionId)).status,409);
  assert.equal(await gate("/api/chat"),null);
  assert.equal((await gate("/api/video/code-studio")).status,503);
  assert.equal((await guardOwnerFeature("video")).status,503); // nested chat-to-video
  assert.equal(await gate("/api/video/status","GET"),null);
  await assert.rejects(ownerTextProviderFetch("deepseek-v4-pro","https://fixture.invalid",{body:"{}"}),e=>e.code==="owner_model_disabled");
  assert.equal(fetches.length,0);
  await ownerTextProviderFetch("deepseek-v4.1-flash","https://fixture.invalid",{body:JSON.stringify({model:"deepseek-v4.1-flash"})});
  assert.equal(fetches.length,1);assert.equal((await call(null)).health.provider.observations[0].state,"headers_ok");
  const paused={...settings,paused:true,maintenance:true},pausePreview=await preview("2",paused);
  assert.equal((await confirm("2",paused,pausePreview.actionId)).data.revision,"3");
  assert.equal((await gate("/api/chat")).status,503);
  assert.equal((await gate("/api/memory","DELETE")).status,503);
  assert.equal((await gate("/api/assistant/cron","GET")).status,503);
  assert.equal(await gate("/api/owner"),null);assert.equal(await gate("/api/health","GET"),null);
  assert.equal(await gate("/api/space","GET"),null);
  assert.equal(await ownerBackgroundMayRun(),false);
  await assert.rejects(ownerTextProviderFetch("deepseek-v4.1-flash","https://fixture.invalid",{body:"{}"}),e=>e.code==="owner_maintenance");
  await callOpenRouterDeepSeekText({tier:"free",messages:[{role:"user",content:"fixture"}]}).catch(()=>null);
  assert.equal(fetches.length,1); // real OpenRouter entry never reaches network
  const restore=await call({action:"preview",operation:"restore",expectedRevision:"3"});
  assert.equal(restore.ok,true);assert.deepEqual(restore.preview.settings,settings);
  const restored=await call({action:"restore",expectedRevision:"3",actionId:restore.actionId,confirm:true});
  assert.equal(restored.data.revision,"4");assert.deepEqual(restored.data.settings,settings);
  assert.equal((await call({action:"restore",expectedRevision:"3",actionId:restore.actionId,confirm:true})).data.revision,"4");
  assert.equal(updates,3);
  assert.deepEqual(restored.data.recentEvents.map(x=>x.operation),["restore","configure","configure"]);
  assert.equal(await ownerBackgroundMayRun(),true);
  failStore=true;
  const unavailable=await call(null);assert.equal(unavailable.available,false);assert.equal(unavailable.health.storage.state,"unavailable");assert.equal(unavailable.settings,null);
  assert.equal((await gate("/api/chat")).status,503);
  assert.equal((await guardOwnerFeature("wave-tts")).status,503);
  assert.equal(await ownerBackgroundMayRun(),false);
  assert.equal(await gate("/api/owner"),null);
  await assert.rejects(ownerTextProviderFetch("deepseek-v4.1-flash","https://fixture.invalid",{body:"{}"}),e=>e.code==="owner_operations_unavailable");
  process.env.IGSEEK_OWNER_OPERATIONS_ENABLED="0";
  assert.equal(await gate("/api/chat"),null);assert.equal(await ownerBackgroundMayRun(),true);
  assert.equal((await call(null)).health.storage.state,"unconfigured");
});
