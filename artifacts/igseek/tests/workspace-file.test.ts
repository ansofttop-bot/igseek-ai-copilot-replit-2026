import test from "node:test";
import assert from "node:assert/strict";
import { link, mkdir, symlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { beginFileHandoff, disposeFileHandoff, publishWorkspaceFile } from "../src/lib/workspace-file-server";
import { createWorkspaceFileReceiver, selectFileOwner, workspaceFileBlob } from "../src/lib/workspace-file-client";
import { asksForDocumentOutput, FILE_MAX_BYTES } from "../src/lib/workspace-file";
import { debianWorkspacePaths } from "../src/lib/debian-agent-runtime";

test("output requests, names and cancellation",()=>{
  assert.equal(asksForDocumentOutput("Сгенерируй мне много денег в текстовом файле используя свой терминал"),true);
  assert.equal(asksForDocumentOutput("Пришли таблицу в CSV"),true);
  for(const s of ["Read notes.txt","Как создать CSV?","Не создавай JSON","Draw a tiger","Create a description from the file"]) assert.equal(asksForDocumentOutput(s),false,s);
});

test("20 MiB handoff validates complete live bytes and forgets other owners",async t=>{
  const owner="fixture-"+randomUUID(), turn=beginFileHandoff(owner), other=beginFileHandoff(owner);
  t.after(async()=>{ await disposeFileHandoff(turn);await disposeFileHandoff(other);selectFileOwner(null); });
  selectFileOwner(owner);
  const {workspaceDir}=debianWorkspacePaths(turn.scope); await mkdir(workspaceDir,{recursive:true});
  const filename="Отчёт 你好.txt";const expected=Buffer.alloc(18*1024*1024,65);
  Buffer.from("Деньги: 5000 ₽\n").copy(expected,49147);
  await writeFile(join(workspaceDir,filename),expected);
  const receive=createWorkspaceFileReceiver(owner);let result:any=null, count=0;
  const receipt=await publishWorkspaceFile(turn,{path:filename},(evt,raw)=>{
    assert.equal(evt,"workspace_file"); assert.ok(raw.length<68000); count++;
    const card=receive(raw);if(card)result=card;
  },new AbortController().signal);
  assert.equal(receipt.ok,true);assert.ok(count>300);
  assert.equal(result.title,filename);assert.equal(result.content,"");assert.equal(result.byteLength,expected.length);
  assert.deepEqual(Buffer.from(await workspaceFileBlob(result,owner)!.arrayBuffer()),expected);
  selectFileOwner("new-owner");assert.equal(workspaceFileBlob(result,owner),undefined);
  assert.equal(workspaceFileBlob(result,"new-owner"),undefined);
  const noBytes=()=>assert.fail("invalid output must not emit any frames");
  assert.equal((await publishWorkspaceFile(other,{path:filename},noBytes,new AbortController().signal)).ok,false);
  await writeFile(join(workspaceDir,"oversize.txt"),Buffer.alloc(FILE_MAX_BYTES+1,65));
  await writeFile(join(workspaceDir,"not-text.txt"),Buffer.from([255,254,0]));
  await symlink(join(workspaceDir,filename),join(workspaceDir,"alias.txt"));
  await writeFile(join(workspaceDir,"original.txt"),"fixed test fixture");
  await link(join(workspaceDir,"original.txt"),join(workspaceDir,"second-name.txt"));
  for(const name of ["oversize.txt","not-text.txt","alias.txt","second-name.txt","../outside.txt"]) assert.equal((await publishWorkspaceFile(turn,{path:name},noBytes,new AbortController().signal)).ok,false);
});

test("truncated or reordered transfers cannot create a card",()=>{
  const uid="owner-"+randomUUID(), id=randomUUID();selectFileOwner(uid);
  const receive=createWorkspaceFileReceiver(uid);
  const frame=(value:object)=>receive(JSON.stringify({id,...value}));
  assert.equal(frame({op:"start",filename:"money.txt",byteLength:4}),null);
  assert.equal(frame({op:"chunk",index:1,data:"dGVzdA=="}),null);
  assert.equal(frame({op:"end"}),null);
  assert.equal(frame({op:"start",filename:"money.txt",byteLength:4}),null);
  assert.equal(frame({op:"end"}),null);
  assert.equal(frame({op:"start",filename:"empty.txt",byteLength:0}),null);
  assert.equal(frame({op:"end"})?.byteLength,0);
  selectFileOwner(null);
});
