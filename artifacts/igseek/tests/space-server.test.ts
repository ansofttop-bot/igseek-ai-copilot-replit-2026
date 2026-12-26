import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createSpaceHandler } from "../src/lib/space-server";
import { spacePublishSchema } from "../src/lib/space-contract";
import { prepareSpacePublication, SpaceInputError } from "../src/lib/space-validation";
import { sanitizeSpaceRaster } from "../src/lib/space-raster";
import { PostgresSpaceStore, type SpaceStore, type SpaceRecord } from "../src/lib/space-store";
import fixtures from "./fixtures/space-raster-fixtures.json";

function chat(content="Explain an arithmetic exercise") {
  return {action:"publish",confirmed:true,title:"Sample chat",snapshot:{kind:"chat",messages:[{role:"user",content},{role:"assistant",content:"Here is a simple example."}]}};
}
const owner="test-owner-12345", outsider="test-outsider-12345", moderator="test-moderator-12345";
const prepare=(body:unknown)=>prepareSpacePublication(spacePublishSchema.parse(body),owner);

test("explicit snapshots with allowlisted fields only",()=>{
  assert.equal(prepare(chat()).status,"public");
  assert.throws(()=>prepare({...chat(),confirmed:false}));
  assert.throws(()=>prepare({...chat(),ownerId:"another"}));
  assert.throws(()=>prepare({...chat(),snapshot:{kind:"chat",messages:[{role:"system",content:"hidden"}]}}));
  assert.throws(()=>prepare({...chat(),snapshot:{kind:"chat",messages:[{role:"user",content:"hello",reasoning:"hidden"}]}}));
  assert.throws(()=>prepare(chat("a".repeat(9000))));
  assert.throws(()=>prepare({...chat(),snapshot:{kind:"chat",messages:Array(41).fill({role:"user",content:"one"})}}));
});
test("private identifiers, secrets, URLs and internal metadata rejected",()=>{
  for(const sample of [
    "contact test@example.com","https://example.test/private","Bearer FICTITIOUS123456789",
    "password='longsecretvalue'","my number +1 234 567 8901","owner: "+owner,
    "private file /workspace/test.txt","<think>private</think>","<!-- IGFILE -->",
    "test&#64;example.com","test%40example.com","test\u200b@example.com",
    "token 01234567-abcd-4567-89ab-0123456789ab","https%3A%2F%2Fprivate.example",
    "/api/private-resource"
  ]) assert.throws(()=>prepare(chat(sample)),(e:unknown)=>e instanceof SpaceInputError&&e.code==="private_content",sample);
  assert.throws(()=>prepare({...chat(),title:"test@example.com"}));
  assert.throws(()=>prepare({...chat(),authorName:"test@example.com"}));
});
test("public-content guard, Russian review, inert app sample and review",()=>{
  const a=prepare({action:"publish",confirmed:true,title:"Counter",snapshot:{kind:"app",html:'<div>Counter</div><script src="https://cdn.tailwindcss.com"></script>'}});
  assert.equal(a.status,"public");
  assert.equal(prepare(chat("Обсуждаем суицид и поддержку")).status,"pending");
  assert.throws(()=>prepare(chat("sexual exploitation of children")));
  assert.equal(prepare({action:"publish",confirmed:true,title:"Form example",snapshot:{kind:"app",html:"<form><input></form>"}}).status,"pending");
  assert.throws(()=>prepare({action:"publish",confirmed:true,title:"External",snapshot:{kind:"app",html:'<img src="https://example.test/a">'}}));
});
test("raster bytes, metadata stripping, and image moderation",()=>{
  for(const [kind,value] of Object.entries(fixtures)){
    const clean=sanitizeSpaceRaster(value);
    assert.ok(clean?.startsWith("data:image/"+kind+";base64,"),kind);
    const contents=Buffer.from(clean!.split(",")[1],"base64").toString("utf8");
    assert.ok(!contents.includes("PRIVATE_METADATA_FIXTURE"),kind);
    assert.equal(sanitizeSpaceRaster(clean!),clean,kind);
    assert.equal(prepare({action:"publish",confirmed:true,title:"Landscape",snapshot:{kind:"image",dataUrl:value}}).status,"pending");
  }
  assert.equal(sanitizeSpaceRaster("data:image/png;base64,"+Buffer.from("<svg>bad</svg>").toString("base64")),null);
  assert.equal(sanitizeSpaceRaster(fixtures.png.replace("data:image/png","data:image/webp")),null);
  assert.equal(sanitizeSpaceRaster("data:image/svg+xml;base64,SGVsbG8="),null);
  assert.equal(sanitizeSpaceRaster(fixtures.png+"AAAA"),null);
});

function memoryFixture(){
  const records=new Map<string,SpaceRecord>();
  const store:SpaceStore={
    health:async()=>{},
    list:async o=>[...records.values()].filter(r=>(o.owner?r.ownerId===o.owner:o.review?r.status!=="public":r.status==="public")&&(!o.kind||r.kind===o.kind)).filter(r=>!o.cursor||(r.createdAt+r.id)<(o.cursor.createdAt+o.cursor.id)).sort((a,b)=>(b.createdAt+b.id).localeCompare(a.createdAt+a.id)).slice(0,o.limit),
    get:async(id,uid,mod)=>{const r=records.get(id);return r&&(r.status==="public"||r.ownerId===uid||mod)?r:null;},
    publish:async(uid,p)=>{const r={...p,id:randomUUID(),ownerId:uid,createdAt:new Date().toISOString(),kind:p.snapshot.kind};records.set(r.id,r);return r;},
    remove:async(id,uid)=>records.get(id)?.ownerId===uid&&records.delete(id),
    report:async(id,uid,reason)=>{const r=records.get(id);if(!r||r.ownerId===uid||r.status!=="public")return false;if(reason==="privacy"||reason==="harm")r.status="quarantined";return true;},
    moderate:async(id,decision)=>{const r=records.get(id);if(!r)return false;if(decision==="reject")records.delete(id);else r.status=decision==="approve"?"public":"quarantined";return true;},
  };
  return {records,store};
}
function handler(store:SpaceStore) {
  return createSpaceHandler({store,moderators:()=>new Set([moderator]),verify:async token => {
    if(token==="anonymous")return {uid:owner,signInProvider:"anonymous"};
    if(![owner,outsider,moderator].includes(token))return null;
    return {uid:token,signInProvider:"password",email:"private@example.com"};
  }});
}
const request=(handle:ReturnType<typeof handler>,query="",method="GET",token?:string,body?:unknown)=>handle(new Request("https://test.example/api/space"+query,{method,headers:{...(token?{Authorization:"Bearer "+token}:{}),...(body===undefined?{}:{"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
test("handler rejects missing auth and consent, ignores caller identities", async()=>{
  const {store,records}=memoryFixture(), h=handler(store);
  assert.equal((await request(h,"","POST",undefined,chat())).status,401);
  assert.equal((await request(h,"","POST","anonymous",chat())).status,401);
  assert.equal((await request(h,"","POST","forged",chat())).status,401);
  assert.equal((await request(h,"","POST",owner,{...chat(),confirmed:false})).status,400);
  assert.equal((await request(h,"","POST",owner,{...chat(),ownerId:outsider})).status,400);
  assert.equal(records.size,0);
  assert.equal((await request(h,"?mine=1")).status,401);
  assert.equal((await request(h,"?review=1","GET",owner)).status,403);
  assert.equal((await request(h,"?cursor=abc")).status,400);
  assert.equal((await request(h,"?limit=999")).status,400);
});
test("public anonymous feed, immutable snapshots, bounded summaries, owner deletion",async()=>{
  const {store}=memoryFixture(), h=handler(store);
  const response=await request(h,"","POST",owner,chat()), result=await response.json();
  assert.equal(response.status,201);
  assert.equal(result.post.mine,true);
  assert.equal(result.post.status,"public");
  assert.ok(!JSON.stringify(result).includes(owner));
  assert.ok(!JSON.stringify(result).includes("private@example.com"));
  const id=result.post.id;
  const list=await request(h,"?kind=chat&limit=1");
  assert.equal(list.status,200);
  assert.equal(list.headers.get("cache-control"),"no-store");
  const items=(await list.json()).items;
  assert.equal(items.length,1);
  assert.equal(items[0].mine,false);
  assert.equal(items[0].snapshot,undefined);
  assert.equal(items[0].ownerId,undefined);
  assert.equal((await (await request(h,"?id="+id)).json()).post.snapshot.messages.length,2);
  assert.equal((await request(h,"?id="+id,"DELETE",outsider)).status,404);
  assert.equal((await request(h,"?id="+id,"DELETE",owner)).status,200);
  assert.equal((await request(h,"?id="+id)).status,404);
});
test("pending image/private review, report concealment and moderator ACL",async()=>{
  const {store}=memoryFixture(), h=handler(store);
  const image={action:"publish",confirmed:true,title:"Landscape",snapshot:{kind:"image",dataUrl:fixtures.png}};
  const post=(await (await request(h,"","POST",owner,image)).json()).post;
  const id=post.id;
  assert.equal(post.status,"pending");
  assert.equal((await request(h,"?id="+id)).status,404);
  assert.equal((await (await request(h,"?mine=1","GET",owner)).json()).items[0].status,"pending");
  assert.equal((await request(h,"","POST",owner,{action:"moderate",id,decision:"approve"})).status,403);
  const queue=await (await request(h,"?review=1","GET",moderator)).json();
  assert.equal(queue.canModerate,true); assert.equal(queue.items[0].id,id);
  assert.equal((await request(h,"","POST",moderator,{action:"moderate",id,decision:"approve"})).status,200);
  assert.equal((await request(h,"?id="+id)).status,200);
  assert.equal((await request(h,"","POST",owner,{action:"report",id,reason:"privacy"})).status,404);
  assert.equal((await request(h,"","POST",outsider,{action:"report",id,reason:"privacy"})).status,200);
  assert.equal((await request(h,"?id="+id)).status,404);
  assert.equal((await request(h,"?id="+id,"GET",owner)).status,200);
  assert.equal((await request(h,"","POST",moderator,{action:"moderate",id,decision:"reject"})).status,200);
  assert.equal((await request(h,"?id="+id,"GET",owner)).status,404);
});
test("storage failure is not an empty success or fabricated post",async()=>{
  const h=handler(new PostgresSpaceStore(()=>{throw Error("unexpected secret database value");}));
  for(const [query,method,token,body] of [["?health=1","GET",undefined,undefined],["","GET",undefined,undefined],["","POST",owner,{...chat(),offer:{priceMinor:0,buyerLimit:1,copyLimit:1,terms:""}}]] as const) {
    const response=await request(h,query,method,token,body);
    assert.equal(response.status,503);
    const error=await response.json();
    assert.equal(error.code,"storage_unavailable");
    assert.ok(!JSON.stringify(error).includes("unexpected secret database value"));
  }
});

test("moderator email is an exact allowlist on verified nonanonymous JWT only",async()=>{
  const {store}=memoryFixture();
  const h=createSpaceHandler({store,moderators:()=>new Set(),moderatorEmails:()=>new Set(["moderator@example.com"]),verify:async token=>{
    if(token==="authorized")return {uid:moderator,signInProvider:"password",email:"MODERATOR@example.com",emailVerified:true};
    if(token==="unverified")return {uid:outsider,signInProvider:"password",email:"moderator@example.com",emailVerified:false};
    if(token==="different")return {uid:outsider,signInProvider:"password",email:"xmoderator@example.com",emailVerified:true};
    if(token==="anon")return {uid:outsider,signInProvider:"anonymous",email:"moderator@example.com",emailVerified:true};
    return null;
  }});
  assert.equal((await request(h,"?review=1","GET","authorized")).status,200);
  assert.equal((await request(h,"?review=1","GET","unverified")).status,403);
  assert.equal((await request(h,"?review=1","GET","different")).status,403);
  assert.equal((await request(h,"?review=1","GET","anon")).status,401);
  assert.ok(!(await (await request(h,"","GET","authorized")).text()).includes("moderator@example.com"));
});
