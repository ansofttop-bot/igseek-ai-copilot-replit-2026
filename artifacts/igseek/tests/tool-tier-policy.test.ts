import {test} from "node:test";
import assert from "node:assert/strict";
import { canUseTierTool, isBrowserCleanup, minimumToolPlan, subagentConcurrency, tierError } from "../src/lib/tool-tier-policy.ts";
import {toolNames} from "../src/lib/tool-activity.ts";

test("every registered native tool has an explicit subscription",()=>{
  for(const name of toolNames) assert.notEqual(minimumToolPlan(name),null,name);
  for(const name of ["future_unclassified","toString","constructor","__proto__"])
    for(const plan of ["free","pro","ultra"] as const)assert.equal(canUseTierTool(plan,name),false);
});
test("core work and downloads stay free; capabilities are additive",()=>{
  for(const name of ["web_search","find_web_image","create_artifact","create_microtool","generate_image","edit_image","download_file","edit_document","translate_file_with_deepseek","create_learning_quiz","manage_memory","get_my_profile","send_push_notification","engine","plan","phone_action"])
    assert.equal(canUseTierTool("free",name),true,name);
  for(const name of ["debian_browser","debian_files","debian_terminal","share_workspace_zip","spawn_subagent","deep_research","audit_document","create_vector_animation","cast","council","video","guided","revision","playbook","canon","voice","github_write","advanced_assistant"]) {
    assert.equal(canUseTierTool("free",name),false,name);
    assert.equal(canUseTierTool("pro",name),true,name);
    assert.equal(canUseTierTool("ultra",name),true,name);
    assert.equal(tierError(name).requiredTier,"pro",name);
  }
  assert.equal(canUseTierTool("pro","flagship_model"),false);
  assert.equal(canUseTierTool("ultra","super_council"),true);
  assert.deepEqual((["free","pro","ultra"] as const).map(subagentConcurrency),[0,2,6]);
});
test("only deterministic stop/close browser actions qualify for free cleanup",()=>{
  for(const a of ["close","close_tab","watch_long_stop","watch_stop"])assert.ok(isBrowserCleanup(a));
  for(const a of ["open","new_tab","watch_start","watch_long_start","screenshot","download",undefined])assert.ok(!isBrowserCleanup(a));
});
