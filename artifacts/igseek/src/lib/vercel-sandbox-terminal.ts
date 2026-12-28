/** A disposable offline VM, deliberately separate from the network-enabled browser.
 * Only bounded regular files in the server-resolved workspace cross this boundary.
 * No server secrets, account credentials, source checkout, mounts or public ports.
 */
import type { Sandbox } from "@vercel/sandbox";
import type { DebianTerminalResult } from "./debian-agent-runtime";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Writable } from "node:stream";

const WORK = "/vercel/sandbox/workspace";
const MAX_FILE = 8 * 1024 * 1024;
const MAX_TOTAL = 20 * 1024 * 1024;
const MAX_ENTRIES = 128;
const MAX_OUTPUT = 16_000;
const LIMIT = 80_000;
type Provider = Pick<typeof Sandbox, "create">;
type Workspace = { workspaceDir: string };
type Params = { command: string; inputPath?: string; inputText?: string; cwd?: string; timeoutMs?: number; signal?: AbortSignal };
type Snapshot = { directories: string[]; files: Map<string, Buffer> };
type ErrorResult = { ok: false; code: "terminal_unavailable" | "terminal_input_missing"; error: string };
const unavailable = (): ErrorResult => ({ok:false,code:"terminal_unavailable",error:"The isolated Linux terminal could not be started or its workspace safely synchronized. Use the existing files, try a smaller local task, or retry later."});
export function isManagedTerminalEnabled(env = process.env) {
  return env.VERCEL === "1" && (env.IGSEEK_TERMINAL_BACKEND === "vercel-sandbox" ||
    (!env.IGSEEK_TERMINAL_BACKEND && env.IGSEEK_BROWSER_BACKEND === "vercel-sandbox"));
}
export function isPrivateTerminalScope(scope: unknown): scope is string {
  return typeof scope === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(scope) &&
    scope !== "guest_workspace" && scope !== "default";
}

function validRelative(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512 &&
    !/[\\:\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value) &&
    value.split("/").length <= 12 && value.split("/").every(p => p !== "." && p !== ".." && p.length > 0 && p.length <= 200);
}
const digest = (b: Buffer) => createHash("sha256").update(b).digest("hex");
function relativeCwd(input?: string) {
  const clean = (input || "").trim().replace(/^\/workspace\/?/, "").replace(/^~\/?/, "");
  if (!clean || clean === ".") return "";
  if (!validRelative(clean)) throw Error("Invalid terminal working directory");
  return clean;
}
function sortedNames(values: Iterable<string>) { return [...values].sort(); }
async function assertDir(dir: string) {
  if (await fs.realpath(dir) !== dir || !(await fs.lstat(dir)).isDirectory()) throw Error("Untrusted workspace directory");
}
async function readLocalFile(file: string, remaining: number): Promise<Buffer> {
  const f = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (await fs.realpath("/proc/self/fd/" + f.fd) !== file) throw Error();
    const st = await f.stat({bigint:true});
    if (!st.isFile() || st.nlink !== 1n || st.size > BigInt(Math.min(MAX_FILE,remaining))) throw Error();
    const bytes = Buffer.alloc(Number(st.size));
    let offset = 0;
    while (offset < bytes.length) {
      const {bytesRead} = await f.read(bytes,offset,bytes.length-offset,offset);
      if (!bytesRead) throw Error();
      offset += bytesRead;
    }
    const after = await f.stat({bigint:true});
    if (after.size !== st.size || after.ctimeNs !== st.ctimeNs || after.nlink !== 1n) throw Error();
    return bytes;
  } finally { await f.close(); }
}
async function snapshotLocal(root: string, signal: AbortSignal): Promise<Snapshot> {
  await assertDir(root);
  const directories: string[] = [], files = new Map<string,Buffer>();
  let total = 0;
  async function visit(relative = "") {
    signal.throwIfAborted();
    const dir = path.join(root,relative);
    await assertDir(dir);
    // open directory descriptor to avoid crossing renamed/symlink parents when reading entries.
    const handle = await fs.open(dir,constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      const fd = "/proc/self/fd/" + handle.fd;
      if (await fs.realpath(fd) !== dir) throw Error();
      const names = await fs.readdir(fd,{withFileTypes:true});
      if (names.length + directories.length + files.size > MAX_ENTRIES) throw Error("Workspace file limit");
      for (const entry of names) {
        const rel = relative ? relative + "/" + entry.name : entry.name;
        if (!validRelative(rel)) throw Error();
        if (directories.length + files.size >= MAX_ENTRIES) throw Error("Workspace file limit");
        if (entry.isDirectory()) {directories.push(rel); await visit(rel);}
        else if (entry.isFile()) {
          const physical = path.join(root,rel);
          const data = await readLocalFile(physical,MAX_TOTAL-total); total += data.length;
          files.set(rel,data);
        } else throw Error("Workspace contains unsupported filesystem entries");
      }
    } finally { await handle.close(); }
  }
  await visit();
  return {directories,files};
}
/** Export regular files only, inside private VM. The returned manifest/bytes are
 * untrusted, independently bounded/validated on the host. A VM cannot direct
 * the host to read its own arbitrary filesystem or follow any symlink.
 */
const EXPORT_SCRIPT = String.raw`
const fs=require("node:fs"),path=require("node:path"),hash=require("node:crypto");
const root=process.argv[1],out=process.argv[2],maxFile=Number(process.argv[3]),maxTotal=Number(process.argv[4]),maxEntries=Number(process.argv[5]);
const valid=p=>p&&p.length<=512&&!/[\\\\:\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(p)&&p.split("/").length<=12&&p.split("/").every(s=>s&&s!=="."&&s!==".."&&s.length<=200);
const dirs=[],files=[];let total=0;
function visit(rel=""){
  const dir=path.join(root,rel);
  if(fs.realpathSync(dir)!==dir||!fs.lstatSync(dir).isDirectory())throw Error("not a real directory");
  for(const name of fs.readdirSync(dir)){
    const p=rel?rel+"/"+name:name;
    if(!valid(p)||dirs.length+files.length>=maxEntries)throw Error("output limit");
    const file=path.join(root,p);const stat=fs.lstatSync(file);
    if(stat.isDirectory()){dirs.push(p);visit(p);continue;}
    if(!stat.isFile()||stat.nlink!==1||stat.size>maxFile||stat.size+total>maxTotal||fs.realpathSync(file)!==file)throw Error("unsupported output file");
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try{
      const before=fs.fstatSync(fd,{bigint:true});
      if(!before.isFile()||before.nlink!==1n||before.size!==BigInt(stat.size))throw Error("changed output");
      const b=Buffer.alloc(stat.size);let n=0;
      while(n<b.length){const got=fs.readSync(fd,b,n,b.length-n,n);if(!got)throw Error("short file");n+=got;}
      const after=fs.fstatSync(fd,{bigint:true});
      if(after.size!==before.size||after.ctimeNs!==before.ctimeNs)throw Error("changed output");
      total+=b.length;files.push({path:p,size:b.length,hash:hash.createHash("sha256").update(b).digest("hex"),data:b.toString("base64")});
    }finally{fs.closeSync(fd);}
  }
}
visit();fs.writeFileSync(out,JSON.stringify({directories:dirs,files}),{flag:"wx",mode:0o600});
`;
function parseOutput(raw: Buffer): Snapshot {
  const obj = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw)) as {directories?:unknown;files?:unknown};
  if (!obj || !Array.isArray(obj.directories) || !Array.isArray(obj.files) || obj.directories.length + obj.files.length > MAX_ENTRIES) throw Error();
  const directories = new Set<string>(), files = new Map<string,Buffer>(); let total = 0;
  for (const d of obj.directories) { if (!validRelative(d) || directories.has(d)) throw Error(); directories.add(d); }
  for (const row of obj.files) {
    if (!row || typeof row !== "object" || !validRelative(row.path) || directories.has(row.path) || files.has(row.path) ||
        !Number.isSafeInteger(row.size) || row.size < 0 || row.size > MAX_FILE || total+row.size>MAX_TOTAL ||
        typeof row.data !== "string" || row.data.length !== 4*Math.ceil(row.size/3)) throw Error();
    const bytes = Buffer.from(row.data,"base64");
    if (bytes.length !== row.size || bytes.toString("base64") !== row.data || digest(bytes) !== row.hash) throw Error();
    total += bytes.length; files.set(row.path,bytes);
  }
  for (const p of [...directories,...files.keys()]) {
    const parent=path.posix.dirname(p);
    if(parent!=="." && !directories.has(parent)) throw Error();
  }
  return {directories:sortedNames(directories),files};
}
async function readBounded(vm: Sandbox, pathname: string, signal: AbortSignal) {
  const stream=await vm.readFile({path:pathname},{signal});
  if(!stream)throw Error();
  const chunks:Buffer[]=[];let total=0;
  for await (const chunk of stream) {
    signal.throwIfAborted();
    const b=Buffer.from(chunk); total+=b.length;
    if(total>Math.ceil(MAX_TOTAL/3)*4+MAX_ENTRIES*1024)throw Error("Output manifest too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks,total);
}
function capture() {
  let total=0; const chunks:Buffer[]=[];
  return {
    sink:new Writable({write(chunk:Buffer,_encoding,callback){const b=Buffer.from(chunk);if(total<MAX_OUTPUT)chunks.push(b.subarray(0,MAX_OUTPUT-total));total+=b.length;callback();}}),
    text:()=>Buffer.concat(chunks).toString("utf8")+(total>MAX_OUTPUT?"\n[output truncated]":""),
  };
}
async function syncLocal(root:string,before:Snapshot,after:Snapshot,signal:AbortSignal) {
  const current=await snapshotLocal(root,signal);
  if(JSON.stringify(sortedNames(current.directories))!==JSON.stringify(sortedNames(before.directories)) ||
    current.files.size!==before.files.size || [...current.files].some(([name,bytes])=>!before.files.get(name)?.equals(bytes)))throw Error("Workspace changed while terminal ran");
  const added=after.directories.filter(d=>!before.directories.includes(d)).sort((a,b)=>a.split("/").length-b.split("/").length);
  const changed=[...after.files].filter(([name,data])=>!before.files.get(name)?.equals(data));
  // Validate all topology conflicts before writing anything. Do not propagate
  // deletes/renames from shell to host; explicit private file manager handles them.
  for(const d of added)if(before.files.has(d))throw Error();
  for(const [name] of changed)if(before.directories.includes(name))throw Error();
  // Staging with O_EXCL and an opened no-follow directory; atomic rename only
  // after verifying that original host file has not changed in this turn.
  for(const d of added){
    signal.throwIfAborted(); const dir=path.join(root,d); await assertDir(path.dirname(dir)); await fs.mkdir(dir,{mode:0o700});
  }
  const saved:Array<{path:string;bytes:number}>=[];
  for(const [name,bytes] of changed){
    signal.throwIfAborted();
    const dest=path.join(root,name), parent=path.dirname(dest); await assertDir(parent);
    const dir=await fs.open(parent,constants.O_DIRECTORY|constants.O_NOFOLLOW);
    const base="/proc/self/fd/"+dir.fd, staged=path.join(base,"igseek-stage-"+randomUUID());
    try {
      if(await fs.realpath(base)!==parent)throw Error();
      const old=before.files.get(name);
      if(old){if(!(await readLocalFile(dest,MAX_FILE)).equals(old))throw Error();}
      else if(await fs.lstat(dest).then(()=>true,(e:any)=>e?.code==="ENOENT"?false:Promise.reject(e)))throw Error();
      const f=await fs.open(staged,"wx",0o600);
      try{await f.writeFile(bytes);}finally{await f.close();}
      signal.throwIfAborted();
      if(old){if(!(await readLocalFile(dest,MAX_FILE)).equals(old))throw Error();await fs.rename(staged,path.join(base,path.basename(dest)));}
      else{await fs.link(staged,path.join(base,path.basename(dest)));await fs.unlink(staged);}
      saved.push({path:"/workspace/"+name,bytes:bytes.length});
    }finally{await fs.unlink(staged).catch(()=>{});await dir.close();}
  }
  const notDeleted=[...before.files.keys()].filter(name=>!after.files.has(name)).map(name=>"/workspace/"+name);
  return {saved,notDeleted};
}

export async function runVercelSandboxTerminal(
  params:Params, workspace:Workspace, provider?:Provider,
):Promise<DebianTerminalResult|ErrorResult>{
  if(!isManagedTerminalEnabled()||params.signal?.aborted)return unavailable();
  const command=params.command.trim();
  if(!command || command.length>24_000)return unavailable();
  const started=Date.now();
  const timeout=Math.min(45_000,Math.max(1_000,Number(params.timeoutMs)||20_000));
  const signal=params.signal?AbortSignal.any([params.signal,AbortSignal.timeout(LIMIT)]):AbortSignal.timeout(LIMIT);
  let vm:Sandbox|undefined;
  const stdout=capture(),stderr=capture();
  let exitCode:number|undefined;
  let os="Isolated Linux (Vercel Sandbox)";
  let cwd="/workspace";
  try{
    const rel=relativeCwd(params.cwd);
    cwd=rel?"/workspace/"+rel:"/workspace";
    const root=workspace.workspaceDir;
    const before=await snapshotLocal(root,signal);
    // Send data as a single environment argument, never as part of the shell program.
    const inputEnv: string[] = [];
    if (params.inputText !== undefined && (params.inputPath !== undefined ||
        typeof params.inputText !== "string" || params.inputText.length > 65_536)) return unavailable();
    if (params.inputPath !== undefined) {
      const input = params.inputPath.replace(/^\/workspace\//, "").replace(/^\.\//, "");
      if (!validRelative(input) || !before.files.has(input)) return {
        ok:false,code:"terminal_input_missing",error:"No matching workspace input file. Check the previous savedPath.",
      };
      inputEnv.push("IGSEEK_INPUT=./" + path.posix.relative(cwd, "/workspace/" + input));
    }
    const sdk=provider??(await import("@vercel/sandbox")).Sandbox;
    vm=await sdk.create({
      persistent:false,timeout:Math.min(LIMIT,timeout+30_000),resources:{vcpus:1},
      image:"vercel/sandbox/universal",architecture:"amd64",ports:[],env:{},
      networkPolicy:"deny-all",tags:{adapter:"igseek-terminal-v1"},signal,
    });
    const mkdir=await vm.runCommand({cmd:"/bin/mkdir",args:["-p","--",WORK,...before.directories.map(d=>WORK+"/"+d),...(rel?[WORK+"/"+rel]:[])],signal,timeoutMs:8000});
    if(mkdir.exitCode!==0)throw Error();
    // Public virtual working path is valid inside this VM only.
    const alias=await vm.runCommand({cmd:"/bin/ln",args:["-sT",WORK,"/workspace"],sudo:true,signal,timeoutMs:5000});
    if(alias.exitCode!==0)throw Error();
    if(before.files.size)await vm.writeFiles([...before.files].map(([name,content])=>({path:WORK+"/"+name,content,mode:0o600})),{signal});
    if (params.inputText !== undefined) {
      // Flow step output is client-supplied data. Keep it outside the exported
      // workspace and out of shell syntax, command arguments and logs.
      const file = "/tmp/igseek-input-" + randomUUID();
      await vm.writeFiles([{path:file,content:Buffer.from(params.inputText),mode:0o600}],{signal});
      inputEnv.push("IGSEEK_INPUT=" + file);
    }
    const system=await vm.runCommand({cmd:"/bin/sh",args:["-c","if [ -r /etc/os-release ]; then . /etc/os-release; printf '%s' \"$PRETTY_NAME\"; fi"],signal,timeoutMs:5000});
    if(system.exitCode===0){const value=(await system.stdout()).trim().slice(0,160);if(value)os=value+" (isolated sandbox)";}
    const result=await vm.runCommand({
      cmd:"/usr/bin/env",args:["-i","PATH=/usr/local/bin:/usr/bin:/bin","HOME=/workspace","IGSEEK_WORKSPACE=/workspace","PWD="+cwd,...inputEnv,"LANG=C.UTF-8","TERM=dumb","/bin/bash","--noprofile","--norc","-c",command],
      cwd:rel?WORK+"/"+rel:WORK,signal,timeoutMs:timeout,stdout:stdout.sink,stderr:stderr.sink,
    });
    exitCode=result.exitCode;
    if(exitCode!==0)return {ok:false,command,cwd,exitCode,stdout:stdout.text(),stderr:stderr.text(),durationMs:Date.now()-started,os,shell:"/bin/bash",workspaceSync:false};
    const output="/var/tmp/igseek-terminal-"+randomUUID()+".json";
    const exported=await vm.runCommand({cmd:"node",args:["-e",EXPORT_SCRIPT,WORK,output,String(MAX_FILE),String(MAX_TOTAL),String(MAX_ENTRIES)],signal,timeoutMs:10_000});
    if(exported.exitCode!==0)throw Error();
    const after=parseOutput(await readBounded(vm,output,signal));
    const sync=await syncLocal(root,before,after,signal);
    return {ok:true,command,cwd,exitCode,stdout:stdout.text(),stderr:stderr.text(),durationMs:Date.now()-started,os,shell:"/bin/bash",
      workspaceSync:true,filesWritten:sync.saved,...(sync.notDeleted.length?{workspaceNotice:"Shell deletions are not synchronized; use the file manager to delete the originals.",notDeleted:sync.notDeleted}:{})};
  }catch{
    return exitCode===undefined?unavailable():{ok:false,command,cwd,exitCode,stdout:stdout.text(),stderr:stderr.text()+"\nThe terminal command exited, but returning its files could not be verified.",durationMs:Date.now()-started,os,shell:"/bin/bash",workspaceSync:false};
  }finally{
    // Do not leak a VM on failures or cancellation; its hard TTL also bounds
    // cost if the provider is unavailable during cleanup.
    if(vm)await vm.delete({signal:AbortSignal.timeout(7000)}).catch(()=>{});
  }
}
