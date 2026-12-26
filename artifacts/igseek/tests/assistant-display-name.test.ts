import {test} from "node:test";
import assert from "node:assert/strict";
import {assistantNameKey, normalizeAssistantName, readAssistantName, writeAssistantName} from "../src/lib/assistant-display-name.ts";
test("names are validated and isolated by account or guest",()=>{
  const values=new Map<string,string>();
  const store={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value)},removeItem:(key:string)=>{values.delete(key)}};
  assert.equal(readAssistantName(store,"alice"),"Kitsun");
  assert.equal(writeAssistantName(store,"alice","  Лис   Арчи  "),"Лис Арчи");
  assert.equal(readAssistantName(store,"alice"),"Лис Арчи");
  assert.equal(readAssistantName(store,"bob"),"Kitsun");
  // Keep the existing key: a saved custom nickname, even the old brand, is not migrated.
  store.setItem(assistantNameKey("before-update"),"IGseek");
  assert.equal(readAssistantName(store,"before-update"),"IGseek");
  assert.equal(writeAssistantName(store,null,"Nova"),"Nova");
  assert.notEqual(assistantNameKey(null),assistantNameKey("guest"));
  assert.equal(readAssistantName(store,"bob"),"Kitsun");
  assert.equal(writeAssistantName(store,"alice","Kitsun"),"Kitsun");
  assert.equal(values.has(assistantNameKey("alice")),false);
  assert.equal(normalizeAssistantName("🦊"+"a".repeat(31)),"🦊"+"a".repeat(31));
  assert.equal(normalizeAssistantName("🦊"+"a".repeat(32)),null);
  assert.equal(normalizeAssistantName("  "),null);
  assert.equal(normalizeAssistantName("name\u202e"),null);
  assert.equal(normalizeAssistantName("ليلى"),"ليلى");
  assert.equal(readAssistantName({getItem:()=>{throw Error("blocked")}},null),"Kitsun");
  assert.equal(writeAssistantName({setItem:()=>{throw Error("blocked")},removeItem:()=>{}},null,"Nova"),null);
});
