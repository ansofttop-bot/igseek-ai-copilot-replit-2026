import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { executeFlowStep } from "../src/lib/flow-engine.ts";
import { executeTerminalCommand, getSandboxPaths } from "../src/lib/flow-terminal.ts";

test("Flow transports step text as data, preserves short files and detects a non-zero exit", async t => {
  const old = process.env.ALLOW_HOST_SHELL_EXEC;
  process.env.ALLOW_HOST_SHELL_EXEC="1";
  t.after(()=>{ if(old===undefined) delete process.env.ALLOW_HOST_SHELL_EXEC; else process.env.ALLOW_HOST_SHELL_EXEC=old; });
  const userScope="uid_"+randomUUID();
  const {workspaceDir,libraryDir}=getSandboxPaths(null,userScope);
  t.after(()=>fs.rm(workspaceDir,{recursive:true,force:true}));
  const data = "name\n$(echo text)\n";
  const previous = {title:"Read",tool:"web_monitor",status:"completed",output:data};
  const context = {goal:"count",autonomy:"semi-auto",userScope,previousSteps:[previous]};
  const terminal = {tool:"terminal",toolParams:{command:'cat "$IGSEEK_INPUT" > library/copy.txt && wc -l < library/copy.txt',input_from:"web_monitor"}};
  const result=await executeFlowStep(terminal, context);
  assert.equal(result.error,undefined);
  assert.match(result.output,/\n2\b/);
  assert.equal(result.createdFiles[0].content,data);
  assert.equal(await fs.readFile(libraryDir+"/copy.txt","utf8"),data);
  const saved=await executeFlowStep({title:"Save",tool:"library",toolParams:{action:"create",filename:"short.txt",input_from:"web_monitor"}},context);
  assert.equal(saved.artifact.content,data);
  const missing=await executeFlowStep(terminal,{...context,previousSteps:[previous,{...previous,status:"failed"}]});
  assert.match(missing.error,/missing/);
  const failed=await executeTerminalCommand("printf partial; exit 7",{userScope});
  assert.equal(failed.exitCode,7);
  assert.equal(failed.stdout,"partial");
});

test("a managed Flow step never falls back to local execution", async t=>{
  const keys=["VERCEL","ALLOW_HOST_SHELL_EXEC","IGSEEK_TERMINAL_BACKEND"];
  const old=keys.map(k=>process.env[k]);
  t.after(()=>keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];}));
  Object.assign(process.env,{VERCEL:"1",ALLOW_HOST_SHELL_EXEC:"1",IGSEEK_TERMINAL_BACKEND:"off"});
  const userScope="uid_"+randomUUID();
  t.after(()=>fs.rm(getSandboxPaths(null,userScope).workspaceDir,{recursive:true,force:true}));
  assert.equal((await executeTerminalCommand("printf test",{userScope})).exitCode,126);
});
