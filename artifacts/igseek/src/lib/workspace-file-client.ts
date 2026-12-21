import type { Artifact } from "./artifact-payload";
import { FILE_CHUNK_BYTES, FILE_MAX_BYTES, isDocumentName } from "./workspace-file";

const files=new Map<string,{owner:string;filename:string;blob:Blob}>();
let activeOwner:string|null=null;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function selectFileOwner(owner?:string|null) {
  activeOwner=owner || null;
  for(const [id,value] of files) if(value.owner!==activeOwner) files.delete(id);
}
export function workspaceFileBlob(artifact:Artifact,owner?:string|null):Blob|undefined {
  const entry=files.get(artifact.id);
  if(!owner || owner!==activeOwner || artifact.kind!=="workspace_file" || entry?.owner!==owner ||
     entry.filename!==artifact.title || entry.blob.size!==artifact.byteLength) return;
  return entry.blob;
}

// Per HTTP response, never a global in-progress buffer. Only "end" commits a
// complete Blob. The client discards interrupted, reordered, oversized or mixed transfers.
export function createWorkspaceFileReceiver(owner?:string|null) {
  let slot:{id:string;name:string;size:number;received:number;parts:Uint8Array<ArrayBuffer>[]} | null=null;
  let completed=false;
  return (raw:string):Artifact|null => {
    try {
      if(!owner || owner!==activeOwner || completed || raw.length>4*Math.ceil(FILE_CHUNK_BYTES/3)+1024) { slot=null;return null; }
      const d=JSON.parse(raw);
      if(!d || typeof d.id!=="string" || !uuid.test(d.id)) throw Error();
      if(d.op==="start" && !slot && !files.has(d.id) && isDocumentName(d.filename) &&
          Number.isSafeInteger(d.byteLength) && d.byteLength>=0 && d.byteLength<=FILE_MAX_BYTES) {
        slot={id:d.id,name:d.filename,size:d.byteLength,received:0,parts:[]}; return null;
      }
      if(!slot || d.id!==slot.id) throw Error();
      if(d.op==="chunk" && d.index===slot.parts.length && typeof d.data==="string") {
        const expected=Math.min(FILE_CHUNK_BYTES,slot.size-slot.received);
        if(expected<=0 || d.data.length!==4*Math.ceil(expected/3)) throw Error();
        const decoded=atob(d.data);
        if(decoded.length!==expected || btoa(decoded)!==d.data) throw Error();
        const bytes=new Uint8Array(decoded.length);
        for(let i=0;i<bytes.length;i++) bytes[i]=decoded.charCodeAt(i);
        slot.parts.push(bytes); slot.received+=bytes.length; return null;
      }
      if(d.op!=="end" || slot.size!==slot.received) throw Error();
      const blob=new Blob(slot.parts,{type:"text/plain;charset=utf-8"});
      let total=blob.size; for(const file of files.values()) total+=file.blob.size;
      for(const [key,file] of files) {
        if(total<=2*FILE_MAX_BYTES && files.size<8) break;
        files.delete(key);total-=file.blob.size;
      }
      files.set(slot.id,{owner,filename:slot.name,blob});
      const artifact:Artifact={id:slot.id,title:slot.name,kind:"workspace_file",language:"text",byteLength:blob.size,content:""};
      slot=null;completed=true;return artifact;
    } catch { slot=null;return null; }
  };
}
