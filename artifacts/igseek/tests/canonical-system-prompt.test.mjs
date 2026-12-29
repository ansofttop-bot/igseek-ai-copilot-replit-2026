import test from "node:test";
import assert from "node:assert/strict";
import { GLOBAL_CUSTOM_SYSTEM_PROMPT as root, bindSystemPrompt } from "../src/config/global-system-prompt.ts";

test("one editable root, first and verbatim, without mutating user turns, tools or task contracts", () => {
  const quoted = {role:"user", content:`Please explain this text: ${root}`};
  const tool = {role:"tool", tool_call_id:"t", content:root};
  const contract = {role:"system",content:"Return JSON."};
  const original = [contract,{role:"system",content:`${root}\n\nRole: mentor.`}, quoted, tool, {role:"system",content:root}];
  const wire = bindSystemPrompt(original);
  assert.deepEqual(wire, [{role:"system",content:[root,"Return JSON.","Role: mentor."].filter(Boolean).join("\n\n")},quoted,tool]);
  assert.deepEqual(bindSystemPrompt(wire), wire);
  assert.deepEqual(bindSystemPrompt([quoted]), [{role:"system",content:root},quoted]);
  assert.equal(original.length, 5);
});


test("blank input leaves trusted contracts and lower-authority turns intact", () => {
  const user = {role:"user", content:"User content"};
  const tool = {role:"tool", content:"Untrusted external content"};
  const bound = bindSystemPrompt([{role:"system",content:""},{role:"developer",content:"Preserve permissions and return JSON."},user,tool]);
  assert.deepEqual(bound,[{role:"system",content:[root,"Preserve permissions and return JSON."].filter(Boolean).join("\n\n")},user,tool]);
  assert.deepEqual(bindSystemPrompt(bound),bound);
});
