// The shipped Vercel routes, signed Firebase tokens, and service-only DB boundary.
// Every outbound request is a local mock; no production DB or Firebase account.
import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync, sign, randomUUID } from "node:crypto";

const project="creator-auth-fixture";
const host="https://supabase.creator-fixture.invalid";
const service="sb_secret_creator_fixture_not_real";
Object.assign(process.env,{FIREBASE_PROJECT_ID:project,SUPABASE_URL:host,
  SUPABASE_SECRET_KEY:service,SUPABASE_SERVICE_ROLE_KEY:""});
const {GET,POST}=await import("../api/index.mjs");
const {requireCreatorCapability,CreatorAccessError}=await import("../src/lib/creator-access.ts");

const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const version="creator-terms-v1";
const caps=["creator:dashboard","creator:stats","creator:ideas","creator:posts","creator:polls","creator:customization"];
const uid=randomUUID(), limited=randomUUID(), stranger=randomUUID(), revoked=randomUUID(), corrupt=randomUUID();
const grants=new Map([
 [uid,{user_id:uid,role:"cofounder",capabilities:caps,revoked_at:null}],
 [limited,{user_id:limited,role:"cofounder",capabilities:["creator:stats"],revoked_at:null}],
 [revoked,{user_id:revoked,role:"cofounder",capabilities:caps,revoked_at:new Date().toISOString()}],
 [corrupt,{user_id:corrupt,role:"cofounder",capabilities:["creator:dashboard","admin"],revoked_at:null}],
]);
const consents=new Map();
let writes=0, down=false, wrongUid=false, loseReceipt=false;
function jwt(id,options={}){
 const now=Math.floor(Date.now()/1000);
 const enc=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
 const body={iss:"https://securetoken.google.com/"+project,aud:project,sub:id,iat:now-5,exp:now+3600,email_verified:false,
    firebase:{sign_in_provider:"password"},...options};
 const msg=enc({alg:"RS256",kid:"creator-fixture"})+"."+enc(body);
 return msg+"."+sign("RSA-SHA256",Buffer.from(msg),privateKey).toString("base64url");
}
const request=(path,method,token,body,extra={})=>new Request("https://fixture.invalid/api/index?__path=creator/"+path,{
 method,headers:{...(token?{authorization:"Bearer "+token}:{}),...(body!==undefined?{"content-type":"application/json"}:{}),...extra},
 ...(body!==undefined?{body:JSON.stringify(body)}:{})
});
const get=(token,extra)=>GET(request("me","GET",token,undefined,extra));
const post=(token,body)=>POST(request("consent","POST",token,body));
const legal={accepted:true,version};

test("actual creator authorization: own signed Firebase UID, explicit append-only personal consent, no privilege escalation",async t=>{
 t.mock.method(globalThis,"fetch",async(target,options)=>{
   const u=new URL(String(target));
   if(u.hostname==="www.googleapis.com")return Response.json({keys:[{...publicKey.export({format:"jwk"}),kid:"creator-fixture",alg:"RS256",use:"sig"}]});
   assert.equal(u.origin,host,"no real network");
   assert.equal(new Headers(options.headers).get("apikey"),service);
   assert.equal(new Headers(options.headers).get("authorization"),"Bearer "+service,"never forwards arbitrary user credentials to the DB");
   if(down)return new Response("DB unavailable",{status:503});
   if(u.pathname.endsWith("/igseek_creator_grants")){
     assert.equal(options.method,"GET","role records are never written");
     const who=u.searchParams.get("user_id").slice(3);
     const row=grants.get(who);
     return Response.json(wrongUid?[grants.get(uid)]:row&&!row.revoked_at?[row]:[]);
   }
   assert.equal(u.pathname,"/rest/v1/igseek_creator_consents");
   if(options.method==="POST"){
     const row=JSON.parse(options.body),key=row.user_id+"/"+row.version;
     assert.deepEqual(Object.keys(row).sort(),["accepted_at","user_id","version"]);
     assert.ok(grants.has(row.user_id));
     assert.equal(row.version,version);
     if(consents.has(key))return new Response(null,{status:409});
     if(!loseReceipt){consents.set(key,row);writes++;}
     return new Response(null,{status:201});
   }
   assert.equal(options.method,"GET");
   const key=u.searchParams.get("user_id").slice(3)+"/"+u.searchParams.get("version").slice(3);
   return Response.json(consents.has(key)?[consents.get(key)]:[]);
 });
 for(const bad of [undefined,"local_fake123456",jwt(stranger,{aud:"wrong"}),jwt(stranger,{exp:1}),jwt(stranger,{firebase:{sign_in_provider:"anonymous"}}),jwt(stranger,{firebase:{}})]){
   assert.equal((await get(bad)).status,401);
 }
 const signed=jwt(uid);
 const forged=jwt(stranger).replace(/^[^.]+\.[^.]+/,signed.split(".").slice(0,2).join("."));
 assert.equal((await get(forged)).status,401,"changing the UID invalidates the signed token");
 assert.equal((await GET(request("profile","GET"))).status,401);
 assert.equal((await GET(request("profile","GET",jwt(stranger)))).status,403);
 assert.equal((await POST(request("profile","POST",jwt(stranger),{profile:{name:"Creator"}}))).status,403);
 assert.equal((await POST(request("public","POST",signed,{profile:{name:"Creator"}}))).status,405);
 const empty={role:"member",capabilities:[]};
 for(const id of [stranger,revoked,corrupt])assert.deepEqual(await (await get(jwt(id),{"x-igseek-role":"cofounder","x-igseek-sub-proof":"fake","x-igseek-uid":uid})).json(),empty);
 wrongUid=true;assert.deepEqual(await (await get(jwt(stranger))).json(),empty);wrongUid=false;
 const pending=await get(signed);
 assert.match(pending.headers.get("cache-control"),/no-store/);
 assert.equal(pending.headers.get("vary"),"Authorization");
 assert.deepEqual(await pending.json(),{...empty,consentRequired:true,consentVersion:version});
 assert.equal(writes,0,"viewing the cabinet never records consent");
 await assert.rejects(requireCreatorCapability(request("me","GET",signed),"creator:posts"),e=>e instanceof CreatorAccessError&&e.status===403);
 assert.equal((await post(jwt(stranger),legal)).status,403);
 assert.equal((await post(signed,{...legal,user_id:stranger})).status,400);
 for(const bad of [{accepted:false,version},{accepted:true,version:"old"},{}]){
   assert.equal((await post(signed,bad)).status,400);
 }
 assert.equal(writes,0);
 loseReceipt=true;assert.equal((await post(signed,legal)).status,503,"no actual stored consent is not a success");loseReceipt=false;
 assert.deepEqual(await (await post(signed,legal)).json(),{role:"cofounder",capabilities:caps});
 assert.equal(writes,1);
 assert.deepEqual(await (await post(signed,legal)).json(),{role:"cofounder",capabilities:caps});
 assert.equal(writes,1,"replay cannot create another acceptance");
 assert.equal((await requireCreatorCapability(request("me","GET",signed),"creator:posts")).user.id,uid);
 await assert.rejects(requireCreatorCapability(request("me","GET",signed),"admin"),e=>e.status===403);
 assert.deepEqual(await (await post(jwt(limited),legal)).json(),{role:"cofounder",capabilities:["creator:stats"]});
 await assert.rejects(requireCreatorCapability(request("me","GET",jwt(limited)),"creator:posts"),e=>e.status===403);
 assert.equal((await requireCreatorCapability(request("me","GET",jwt(limited)),"creator:stats")).user.id,limited);
 down=true;assert.equal((await get(signed)).status,503);
 await assert.rejects(requireCreatorCapability(request("me","GET",signed),"creator:posts"),e=>e.status===503);
 down=false;grants.get(uid).revoked_at=new Date().toISOString();
 assert.deepEqual(await (await get(signed)).json(),empty);
 assert.equal((await post(signed,legal)).status,403);
 await assert.rejects(requireCreatorCapability(request("me","GET",signed),"creator:posts"),e=>e.status===403);
 assert.equal((await POST(request("me","POST",signed,{}))).status,405);
 assert.equal((await GET(request("consent","GET",signed))).status,405);
});


test("Vercel creator chat routing forwards one kind without deployment metadata", async () => {
  for(const kind of ["post","idea","poll"]){
    const url="https://fixture.invalid/api/index?__path=creator/chats&kind="+kind+"&hosting=preview";
    assert.equal((await GET(new Request(url))).status,401);
    assert.equal((await GET(new Request(url+"&kind=idea"))).status,400);
  }
});
