import { build } from "../../api-server/node_modules/esbuild/lib/main.js";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("../../../",import.meta.url));
const live = process.argv.includes("--live");
const output = `${root}generated-artifacts/assistant-${live ? "live" : "tests"}.cjs`;
await mkdir(`${root}generated-artifacts`,{recursive:true});
await build({entryPoints:[fileURLToPath(new URL(`../src/lib/assistant-server/assistant.${live ? "live" : "test"}.ts`,import.meta.url))],outfile:output,bundle:true,platform:"node",format:"cjs",external:["pg-native"],logLevel:"warning"});
const result=spawnSync(process.execPath,["--test",output],{stdio:"inherit",env:process.env});
process.exit(result.status??1);
