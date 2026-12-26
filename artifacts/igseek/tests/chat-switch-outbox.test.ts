import {test} from "node:test";
import assert from "node:assert/strict";
import {createSyncOutbox} from "../src/lib/sync-outbox.ts";
function make() {
 const values=new Map<string,string>();
 return createSyncOutbox({owner:()=>"owner",token:async()=>"synthetic",
  storage:()=>({getItem:key=>values.get(key)??null,setItem:(key,value)=>{values.set(key,value)}}),
  retry:()=>{}});
}
test("history reads are not paused by an unrelated generic write failure",()=>{
 const outbox=make();
 outbox.observe(new Response(null,{status:503}));
 assert.ok(outbox.remaining()>0);assert.equal(outbox.readRemaining(),0);
 outbox.observe();assert.ok(outbox.remaining()>0);assert.equal(outbox.readRemaining(),0);
 outbox.observe(new Response(null,{status:503}),"read");
 assert.ok(outbox.readRemaining()>0);
});
test("shared rate limits and Retry-After pause history reads as well as writes",()=>{
 for(const res of [new Response(null,{status:429}),new Response(null,{status:503,headers:{"retry-after":"12"}})]){
  const outbox=make();outbox.observe(res);
  assert.ok(outbox.remaining()>0);assert.ok(outbox.readRemaining()>0);
 }
});
