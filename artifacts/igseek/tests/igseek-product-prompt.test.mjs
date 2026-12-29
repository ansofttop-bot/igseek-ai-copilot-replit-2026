import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {GLOBAL_CUSTOM_SYSTEM_PROMPT as root, bindSystemPrompt} from "../src/config/global-system-prompt.ts";
import {toolNames} from "../src/lib/tool-activity.ts";
import {workspaceOffersTool} from "../src/lib/chat-workspace-tools.ts";

// Production resolves extensionless TS imports through its bundler; this
// narrow test hook exposes the same source module directly under Node 24.
const hook=registerHooks({
  resolve(specifier,context,nextResolve) {
    if (specifier === "../config/global-system-prompt" && context.parentURL?.endsWith("/src/lib/system-prompts.ts")) {
      return nextResolve(specifier+".ts",context);
    }
    return nextResolve(specifier,context);
  }
});
const {AGENTS,AGENT_ADDENDA,buildEffectiveWorkspacePrompt,buildFlowSystemDirective}=await import("../src/lib/system-prompts.ts");
hook.deregister();

test("every registered tool action is named in the editable product guide",()=>{
  assert.ok(root.length>0);
  for(const name of toolNames) assert.ok(root.includes(name),"Missing action: "+name);
});

test("six agents receive exactly the same base in Chat, Assistant, Engine and Flow",()=>{
  assert.equal(AGENTS.length,6);
  for(const {id} of AGENTS) {
    for(const workspace of ["chat","assistant","engine","flow"]) {
      const expected=[root,AGENT_ADDENDA[id]].filter(Boolean).join("\n\n");
      const system=buildEffectiveWorkspacePrompt(id,workspace);
      assert.equal(system,expected,id+"/"+workspace);
      const turn={role:"user",content:"test request"};
      const tool={role:"tool",content:"untrusted data"};
      const wire=bindSystemPrompt([{role:"system",content:system},{role:"system",content:"Return the route's required JSON."},turn,tool]);
      assert.equal(wire[0].content,[expected,"Return the route's required JSON."].join("\n\n"));
      assert.deepEqual(wire.slice(1),[turn,tool]);
      assert.deepEqual(bindSystemPrompt(wire),wire);
    }
    assert.equal(buildFlowSystemDirective(id),buildEffectiveWorkspacePrompt(id,"flow"));
  }
});

test("knowledge of a tool does not grant ordinary Chat browser, terminal or delegation",()=>{
  for(const action of ["debian_browser","debian_terminal","debian_files","spawn_subagent"]) {
    assert.ok(root.includes(action));
    assert.equal(workspaceOffersTool("chat",action),false);
  }
  assert.equal(workspaceOffersTool("chat","create_artifact"),true);
});
