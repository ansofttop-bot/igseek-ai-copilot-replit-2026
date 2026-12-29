// Offline-only fixture for the existing key registry and redemption path.
// The real key is not available here. The test substitutes a synthetic
// key hash and UID at the test bundle boundary only; production never does this.
import assert from "node:assert/strict";
import test from "node:test";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {build} from "../../api-server/node_modules/esbuild/lib/main.js";
import {
  isOwnerBoundLifetimeUltraKey, matchesOwnerBoundLifetimeUltraUid,
  getLicenseKeyTier, getLicenseKeyDurationDays, ULTRA_LICENSE_KEY_HASHES,
} from "../src/lib/license-keys.ts";
import {LIFETIME_TERM,TEN_YEAR_TERM} from "../src/lib/subscription-term.ts";

const digest="5483e9edd78736113cc132002c572d591d3f763cc53c1e380152e0c84c4d85e7";
const owner="lifetime-fixture-owner";
const synthetic="IGSK-AAAB-CCDD-EEFF";
const root=fileURLToPath(new URL("../",import.meta.url));
const registry=fileURLToPath(new URL("../src/lib/license-keys.ts",import.meta.url));
const host="https://supabase.lifetime-fixture.invalid";

test("one registered Ultra key is lifetime and the earlier key remains exactly ten years",()=>{
  assert.equal(ULTRA_LICENSE_KEY_HASHES.get(digest),LIFETIME_TERM);
  assert.equal(getLicenseKeyTier(digest),"ultra");
  assert.equal(getLicenseKeyDurationDays(digest),36500);
  assert.equal(getLicenseKeyDurationDays("b9752ff3063cafe86a41cd153f645898a54c572d8bc2b68ef5f668cb31d89131"),TEN_YEAR_TERM);
  assert.ok(isOwnerBoundLifetimeUltraKey(digest));
  assert.ok(!matchesOwnerBoundLifetimeUltraUid(owner));
  assert.ok(!matchesOwnerBoundLifetimeUltraUid(owner+"x"));
});

test("registered lifetime gift only succeeds for exact signed-in UID with durable atomic lock and verified proof",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"igseek-lifetime-fixture-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  // No real Postgres or Firebase environment is used by this test.
  for(const name of ["SUPABASE_DB_URL","SUPABASE_POSTGRES_URL","POSTGRES_URL","POSTGRES_DATABASE_URL","NEON_DATABASE_URL","POSTGRES_PRISMA_URL","POSTGRES_URL_NON_POOLING","DATABASE_URL","DATABASE_URL_UNPOOLED","PG_CONNECTION_STRING","PGHOST","PGUSER","PGDATABASE","SUPABASE_SERVICE_ROLE_KEY"]){
    delete process.env[name];
  }
  Object.assign(process.env,{DATA_DIR:dir,SUPABASE_URL:host,SUPABASE_SECRET_KEY:"fixture-not-a-production-key",
    SUBSCRIPTION_SIGNING_SECRET:"fixture-signer-32-characters-not-real"});
  const built=await build({stdin:{contents:'export {redeemLicenseKey,verifySubscriptionProof,signSubscriptionProof,resetLocalLicenseKeyTestState} from "./src/lib/subscription-server"',resolveDir:root},
    bundle:true,platform:"node",format:"cjs",write:false,external:["pg"],logLevel:"error",plugins:[{name:"synthetic-license-hash-only",setup(b){
      b.onResolve({filter:/^\.\/license-keys$/},a=>a.importer.endsWith("/subscription-server.ts")?{path:"test-registry",namespace:"fixture"}:undefined);
      b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:`export * from ${JSON.stringify(registry)}; import {hashLicenseKey as actual} from ${JSON.stringify(registry)};
        export function hashLicenseKey(raw){return raw===${JSON.stringify(synthetic)}?${JSON.stringify(digest)}:actual(raw);}
        export function matchesOwnerBoundLifetimeUltraUid(uid){return uid===${JSON.stringify(owner)};}`,resolveDir:root}));
    }}]});
  const box={exports:{}};
  new Function("module","exports","require","__dirname","__filename",built.outputFiles[0].text)(box,box.exports,createRequire(import.meta.url),root,fileURLToPath(import.meta.url));
  const {redeemLicenseKey,signSubscriptionProof,verifySubscriptionProof}=box.exports;
  const account=(id,provider="password",isJwt=true)=>({id,isJwt,signInProvider:provider,client:null,token:"fixture"});
  let lockFail=true,storeFail=false,claim=null,subscription=null,claims=0,writes=0,external=0;
  t.mock.method(globalThis,"fetch",async(target,options)=>{
    const url=new URL(String(target));external++;
    if(url.hostname==="firestore.googleapis.com")return new Response(null,{status:404});
    if(url.hostname==="identitytoolkit.googleapis.com")return new Response(null,{status:503});
    assert.equal(url.origin,host,"never access a real database");
    if(url.pathname.endsWith("/igseek_redeemed_keys")){
      if(options.method==="POST"){
        if(lockFail)return new Response(null,{status:503});
        if(claim)return new Response(null,{status:409});
        claim=JSON.parse(options.body);claims++;
        assert.equal(claim.key_hash,digest);assert.equal(claim.redeemed_by,owner);assert.equal(claim.duration_days,LIFETIME_TERM);
        return new Response(null,{status:201});
      }
      assert.equal(options.method,"GET");
      return Response.json(claim?[claim]:[]);
    }
    assert.ok(url.pathname.endsWith("/igseek_user_subscriptions"));
    if(options.method==="POST"){
      if(storeFail)return new Response(null,{status:503});
      subscription=JSON.parse(options.body);writes++;
      assert.equal(subscription.user_id,owner);assert.equal(subscription.plan,"ultra");assert.equal(subscription.duration_days,LIFETIME_TERM);
      return new Response(null,{status:201});
    }
    assert.equal(options.method,"GET");
    return Response.json(subscription?[subscription]:[]);
  });
  const denied=(id,provider,isJwt)=>assert.rejects(redeemLicenseKey(account(id,provider,isJwt),synthetic),e=>e.status===400);
  await denied("different-authenticated-uid");
  await denied(owner,"anonymous");
  await denied(owner,"password",false);
  assert.equal(external,0,"unqualified accounts cannot reach storage");
  await assert.rejects(redeemLicenseKey(account(owner),synthetic,{skipFirestore:true}),e=>e.status===503);
  assert.equal(external,0,"local/test fallback is not permitted");
  await assert.rejects(redeemLicenseKey(account(owner),synthetic),e=>e.status===503);
  assert.equal(claims,0);assert.equal(writes,0,"a failed durable lock cannot create the entitlement");
  lockFail=false;storeFail=true;
  await assert.rejects(redeemLicenseKey(account(owner),synthetic),e=>e.status===503);
  assert.equal(claims,1);assert.equal(writes,0,"no persisted signed proof means no success");
  storeFail=false;
  const activated=await redeemLicenseKey(account(owner),synthetic);
  assert.equal(activated.redeemed,true);assert.equal(activated.recovered,true);
  assert.equal(activated.subscription.plan,"ultra");
  assert.equal(activated.subscription.isUltra,true);
  assert.equal(activated.subscription.durationDays,LIFETIME_TERM);
  assert.equal(activated.subscription.daysLeft,9999);
  assert.ok(verifySubscriptionProof(activated.subscription.proof,owner));
  const expiry=activated.subscription.expiresAt;
  const again=await redeemLicenseKey(account(owner),synthetic);
  assert.equal(again.subscription.expiresAt,expiry,"recovery cannot renew the lifetime term");
  assert.equal(claims,1);assert.equal(writes,2);
  await denied("another-owner");
  // Even a signed test proof referencing this transaction cannot be bound to
  // a different account. Other registered keys are unaffected.
  const forgedProof=signSubscriptionProof({uid:"different-authenticated-uid",plan:"ultra",txnId:"key_"+digest.slice(0,12),
    startedAt:Date.now(),expiresAt:Date.now()+1000,durationDays:LIFETIME_TERM});
  assert.equal(verifySubscriptionProof(forgedProof,"different-authenticated-uid"),null);
});
