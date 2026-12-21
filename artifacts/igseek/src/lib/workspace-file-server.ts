import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { debianWorkspacePaths } from "./debian-agent-runtime";
import { FILE_MAX_BYTES, FILE_CHUNK_BYTES, WORKSPACE_FILE_EVENT, isDocumentName } from "./workspace-file";

// This capability is created by the server, only for one verified owner's
// generation turn. Neither the model nor client ever supplies the scope.
export function beginFileHandoff(owner: string): { owner: string; scope: string } {
  return { owner, scope: "export_" + randomUUID() };
}
type Handoff = ReturnType<typeof beginFileHandoff>;
export async function disposeFileHandoff(turn?: Handoff) {
  if (!turn || !/^export_[0-9a-f-]{36}$/.test(turn.scope)) return;
  const {homeDir}=debianWorkspacePaths(turn.scope);
  // Only a freshly allocated generation turn; never an ordinary account workspace.
  try { if(await fs.realpath(homeDir)===homeDir) await fs.rm(homeDir,{recursive:true,force:true}); } catch { /* runtime also prunes old scopes */ }
}
export async function publishWorkspaceFile(turn: Handoff | undefined, args: unknown,
    send: (event: string, data: string) => void, signal: AbortSignal) {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!turn?.owner || signal.aborted) return fail("No active signed-in Chat file turn.");
  const invalid = "Choose a regular TXT, CSV, TSV, Markdown, JSON, JSONL, YAML or LOG file created in this turn’s workspace. Use its relative path.";
  if (!args || typeof args !== "object" || Object.keys(args).length !== 1 || !Object.hasOwn(args, "path")) return fail(invalid);
  const input = (args as {path:unknown}).path;
  if (typeof input !== "string" || input.length > 512 || /[\\:\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(input)) return fail(invalid);
  const relative = input.startsWith("/workspace/") ? input.slice(11) : input;
  const segments = relative.split("/");
  const filename = segments.at(-1);
  if (!isDocumentName(filename) || segments.length > 12 || segments.some(s => !s || s.startsWith("."))) return fail(invalid);
  const {workspaceDir} = debianWorkspacePaths(turn.scope);
  const target = path.join(workspaceDir, relative);
  const id = randomUUID();
  let started = false;
  const frame = (value: object) => send(WORKSPACE_FILE_EVENT, JSON.stringify({id, ...value}));
  try {
    if (await fs.realpath(workspaceDir) !== workspaceDir || await fs.realpath(target) !== target) return fail(invalid);
    const file = await fs.open(target, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    try {
      if (await fs.realpath("/proc/self/fd/" + file.fd) !== target) return fail(invalid);
      const before = await file.stat({bigint:true});
      if (!before.isFile() || before.nlink !== 1n) return fail(invalid);
      if (before.size > BigInt(FILE_MAX_BYTES)) return fail("The generated file exceeds the 20 MiB limit. Generate a smaller file.");
      const size = Number(before.size);
      const decoder = new TextDecoder("utf-8",{fatal:true});
      // Stage the complete bounded file and validate UTF-8 before transmitting
      // any data. The open descriptor, exact length and modification checks
      // reject partial writes; chunk frames are small enough for mobile clients.
      const bytes = Buffer.alloc(size);
      let offset=0;
      while (offset<size) {
        if (signal.aborted) return fail("File transfer was interrupted.");
        const {bytesRead}=await file.read(bytes,offset,Math.min(FILE_CHUNK_BYTES,size-offset),offset);
        if (!bytesRead) return fail("File changed during export; retry once it is closed.");
        const part=bytes.subarray(offset,offset+bytesRead);
        if (part.includes(0)) return fail("A UTF-8 text file is required.");
        decoder.decode(part,{stream:true});
        offset+=bytesRead;
      }
      decoder.decode();
      const after = await file.stat({bigint:true});
      if (after.size!==before.size || after.ctimeNs!==before.ctimeNs || after.nlink!==1n) return fail("File changed during export; finish writing first.");
      if (signal.aborted) return fail("File transfer was interrupted.");
      frame({op:"start",filename,byteLength:size}); started=true;
      for(let pos=0,index=0;pos<size;pos+=FILE_CHUNK_BYTES,index++) {
        if (signal.aborted) throw Error("cancelled");
        frame({op:"chunk",index,data:bytes.subarray(pos,pos+FILE_CHUNK_BYTES).toString("base64")});
        if ((index+1)%8===0) await new Promise<void>(resolve=>setTimeout(resolve,0));
      }
      if (signal.aborted) throw Error("cancelled");
      frame({op:"end"});
      return {ok:true as const,message:"Verified download card attached: "+filename+" ("+size+" bytes). Do not invent file details, links or inline Base64."};
    } finally { await file.close(); }
  } catch {
    if(started && !signal.aborted) frame({op:"abort"});
    return fail(invalid);
  }
}
