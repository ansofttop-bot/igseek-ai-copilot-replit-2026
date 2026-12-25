// Run with the workspace TypeScript loader. No production URL or secrets.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runDebianTerminal } from "../src/lib/debian-agent-runtime.ts";

test("host shell is unavailable by default, on production and on managed hosts even with local opt-in",async () => {
  const keys=["NODE_ENV","IGSEEK_LOCAL_TERMINAL","VERCEL","VERCEL_ENV","AWS_LAMBDA_FUNCTION_NAME","K_SERVICE","REPL_ID"];
  const before=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  try {
    for (const vars of [{},{NODE_ENV:"development"}, {NODE_ENV:"production",IGSEEK_LOCAL_TERMINAL:"1"},
        ...["VERCEL","VERCEL_ENV","AWS_LAMBDA_FUNCTION_NAME","K_SERVICE","REPL_ID"].map(k=>({NODE_ENV:"test",IGSEEK_LOCAL_TERMINAL:"1",[k]:"fixture"}))]) {
      for (const k of keys) delete process.env[k];
      Object.assign(process.env,vars);
      const result=await runDebianTerminal({scope:"host-gate-fixture",command:"printf fixture"});
      assert.deepEqual(result,{ok:false,code:"terminal_unavailable",error:"An isolated terminal is not available in this deployment."});
    }
  } finally { for (const k of keys) { if (before[k]===undefined) delete process.env[k]; else process.env[k]=before[k]; } }
});
