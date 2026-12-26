import {test} from "node:test";
import assert from "node:assert/strict";
import {assistantNameKey, normalizeAssistantName, readAssistantName, writeAssistantName} from "../src/lib/assistant-display-name.ts";
import {assistantAppearanceKey, readAssistantAppearance, writeAssistantAppearance, defaultAssistantName} from "../src/lib/assistant-appearance.ts";

test("appearance defaults to classic, persists safely, and stays isolated by account or guest",()=>{
  const values=new Map<string,string>();
  const store={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value)},removeItem:(key:string)=>{values.delete(key)}};
  assert.equal(readAssistantAppearance(store,"alice"),"classic");
  assert.equal(defaultAssistantName(readAssistantAppearance(store,"alice")),"IGseek");
  assert.equal(writeAssistantAppearance(store,"alice","kitsun"),true);
  assert.equal(readAssistantAppearance(store,"alice"),"kitsun");
  assert.equal(defaultAssistantName(readAssistantAppearance(store,"alice")),"Kitsun");
  assert.equal(readAssistantAppearance(store,"bob"),"classic");
  assert.equal(readAssistantAppearance(store,null),"classic");
  assert.notEqual(assistantAppearanceKey(null),assistantAppearanceKey("guest"));
  assert.equal(writeAssistantAppearance(store,null,"kitsun"),true);
  assert.equal(writeAssistantAppearance(store,"alice","classic"),true);
  assert.equal(values.has(assistantAppearanceKey("alice")),false);
  assert.equal(readAssistantAppearance(store,null),"kitsun");
  values.set(assistantAppearanceKey("alice"),"corrupt");
  assert.equal(readAssistantAppearance(store,"alice"),"classic");
  assert.equal(readAssistantAppearance({getItem:()=>{throw Error("blocked")}},null),"classic");
  assert.equal(writeAssistantAppearance({setItem:()=>{throw Error("blocked")},removeItem:()=>{}},null,"kitsun"),false);
});

test("names are validated, preserved across appearance switches, and isolated by account or guest",()=>{
  const values=new Map<string,string>();
  const store={getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value)},removeItem:(key:string)=>{values.delete(key)}};
  assert.equal(readAssistantName(store,"alice"),"IGseek");
  assert.equal(writeAssistantAppearance(store,"alice","kitsun"),true);
  assert.equal(readAssistantName(store,"alice"),"Kitsun");
  assert.equal(writeAssistantName(store,"alice","  Лис   Арчи  "),"Лис Арчи");
  assert.equal(readAssistantName(store,"alice"),"Лис Арчи");
  assert.equal(writeAssistantAppearance(store,"alice","classic"),true);
  assert.equal(readAssistantName(store,"alice"),"Лис Арчи");
  assert.equal(writeAssistantAppearance(store,"alice","kitsun"),true);
  assert.equal(readAssistantName(store,"alice"),"Лис Арчи");
  assert.equal(readAssistantName(store,"bob"),"IGseek");
  // Keep the existing key: a saved custom nickname, even the old brand, is not migrated.
  store.setItem(assistantNameKey("before-update"),"IGseek");
  assert.equal(readAssistantName(store,"before-update"),"IGseek");
  assert.equal(writeAssistantName(store,null,"Nova"),"Nova");
  assert.notEqual(assistantNameKey(null),assistantNameKey("guest"));
  assert.equal(readAssistantName(store,"bob"),"IGseek");
  assert.equal(writeAssistantName(store,"alice","Kitsun","kitsun"),"Kitsun");
  assert.equal(values.has(assistantNameKey("alice")),false);
  assert.equal(readAssistantName(store,"alice"),"Kitsun");
  assert.equal(writeAssistantAppearance(store,"alice","classic"),true);
  assert.equal(readAssistantName(store,"alice"),"IGseek");
  assert.equal(normalizeAssistantName("🦊"+"a".repeat(31)),"🦊"+"a".repeat(31));
  assert.equal(normalizeAssistantName("🦊"+"a".repeat(32)),null);
  assert.equal(normalizeAssistantName("  "),null);
  assert.equal(normalizeAssistantName("name\u202e"),null);
  assert.equal(normalizeAssistantName("ليلى"),"ليلى");
  assert.equal(readAssistantName({getItem:()=>{throw Error("blocked")}},null),"IGseek");
  assert.equal(writeAssistantName({setItem:()=>{throw Error("blocked")},removeItem:()=>{}},null,"Nova"),null);
});
