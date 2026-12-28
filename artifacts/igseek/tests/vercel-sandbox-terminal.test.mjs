import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {Readable} from "node:stream";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {runVercelSandboxTerminal,isPrivateTerminalScope,isManagedTerminalEnabled} from "../src/lib/vercel-sandbox-terminal.ts";

const env={...process.env};
process.env.VERCEL="1";process.env.IGSEEK_TERMINAL_BACKEND="vercel-sandbox";
const WORK="/vercel/sandbox/workspace";
const makeFixture=async(t,opts={})=>{
  const dir=await fs.mkdtemp("/tmp/igseek-terminal-test-");
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const workspaceDir=dir+"/host",remote=dir+"/vm";await fs.mkdir(workspaceDir);await fs.mkdir(remote);
  await fs.writeFile(workspaceDir+"/data.csv","country,ev\nFrance,10\nGermany,20\n");
  const calls=[];let deleted=0,manifestPath;
  const pathMap=p=>p.startsWith("/tmp/igseek-input-")?dir+"/input":p===WORK?remote:p.startsWith(WORK+"/")?remote+p.slice(WORK.length):p;
  const provider={create:async(config)=>{
    calls.push({type:"create",config});
    if(opts.failStart)throw Error();
    assert.equal(config.persistent,false);assert.equal(config.networkPolicy,"deny-all");
    assert.deepEqual(config.ports,[]);assert.deepEqual(config.env,{});
    assert.equal(config.resources.vcpus,1);assert.ok(config.timeout<=80_000);
    assert.ok(!("source" in config)&&!("mounts" in config)&&!("credentials" in config));
    return {
      async runCommand(p){
        calls.push({type:"command",p});
        if(p.cmd==="/bin/mkdir"){for(const d of p.args.slice(2))await fs.mkdir(pathMap(d),{recursive:true});return {exitCode:0};}
        if(p.cmd==="/bin/ln"){assert.ok(p.sudo);return {exitCode:0};}
        if(p.cmd==="/bin/sh")return {exitCode:0,stdout:async()=>"Fixture Linux"};
        if(p.cmd==="/usr/bin/env"){
          assert.equal(p.args[0],"-i");assert.equal(p.sudo,undefined);
          assert.equal(p.cwd.startsWith(WORK),true);
          if(opts.abortDuring)opts.abortDuring.abort();
          if(opts.remoteSideEffect)await opts.remoteSideEffect(remote,workspaceDir);
          // Only fixed parent-authored golden commands execute in this fixture.
          const code=p.args.at(-1);assert.ok(code===fixtureCommand||code==="exit 7");
          const file=p.args.find(x=>x.startsWith("IGSEEK_INPUT="))?.slice("IGSEEK_INPUT=".length);
          const r=spawnSync("/bin/bash",["-c",code],{cwd:pathMap(p.cwd),env:{PATH:process.env.PATH,IGSEEK_INPUT:file && pathMap(file)},encoding:"utf8"});
          p.stdout?.write(r.stdout||"");p.stderr?.write(r.stderr||"");
          return {exitCode:r.status??1};
        }
        if(p.cmd==="node"){
          assert.equal(p.args[0],"-e");manifestPath=dir+"/manifest.json";
          if(opts.manifest)await fs.writeFile(manifestPath,JSON.stringify(opts.manifest));
          else{
            const r=spawnSync(process.execPath,["-e",p.args[1],remote,manifestPath,...p.args.slice(4)],{encoding:"utf8"});
            if(r.status!==0)console.log("fixture export status",r.status,r.stderr);
            if(r.status!==0)return {exitCode:r.status};
          }
          return {exitCode:0};
        }
        throw Error("Unexpected "+p.cmd);
      },
      async writeFiles(files){calls.push({type:"files",files});for(const f of files){await fs.mkdir(path.dirname(pathMap(f.path)),{recursive:true});await fs.writeFile(pathMap(f.path),f.content);}},
      async readFile(){return Readable.from([await fs.readFile(manifestPath)]);},
      async delete(){deleted++;}
    };
  }};
  return {workspaceDir,remote,calls,provider,get deleted(){return deleted}};
};
const fixtureCommand=String.raw`python3 - <<'PY'
import csv,zipfile,os
with open(os.environ.get('IGSEEK_INPUT','data.csv')) as f: rows=list(csv.DictReader(f)); total=sum(int(r['ev']) for r in rows)
os.mkdir('images')
open('images/notes.txt','w').write('Source placeholder fixture, not a real chart')
open('report.md','w').write('# Market total: '+str(total))
with zipfile.ZipFile('data.xlsx','w',zipfile.ZIP_DEFLATED) as z:
 z.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
 z.writestr('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
 z.writestr('xl/workbook.xml','<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>')
 z.writestr('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
 z.writestr('xl/worksheets/sheet1.xml','<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>'+str(total)+'</v></c></row></sheetData></worksheet>')
with zipfile.ZipFile('package.zip','w',zipfile.ZIP_DEFLATED) as z:
 for p in ['data.csv','report.md','data.xlsx','images/notes.txt']: z.write(p)
print(total)
PY`;
test("remote terminal performs real local fixture computation, roundtrips CSV/XLSX/ZIP and cleans VM",async t=>{
  const f=await makeFixture(t);
  const missing=await runVercelSandboxTerminal({command:fixtureCommand,inputPath:"/workspace/missing.csv"},{workspaceDir:f.workspaceDir},f.provider);
  assert.equal(missing.code,"terminal_input_missing");
  assert.equal(f.calls.length,0);
  const r=await runVercelSandboxTerminal({command:fixtureCommand,inputPath:"/workspace/data.csv"},{workspaceDir:f.workspaceDir},f.provider);
  assert.ok(f.calls.some(c=>c.type==="command" && c.p.args.includes("IGSEEK_INPUT=./data.csv")));
  assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.exitCode,0);assert.equal(r.stdout.trim(),"30");
  assert.equal(r.workspaceSync,true);assert.equal(f.deleted,1);
  assert.equal(await fs.readFile(f.workspaceDir+"/report.md","utf8"),"# Market total: 30");
  assert.equal((await fs.readFile(f.workspaceDir+"/data.xlsx")).subarray(0,2).toString(),"PK");
  const unzip=spawnSync("python3",["-c","import zipfile,sys; print(sorted(zipfile.ZipFile(sys.argv[1]).namelist())); assert zipfile.ZipFile(sys.argv[1]).testzip() is None",f.workspaceDir+"/package.zip"],{encoding:"utf8"});
  assert.equal(unzip.status,0,unzip.stderr);assert.match(unzip.stdout,/data\.xlsx/);assert.match(unzip.stdout,/images\/notes\.txt/);
  assert.equal(r.filesWritten.length,4);assert.ok(r.os.includes("Fixture Linux"));
});
test("remote text inputs use a private file outside the synchronized workspace",async t=>{
  const f=await makeFixture(t);
  const inputText="country,ev\nTextInput,42\n";
  const r=await runVercelSandboxTerminal({command:fixtureCommand,inputText},{workspaceDir:f.workspaceDir},f.provider);
  assert.equal(r.ok,true);
  assert.equal(r.stdout.trim(),"42");
  assert.equal(r.filesWritten.some(x=>x.path.includes("igseek-input")),false);
  assert.doesNotMatch(JSON.stringify(f.calls.filter(c=>c.type==="command")),/TextInput/);
  assert.equal(f.deleted,1);
});
test("reject symlink before copying any local workspace data",async t=>{
  const f=await makeFixture(t);
  await fs.symlink("/etc/passwd",f.workspaceDir+"/outside");
  const r=await runVercelSandboxTerminal({command:fixtureCommand},{workspaceDir:f.workspaceDir},f.provider);
  assert.equal(r.ok,false);assert.equal(f.calls.length,0);
});
test("command nonzero is not a successful receipt and outputs are not synchronized",async t=>{
  const f=await makeFixture(t);
  const r=await runVercelSandboxTerminal({command:"exit 7"},{workspaceDir:f.workspaceDir},f.provider);
  assert.equal(r.ok,false);assert.equal(r.exitCode,7);assert.equal(r.workspaceSync,false);assert.equal(f.deleted,1);
  assert.equal(f.calls.some(c=>c.type==="command"&&c.p.cmd==="node"),false);
});
test("reject malformed manifest with path traversal or bad digest",async t=>{
  const bytes=Buffer.from("evil");const data=bytes.toString("base64"),hash=createHash("sha256").update(bytes).digest("hex");
  for(const file of [{path:"../escaped.txt",size:bytes.length,data,hash},{path:"bad.txt",size:bytes.length,data,hash:"wrong"}]){
    const f=await makeFixture(t,{manifest:{directories:[],files:[file]}});
    const r=await runVercelSandboxTerminal({command:fixtureCommand},{workspaceDir:f.workspaceDir},f.provider);
    assert.equal(r.ok,false);assert.equal(r.workspaceSync,false);assert.equal(f.deleted,1);
    assert.deepEqual(await fs.readdir(f.workspaceDir),["data.csv"]);
  }
});
test("refuses competing host edit rather than overwriting it",async t=>{
  const f=await makeFixture(t,{remoteSideEffect:async(remote,host)=>fs.appendFile(host+"/data.csv","Spain,30\n")});
  const r=await runVercelSandboxTerminal({command:fixtureCommand},{workspaceDir:f.workspaceDir},f.provider);
  assert.equal(r.ok,false);assert.equal(r.workspaceSync,false);assert.equal(f.deleted,1);
  assert.match(await fs.readFile(f.workspaceDir+"/data.csv","utf8"),/Spain,30/);
  assert.deepEqual(await fs.readdir(f.workspaceDir),["data.csv"]);
});
test("unavailable and pre-aborted paths remain fail closed, no guest scope",async t=>{
  const a=await makeFixture(t,{failStart:true});
  assert.equal((await runVercelSandboxTerminal({command:fixtureCommand},{workspaceDir:a.workspaceDir},a.provider)).ok,false);
  const c=await makeFixture(t);
  assert.equal((await runVercelSandboxTerminal({command:fixtureCommand,signal:AbortSignal.abort()},{workspaceDir:c.workspaceDir},c.provider)).ok,false);
  assert.equal(c.calls.length,0);
  for(const scope of [undefined,"","guest_workspace","default","../x","a/b"])assert.equal(isPrivateTerminalScope(scope),false);
  assert.equal(isManagedTerminalEnabled({VERCEL:"1",IGSEEK_BROWSER_BACKEND:"vercel-sandbox"}),true);
  assert.equal(isManagedTerminalEnabled({VERCEL:"1",IGSEEK_BROWSER_BACKEND:"vercel-sandbox",IGSEEK_TERMINAL_BACKEND:"off"}),false);
});
