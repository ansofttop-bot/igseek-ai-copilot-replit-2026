import test from "node:test"; import assert from "node:assert/strict";
import {prepareEditBranch,persistGuestBranch} from "../src/lib/chat-edit-branch.ts";
const msgs=[{id:"a",role:"user",content:"First"},{id:"x",role:"assistant",content:"Shown",reasoning:"PRIVATE REASONING",variants:[{content:"HIDDEN ANSWER"}]},{id:"b",role:"user",content:"Second"},{id:"y",role:"assistant",content:"Later"}];
const store={chats:[{id:"old",title:"Original"}],messages:{old:msgs}};
test("creates separate IDs and visible prefix only; edited request is a draft not a persisted reply",()=>{
  const branch=prepareEditBranch(msgs,"b","Changed","Branch");
  let raw=JSON.stringify(store); persistGuestBranch({getItem:()=>raw,setItem:(_,v)=>{raw=v}},"key","old",branch);
  const loaded=JSON.parse(raw); assert.deepEqual(loaded.chats[1],store.chats[0]);assert.deepEqual(loaded.messages.old,msgs);
  const clone=loaded.messages[branch.header.id];assert.deepEqual(clone.map(m=>m.content),["First","Shown"]);
  assert.ok(clone.every(m=>!msgs.some(o=>o.id===m.id)));assert.equal(new Set([branch.header.id,...clone.map(m=>m.id)]).size,3);
  assert.doesNotMatch(JSON.stringify(clone),/PRIVATE|HIDDEN|reasoning|variants|Second|Changed|Later/);assert.equal(branch.draft,"Changed");
});
test("stale, unavailable, quota-limited and corrupt guest stores leave original bytes untouched",()=>{
  const branch=prepareEditBranch(msgs,"b","Changed","Branch");
  for(const raw of [null,"{",JSON.stringify({chats:[],messages:{}}),JSON.stringify({chats:store.chats,messages:{old:[...msgs].reverse()}})]){
    let writes=0;assert.throws(()=>persistGuestBranch({getItem:()=>raw,setItem:()=>writes++},"key","old",branch));assert.equal(writes,0);
  }
  assert.throws(()=>persistGuestBranch({getItem:()=>JSON.stringify(store),setItem:()=>{throw new Error("QuotaExceeded")}},"key","old",branch),/QuotaExceeded/);
});
test("rejects tool cards, attachment payloads, markup, non-user target, blank and oversized prefixes",()=>{
 for(const patch of [{artifacts:[{content:"hidden"}]},{images:[{}]},{webImages:[{}]},{taskEvents:[{}]},{content:"<!--IGFILE:meta-->payload"},{content:"<details>secret</details>"},{content:""}, {content:"x".repeat(160001)}])assert.throws(()=>prepareEditBranch([msgs[0],{...msgs[1],...patch},msgs[2]],"b","Changed","Branch"));
 assert.throws(()=>prepareEditBranch(msgs,"x","Updated","Branch")); assert.throws(()=>prepareEditBranch(msgs,"b","  ","Branch"));
 const branch=prepareEditBranch(msgs,"a","First revised","Branch");assert.deepEqual(branch.rows,[]);
});
import {writeAccountBranch} from "../src/lib/chat-edit-branch.ts";
const accountRows = () => new Map([["chats/old",{user_id:"owner"}],...msgs.map(({id,...m})=>["chat_messages/"+id,{...m,user_id:"owner",chat_id:"old"}])]);
function atomic(rows, reject=false) {
  return async f=>{
    const writes=new Map();
    await f({get:async(t,id)=>rows.get(t+"/"+id),set:(t,id,r)=>writes.set(t+"/"+id,r)});
    if(reject)throw Object.assign(Error("RESOURCE_EXHAUSTED"),{status:429});
    for(const [k,v] of writes)rows.set(k,v);
  };
}
test("account: only scoped cloned rows commit as a single transaction",async()=>{
  const branch=prepareEditBranch(msgs,"b","revised","Branch"), rows=accountRows(), original=structuredClone(rows);
  await writeAccountBranch(atomic(rows),"owner","old",branch,()=>true);
  assert.equal(rows.size,original.size+3);
  for(const [k,v] of original)assert.deepEqual(rows.get(k),v);
  for(const m of branch.rows){const r=rows.get("chat_messages/"+m.id);assert.equal(r.user_id,"owner");assert.equal(r.chat_id,branch.header.id);assert.equal(r.content,m.content);assert.ok(!r.variants&&!r.reasoning);}
});
test("account: quota reject, wrong owner, switched session, moved or deleted source all fail closed",async()=>{
  const branch=prepareEditBranch(msgs,"b","revised","Branch");
  for(const scenario of ["quota","owner","switched","deleted","moved"]){
    const rows=accountRows();
    if(scenario==="deleted")rows.delete("chat_messages/x");
    if(scenario==="moved")rows.get("chat_messages/x").chat_id="somewhere-else";
    const original=structuredClone(rows);let checks=0;
    await assert.rejects(writeAccountBranch(atomic(rows,scenario==="quota"),scenario==="owner"?"other":"owner","old",branch,()=>scenario!=="switched"||checks++===0));
    assert.deepEqual(rows,original);
  }
});
