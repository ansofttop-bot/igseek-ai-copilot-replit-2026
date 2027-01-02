import { test } from "node:test";
import assert from "node:assert/strict";
import { conversationContext, withConversationContext } from "../src/lib/conversation-context.ts";
import { bindSystemPrompt } from "../src/config/global-system-prompt.ts";
import { prependOpening } from "../src/lib/freedom-opening.ts";

test("the surface follows the request, independent of previous tabs and client text", () => {
  for (const [workspace,chatSurface,tab] of [
    ["chat",undefined,"Chat"], ["assistant",undefined,"Assistant"], ["engine",undefined,"Engine"],
    ["chat","wave","Wave"], ["chat","home","Assistant"], ["flow",undefined,"Assistant"],
    ["engine","wave","Engine"], ["chat",undefined,"Chat"],
  ]) {
    const data = conversationContext({workspace,chatSurface,assistantName:"untrusted",tab:"untrusted",ultraModel:"qwen4-max"});
    assert.equal(data.tab,tab);
    assert.equal(data.assistantName,"IGseek");
    assert.equal(data.selectedMode,"IGseek Instinct");
    assert.ok(!JSON.stringify(data).includes("untrusted"));
  }
});

test("persona, selected UI mode and agent are distinct", () => {
  const assistant = {workspace:"assistant",assistantPresentation:"kitsun",model:"f1",agent:"mentor"};
  const data = conversationContext(assistant);
  assert.equal(data.assistantName,"Kitsun");
  assert.equal(data.agent,"mentor");
  assert.equal(data.selectedMode,"IGseek Flash");
  assert.equal(conversationContext(assistant,"qwen4-max").selectedMode,"Qwen 4 Max");
  assert.equal(conversationContext(assistant,"unknown").selectedMode,"IGseek Flash");
  assert.equal(conversationContext({...assistant,workspace:"chat"}).assistantName,"IGseek");
  assert.equal(conversationContext(assistant,null,true).assistantName,"Kitsun");
  assert.equal(conversationContext({workspace:"chat"},null,true).assistantName,"IGseek Freedom");
});

test("inference adds only one user-level data row without editing instructions, history, images or tool pairs", () => {
  const messages = bindSystemPrompt([
    {role:"system",content:"fixture contract"}, {role:"user",content:"Previous question"},
    {role:"assistant",content:"Previous reply"}, {role:"user",content:[{type:"image_url",image_url:{url:"fixture"}}]},
    {role:"assistant",content:null,tool_calls:[{id:"one"}]}, {role:"tool",tool_call_id:"one",content:"fixture"},
  ]);
  const snapshot = structuredClone(messages);
  const data = conversationContext({workspace:"engine",agent:"coder"});
  for (let attempt=0;attempt<2;attempt++) {
    const outgoing = withConversationContext(messages,data);
    assert.deepEqual(outgoing.filter(m=>m.role==="system"),snapshot.filter(m=>m.role==="system"));
    assert.deepEqual(outgoing.splice(3,1),[{role:"user",content:JSON.stringify({igseekContext:data})}]);
    assert.deepEqual(outgoing,snapshot);
  }
  assert.deepEqual(messages,snapshot);
  assert.equal(withConversationContext(messages),messages);
});

test("Freedom retains its opening without introducing system or developer instructions", () => {
  const question={role:"user",content:"Где я?"};
  const base=prependOpening([{role:"system",content:"omitted"},question],{question:"first",answer:"ready"});
  const wire=withConversationContext(base,conversationContext({workspace:"chat"},null,true));
  assert.deepEqual(wire.slice(0,2),base.slice(0,2));
  assert.equal(wire.at(-1),question);
  assert.equal(wire.length,4);
  assert.equal(wire.some(m=>["system","developer"].includes(m.role)),false);
});
