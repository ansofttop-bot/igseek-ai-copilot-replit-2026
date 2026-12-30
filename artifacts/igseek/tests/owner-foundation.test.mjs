// Owner foundation fixture: no production database, Firebase, network, or secrets.
// Bundle the actual server entry and inject only storage/auth/feature seams.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const {build}=await import(process.env.IGSEEK_TEST_ESBUILD||"../../api-server/node_modules/esbuild/lib/main.js");
const root=fileURLToPath(new URL("../",import.meta.url));
const require=createRequire(import.meta.url);
const bundle=await build({stdin:{contents:`
export * from "./src/lib/owner-access";
export * from "./src/lib/owner-store";
export * from "./src/lib/owner-router";
`,resolveDir:root},platform:"node",bundle:true,format:"cjs",write:false,logLevel:"error",plugins:[{name:"owner-fixtures",setup(b){
 b.onResolve({filter:/^(\.\/|\.\.\/db\/)(?:memory-server|postgres|space-store|owner-command|owner-origin|owner-management|owner-operations|owner-community)$/},args=>({path:args.path,namespace:"fixture"}));
 b.onLoad({filter:/.*/,namespace:"fixture"},args=>{
  const name=args.path.split("/").at(-1);
  if(name==="memory-server")return {contents:"export const getUserFromToken=t=>globalThis.__ownerFixture.verify(t)"};
  if(name==="postgres")return {contents:"export const isPostgresConfigured=()=>true; export const getPostgresPool=()=>globalThis.__ownerFixture.pool"};
  if(name==="space-store")return {contents:"export const getSpacePool=()=>globalThis.__ownerFixture.pool"};
  const handlers={
   "owner-command":["handleOwnerCommand"],"owner-origin":["handleOwnerOrigin","handlePublicOwnerOrigin"],
   "owner-management":["handleOwnerAccessManagement"],"owner-operations":["handleOwnerOperations"],"owner-community":["handleOwnerCommunity"]
  }[name];
  return {contents:handlers.map(n=>"export const "+n+"=r=>globalThis.__ownerFixture.feature("+JSON.stringify(n)+",r)").join(";")};
 });
}}]});
const exports={};
new Function("require","module","exports",bundle.outputFiles[0].text)(require,{exports},exports);
// esbuild sets module.exports rather than mutating the initially passed object.
const mod={exports:{}};
new Function("require","module","exports",bundle.outputFiles[0].text)(require,mod,mod.exports);
const api=mod.exports;
const owner="fixture-owner",cofounder="fixture-cofounder";
const request=(section,auth="owner",method="GET")=>new Request("https://fixture.invalid/api/owner?section="+section,{method,headers:auth?{authorization:"Bearer "+auth}:{}});
const data=async response=>({status:response.status,body:await response.json(),cache:response.headers.get("cache-control")});
function fixture(){
 let db={grant:[{singleton:true,owner_uid:owner,revoked_at:null}],actions:[],audit:[]};
 let now=Date.parse("2026-01-01T00:00:00Z"),calls=0,broken=false,featureCalls=[],network=0;
 let tail=Promise.resolve();
 const clone=v=>structuredClone(v),row=a=>({...clone(a),live:a.expires_at.getTime()>now});
 async function query(sql,args=[]){
   calls++;
   if(broken)throw Error("fixture storage failure SECRET");
   const q=sql.replace(/\s+/g," ").trim();
   if(q.startsWith("SELECT singleton,owner_uid,revoked_at"))return {rows:clone(db.grant)};
   if(q.startsWith("SET LOCAL"))return {rows:[]};
   if(q.startsWith("INSERT INTO igseek_owner_v1.owner_audit")){
     const [id,owner_uid,action,outcome,action_id,revision_hash]=args;
     db.audit.push({id,owner_uid,action,outcome,action_id,revision_hash,created_at:new Date(now)});
     return {rows:[],rowCount:1};
   }
   if(q.startsWith("SELECT id,action,outcome,action_id,created_at"))return {rows:clone(db.audit.filter(a=>a.owner_uid===args[0]).reverse().slice(0,100))};
   if(q.startsWith("INSERT INTO igseek_owner_v1.owner_actions")){
     const [action_id,owner_uid,kind,revision_hash,payload_hash,ttl]=args;
     if(db.actions.some(a=>a.owner_uid===owner_uid&&a.kind===kind&&a.revision_hash===revision_hash&&a.payload_hash===payload_hash))return {rows:[]};
     const a={action_id,owner_uid,kind,revision_hash,payload_hash,state:"prepared",expires_at:new Date(now+ttl)};
     db.actions.push(a);return {rows:[row(a)],rowCount:1};
   }
   if(q.startsWith("SELECT action_id,kind,state,revision_hash,payload_hash,expires_at")){
     const a=q.includes("WHERE owner_uid=$1 AND kind=$2")?
       db.actions.find(a=>a.owner_uid===args[0]&&a.kind===args[1]&&a.revision_hash===args[2]&&a.payload_hash===args[3]):
       db.actions.find(a=>a.action_id===args[0]&&a.owner_uid===args[1]);
     return {rows:a?[row(a)]:[]};
   }
   if(q.startsWith("UPDATE igseek_owner_v1.owner_actions SET action_id=")){
     const a=db.actions.find(a=>a.action_id===args[2]&&a.owner_uid===args[3]&&a.state==="prepared"&&a.expires_at.getTime()<=now);
     if(!a)return {rows:[],rowCount:0};
     a.action_id=args[0];a.expires_at=new Date(now+args[1]);return {rows:[row(a)],rowCount:1};
   }
   if(q.startsWith("UPDATE igseek_owner_v1.owner_actions SET state='claimed'")){
     const a=db.actions.find(a=>a.action_id===args[0]&&a.owner_uid===args[1]&&a.state==="prepared"&&a.expires_at.getTime()>now);
     if(!a)return {rows:[],rowCount:0};
     a.state="claimed";return {rows:[row(a)],rowCount:1};
   }
   if(q.startsWith("UPDATE igseek_owner_v1.owner_actions SET state=$3")){
     const a=db.actions.find(a=>a.action_id===args[0]&&a.owner_uid===args[1]&&a.state==="claimed");
     if(!a)return {rows:[],rowCount:0};
     a.state=args[2];return {rows:[row(a)],rowCount:1};
   }
   throw Error("Unexpected fixture SQL");
 }
 const pool={query,async connect(){
   let unlock;const lock=new Promise(r=>unlock=r),prior=tail;tail=prior.then(()=>lock);await prior;
   let snapshot;
   return {async query(sql,args){
     if(sql==="BEGIN"){snapshot=clone(db);return {rows:[]};}
     if(sql==="COMMIT")return {rows:[]};
     if(sql==="ROLLBACK"){if(snapshot)db=snapshot;return {rows:[]};}
     return query(sql,args);
   },release(){unlock();}};
 }};
 const user=(id,signInProvider="password",isJwt=true)=>({id,signInProvider,isJwt,token:"fixture",client:null});
 return {pool,async verify(token){return token==="owner"?user(owner):token==="cofounder"?user(cofounder):token==="anonymous"?user(owner,"anonymous"):token==="local"?user(owner,"password",false):null},
  async feature(name){featureCalls.push(name);return Response.json({ok:true,fixture:name})},
  get db(){return db},get calls(){return calls},get featureCalls(){return featureCalls},
  tick(ms){now+=ms},broken(v){broken=v},network(){network++;},get networkCount(){return network}};
}
test("owner route is inactive without explicit switch; cofounder, anonymous and local tokens never elevate",async t=>{
 const old={enabled:process.env.IGSEEK_OWNER_ENABLED,mode:process.env.IGSEEK_OWNER_STORAGE},oldFetch=globalThis.fetch;
 const f=fixture();globalThis.__ownerFixture=f;globalThis.fetch=async()=>{f.network();throw Error("unexpected network");};
 t.after(()=>{for(const [k,v] of [["IGSEEK_OWNER_ENABLED",old.enabled],["IGSEEK_OWNER_STORAGE",old.mode]])v===undefined?delete process.env[k]:process.env[k]=v;globalThis.fetch=oldFetch;delete globalThis.__ownerFixture;});
 delete process.env.IGSEEK_OWNER_ENABLED;process.env.IGSEEK_OWNER_STORAGE="space";
 assert.deepEqual((await data(await api.handleOwnerRequest(request("me")))).body,{ok:true,role:"member"});
 assert.equal(f.calls,0,"disabled owner subsystem never touches grant schema");
 assert.equal((await api.handleOwnerRequest(request("operations"))).status,403);
 assert.equal(f.calls,0);
 process.env.IGSEEK_OWNER_ENABLED="true";
 assert.deepEqual((await data(await api.handleOwnerRequest(request("me")))).body,{ok:true,role:"owner",ownerId:owner});
 assert.deepEqual((await data(await api.handleOwnerRequest(request("me","cofounder")))).body,{ok:true,role:"member"});
 for(const token of ["","anonymous","local","unknown"])assert.equal((await api.handleOwnerRequest(request("me",token))).status,401);
 for(const section of ["audit","access","operations","community","command","origin"])assert.equal((await api.handleOwnerRequest(request(section,"cofounder"))).status,403);
 assert.deepEqual(f.featureCalls,[]);
 assert.equal((await api.handleOwnerRequest(request("public-origin",""))).status,200);
 assert.equal((await api.handleOwnerRequest(request("public-origin","owner","POST"))).status,405);
 assert.equal((await api.handleOwnerRequest(request("public-origin&ownerId=forged",""))).status,400);
 assert.equal((await api.handleOwnerRequest(request("me&section=access"))).status,400);
 assert.equal((await api.handleOwnerRequest(request("__proto__"))).status,404);
 assert.equal((await api.handleOwnerRequest(request("operations"))).status,200);
 f.db.grant[0].revoked_at=new Date();
 assert.equal((await api.handleOwnerRequest(request("operations"))).status,403);
 f.db.grant=[];assert.equal((await data(await api.handleOwnerRequest(request("me")))).body.role,"member");
 f.broken(true);const unavailable=await data(await api.handleOwnerRequest(request("me")));
 assert.equal(unavailable.status,503);assert.ok(!JSON.stringify(unavailable).includes("SECRET"));
 assert.equal(f.networkCount,0);
});
test("private confirmation is content/revision/UID-bound, expiring, single execution, and audit metadata only",async t=>{
 const old={enabled:process.env.IGSEEK_OWNER_ENABLED,mode:process.env.IGSEEK_OWNER_STORAGE};
 const f=fixture();globalThis.__ownerFixture=f;process.env.IGSEEK_OWNER_ENABLED="true";process.env.IGSEEK_OWNER_STORAGE="space";
 t.after(()=>{for(const [k,v] of [["IGSEEK_OWNER_ENABLED",old.enabled],["IGSEEK_OWNER_STORAGE",old.mode]])v===undefined?delete process.env[k]:process.env[k]=v;delete globalThis.__ownerFixture;});
 const payload={text:"PRIVATE_FIXTURE_SECRET",settings:{b:true,a:false}},input={kind:"ops.configure",revision:"revision-1",payload};
 const preview=await api.prepareOwnerAction(owner,input);
 assert.equal(preview.state,"prepared");
 assert.equal((await api.prepareOwnerAction(owner,{...input,payload:{settings:{a:false,b:true},text:"PRIVATE_FIXTURE_SECRET"}})).actionId,preview.actionId);
 await assert.rejects(api.claimOwnerAction(cofounder,{...input,actionId:preview.actionId}),e=>e.status===403);
 await assert.rejects(api.claimOwnerAction(owner,{...input,actionId:preview.actionId,revision:"revision-2"}),e=>e.status===409);
 await assert.rejects(api.claimOwnerAction(owner,{...input,actionId:preview.actionId,payload:{text:"changed"}}),e=>e.status===409);
 const confirm={...input,actionId:preview.actionId};
 const claims=await Promise.all([api.claimOwnerAction(owner,confirm),api.claimOwnerAction(owner,confirm)]);
 assert.equal(claims.filter(c=>c.state==="claimed").length,1);
 assert.equal(claims.filter(c=>c.state==="in_progress").length,1);
 await api.finishOwnerAction(owner,preview.actionId,"succeeded");
 assert.equal((await api.claimOwnerAction(owner,confirm)).state,"succeeded");
 assert.equal((await api.prepareOwnerAction(owner,input)).state,"succeeded");
 assert.equal((await api.finishOwnerAction(owner,preview.actionId,"succeeded")),"succeeded");
 const pending={...input,revision:"revision-2"},p2=await api.prepareOwnerAction(owner,pending);f.tick(301000);
 await assert.rejects(api.claimOwnerAction(owner,{...pending,actionId:p2.actionId}),e=>e.code==="owner_confirmation_expired");
 const renewed=await api.prepareOwnerAction(owner,pending);assert.notEqual(renewed.actionId,p2.actionId);
 await assert.rejects(api.runOwnerAction(owner,{...pending,actionId:renewed.actionId},()=>{throw new api.OwnerAccessError(409,"owner_revision_conflict")}),e=>e.status===409);
 let ran=0;const applied=await api.runOwnerAction(owner,{...pending,actionId:renewed.actionId},async()=>++ran);
 assert.deepEqual(applied,{state:"succeeded",result:1});
 assert.deepEqual(await api.runOwnerAction(owner,{...pending,actionId:renewed.actionId},async()=>++ran),{state:"succeeded"});
 assert.equal(ran,1);
 const items=await api.readOwnerAudit(owner);
 assert.ok(items.some(a=>a.outcome==="claimed"));assert.ok(items.some(a=>a.outcome==="succeeded"));
 assert.ok(items.every(a=>Object.keys(a).sort().join(",")==="action,actionId,createdAt,id,outcome"));
 assert.ok(!JSON.stringify(f.db).includes("PRIVATE_FIXTURE_SECRET"));
 await assert.rejects(api.readOwnerAudit(cofounder),e=>e.status===403);
});
