import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {accountHeaders,localAuthority,owner} from "./fixtures/tool-account.mjs";

test("cloud memory update and delete check ownership on both field formats",async t=>{
  const dir=await fs.mkdtemp("/tmp/igseek-memory-test-");
  process.env.DATA_DIR=dir;
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const {updateMemory,deleteMemory}=await import("../src/lib/memory-server.ts");
  const token=accountHeaders().authorization.slice(7);
  const requests=[];
  let fields={user_id:{stringValue:owner}};
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    if(!String(url).includes("/memories/entry"))return localAuthority(url);
    requests.push(options.method);
    if(options.method==="PATCH") fields=JSON.parse(options.body).fields;
    return Response.json({name:"memories/entry",fields});
  });
  const row=await updateMemory(owner,token,"entry",{content:"updated"});
  assert.equal(row.content,"updated");
  fields={userId:{stringValue:owner}};
  await deleteMemory(token,"entry");
  assert.deepEqual(requests,["GET","PATCH","GET","DELETE"]);
  for(fields of [{},{user_id:{stringValue:"somebody-else"}}]){
    await assert.rejects(updateMemory(owner,token,"entry",{content:"no"}),/Forbidden/);
    await assert.rejects(deleteMemory(token,"entry"),/Forbidden/);
  }
  assert.deepEqual(requests.slice(4),["GET","GET","GET","GET"]);
});
